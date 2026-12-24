/**
 * Clockie m2 — Dynamic Placeholder Resolution & Live Preview Formatting
 *
 * Purpose:
 * - Expands {{timestamp}}, {{date}}, {{time}}, {{day}}, and {{clipboard}} in a single regex pass
 *   so special replace tokens ($&, $$) or placeholder strings inside clipboard contents are never corrupted.
 */

import { WEEKDAY_NAMES } from './constants.js';

function pad2(num) {
  return String(num).padStart(2, '0');
}

export function getDateTimeParts(now = new Date()) {
  const day = pad2(now.getDate());
  const month = pad2(now.getMonth() + 1);
  const year = now.getFullYear();
  const hours = pad2(now.getHours());
  const minutes = pad2(now.getMinutes());
  const seconds = pad2(now.getSeconds());
  const dateStr = `${day}/${month}/${year}`;
  const timeStr = `${hours}:${minutes}:${seconds}`;
  return {
    date: dateStr,
    time: timeStr,
    day: WEEKDAY_NAMES[now.getDay()],
    timestamp: `[Timestamp: ${dateStr} ${timeStr}]`,
  };
}

/**
 * Single-pass placeholder substitution using a callback replacer so clipboard text is inserted literally.
 */
export function applyPlaceholderTokens(raw, values) {
  return raw.replace(/\{\{(timestamp|date|time|day|clipboard)\}\}/g, (_match, key) => {
    return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : _match;
  });
}

/**
 * Resolves dynamic placeholders inside snippet text, optionally reading the system clipboard.
 */
export async function resolveSnippetText(templateText, options = {}) {
  const raw = typeof templateText === 'string' ? templateText : '';
  const parts = getDateTimeParts(options.now || new Date());

  let clipboardValue = '';
  if (raw.includes('{{clipboard}}')) {
    if (typeof options.clipboardOverride === 'string') {
      clipboardValue = options.clipboardOverride;
    } else if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
      try {
        clipboardValue = await navigator.clipboard.readText();
      } catch (err) {
        console.warn('Clockie m2: clipboard read unavailable while resolving {{clipboard}}:', err);
        clipboardValue = '';
      }
    }
  }

  return applyPlaceholderTokens(raw, {
    timestamp: parts.timestamp,
    date: parts.date,
    time: parts.time,
    day: parts.day,
    clipboard: clipboardValue,
  });
}

/**
 * Synchronous preview formatter for the Snippet Manager and picker modal (substitutes a sample clipboard label).
 */
export function previewSnippetTextSync(templateText, now = new Date()) {
  const raw = typeof templateText === 'string' ? templateText : '';
  const parts = getDateTimeParts(now);
  return applyPlaceholderTokens(raw, {
    timestamp: parts.timestamp,
    date: parts.date,
    time: parts.time,
    day: parts.day,
    clipboard: '[clipboard text]',
  });
}
