/**
 * Clockie m2 — Global Capture-Phase Trigger Controller (OOP Class)
 *
 * Purpose:
 * - Registers a capture-phase keydown listener at document_start to preempt web app shortcuts (including Google Docs),
 *   enforces the cross-frame single-modal guard, and coordinates focus capture with the SnippetPickerOverlay.
 */

import { matchesTriggerEvent } from '../shared/trigger.js';
import { MODAL_HOST_ID } from './snippet_picker_overlay.js';

export class ShortcutTriggerController {
  constructor({ configStore, textInserter, pickerOverlay }) {
    this._configStore = configStore;
    this._textInserter = textInserter;
    this._pickerOverlay = pickerOverlay;
    this._attached = false;

    this._boundKeyDown = (event) => {
      if (this._pickerOverlay.isOpen()) return;

      const config = this._configStore.getConfig();
      if (!matchesTriggerEvent(event, config.trigger)) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      // Cross-frame guard: if another frame already opened the modal on the top document, do not replace it.
      const visibleDoc = this._textInserter.getVisibleOverlayDocument();
      if (visibleDoc && visibleDoc.getElementById(MODAL_HOST_ID)) {
        return;
      }

      const savedCtx = this._textInserter.captureInsertionContext();
      this._pickerOverlay.open(savedCtx);
    };
  }

  start() {
    if (this._attached) return;
    window.addEventListener('keydown', this._boundKeyDown, true);
    this._attached = true;
  }

  dispose() {
    if (this._attached) {
      window.removeEventListener('keydown', this._boundKeyDown, true);
      this._attached = false;
    }
  }
}
