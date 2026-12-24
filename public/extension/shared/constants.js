/**
 * Clockie m2 — Shared Extension Constants & Static Lookup Tables
 *
 * Purpose:
 * - Single source of truth for storage keys, backup schema IDs, default trigger/colour settings,
 *   physical keyboard shortcut key catalogs (including UK ISO keys), dead-key warnings, and placeholders.
 */

export const STORAGE_KEY_CONFIG = 'snippetConfig';
export const STORAGE_KEY_LEGACY_SHORTCUT = 'timestampShortcut';
export const STORAGE_KEY_DIGIT_COLOR = 'digitColor';
export const STORAGE_KEY_SPLITTER_WIDTH = 'managerSplitterWidth';
export const STORAGE_KEY_USE_H2_BRIDGE = 'useH2Bridge';
export const STORAGE_KEY_H2_LAST_LOCATION = 'h2LastLocation';

export const DEFAULT_DIGIT_COLOR = '#FF0000';
export const BACKUP_FORMAT_ID = 'clockie-m2-snippets';
export const BACKUP_SCHEMA_VERSION = 1;

// Default trigger shortcut: Ctrl + Shift + Comma (enabled).
export const DEFAULT_TRIGGER = Object.freeze({
  enabled: true,
  ctrl: true,
  shift: true,
  alt: false,
  meta: false,
  code: 'Comma',
});

// Pre-seeded Timestamp snippet Lucide "clock" SVG inner markup embedded offline.
export const DEFAULT_CLOCK_SVG_INNER =
  '<path d="M12 6v6l4 2"/><circle cx="12" cy="12" r="10"/>';

// Catalog of physical KeyboardEvent.code keys available for the global trigger shortcut.
export const SHORTCUT_KEY_GROUPS = [
  {
    label: 'Punctuation',
    keys: [
      { code: 'Comma', optionLabel: 'Comma (,)', shortLabel: ',' },
      { code: 'Period', optionLabel: 'Period (.)', shortLabel: '.' },
      { code: 'Slash', optionLabel: 'Slash (/)', shortLabel: '/' },
      { code: 'Semicolon', optionLabel: 'Semicolon (;)', shortLabel: ';' },
      { code: 'Quote', optionLabel: "Quote (')", shortLabel: "'" },
      { code: 'BracketLeft', optionLabel: 'Left bracket ([)', shortLabel: '[' },
      { code: 'BracketRight', optionLabel: 'Right bracket (])', shortLabel: ']' },
      { code: 'Minus', optionLabel: 'Minus (-)', shortLabel: '-' },
      { code: 'Equal', optionLabel: 'Equal (=)', shortLabel: '=' },
      { code: 'Backquote', optionLabel: 'Backquote (`)', shortLabel: '`' },
      { code: 'Backslash', optionLabel: 'Hash / Backslash (# / \\)', shortLabel: '#' },
      { code: 'IntlBackslash', optionLabel: 'UK Backslash (\\)', shortLabel: '\\' },
    ],
  },
  {
    label: 'Letters',
    keys: Array.from({ length: 26 }, (_, idx) => {
      const letter = String.fromCharCode(65 + idx);
      return { code: `Key${letter}`, optionLabel: letter, shortLabel: letter };
    }),
  },
  {
    label: 'Numbers',
    keys: Array.from({ length: 10 }, (_, idx) => ({
      code: `Digit${idx}`,
      optionLabel: String(idx),
      shortLabel: String(idx),
    })),
  },
  {
    label: 'Function keys',
    keys: Array.from({ length: 12 }, (_, idx) => {
      const fn = `F${idx + 1}`;
      return { code: fn, optionLabel: fn, shortLabel: fn };
    }),
  },
];

export const SHORT_LABEL_BY_CODE = new Map();
for (const group of SHORTCUT_KEY_GROUPS) {
  for (const item of group.keys) {
    SHORT_LABEL_BY_CODE.set(item.code, item.shortLabel);
  }
}

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

// Characters that act as dead keys on UK International / US International keyboard layouts.
export const UK_DEAD_KEY_CHARS = ["'", '`', '"', '~', '^'];

// Dynamic placeholders supported inside any snippet's text body.
export const PLACEHOLDERS = [
  { token: '{{timestamp}}', label: 'Timestamp', description: '[Timestamp: DD/MM/YYYY HH:MM:SS]' },
  { token: '{{date}}', label: 'Date', description: 'DD/MM/YYYY' },
  { token: '{{time}}', label: 'Time', description: 'HH:MM:SS' },
  { token: '{{day}}', label: 'Weekday', description: 'Full weekday name (e.g. Tuesday)' },
  { token: '{{clipboard}}', label: 'Clipboard', description: 'Current clipboard text' },
];
