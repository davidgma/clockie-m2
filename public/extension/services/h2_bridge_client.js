/**
 * Clockie m2 — Clockie H2 Bridge v1.7 Extension-to-Extension Client (Infrastructure Layer)
 *
 * Purpose:
 * - Implements Chrome extension-to-extension messaging against Clockie H2 (protocol H2_CLOUD_BRIDGE v1.7)
 *   with multi-version negotiation (supportedVersions / negotiatedVersion), cloud folder browsing,
 *   file stat/read/save, folder creation, typed BridgeError/TimeoutError, and dispose() cleanup.
 */

import { BridgeError, TimeoutError } from '../shared/errors.js';

export const CLOCKIE_H2_EXTENSION_ID = 'kcbcgpniicljdpdopknnncgcnbkbcmnd';
export const PROTOCOL_NAME = 'H2_CLOUD_BRIDGE';
export const PROTOCOL_VERSION = '1.7';
export const CLIENT_SUPPORTED_VERSIONS = Object.freeze([PROTOCOL_VERSION]);
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export const CLOUD_DRIVE_META = Object.freeze([
  { id: 'pcloud', label: 'pCloud' },
  { id: 'gdrive', label: 'Google Drive' },
  { id: 'dropbox', label: 'Dropbox' },
]);

export class H2ExtensionBridgeClient {
  constructor(
    clientName = 'Clockie m2',
    targetExtensionId = CLOCKIE_H2_EXTENSION_ID,
    { runtimeApi = null, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {},
  ) {
    this.clientName = clientName;
    this.targetExtensionId = targetExtensionId;
    this._runtimeOverride = runtimeApi;
    this._defaultTimeoutMs = timeoutMs;
    this.supportedVersions = CLIENT_SUPPORTED_VERSIONS.slice();
    this.protocolVersion = this.supportedVersions[0];
    this.sessionId = null;
    this.sessionInfo = null;
    this._reconnectPromise = null;
    this._activeTimers = new Set();
  }

  _getRuntime() {
    if (this._runtimeOverride) return this._runtimeOverride;
    return typeof chrome !== 'undefined' ? chrome.runtime : null;
  }

  /**
   * Sends a single v1.7+ request to Clockie H2 via chrome.runtime.sendMessage with a timeout guard.
   */
  _sendOnce(type, payload = {}, timeoutMs = this._defaultTimeoutMs) {
    return new Promise((resolve, reject) => {
      const runtime = this._getRuntime();
      if (!runtime || typeof runtime.sendMessage !== 'function') {
        reject(new BridgeError('Chrome extension messaging is unavailable.', 'UNREACHABLE'));
        return;
      }

      let settled = false;
      let timer = null;

      const finishResolve = (val) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          this._activeTimers.delete(timer);
        }
        resolve(val);
      };

      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          this._activeTimers.delete(timer);
        }
        reject(err);
      };

      timer = setTimeout(() => {
        finishReject(new TimeoutError('Clockie H2 bridge request timed out. Please try again.'));
      }, timeoutMs);
      this._activeTimers.add(timer);

