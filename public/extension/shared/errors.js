/**
 * Clockie m2 — Typed Custom Error Subclasses (Extension Core)
 *
 * Purpose:
 * - Provides distinct Error subclasses for validation, chrome.storage failures, invalidated extension contexts,
 *   offscreen SVG rasterization errors, and Clockie H2 bridge failures/timeouts.
 */

export class ValidationError extends Error {
  constructor(message, field = '') {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.field = field;
  }
}

export class StorageError extends Error {
  constructor(message, cause = null) {
    super(message);
    this.name = 'StorageError';
    this.code = 'STORAGE_ERROR';
    if (cause) this.cause = cause;
  }
}

export class ExtensionContextInvalidatedError extends Error {
  constructor(message = 'Extension context invalidated. Reload the page to reconnect Clockie m2.') {
    super(message);
    this.name = 'ExtensionContextInvalidatedError';
    this.code = 'EXTENSION_CONTEXT_INVALIDATED';
  }
}

export class RasterizeError extends Error {
  constructor(message, cause = null) {
    super(message);
    this.name = 'RasterizeError';
    this.code = 'RASTERIZE_ERROR';
    if (cause) this.cause = cause;
  }
}

export class BridgeError extends Error {
  constructor(message, reasonCode = 'BRIDGE_ERROR', metadata = {}) {
    super(message);
    this.name = 'BridgeError';
    this.code = reasonCode;
    this.reasonCode = reasonCode;
    if (metadata && typeof metadata === 'object') {
      for (const key of [
        'fileId',
        'currentRevision',
        'exists',
        'modifiedMs',
        'sizeBytes',
        'maxPayloadBytes',
        'supportedVersions',
      ]) {
        if (metadata[key] !== undefined) {
          this[key] = metadata[key];
        }
      }
    }
  }
}

export class TimeoutError extends BridgeError {
  constructor(message = 'Operation timed out.') {
    super(message, 'TIMEOUT');
    this.name = 'TimeoutError';
  }
}

/**
 * Detects Chrome's runtime error thrown when an extension is reloaded while a content script or page is open.
 */
export function isContextInvalidatedError(err) {
  if (!err) return false;
  if (err instanceof ExtensionContextInvalidatedError) return true;
  const msg = String(err.message || err);
  return /Extension context invalidated/i.test(msg);
}
