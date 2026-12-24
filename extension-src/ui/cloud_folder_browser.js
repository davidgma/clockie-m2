/**
 * Clockie m2 — Clockie H2 Cloud Folder Browser Modal Controller (Snippet Manager UI)
 *
 * Purpose:
 * - Drives the Clockie H2 Bridge v1.6 cloud drive & folder browser modal: race-guarded folder loading,
 *   breadcrumb navigation, folder creation, file reading, overwrite/conflict confirmation, and dispose().
 */

import {
  buildBackupPayload,
  buildTimestampedBackupFilename,
  parseBackupPayload,
} from '../shared/backup_codec.js';
import { extractH2Entries, formatBytes, formatModifiedTime } from '../shared/h2_formatters.js';

export class CloudFolderBrowser {
  constructor({
    elements,
    h2Client,
    getConfig,
    onSaveLastLocation,
    onCloudImportParsed,
    onFallbackLocal,
    onFeedback,
    onModalOpen,
    onModalClose,
  }) {
    this._els = elements;
    this._h2 = h2Client;
    this._getConfig = getConfig;
    this._onSaveLastLocation = onSaveLastLocation;
    this._onCloudImportParsed = onCloudImportParsed;
    this._onFallbackLocal = onFallbackLocal;
    this._onFeedback = onFeedback;
    this._onModalOpen = onModalOpen;
    this._onModalClose = onModalClose;

    this._probe = { activeCloudDrives: [], capabilities: {} };
    this._browserMode = 'export';
    this._currentProvider = '';
    this._currentPath = '';
    this._currentEntries = [];
    this._selectedFileEntry = null;
    this._pendingOverwrite = null;
    this._folderRequestSeq = 0;
    this._abortController = new AbortController();
  }

