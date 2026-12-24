/**
 * Clockie m2 — Global Trigger Shortcut Normalization & Key Matching
 *
 * Purpose:
 * - Normalizes global trigger shortcut settings, formats human-readable shortcut labels,
 *   matches physical KeyboardEvent.code triggers (ignoring IME composition), and flags UK dead keys.
 */

import { DEFAULT_TRIGGER, SHORT_LABEL_BY_CODE, UK_DEAD_KEY_CHARS } from './constants.js';

/**
 * Normalizes a trigger shortcut object so missing or invalid properties safely fall back to defaults.
 */
export function normalizeTrigger(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TRIGGER };
  }
  const code =
    typeof raw.code === 'string' && SHORT_LABEL_BY_CODE.has(raw.code)
      ? raw.code
      : DEFAULT_TRIGGER.code;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_TRIGGER.enabled,
    ctrl: typeof raw.ctrl === 'boolean' ? raw.ctrl : DEFAULT_TRIGGER.ctrl,
    shift: typeof raw.shift === 'boolean' ? raw.shift : DEFAULT_TRIGGER.shift,
    alt: typeof raw.alt === 'boolean' ? raw.alt : DEFAULT_TRIGGER.alt,
    meta: typeof raw.meta === 'boolean' ? raw.meta : DEFAULT_TRIGGER.meta,
    code,
  };
}

/**
 * Formats a trigger config into a readable shortcut combination such as "Ctrl+Shift+,".
 */
export function formatTriggerCombo(cfg) {
  const normalized = normalizeTrigger(cfg);
  const parts = [];
  if (normalized.ctrl) parts.push('Ctrl');
  if (normalized.shift) parts.push('Shift');
  if (normalized.alt) parts.push('Alt');
  if (normalized.meta) parts.push('Meta');
  parts.push(SHORT_LABEL_BY_CODE.get(normalized.code) || normalized.code);
  return parts.join('+');
}

/**
 * Checks whether a KeyboardEvent matches the configured global trigger shortcut.
 * Uses KeyboardEvent.code (physical key) so Shift+Comma consistently matches "Comma".
 */
export function matchesTriggerEvent(event, cfg) {
  if (!event || !cfg || !cfg.enabled || event.repeat || event.isComposing) {
    return false;
  }
  const hasModifier = Boolean(cfg.ctrl || cfg.shift || cfg.alt || cfg.meta);
  if (!hasModifier) {
    return false;
  }
  return (
    event.ctrlKey === Boolean(cfg.ctrl) &&
    event.shiftKey === Boolean(cfg.shift) &&
    event.altKey === Boolean(cfg.alt) &&
    event.metaKey === Boolean(cfg.meta) &&
    event.code === cfg.code
  );
}

/**
 * Detects UK International dead-key characters inside a follow-on key sequence.
 */
export function detectDeadKeyChars(keys) {
  if (typeof keys !== 'string' || !keys) return [];
  const found = [];
  for (const ch of UK_DEAD_KEY_CHARS) {
    if (keys.includes(ch)) {
      found.push(ch);
    }
  }
  return found;
}
