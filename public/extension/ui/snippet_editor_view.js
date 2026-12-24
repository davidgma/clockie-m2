/**
 * Clockie m2 — Snippet Editor Form & Unsaved-Changes Guard Controller (Snippet Manager UI)
 *
 * Purpose:
 * - Manages the right-panel snippet form (name, follow-on keys, default checkbox, text body, live preview,
 *   placeholder insertion, conflict & UK dead-key warnings, unsaved-changes guard bar, and two-step delete).
 */

import { DEFAULT_CLOCK_SVG_INNER } from '../shared/constants.js';
import { previewSnippetTextSync } from '../shared/placeholders.js';
import {
  analyzeDraftConflicts,
  formatConflictSummary,
  generateSnippetId,
  normalizeIcon,
} from '../shared/snippet_model.js';
import { detectDeadKeyChars } from '../shared/trigger.js';

export class SnippetEditorController {
  constructor({ elements, iconPicker, getState, onSaveSnippet, onDeleteSnippet, onCancelEdit, onFeedback }) {
    this._els = elements;
    this._iconPicker = iconPicker;
    this._getState = getState;
    this._onSaveSnippet = onSaveSnippet;
    this._onDeleteSnippet = onDeleteSnippet;
    this._onCancelEdit = onCancelEdit;
    this._onFeedback = onFeedback;

    this._baselineSnapshot = '';
    this._pendingNavigationAction = null;
    this._isPersisting = false;
  }

