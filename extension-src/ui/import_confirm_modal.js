/**
 * Clockie m2 — Snippet Import Confirmation Modal Controller (Snippet Manager UI)
 *
 * Purpose:
 * - Presents the Merge-vs-Replace confirmation modal for both local JSON and Clockie H2 backups,
 *   computes merged or replaced snippet collections safely, and tears down listeners via dispose().
 */

import { generateSnippetId } from '../shared/snippet_model.js';
import { formatTriggerCombo } from '../shared/trigger.js';

export class ImportConfirmModal {
  constructor({ elements, getConfig, onApplyImportedConfig, onFeedback, onModalOpen, onModalClose }) {
    this._els = elements;
    this._getConfig = getConfig;
    this._onApplyImportedConfig = onApplyImportedConfig;
    this._onFeedback = onFeedback;
    this._onModalOpen = onModalOpen;
    this._onModalClose = onModalClose;

    this._pendingImportBackup = null;
    this._isImporting = false;
    this._abortController = new AbortController();
  }

  init() {
    const { signal } = this._abortController;
    this._els.importModeMerge.addEventListener(
      'change',
      () => {
        this._els.mergeStrategyRow.hidden = !this._els.importModeMerge.checked;
      },
      { signal },
    );
    this._els.importModeReplace.addEventListener(
      'change',
      () => {
        this._els.mergeStrategyRow.hidden = !this._els.importModeMerge.checked;
      },
      { signal },
    );
    this._els.importConfirmCancelBtn.addEventListener('click', () => this.close(), { signal });
    this._els.importConfirmApplyBtn.addEventListener('click', () => this._applyConfirmedImport(), {
      signal,
    });
    this._els.importConfirmBackdrop.addEventListener(
      'click',
      (e) => {
        if (e.target === this._els.importConfirmBackdrop) this.close();
      },
      { signal },
    );
  }

  isOpen() {
    return !this._els.importConfirmBackdrop.hidden;
  }

  open(parsedBackup, sourceLabel) {
    this._onModalOpen();
    this._pendingImportBackup = parsedBackup;
    const count = parsedBackup.snippets.length;
    const skipped = parsedBackup.skippedCount || 0;

    let summary = `Loaded ${count} snippet${count === 1 ? '' : 's'} from ${sourceLabel}.`;
    if (skipped > 0) {
      summary += ` (${skipped} invalid ${skipped === 1 ? 'entry was' : 'entries were'} skipped.)`;
    }
    if (count === 0) {
      summary += ' Replace mode is disabled because this backup contains no valid snippets.';
    }
    this._els.importSummaryBox.textContent = summary;
    this._els.importSummaryBox.classList.toggle('alert-red', count === 0);
    this._els.importSummaryBox.classList.toggle('alert-blue', count > 0);

    this._els.importModeMerge.checked = true;
    this._els.importModeReplace.disabled = count === 0;
    this._els.importModeReplaceCard.classList.toggle('is-disabled', count === 0);
    this._els.mergeStrategyRow.hidden = false;
    this._els.mergeOverwriteMatchingInput.checked = true;

    if (parsedBackup.hasTrigger && parsedBackup.trigger) {
      this._els.importTriggerOptionRow.hidden = false;
      this._els.importTriggerCheckInput.checked = true;
      this._els.importTriggerCheckLabel.textContent = `Also import trigger shortcut (${formatTriggerCombo(parsedBackup.trigger)})`;
    } else {
      this._els.importTriggerOptionRow.hidden = true;
      this._els.importTriggerCheckInput.checked = false;
    }

    this._els.importConfirmBackdrop.hidden = false;
    this._els.importConfirmApplyBtn.focus();
  }

  close() {
    this._els.importConfirmBackdrop.hidden = true;
    this._pendingImportBackup = null;
    this._onModalClose();
  }

  async _applyConfirmedImport() {
    if (!this._pendingImportBackup || this._isImporting) return;

    const currentConfig = this._getConfig();
    const backup = this._pendingImportBackup;
    const mode =
      this._els.importModeReplace.checked && backup.snippets.length > 0 ? 'replace' : 'merge';
    const updateMatching = this._els.mergeOverwriteMatchingInput.checked;
    const importTrigger = this._els.importTriggerCheckInput.checked && backup.hasTrigger;

    let nextSnippets;
    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    if (mode === 'replace') {
      nextSnippets = backup.snippets.map((s) => ({ ...s, id: generateSnippetId() }));
    } else {
      nextSnippets = currentConfig.snippets.map((s) => ({ ...s }));
      for (const incoming of backup.snippets) {
        let matchIdx = incoming.keys
          ? nextSnippets.findIndex((existing) => existing.keys === incoming.keys)
          : -1;
        if (matchIdx < 0) {
          matchIdx = nextSnippets.findIndex(
            (existing) => existing.name.toLowerCase() === incoming.name.toLowerCase(),
          );
        }

        if (matchIdx >= 0) {
          if (updateMatching) {
            const preservedId = nextSnippets[matchIdx].id;
            if (incoming.isDefault) {
              nextSnippets.forEach((item) => {
                item.isDefault = false;
              });
            }
            nextSnippets[matchIdx] = { ...incoming, id: preservedId };
            updatedCount++;
          } else {
            skippedCount++;
          }
        } else {
          if (incoming.isDefault) {
            nextSnippets.forEach((item) => {
              item.isDefault = false;
            });
          }
          nextSnippets.push({ ...incoming, id: generateSnippetId() });
          addedCount++;
        }
      }
    }

    const nextConfig = {
      ...currentConfig,
      trigger: importTrigger ? backup.trigger : currentConfig.trigger,
      snippets: nextSnippets,
    };

    const replacedCount = backup.snippets.length;
    this._isImporting = true;
    this._els.importConfirmApplyBtn.disabled = true;
    try {
      await this._onApplyImportedConfig(nextConfig);
      this.close();
      if (mode === 'replace') {
        this._onFeedback(`Replaced snippets with ${replacedCount} imported snippet(s).`);
      } else {
        const parts = [`${addedCount} added`, `${updatedCount} updated`];
        if (skippedCount > 0) parts.push(`${skippedCount} skipped`);
        this._onFeedback(`Merged snippets: ${parts.join(', ')}.`);
      }
    } catch (err) {
      this._onFeedback(err && err.message ? err.message : 'Unable to import snippets.', true);
    } finally {
      this._isImporting = false;
      this._els.importConfirmApplyBtn.disabled = false;
    }
  }

  dispose() {
    this._abortController.abort();
    this._pendingImportBackup = null;
  }
}
