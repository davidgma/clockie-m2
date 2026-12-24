/**
 * Clockie m2 — Local JSON & Clockie H2 Cloud Backup Orchestrator (Snippet Manager UI)
 *
 * Purpose:
 * - Coordinates the "Use H2 Bridge" header toggle, auth banner, local JSON export/import,
 *   and composes CloudFolderBrowser + ImportConfirmModal with full dispose() cleanup.
 */

import {
  STORAGE_KEY_H2_LAST_LOCATION,
  STORAGE_KEY_USE_H2_BRIDGE,
} from '../shared/constants.js';
import {
  buildBackupPayload,
  buildTimestampedBackupFilename,
  parseBackupPayload,
} from '../shared/backup_codec.js';
import { CloudFolderBrowser } from './cloud_folder_browser.js';
import { ImportConfirmModal } from './import_confirm_modal.js';

export class CloudBackupController {
  constructor({
    elements,
    storageService,
    h2Client,
    getConfig,
    onApplyImportedConfig,
    onFeedback,
    onModalOpen,
    onModalClose,
  }) {
    this._els = elements;
    this._storage = storageService;
    this._h2 = h2Client;
    this._getConfig = getConfig;
    this._onFeedback = onFeedback;

    this._useH2Preference = true;
    this._h2Probe = {
      connectedToBridge: false,
      available: false,
      reasonCode: 'UNREACHABLE',
      accessMode: 'readonly',
      capabilities: {},
      activeCloudDrives: [],
      statusMessage: 'Checking Clockie H2...',
    };
    this._lastLocation = {
      provider: '',
      folderPath: '',
      fileName: 'clockie-m2-config.json',
    };

    this._activeRevokeTimers = new Map();
    this._abortController = new AbortController();

    this._importModal = new ImportConfirmModal({
      elements,
      getConfig,
      onApplyImportedConfig,
      onFeedback,
      onModalOpen,
      onModalClose,
    });

    this._folderBrowser = new CloudFolderBrowser({
      elements,
      h2Client,
      getConfig,
      onSaveLastLocation: (provider, folderPath, fileName) =>
        this._saveLastLocation(provider, folderPath, fileName),
      onCloudImportParsed: (parsed, sourceLabel) => this._importModal.open(parsed, sourceLabel),
      onFallbackLocal: (mode) => {
        if (mode === 'export') this._exportToLocalFile();
        else this._triggerLocalImportPicker();
      },
      onFeedback,
      onModalOpen,
      onModalClose,
    });
  }

  init({ useH2Preference, lastLocation }) {
    this._useH2Preference = typeof useH2Preference === 'boolean' ? useH2Preference : true;
    if (lastLocation && typeof lastLocation === 'object') {
      this._lastLocation = {
        provider: typeof lastLocation.provider === 'string' ? lastLocation.provider : '',
        folderPath: typeof lastLocation.folderPath === 'string' ? lastLocation.folderPath : '',
        fileName:
          typeof lastLocation.fileName === 'string' && lastLocation.fileName
            ? lastLocation.fileName
            : 'clockie-m2-config.json',
      };
    }

    const { signal } = this._abortController;
    this._els.useH2BridgeInput.addEventListener(
      'change',
      () => {
        this._useH2Preference = this._els.useH2BridgeInput.checked;
        this._storage.setValue(STORAGE_KEY_USE_H2_BRIDGE, this._useH2Preference).catch((err) => {
          console.warn('Clockie m2: failed to save useH2Bridge preference:', err);
        });
        this._renderHeaderState();
      },
      { signal },
    );

    this._els.recheckH2Btn.addEventListener('click', () => this.probeBridge(), { signal });
    this._els.recheckH2BannerBtn.addEventListener('click', () => this.probeBridge(), { signal });
    this._els.copyExtIdBtn.addEventListener(
      'click',
      async () => {
        const idText = this._els.h2SelfExtensionId.textContent || '';
        try {
          await navigator.clipboard.writeText(idText);
          this._onFeedback('Copied Clockie m2 Extension ID to clipboard.');
        } catch {
          this._onFeedback('Select and copy the Extension ID shown in the banner.', true);
        }
      },
      { signal },
    );

    this._els.exportBtn.addEventListener('click', () => this._handleExportClick(), { signal });
    this._els.importBtn.addEventListener('click', () => this._handleImportClick(), { signal });
    this._els.localImportFileInput.addEventListener(
      'change',
      (e) => this._handleLocalFileSelected(e),
      { signal },
    );

    this._importModal.init();
    this._folderBrowser.init();
  }