  init() {
    this._els.addSnippetBtn.addEventListener('click', () => {
      this.requestNavigation(() => this.startCreatingNew());
    });

    this._els.unsavedSaveContinueBtn.addEventListener('click', async () => {
      const nextAction = this._pendingNavigationAction;
      const saved = await this.saveCurrent();
      if (saved && typeof nextAction === 'function') {
        this.hideUnsavedGuard();
        nextAction();
      }
    });

    this._els.unsavedDiscardBtn.addEventListener('click', () => {
      const nextAction = this._pendingNavigationAction;
      this.hideUnsavedGuard();
      if (typeof nextAction === 'function') {
        nextAction();
      }
    });

    this._els.unsavedStayBtn.addEventListener('click', () => this.hideUnsavedGuard());

    this._els.snippetNameInput.addEventListener('input', () => this.updateDirtyIndicator());
    this._els.snippetDefaultInput.addEventListener('change', () => this.updateDirtyIndicator());
    this._els.snippetKeysInput.addEventListener('input', () => {
      this._updateDraftWarnings();
      this.updateDirtyIndicator();
    });
    this._els.snippetTextInput.addEventListener('input', () => {
      this._updateTextPreview();
      this.updateDirtyIndicator();
    });

    this._els.placeholderButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const token = btn.getAttribute('data-token') || '';
        const input = this._els.snippetTextInput;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.setRangeText(token, start, end, 'end');
        input.focus();
        this._updateTextPreview();
        this.updateDirtyIndicator();
      });
    });

    this._els.editorCard.addEventListener('submit', async (event) => {
      event.preventDefault();
      await this.saveCurrent();
    });

    this._els.cancelEditBtn.addEventListener('click', () => {
      this.hideUnsavedGuard();
      this._onCancelEdit();
    });

    this._els.deleteSnippetBtn.addEventListener('click', () => {
      this._els.deleteSnippetBtn.hidden = true;
      this._els.deleteConfirmGroup.hidden = false;
    });

    this._els.cancelDeleteBtn.addEventListener('click', () => this.hideDeleteConfirm());
    this._els.confirmDeleteBtn.addEventListener('click', () => this._handleConfirmDelete());
  }

  hideDeleteConfirm() {
    const { isCreatingNew } = this._getState();
    this._els.deleteConfirmGroup.hidden = true;
    this._els.deleteSnippetBtn.hidden = isCreatingNew;
  }

  hideUnsavedGuard() {
    this._els.unsavedGuardBar.hidden = true;
    this._pendingNavigationAction = null;
  }

  _getCurrentSnapshot() {
    return JSON.stringify({
      name: this._els.snippetNameInput.value,
      keys: this._els.snippetKeysInput.value,
      text: this._els.snippetTextInput.value,
      isDefault: Boolean(this._els.snippetDefaultInput.checked),
      icon: this._iconPicker.getSnapshotPart(),
    });
  }

  isDirty() {
    if (this._els.editorCard.hidden) return false;
    return this._getCurrentSnapshot() !== this._baselineSnapshot;
  }

  updateDirtyIndicator() {
    const dirty = this.isDirty();
    this._els.unsavedBadge.hidden = !dirty;
    if (!dirty) {
      this.hideUnsavedGuard();
    }
  }

  requestNavigation(actionFn) {
    if (!this.isDirty()) {
      this.hideUnsavedGuard();
      actionFn();
      return;
    }
    this._pendingNavigationAction = actionFn;
    this._els.unsavedGuardBar.hidden = false;
    this._els.unsavedSaveContinueBtn.focus();
  }

  showEmptyState() {
    this._els.editorCard.hidden = true;
    this._els.editorEmptyState.hidden = false;
    this.hideUnsavedGuard();
  }

  markExternallyDeleted() {
    this._els.editorHeading.textContent = 'New snippet (deleted in another tab)';
    this.hideDeleteConfirm();
  }

  populate(snippet, creating) {
    this.hideUnsavedGuard();
    this._els.editorEmptyState.hidden = true;
    this._els.editorCard.hidden = false;
    this._els.formErrorAlert.hidden = true;
    this._els.formErrorAlert.textContent = '';

    this._els.editorHeading.textContent = creating ? 'New snippet' : `Edit snippet: ${snippet.name}`;
    this._els.snippetNameInput.value = snippet.name || '';
    this._els.snippetKeysInput.value = snippet.keys || '';
    this._els.snippetDefaultInput.checked = Boolean(snippet.isDefault);
    this._els.snippetTextInput.value = snippet.text || '';

    this._iconPicker.loadFromSnippetIcon(snippet.icon);
    this._updateDraftWarnings();
    this._updateTextPreview();
    this.hideDeleteConfirm();

    this._baselineSnapshot = this._getCurrentSnapshot();
    this.updateDirtyIndicator();
  }

  startCreatingNew() {
    const { config } = this._getState();
    const fresh = {
      id: generateSnippetId(),
      name: '',
      keys: '',
      text: '',
      isDefault: config.snippets.length === 0,
      icon: {
        type: 'lucide',
        value: 'sparkles',
        color: '#2563EB',
        svgInner: this._iconPicker.getLucideSvgInner('sparkles') || DEFAULT_CLOCK_SVG_INNER,
        cachedDataUrl: '',
      },
    };
    this._onCancelEdit({ startNewSnippet: fresh });
    this._els.snippetNameInput.focus();
  }

  _updateDraftWarnings() {
    const { config, selectedSnippetId, isCreatingNew } = this._getState();
    const keys = this._els.snippetKeysInput.value;
    const draftId = isCreatingNew ? '__new_draft__' : selectedSnippetId;
    const conflict = analyzeDraftConflicts(draftId, keys, config.snippets);

    if (conflict.hasConflict) {
      this._els.draftConflictAlert.textContent = `Key conflict warning: ${formatConflictSummary(conflict)} You can still save, but unreachable snippets will be highlighted in red.`;
      this._els.draftConflictAlert.hidden = false;
    } else {
      this._els.draftConflictAlert.hidden = true;
      this._els.draftConflictAlert.textContent = '';
    }

    const deadKeys = detectDeadKeyChars(keys);
    if (deadKeys.length > 0) {
      const formatted = deadKeys.map((ch) => `"${ch}"`).join(', ');
      this._els.deadKeyAlert.textContent = `UK International keyboard note: ${formatted} acts as a dead key (it requires pressing Space afterwards to emit the character). Consider using letters, numbers, or non-dead symbols if you want instant single-keystroke entry.`;
      this._els.deadKeyAlert.hidden = false;
    } else {
      this._els.deadKeyAlert.hidden = true;
      this._els.deadKeyAlert.textContent = '';
    }
  }

  _updateTextPreview() {
    const preview = previewSnippetTextSync(this._els.snippetTextInput.value);
    this._els.snippetTextPreview.textContent = preview || '(empty)';
  }

  _showFormError(msg, focusEl) {
    this._els.formErrorAlert.textContent = msg;
    this._els.formErrorAlert.hidden = false;
    if (focusEl && typeof focusEl.focus === 'function') {
      focusEl.focus();
    }
  }

  async saveCurrent() {
    if (this._isPersisting) return false;
    this._els.formErrorAlert.hidden = true;
    this._els.formErrorAlert.textContent = '';

    const name = this._els.snippetNameInput.value.trim();
    const keys = this._els.snippetKeysInput.value;
    const text = this._els.snippetTextInput.value;

    if (!name) {
      this._showFormError('Please enter a snippet name.', this._els.snippetNameInput);
      return false;
    }
    if (!keys) {
      this._showFormError('Please enter at least one follow-on key character.', this._els.snippetKeysInput);
      return false;
    }
    if (/[\r\n\t]/.test(keys)) {
      this._showFormError('Follow-on keys cannot include Tab or line breaks.', this._els.snippetKeysInput);
      return false;
    }
    if (!text) {
      this._showFormError('Please enter the snippet text to type out.', this._els.snippetTextInput);
      return false;
    }

    const resolvedIcon = this._iconPicker.resolveForSave();
    if (!resolvedIcon.valid) {
      this._showFormError(resolvedIcon.error);
      return false;
    }

    this._isPersisting = true;
    this._els.saveSnippetBtn.disabled = true;
    try {
      await this._onSaveSnippet({
        name,
        keys,
        text,
        isDefault: Boolean(this._els.snippetDefaultInput.checked),
        icon: normalizeIcon(resolvedIcon.icon),
      });
      return true;
    } catch (err) {
      this._onFeedback(err && err.message ? err.message : 'Unable to save snippet.', true);
      return false;
    } finally {
      this._isPersisting = false;
      this._els.saveSnippetBtn.disabled = false;
    }
  }

  async _handleConfirmDelete() {
    const { isCreatingNew, selectedSnippetId } = this._getState();
    if (this._isPersisting || isCreatingNew || !selectedSnippetId) return;

    this._isPersisting = true;
    this._els.confirmDeleteBtn.disabled = true;
    try {
      await this._onDeleteSnippet(selectedSnippetId);
    } catch (err) {
      this._onFeedback(err && err.message ? err.message : 'Unable to delete snippet.', true);
    } finally {
      this._isPersisting = false;
      this._els.confirmDeleteBtn.disabled = false;
    }
  }

  dispose() {}
}