  init() {
    const { signal } = this._abortController;
    this._els.h2BrowserCloseBtn.addEventListener('click', () => this.close(true), { signal });
    this._els.h2BrowserCancelBtn.addEventListener('click', () => this.close(true), { signal });
    this._els.h2BrowserBackdrop.addEventListener(
      'click',
      (e) => {
        if (e.target === this._els.h2BrowserBackdrop) this.close(true);
      },
      { signal },
    );
    this._els.h2DriveSelect.addEventListener(
      'change',
      () => {
        this._currentProvider = this._els.h2DriveSelect.value;
        this._loadFolder('');
      },
      { signal },
    );
    this._els.h2UpFolderBtn.addEventListener(
      'click',
      () => {
        const parts = this._currentPath.split('/').filter(Boolean);
        parts.pop();
        this._loadFolder(parts.join('/'));
      },
      { signal },
    );
    this._els.h2RefreshFolderBtn.addEventListener('click', () => this._loadFolder(this._currentPath), {
      signal,
    });
    this._els.h2JsonOnlyInput.addEventListener('change', () => this._renderFileList(), { signal });
    this._els.h2ExportFileNameInput.addEventListener('input', () => this._updateActionButtonState(), {
      signal,
    });
    this._els.h2ExportFileNameInput.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter' && !this._els.h2BrowserActionBtn.disabled) {
          e.preventDefault();
          this._handlePrimaryAction();
        }
      },
      { signal },
    );
    this._els.h2BrowserActionBtn.addEventListener('click', () => this._handlePrimaryAction(), {
      signal,
    });
    this._els.h2BrowserFallbackLocalBtn.addEventListener(
      'click',
      () => {
        const mode = this._browserMode;
        this.close(false);
        this._onFallbackLocal(mode);
      },
      { signal },
    );

    this._els.h2NewFolderToggleBtn.addEventListener(
      'click',
      () => {
        this._els.h2NewFolderBar.hidden = !this._els.h2NewFolderBar.hidden;
        if (!this._els.h2NewFolderBar.hidden) this._els.h2NewFolderNameInput.focus();
      },
      { signal },
    );
    this._els.h2CreateFolderCancelBtn.addEventListener(
      'click',
      () => {
        this._els.h2NewFolderBar.hidden = true;
        this._els.h2NewFolderNameInput.value = '';
      },
      { signal },
    );
    this._els.h2CreateFolderConfirmBtn.addEventListener('click', () => this._handleCreateFolder(), {
      signal,
    });
    this._els.h2NewFolderNameInput.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this._handleCreateFolder();
        }
      },
      { signal },
    );

    this._els.h2OverwriteCancelBtn.addEventListener(
      'click',
      () => {
        this._els.h2OverwriteConfirmBox.hidden = true;
        this._pendingOverwrite = null;
      },
      { signal },
    );
    this._els.h2OverwriteConfirmBtn.addEventListener(
      'click',
      () => {
        if (!this._pendingOverwrite) return;
        const job = this._pendingOverwrite;
        this._els.h2OverwriteConfirmBox.hidden = true;
        this._pendingOverwrite = null;
        this._performSave(job);
      },
      { signal },
    );
  }

  isOpen() {
    return !this._els.h2BrowserBackdrop.hidden;
  }

  async open(mode, { probe, lastLocation }) {
    this._probe = probe;
    if (!Array.isArray(probe.activeCloudDrives) || probe.activeCloudDrives.length === 0) {
      this._onFeedback('No active Clockie H2 cloud drives available — using local file instead.', true);
      this._onFallbackLocal(mode);
      return;
    }

    this._onModalOpen();
    this._browserMode = mode;
    this._els.h2BrowserError.hidden = true;
    this._els.h2OverwriteConfirmBox.hidden = true;
    this._els.h2NewFolderBar.hidden = true;
    this._pendingOverwrite = null;
    this._selectedFileEntry = null;

    const isExport = mode === 'export';
    const canCreateFolders = !probe.capabilities || probe.capabilities.createFolders !== false;
    this._els.h2BrowserTitle.textContent = isExport
      ? 'Export snippets via Clockie H2 Bridge'
      : 'Import snippets via Clockie H2 Bridge';
    this._els.h2BrowserActionBtn.textContent = isExport ? 'Export to cloud' : 'Import selected file';
    this._els.h2ExportFilenameRow.hidden = !isExport;
    this._els.h2NewFolderToggleBtn.hidden = !(isExport && canCreateFolders);
    this._els.h2JsonOnlyWrap.hidden = isExport;
    this._els.h2ExportFileNameInput.value = buildTimestampedBackupFilename(lastLocation.fileName);

    this._els.h2DriveSelect.innerHTML = '';
    for (const drive of probe.activeCloudDrives) {
      const opt = document.createElement('option');
      opt.value = drive.id;
      opt.textContent = drive.label;
      this._els.h2DriveSelect.appendChild(opt);
    }

    const rememberedAvailable = probe.activeCloudDrives.some((d) => d.id === lastLocation.provider);
    this._currentProvider = rememberedAvailable ? lastLocation.provider : probe.activeCloudDrives[0].id;
    this._els.h2DriveSelect.value = this._currentProvider;

    const initialFolder = rememberedAvailable ? lastLocation.folderPath || '' : '';
    this._els.h2BrowserBackdrop.hidden = false;
    this._updateActionButtonState();
    this._els.h2DriveSelect.focus();
    await this._loadFolder(initialFolder);
  }

  close(restoreFocus = true) {
    this._folderRequestSeq++;
    this._els.h2BrowserBackdrop.hidden = true;
    this._pendingOverwrite = null;
    if (restoreFocus) {
      this._onModalClose();
    }
  }

  _renderBreadcrumbs() {
    this._els.h2Breadcrumbs.innerHTML = '';
    const rootBtn = document.createElement('button');
    rootBtn.type = 'button';
    rootBtn.className = 'h2-crumb-btn';
    const driveObj = this._probe.activeCloudDrives.find((d) => d.id === this._currentProvider);
    rootBtn.textContent = driveObj ? driveObj.label : this._currentProvider;
    rootBtn.addEventListener('click', () => this._loadFolder(''));
    this._els.h2Breadcrumbs.appendChild(rootBtn);

    const segments = this._currentPath ? this._currentPath.split('/').filter(Boolean) : [];
    let running = '';
    for (const seg of segments) {
      running = running ? `${running}/${seg}` : seg;
      const sep = document.createElement('span');
      sep.className = 'h2-crumb-sep';
      sep.textContent = '/';
      this._els.h2Breadcrumbs.appendChild(sep);

      const targetPath = running;
      const crumb = document.createElement('button');
      crumb.type = 'button';
      crumb.className = 'h2-crumb-btn';
      crumb.textContent = seg;
      crumb.addEventListener('click', () => this._loadFolder(targetPath));
      this._els.h2Breadcrumbs.appendChild(crumb);
    }
    this._els.h2UpFolderBtn.disabled = segments.length === 0;
  }

  _renderFileList() {
    this._els.h2FileList.innerHTML = '';
    const jsonOnly = this._browserMode === 'import' && this._els.h2JsonOnlyInput.checked;
    const visibleEntries = this._currentEntries.filter(
      (entry) => entry.isFolder || !jsonOnly || entry.name.toLowerCase().endsWith('.json'),
    );

    if (visibleEntries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-list-msg';
      empty.textContent =
        this._browserMode === 'import' && jsonOnly
          ? 'No folders or .json files in this location.'
          : 'This folder is empty.';
      this._els.h2FileList.appendChild(empty);
      return;
    }

    for (const entry of visibleEntries) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'h2-file-row';
      row.setAttribute('role', 'option');
      const isSelected =
        !entry.isFolder &&
        this._selectedFileEntry &&
        this._selectedFileEntry.relativePath === entry.relativePath;
      row.setAttribute('aria-selected', String(Boolean(isSelected)));
      if (isSelected) row.classList.add('is-selected');

      const left = document.createElement('span');
      left.className = 'h2-file-left';
      const glyph = document.createElement('span');
      glyph.textContent = entry.isFolder ? '📁' : '📄';
      left.appendChild(glyph);
      const nameSpan = document.createElement('span');
      nameSpan.className = 'h2-file-name';
      nameSpan.textContent = entry.name;
      left.appendChild(nameSpan);
      row.appendChild(left);

      if (!entry.isFolder && entry.sizeBytes !== null) {
        const meta = document.createElement('span');
        meta.className = 'h2-file-meta';
        meta.textContent = formatBytes(entry.sizeBytes);
        row.appendChild(meta);
      }

      row.addEventListener('click', () => {
        this._els.h2BrowserError.hidden = true;
        this._els.h2OverwriteConfirmBox.hidden = true;
        if (entry.isFolder) {
          this._loadFolder(entry.relativePath);
        } else {
          this._selectedFileEntry = entry;
          if (this._browserMode === 'export') {
            this._els.h2ExportFileNameInput.value = entry.name;
          }
          this._renderFileList();
          this._updateActionButtonState();
        }
      });

      if (!entry.isFolder && this._browserMode === 'import') {
        row.addEventListener('dblclick', () => {
          this._selectedFileEntry = entry;
          this._handlePrimaryAction();
        });
      }

      this._els.h2FileList.appendChild(row);
    }
  }

  _updateActionButtonState() {
    if (this._browserMode === 'import') {
      this._els.h2BrowserActionBtn.disabled = !this._selectedFileEntry;
    } else {
      this._els.h2BrowserActionBtn.disabled = !this._els.h2ExportFileNameInput.value.trim();
    }
  }

  async _loadFolder(folderPath) {
    const requestSeq = ++this._folderRequestSeq;
    const requestedProvider = this._currentProvider;
    const requestedPath = (folderPath || '').replace(/^\/+|\/+$/g, '');

    this._currentPath = requestedPath;
    this._selectedFileEntry = null;
    this._pendingOverwrite = null;
    this._els.h2OverwriteConfirmBox.hidden = true;
    this._els.h2BrowserError.hidden = true;
    this._renderBreadcrumbs();
    this._updateActionButtonState();

    this._els.h2FileList.innerHTML = '<div class="empty-list-msg">Loading folder...</div>';
    try {
      const res = await this._h2.listFolder({
        provider: requestedProvider,
        basePath: requestedPath,
        maxDepth: 1,
      });
      if (requestSeq !== this._folderRequestSeq) return;
      this._currentEntries = extractH2Entries(res, requestedPath);
      this._renderFileList();
    } catch (err) {
      if (requestSeq !== this._folderRequestSeq) return;
      if (requestedPath !== '') {
        this._currentPath = '';
        this._renderBreadcrumbs();
        try {
          const rootRes = await this._h2.listFolder({
            provider: requestedProvider,
            basePath: '',
            maxDepth: 1,
          });
          if (requestSeq !== this._folderRequestSeq) return;
          this._currentEntries = extractH2Entries(rootRes, '');
          this._renderFileList();
          return;
        } catch (rootErr) {
          console.warn('Clockie m2: root fallback listing failed:', rootErr);
          if (requestSeq !== this._folderRequestSeq) return;
        }
      }
      this._currentEntries = [];
      this._els.h2FileList.innerHTML = '';
      this._els.h2BrowserError.textContent =
        err && err.message ? err.message : 'Unable to list folder contents.';
      this._els.h2BrowserError.hidden = false;
    }
  }

  async _performSave({ provider, relativePath, fileId, expectedRevision, jsonContent }) {
    this._els.h2BrowserError.hidden = true;
    this._els.h2BrowserActionBtn.disabled = true;
    this._els.h2OverwriteConfirmBtn.disabled = true;
    try {
      await this._h2.saveFile({
        provider,
        relativePath,
        fileId,
        content: jsonContent,
        mimeType: 'application/json',
        expectedRevision,
      });

      const fileName = relativePath.split('/').pop() || 'clockie-m2-config.json';
      this._onSaveLastLocation(provider, this._currentPath, fileName);
      this.close(true);
      const driveObj = this._probe.activeCloudDrives.find((d) => d.id === provider);
      this._onFeedback(
        `Exported ${this._getConfig().snippets.length} snippet(s) to ${driveObj ? driveObj.label : provider}: /${relativePath}`,
      );
    } catch (err) {
      if (err && err.reasonCode === 'CONFLICT') {
        this._pendingOverwrite = {
          provider,
          relativePath,
          fileId: err.fileId || fileId,
          expectedRevision: err.currentRevision,
          jsonContent,
        };
        const modText = err.modifiedMs ? ` (modified ${formatModifiedTime(err.modifiedMs)})` : '';
        this._els.h2OverwriteMessage.textContent = `"${relativePath}" was updated elsewhere${modText}. Overwrite with your latest snippets anyway?`;
        this._els.h2OverwriteConfirmBox.hidden = false;
      } else {
        this._els.h2BrowserError.textContent =
          err && err.message ? err.message : 'Failed to save file via Clockie H2 Bridge.';
        this._els.h2BrowserError.hidden = false;
      }
    } finally {
      this._els.h2OverwriteConfirmBtn.disabled = false;
      this._updateActionButtonState();
    }
  }

  async _handlePrimaryAction() {
    this._els.h2BrowserError.hidden = true;
    this._els.h2OverwriteConfirmBox.hidden = true;

    if (this._browserMode === 'import') {
      if (!this._selectedFileEntry) return;
      this._els.h2BrowserActionBtn.disabled = true;
      try {
        const res = await this._h2.readFile({
          provider: this._currentProvider,
          relativePath: this._selectedFileEntry.relativePath,
          fileId: this._selectedFileEntry.fileId,
        });
        const parsed = parseBackupPayload(res.content || '');
        if (!parsed.valid) {
          this._els.h2BrowserError.textContent = parsed.error;
          this._els.h2BrowserError.hidden = false;
          return;
        }
        const driveObj = this._probe.activeCloudDrives.find((d) => d.id === this._currentProvider);
        const driveLabel = driveObj ? driveObj.label : this._currentProvider;
        this._onSaveLastLocation(this._currentProvider, this._currentPath, this._selectedFileEntry.name);
        this.close(false);
        this._onCloudImportParsed(parsed, `${driveLabel}: /${this._selectedFileEntry.relativePath}`);
      } catch (err) {
        this._els.h2BrowserError.textContent =
          err && err.message ? err.message : 'Unable to read file from Clockie H2.';
        this._els.h2BrowserError.hidden = false;
      } finally {
        this._updateActionButtonState();
      }
      return;
    }

    let fileName = this._els.h2ExportFileNameInput.value.trim();
    if (!fileName) {
      this._els.h2BrowserError.textContent = 'Enter a file name before exporting.';
      this._els.h2BrowserError.hidden = false;
      return;
    }
    if (fileName.includes('/') || fileName.includes('\\')) {
      this._els.h2BrowserError.textContent =
        'File name cannot contain slashes. Navigate into a folder instead.';
      this._els.h2BrowserError.hidden = false;
      return;
    }
    if (!fileName.toLowerCase().endsWith('.json')) {
      fileName += '.json';
      this._els.h2ExportFileNameInput.value = fileName;
    }

    const relativePath = this._currentPath ? `${this._currentPath}/${fileName}` : fileName;
    const jsonContent = JSON.stringify(buildBackupPayload(this._getConfig()), null, 2);

    this._els.h2BrowserActionBtn.disabled = true;
    try {
      let statRes = null;
      try {
        statRes = await this._h2.statFile({ provider: this._currentProvider, relativePath });
      } catch (statErr) {
        if (statErr && statErr.reasonCode === 'NOT_FOUND') {
          statRes = { exists: false };
        } else {
          throw statErr;
        }
      }

      if (statRes && statRes.exists) {
        this._pendingOverwrite = {
          provider: this._currentProvider,
          relativePath,
          fileId: statRes.fileId || undefined,
          expectedRevision: statRes.revision,
          jsonContent,
        };
        const details = [];
        if (statRes.sizeBytes !== undefined && statRes.sizeBytes !== null) {
          details.push(formatBytes(statRes.sizeBytes));
        }
        if (statRes.modifiedMs) {
          details.push(`modified ${formatModifiedTime(statRes.modifiedMs)}`);
        }
        const detailStr = details.length > 0 ? ` (${details.join(', ')})` : '';
        this._els.h2OverwriteMessage.textContent = `"${fileName}" already exists in this folder${detailStr}. Do you want to overwrite it?`;
        this._els.h2OverwriteConfirmBox.hidden = false;
        this._updateActionButtonState();
        return;
      }

      await this._performSave({
        provider: this._currentProvider,
        relativePath,
        expectedRevision: 'NONE',
        jsonContent,
      });
    } catch (err) {
      this._els.h2BrowserError.textContent =
        err && err.message ? err.message : 'Unable to verify file path.';
      this._els.h2BrowserError.hidden = false;
      this._updateActionButtonState();
    }
  }

  async _handleCreateFolder() {
    const folderName = this._els.h2NewFolderNameInput.value.trim();
    if (!folderName || folderName.includes('/') || folderName.includes('\\')) {
      this._els.h2BrowserError.textContent = 'Enter a valid folder name without slashes.';
      this._els.h2BrowserError.hidden = false;
      return;
    }

    const relativePath = this._currentPath ? `${this._currentPath}/${folderName}` : folderName;
    this._els.h2CreateFolderConfirmBtn.disabled = true;
    this._els.h2BrowserError.hidden = true;
    try {
      await this._h2.createFolder({ provider: this._currentProvider, relativePath });
      this._els.h2NewFolderNameInput.value = '';
      this._els.h2NewFolderBar.hidden = true;
      await this._loadFolder(relativePath);
    } catch (err) {
      this._els.h2BrowserError.textContent =
        err && err.message ? err.message : 'Unable to create folder.';
      this._els.h2BrowserError.hidden = false;
    } finally {
      this._els.h2CreateFolderConfirmBtn.disabled = false;
    }
  }

  dispose() {
    this._folderRequestSeq++;
    this._abortController.abort();
    this._pendingOverwrite = null;
  }
}