      const requestId = `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const message = {
        protocol: PROTOCOL_NAME,
        protocolVersion: this.protocolVersion,
        requestId,
        type,
        ...payload,
      };

      // Omit sessionId on H2_CONNECT_REQ per Bridge v1.7 specification.
      if (type !== 'H2_CONNECT_REQ' && this.sessionId) {
        message.sessionId = this.sessionId;
      }

      try {
        runtime.sendMessage(this.targetExtensionId, message, (reply) => {
          if (settled) return;
          const rtErr = runtime.lastError;
          if (rtErr) {
            finishReject(
              new BridgeError(rtErr.message || 'Clockie H2 extension is not reachable.', 'UNREACHABLE'),
            );
            return;
          }

          if (!reply || !reply.success) {
            finishReject(
              new BridgeError(
                (reply && reply.error) || 'Clockie H2 bridge request failed.',
                (reply && reply.reasonCode) || 'BRIDGE_ERROR',
                reply || {},
              ),
            );
            return;
          }

          if (reply.negotiatedVersion) {
            this.protocolVersion = String(reply.negotiatedVersion);
          }
          if (reply.sessionId) {
            this.sessionId = reply.sessionId;
          }
          finishResolve(reply);
        });
      } catch (syncErr) {
        finishReject(
          new BridgeError(
            syncErr && syncErr.message ? syncErr.message : 'Unable to reach Clockie H2.',
            'UNREACHABLE',
          ),
        );
      }
    });
  }

  /**
   * Initiates or re-establishes a v1.7+ bridge session (single-flight safe) and stores negotiatedVersion.
   */
  async reconnect() {
    if (this._reconnectPromise) {
      return this._reconnectPromise;
    }

    this._reconnectPromise = (async () => {
      const previousSessionId = this.sessionId || undefined;
      this.sessionId = null;
      this.sessionInfo = null;
      this.protocolVersion = this.supportedVersions[0];
      this.sessionInfo = await this._sendOnce('H2_CONNECT_REQ', {
        clientName: this.clientName,
        previousSessionId,
        supportedVersions: this.supportedVersions,
      });
      if (this.sessionInfo && this.sessionInfo.negotiatedVersion) {
        this.protocolVersion = String(this.sessionInfo.negotiatedVersion);
      }
      return this.sessionInfo;
    })().finally(() => {
      this._reconnectPromise = null;
    });

    return this._reconnectPromise;
  }

  /**
   * Sends a bridge request and automatically reconnects once if Clockie H2 reports SESSION_EXPIRED.
   */
  async request(type, payload = {}) {
    if (!this.sessionId && type !== 'H2_CONNECT_REQ' && type !== 'H2_DISCONNECT_REQ') {
      await this.reconnect();
    }
    try {
      return await this._sendOnce(type, payload);
    } catch (err) {
      if (
        err &&
        err.reasonCode === 'SESSION_EXPIRED' &&
        type !== 'H2_CONNECT_REQ' &&
        type !== 'H2_DISCONNECT_REQ'
      ) {
        await this.reconnect();
        return this._sendOnce(type, payload);
      }
      throw err;
    }
  }

  /**
   * Returns connected and visible cloud drives from the latest H2_CONNECT_RES.
   */
  getActiveCloudDrives() {
    const drives = (this.sessionInfo && this.sessionInfo.drives) || {};
    const active = [];
    for (const meta of CLOUD_DRIVE_META) {
      const entry = drives[meta.id];
      if (entry && entry.connected === true && entry.visible !== false) {
        active.push({ id: meta.id, label: meta.label });
      }
    }
    return active;
  }

  /**
   * Probes Clockie H2 availability and returns a normalized status descriptor for the UI.
   */
  async probeStatus() {
    try {
      const info = await this.reconnect();
      const activeCloudDrives = this.getActiveCloudDrives();
      const accessMode = info.accessMode || 'readwrite';
      const capabilities =
        info && info.capabilities && typeof info.capabilities === 'object'
          ? info.capabilities
          : {};

      if (activeCloudDrives.length === 0) {
        return {
          connectedToBridge: true,
          available: false,
          reasonCode: 'NO_CLOUD_DRIVES',
          accessMode,
          capabilities,
          activeCloudDrives: [],
          statusMessage: 'Clockie H2 is active, but no cloud drive is currently connected.',
        };
      }

      const driveLabels = activeCloudDrives.map((d) => d.label).join(', ');
      return {
        connectedToBridge: true,
        available: true,
        reasonCode: null,
        accessMode,
        capabilities,
        activeCloudDrives,
        statusMessage:
          accessMode === 'readonly'
            ? `Connected (${driveLabels}) · Read-only mode`
            : `Connected (${driveLabels})`,
      };
    } catch (err) {
      const reasonCode = (err && err.reasonCode) || 'UNREACHABLE';
      let statusMessage = 'Clockie H2 bridge is not active.';

      if (reasonCode === 'ORIGIN_NOT_AUTHORIZED' || reasonCode === 'ORIGIN_DISABLED') {
        statusMessage = 'Clockie m2 is not yet authorised in Clockie H2 preferences.';
      } else if (reasonCode === 'BRIDGE_DISABLED') {
        statusMessage = 'The Clockie H2 bridge is currently disabled in Clockie H2.';
      } else if (reasonCode === 'UNSUPPORTED_VERSION') {
        const supported =
          err && Array.isArray(err.supportedVersions) && err.supportedVersions.length > 0
            ? ` (Clockie H2 supports: ${err.supportedVersions.join(', ')})`
            : '';
        statusMessage = `Clockie H2 reported an incompatible bridge protocol version${supported}.`;
      } else if (reasonCode === 'PRERENDERING') {
        statusMessage = 'Page is prerendering — click Re-check once active.';
      } else if (reasonCode === 'TIMEOUT') {
        statusMessage = 'Clockie H2 bridge timed out. Click Re-check to retry.';
      }

      return {
        connectedToBridge: false,
        available: false,
        reasonCode,
        accessMode: 'readonly',
        capabilities: {},
        activeCloudDrives: [],
        statusMessage,
      };
    }
  }

  listFolder({ provider, basePath = '', baseFolderId, maxDepth = 1 } = {}) {
    return this.request('H2_LIST_FOLDER_REQ', {
      provider,
      driveRoot: true,
      basePath,
      baseFolderId,
      maxDepth,
    });
  }

  statFile({ provider, relativePath, fileId } = {}) {
    return this.request('H2_STAT_FILE_REQ', {
      provider,
      driveRoot: true,
      relativePath,
      fileId,
    });
  }

  readFile({ provider, relativePath, fileId } = {}) {
    return this.request('H2_READ_FILE_REQ', {
      provider,
      driveRoot: true,
      relativePath,
      fileId,
      encoding: 'utf-8',
    });
  }

  saveFile({
    provider,
    relativePath,
    fileId,
    content,
    mimeType = 'application/json',
    expectedRevision,
  }) {
    const payload = {
      provider,
      driveRoot: true,
      relativePath,
      mimeType,
      contentType: 'text',
      encoding: 'utf-8',
      content,
    };
    if (fileId) {
      payload.fileId = fileId;
    }
    if (expectedRevision !== undefined) {
      payload.expectedRevision = expectedRevision;
    }
    return this.request('H2_SAVE_FILE_REQ', payload);
  }

  createFolder({ provider, relativePath }) {
    return this.request('H2_CREATE_FOLDER_REQ', {
      provider,
      driveRoot: true,
      relativePath,
    });
  }

  async disconnect() {
    const oldSession = this.sessionId;
    this.sessionId = null;
    this.sessionInfo = null;
    if (!oldSession) return;
    try {
      await this._sendOnce('H2_DISCONNECT_REQ', { sessionId: oldSession }, 3000);
    } catch (err) {
      console.warn('Clockie m2: H2 bridge disconnect notice:', err && err.message ? err.message : err);
    }
  }

  dispose() {
    for (const timer of this._activeTimers) {
      clearTimeout(timer);
    }
    this._activeTimers.clear();

    const oldSession = this.sessionId;
    const negotiatedProtocolVersion = this.protocolVersion;
    this.sessionId = null;
    this.sessionInfo = null;
    const runtime = this._getRuntime();
    if (oldSession && runtime && typeof runtime.sendMessage === 'function') {
      try {
        // Best-effort fire-and-forget disconnect without allocating a new timer during teardown.
        runtime.sendMessage(
          this.targetExtensionId,
          {
            protocol: PROTOCOL_NAME,
            protocolVersion: negotiatedProtocolVersion,
            requestId: `H2_DISCONNECT_REQ_${Date.now()}`,
            type: 'H2_DISCONNECT_REQ',
            sessionId: oldSession,
          },
          () => {
            void runtime.lastError;
          },
        );
      } catch (err) {
        console.warn('Clockie m2: H2 bridge dispose disconnect notice:', err);
      }
    }
  }
}