  isImportModalOpen() {
    return this._importModal.isOpen();
  }

  isBrowserModalOpen() {
    return this._folderBrowser.isOpen();
  }

  closeImportModal() {
    this._importModal.close();
  }

  closeBrowserModal(restoreFocus = true) {
    this._folderBrowser.close(restoreFocus);
  }

  async probeBridge() {
    this._els.h2StatusNote.textContent = 'Checking Clockie H2...';
    this._els.h2StatusNote.classList.remove('is-connected', 'is-warning');
    this._els.recheckH2Btn.disabled = true;
    try {
      this._h2Probe = await this._h2.probeStatus();
    } finally {
      this._els.recheckH2Btn.disabled = false;
      this._renderHeaderState();
    }
  }

  _isH2ActiveForUse() {
    return Boolean(this._h2Probe.available && this._useH2Preference);
  }

  _renderHeaderState() {
    this._els.useH2BridgeInput.disabled = !this._h2Probe.available;
    this._els.useH2BridgeInput.checked = this._h2Probe.available ? this._useH2Preference : false;
    this._els.useH2Label.classList.toggle('is-inactive', !this._h2Probe.available);
    this._els.useH2Label.title = this._h2Probe.available
      ? 'Export and import snippet backups via Clockie H2 cloud drives'
      : this._h2Probe.statusMessage;

    this._els.h2StatusNote.textContent = this._h2Probe.statusMessage;
    this._els.h2StatusNote.classList.toggle('is-connected', this._h2Probe.available);
    const needsAuth =
      this._h2Probe.reasonCode === 'ORIGIN_NOT_AUTHORIZED' ||
      this._h2Probe.reasonCode === 'ORIGIN_DISABLED';
    this._els.h2StatusNote.classList.toggle('is-warning', needsAuth);
    this._els.h2AuthBanner.hidden = !needsAuth;
    if (needsAuth && chrome.runtime && chrome.runtime.id) {
      this._els.h2SelfExtensionId.textContent = chrome.runtime.id;
    }
  }

  _handleExportClick() {
    if (this._isH2ActiveForUse()) {
      if (this._h2Probe.accessMode === 'readonly') {
        this._onFeedback('Clockie H2 bridge is in read-only mode — saving locally instead.', true);
        this._exportToLocalFile();
        return;
      }
      this._folderBrowser.open('export', {
        probe: this._h2Probe,
        lastLocation: this._lastLocation,
      });
    } else {
      this._exportToLocalFile();
    }
  }

  _handleImportClick() {
    if (this._isH2ActiveForUse()) {
      this._folderBrowser.open('import', {
        probe: this._h2Probe,
        lastLocation: this._lastLocation,
      });
    } else {
      this._triggerLocalImportPicker();
    }
  }

  _exportToLocalFile() {
    const config = this._getConfig();
    const payload = buildBackupPayload(config);
    const downloadName = buildTimestampedBackupFilename(this._lastLocation.fileName);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = downloadName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    const timerId = setTimeout(() => {
      URL.revokeObjectURL(url);
      this._activeRevokeTimers.delete(url);
    }, 1000);
    this._activeRevokeTimers.set(url, timerId);
    this._onFeedback(`Exported ${config.snippets.length} snippet(s) to ${downloadName}.`);
  }

  _triggerLocalImportPicker() {
    this._els.localImportFileInput.value = '';
    this._els.localImportFileInput.click();
  }

  _handleLocalFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseBackupPayload(String(reader.result || ''));
      if (!parsed.valid) {
        this._onFeedback(parsed.error, true);
        return;
      }
      this._importModal.open(parsed, file.name);
    };
    reader.onerror = () => {
      this._onFeedback('Unable to read the selected local file.', true);
    };
    reader.readAsText(file);
  }

  _saveLastLocation(provider, folderPath, fileName) {
    this._lastLocation = {
      provider,
      folderPath: folderPath || '',
      fileName: fileName || 'clockie-m2-config.json',
    };
    this._storage.setValue(STORAGE_KEY_H2_LAST_LOCATION, this._lastLocation).catch((err) => {
      console.warn('Clockie m2: failed to save last H2 location:', err);
    });
  }

  dispose() {
    this._abortController.abort();
    this._folderBrowser.dispose();
    this._importModal.dispose();
    for (const [url, timerId] of this._activeRevokeTimers.entries()) {
      clearTimeout(timerId);
      URL.revokeObjectURL(url);
    }
    this._activeRevokeTimers.clear();
  }
}
