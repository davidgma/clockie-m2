/**
 * Clockie m2 — Left-Click Popup Composition Root
 *
 * Purpose:
 * - Wires SnippetStorageService, MessageBus, CalendarViewController, and ColorPickerViewController
 *   for popup.html, keeps the snippet trigger badge live-synced, and disposes resources on pagehide.
 */

import { STORAGE_KEY_CONFIG, STORAGE_KEY_DIGIT_COLOR } from '../shared/constants.js';
import { normalizeSnippetConfig } from '../shared/snippet_model.js';
import { formatTriggerCombo } from '../shared/trigger.js';
import { MessageBus } from '../services/message_bus.js';
import { SnippetStorageService } from '../services/storage_service.js';
import { CalendarViewController } from './calendar_view.js';
import { ColorPickerViewController } from './color_picker_view.js';

function openSnippetManagerTab() {
  if (chrome.runtime && typeof chrome.runtime.openOptionsPage === 'function') {
    chrome.runtime.openOptionsPage();
  } else if (chrome.tabs && typeof chrome.tabs.create === 'function') {
    chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
  }
}

function createPopupServices() {
  const storageService = new SnippetStorageService();
  const messageBus = new MessageBus();

  const colorPickerView = new ColorPickerViewController({
    storageService,
    messageBus,
    elements: {
      colorToggleBtn: document.getElementById('colorToggleBtn'),
      toggleColorDot: document.getElementById('toggleColorDot'),
      colorDrawer: document.getElementById('colorDrawer'),
      colorPicker: document.getElementById('colorPicker'),
      hexInput: document.getElementById('hexInput'),
      resetColorBtn: document.getElementById('resetColorBtn'),
      digitsStrip: document.getElementById('digitsStrip'),
      svgSnippet: document.getElementById('svgSnippet'),
      swatchButtons: document.querySelectorAll('.swatch'),
    },
  });

  const calendarView = new CalendarViewController({
    elements: {
      rangeHeading: document.getElementById('rangeHeading'),
      monthsRow: document.getElementById('monthsRow'),
      selectionSummary: document.getElementById('selectionSummary'),
      liveClock: document.getElementById('liveClock'),
      prevYearBtn: document.getElementById('prevYearBtn'),
      prevMonthBtn: document.getElementById('prevMonthBtn'),
      todayBtn: document.getElementById('todayBtn'),
      nextMonthBtn: document.getElementById('nextMonthBtn'),
      nextYearBtn: document.getElementById('nextYearBtn'),
    },
    onMinuteRollover: () => colorPickerView.renderPreviews(),
  });

  return { storageService, messageBus, calendarView, colorPickerView };
}

async function initPopup() {
  const { storageService, messageBus, calendarView, colorPickerView } = createPopupServices();

  const shortcutBadge = document.getElementById('shortcutBadge');
  const shortcutBadgeText = document.getElementById('shortcutBadgeText');
  const openManagerBtn = document.getElementById('openManagerBtn');

  function renderSnippetTriggerBadge(snippetCfg) {
    const trigger = snippetCfg.trigger;
    const count = snippetCfg.snippets.length;
    const combo = formatTriggerCombo(trigger);
    shortcutBadge.classList.toggle('is-disabled', !trigger.enabled);
    shortcutBadgeText.textContent = trigger.enabled ? combo : `${combo} (Off)`;
    shortcutBadge.title = trigger.enabled
      ? `Snippet trigger enabled: ${combo} (${count} ${count === 1 ? 'snippet' : 'snippets'}) — click to manage`
      : `Snippet trigger disabled (${combo}) — click to manage`;
    openManagerBtn.textContent = `Snippets (${count})`;
  }

  calendarView.start();
  openManagerBtn.addEventListener('click', openSnippetManagerTab);
  shortcutBadge.addEventListener('click', openSnippetManagerTab);

  const [initialColor, snippetCfg] = await Promise.all([
    storageService.getDigitColor(),
    storageService.loadConfig(),
  ]);

  renderSnippetTriggerBadge(snippetCfg);
  await colorPickerView.init(initialColor);

  const unsubscribeStorage = storageService.subscribe((changes) => {
    if (changes[STORAGE_KEY_CONFIG]) {
      renderSnippetTriggerBadge(normalizeSnippetConfig(changes[STORAGE_KEY_CONFIG].newValue));
    }
    if (changes[STORAGE_KEY_DIGIT_COLOR] && typeof changes[STORAGE_KEY_DIGIT_COLOR].newValue === 'string') {
      colorPickerView.syncExternalColor(changes[STORAGE_KEY_DIGIT_COLOR].newValue);
    }
  });

  window.addEventListener('pagehide', () => {
    unsubscribeStorage();
    calendarView.dispose();
    colorPickerView.dispose();
    storageService.dispose();
    messageBus.dispose();
  });
}

initPopup();
