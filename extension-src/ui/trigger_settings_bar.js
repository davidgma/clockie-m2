/**
 * Clockie m2 — Global Trigger Shortcut Header & Modal Controller (Snippet Manager UI)
 *
 * Purpose:
 * - Renders the active shortcut badge in the Snippet Manager header and manages the modal
 *   for editing modifiers, UK ISO physical key selection, and enable/disable toggle.
 */

import { DEFAULT_TRIGGER, SHORTCUT_KEY_GROUPS } from '../shared/constants.js';
import { formatTriggerCombo, normalizeTrigger } from '../shared/trigger.js';

export class TriggerSettingsController {
  constructor({ elements, getConfig, onSaveTrigger, onModalOpen, onModalClose }) {
    this._els = elements;
    this._getConfig = getConfig;
    this._onSaveTrigger = onSaveTrigger;
    this._onModalOpen = onModalOpen;
    this._onModalClose = onModalClose;
  }

  init() {
    this._populateKeySelect();
    this._els.editTriggerBtn.addEventListener('click', () => this.open());
    this._els.trigCancelBtn.addEventListener('click', () => this.close());
    this._els.trigSaveBtn.addEventListener('click', () => this._handleSave());

    for (const el of [
      this._els.triggerEnabledInput,
      this._els.trigCtrlInput,
      this._els.trigShiftInput,
      this._els.trigAltInput,
      this._els.trigMetaInput,
      this._els.trigKeySelect,
    ]) {
      el.addEventListener('change', () => this._updatePreview());
    }

    this._els.triggerModalBackdrop.addEventListener('click', (event) => {
      if (event.target === this._els.triggerModalBackdrop) {
        this.close();
      }
    });
  }

  isOpen() {
    return !this._els.triggerModalBackdrop.hidden;
  }

  renderBadge() {
    const trigger = this._getConfig().trigger;
    const combo = formatTriggerCombo(trigger);
    this._els.triggerBadge.classList.toggle('is-disabled', !trigger.enabled);
    this._els.triggerBadgeText.textContent = trigger.enabled ? combo : `${combo} (Off)`;
    this._els.triggerBadge.title = trigger.enabled
      ? `Snippet picker trigger enabled: ${combo}`
      : `Snippet picker trigger disabled (${combo})`;
  }

  open() {
    const trigger = this._getConfig().trigger;
    this._onModalOpen();
    this._els.triggerEnabledInput.checked = trigger.enabled;
    this._els.trigCtrlInput.checked = trigger.ctrl;
    this._els.trigShiftInput.checked = trigger.shift;
    this._els.trigAltInput.checked = trigger.alt;
    this._els.trigMetaInput.checked = trigger.meta;
    this._els.trigKeySelect.value = trigger.code;
    this._els.trigModalError.hidden = true;
    this._els.trigModalError.textContent = '';
    this._els.triggerModalBackdrop.hidden = false;
    this._updatePreview();
    this._els.trigKeySelect.focus();
  }

  close() {
    this._els.triggerModalBackdrop.hidden = true;
    this._onModalClose();
  }

  _populateKeySelect() {
    this._els.trigKeySelect.innerHTML = '';
    for (const group of SHORTCUT_KEY_GROUPS) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.label;
      for (const item of group.keys) {
        const opt = document.createElement('option');
        opt.value = item.code;
        opt.textContent = item.optionLabel;
        optgroup.appendChild(opt);
      }
      this._els.trigKeySelect.appendChild(optgroup);
    }
  }

  _readDraft() {
    return {
      enabled: this._els.triggerEnabledInput.checked,
      ctrl: this._els.trigCtrlInput.checked,
      shift: this._els.trigShiftInput.checked,
      alt: this._els.trigAltInput.checked,
      meta: this._els.trigMetaInput.checked,
      code: this._els.trigKeySelect.value || DEFAULT_TRIGGER.code,
    };
  }

  _updatePreview() {
    const draft = this._readDraft();
    const combo = formatTriggerCombo(draft);
    this._els.triggerEnabledLabel.textContent = draft.enabled ? 'Enabled' : 'Disabled';
    this._els.trigPreviewText.textContent = draft.enabled ? combo : `${combo} (Off)`;
    if (draft.ctrl || draft.shift || draft.alt || draft.meta) {
      this._els.trigModalError.hidden = true;
      this._els.trigModalError.textContent = '';
    }
  }

  async _handleSave() {
    const draft = this._readDraft();
    if (!(draft.ctrl || draft.shift || draft.alt || draft.meta)) {
      this._els.trigModalError.textContent =
        'Select at least one modifier key (Ctrl, Shift, Alt, or Meta).';
      this._els.trigModalError.hidden = false;
      return;
    }

    this._els.trigSaveBtn.disabled = true;
    try {
      await this._onSaveTrigger(normalizeTrigger(draft));
      this.close();
    } finally {
      this._els.trigSaveBtn.disabled = false;
    }
  }

  dispose() {}
}
