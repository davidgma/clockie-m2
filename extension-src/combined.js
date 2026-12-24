/**
 * Clockie m2 — Chrome Extension Main Entry Point (MV3 Background Service Worker)
 * Copyright (C) 2026 David Ma
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Main Extension Use Cases:
 * - Renders the second digit (0–9) of the current minute on the Chrome toolbar icon in a user-chosen colour.
 * - Provides a left-click popup with a 3-month Monday-first calendar, date-range difference calculator, live clock, and SVG colour picker.
 * - Captures a configurable global keyboard trigger (default Ctrl+Shift+,) across all frames (including Google Docs)
 *   to open a Shadow DOM multi-snippet picker with unlimited case-sensitive follow-on key sequences and dynamic placeholders.
 * - Provides a full-screen Snippet Manager with emoji/Lucide/URL/SVG icons, conflict analysis, and JSON / Clockie H2 Bridge v1.6 cloud backup.
 *
 * Official Documentation Links (Chrome Extension Core Technologies):
 * - Chrome MV3 Service Workers: https://developer.chrome.com/docs/extensions/develop/concepts/service-workers
 * - Chrome Action & Popup API: https://developer.chrome.com/docs/extensions/reference/api/action
 * - Chrome Alarms API: https://developer.chrome.com/docs/extensions/reference/api/alarms
 * - Chrome Offscreen API: https://developer.chrome.com/docs/extensions/reference/api/offscreen
 * - Chrome Storage API: https://developer.chrome.com/docs/extensions/reference/api/storage
 * - Chrome Runtime Messaging (Internal & Cross-Extension): https://developer.chrome.com/docs/extensions/develop/concepts/messaging
 * - Shadow DOM & Custom Isolation: https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM
 * - KeyboardEvent.code & KeyboardEvent.key: https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code
 * - DOMParser (image/svg+xml): https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString
 * - HTML5 Canvas API: https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API
 * - Clipboard API: https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/readText
 */

import { STORAGE_KEY_DIGIT_COLOR } from './shared/constants.js';
import { MessageBus, MESSAGE_TARGETS, MESSAGE_TYPES } from './services/message_bus.js';
import { SnippetStorageService } from './services/storage_service.js';
import { MINUTE_ALARM_NAME, ToolbarIconController } from './services/toolbar_icon_controller.js';

/**
 * Composition root for the background service worker.
 */
function createBackgroundServices() {
  const storageService = new SnippetStorageService();
  const messageBus = new MessageBus();
  const iconController = new ToolbarIconController({ storageService, messageBus });
  return { storageService, messageBus, iconController };
}

const { storageService, messageBus, iconController } = createBackgroundServices();

// Register top-level MV3 listeners synchronously on module evaluation so Chrome wakes the worker reliably.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === MINUTE_ALARM_NAME) {
    iconController.handleMinuteAlarm();
  }
});

messageBus.registerHandler(
  MESSAGE_TARGETS.BACKGROUND,
  MESSAGE_TYPES.UPDATE_ICON_COLOR,
  async (message) => {
    await iconController.updateIcon(message.color);
    return { ok: true };
  },
);

storageService.subscribe((changes) => {
  if (changes[STORAGE_KEY_DIGIT_COLOR]?.newValue) {
    iconController.updateIcon(changes[STORAGE_KEY_DIGIT_COLOR].newValue);
  }
});

chrome.runtime.onInstalled.addListener(() => {
  iconController.scheduleMinuteAlarms();
  iconController.updateIcon(undefined, { force: true });
});

chrome.runtime.onStartup.addListener(() => {
  iconController.scheduleMinuteAlarms();
  iconController.updateIcon(undefined, { force: true });
});

// Hydrate icon and verify alarm alignment whenever Chrome wakes the service worker.
iconController.ensureMinuteAlarmAligned();
iconController.updateIcon();
