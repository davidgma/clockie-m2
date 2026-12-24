/**
 * Clockie m2 — Content Script Composition Root
 *
 * Purpose:
 * - Wires SnippetConfigStore, SnippetTextInserter, SnippetPickerOverlay, and ShortcutTriggerController
 *   into a single self-contained classic IIFE bundle emitted to public/extension/timestamp_shortcut.js.
 */

import { SnippetConfigStore } from './snippet_config_store.js';
import { SnippetTextInserter } from './snippet_text_inserter.js';
import { SnippetPickerOverlay } from './snippet_picker_overlay.js';
import { ShortcutTriggerController } from './shortcut_trigger_controller.js';

function createContentScriptServices() {
  const configStore = new SnippetConfigStore();
  const textInserter = new SnippetTextInserter();
  const pickerOverlay = new SnippetPickerOverlay({ configStore, textInserter });
  const triggerController = new ShortcutTriggerController({
    configStore,
    textInserter,
    pickerOverlay,
  });

  return { configStore, textInserter, pickerOverlay, triggerController };
}

const { configStore, textInserter, pickerOverlay, triggerController } =
  createContentScriptServices();

// Register capture-phase keydown synchronously at document_start to preempt web apps (including Google Docs).
triggerController.start();
configStore.start();

window.addEventListener('pagehide', () => {
  triggerController.dispose();
  pickerOverlay.dispose();
  textInserter.dispose();
  configStore.dispose();
});
