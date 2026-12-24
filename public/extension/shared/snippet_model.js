/**
 * Clockie m2 — Snippet Data Normalization & Case-Sensitive Prefix Conflict Analysis
 *
 * Purpose:
 * - Normalizes snippet icons, individual snippet records, and full snippetConfig structures.
 * - Detects exact duplicate follow-on keys and shorter-prefix blocking conflicts across snippets.
 */

import {
  BACKUP_SCHEMA_VERSION,
  DEFAULT_CLOCK_SVG_INNER,
  DEFAULT_DIGIT_COLOR,
  DEFAULT_TRIGGER,
} from './constants.js';
import { normalizeTrigger } from './trigger.js';
import { sanitizeIconUrl, sanitizeLucideSvgInner, sanitizeRawSvg } from './svg_sanitizer.js';

export function generateSnippetId() {
  return `snip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeDigitColor(hexColor) {
  return typeof hexColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(hexColor)
    ? hexColor.toUpperCase()
    : DEFAULT_DIGIT_COLOR;
}

export function createDefaultTimestampSnippet() {
  return {
    id: 'snip_timestamp_default',
    name: 'Timestamp',
    keys: 't',
    text: '[Timestamp: {{date}} {{time}}]',
    isDefault: true,
    icon: {
      type: 'lucide',
      value: 'clock',
      color: '#2563EB',
      svgInner: DEFAULT_CLOCK_SVG_INNER,
      cachedDataUrl: '',
    },
  };
}

/**
 * Normalizes a snippet's icon object across all 4 supported modes: emoji, lucide, url, svg.
 */
export function normalizeIcon(rawIcon) {
  const fallback = {
    type: 'emoji',
    value: '✨',
    color: '#2563EB',
    svgInner: '',
    cachedDataUrl: '',
  };

  if (!rawIcon || typeof rawIcon !== 'object') {
    return fallback;
  }

  const type = ['emoji', 'lucide', 'url', 'svg'].includes(rawIcon.type)
    ? rawIcon.type
    : 'emoji';

  const color =
    typeof rawIcon.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(rawIcon.color)
      ? rawIcon.color.toUpperCase()
      : '#2563EB';

  const value = typeof rawIcon.value === 'string' ? rawIcon.value : '';
  const cachedDataUrl = sanitizeIconUrl(rawIcon.cachedDataUrl || '');

  if (type === 'lucide') {
    const lucideName = value.trim() || 'clock';
    const safeSvgInner = sanitizeLucideSvgInner(rawIcon.svgInner || '');
    return {
      type: 'lucide',
      value: lucideName,
      color,
      svgInner: safeSvgInner || (lucideName === 'clock' ? DEFAULT_CLOCK_SVG_INNER : ''),
      cachedDataUrl: '',
    };
  }

  if (type === 'url') {
    return {
      type: 'url',
      value: sanitizeIconUrl(value),
      color,
      svgInner: '',
      cachedDataUrl,
    };
  }

  if (type === 'svg') {
    const sanitizedSvg = value ? sanitizeRawSvg(value) : { valid: false, svg: '' };
    return {
      type: 'svg',
      value: sanitizedSvg.valid ? sanitizedSvg.svg : '',
      color,
      svgInner: '',
      cachedDataUrl: '',
    };
  }

  return {
    type: 'emoji',
    value: value || '✨',
    color,
    svgInner: '',
    cachedDataUrl: '',
  };
}

/**
 * Normalizes a single snippet entry and rejects entries with missing name, empty/whitespace-control keys, or empty text.
 */
export function normalizeSnippet(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const keys = typeof raw.keys === 'string' ? raw.keys : '';
  const text = typeof raw.text === 'string' ? raw.text : '';
  if (!name || !keys || /[\r\n\t]/.test(keys) || !text) {
    return null;
  }
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateSnippetId(),
    name,
    keys,
    text,
    isDefault: Boolean(raw.isDefault),
    icon: normalizeIcon(raw.icon),
  };
}

/**
 * Normalizes the full snippetConfig object and guarantees at most one default snippet.
 * Seeds the default Timestamp snippet if raw.snippets is absent or non-array, while preserving explicit empty arrays.
 */
export function normalizeSnippetConfig(raw, legacyShortcut) {
  const trigger = normalizeTrigger(
    raw && raw.trigger ? raw.trigger : legacyShortcut || DEFAULT_TRIGGER,
  );

  let snippets = [];
  if (raw && Array.isArray(raw.snippets)) {
    let seenDefault = false;
    const usedIds = new Set();
    for (const item of raw.snippets) {
      const normalized = normalizeSnippet(item);
      if (!normalized) continue;
      if (usedIds.has(normalized.id)) {
        normalized.id = generateSnippetId();
      }
      usedIds.add(normalized.id);
      if (normalized.isDefault) {
        if (seenDefault) {
          normalized.isDefault = false;
        } else {
          seenDefault = true;
        }
      }
      snippets.push(normalized);
    }
  } else {
    snippets = [createDefaultTimestampSnippet()];
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    trigger,
    snippets,
  };
}

/**
 * Analyses all snippets for case-sensitive exact-duplicate and prefix-blocking follow-on key conflicts.
 * Returns Map<snippetId, { hasConflict, exactDuplicates, blocks, blockedBy }>.
 */
export function analyzeKeyConflicts(snippets) {
  const map = new Map();
  const list = Array.isArray(snippets) ? snippets : [];

  for (const s of list) {
    map.set(s.id, {
      hasConflict: false,
      exactDuplicates: [],
      blocks: [],
      blockedBy: [],
    });
  }

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.keys) continue;

    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.keys) continue;

      const infoA = map.get(a.id);
      const infoB = map.get(b.id);

      if (a.keys === b.keys) {
        infoA.exactDuplicates.push({ id: b.id, name: b.name, keys: b.keys });
        infoB.exactDuplicates.push({ id: a.id, name: a.name, keys: a.keys });
        infoA.hasConflict = true;
        infoB.hasConflict = true;
      } else if (b.keys.startsWith(a.keys)) {
        infoA.blocks.push({ id: b.id, name: b.name, keys: b.keys });
        infoB.blockedBy.push({ id: a.id, name: a.name, keys: a.keys });
        infoA.hasConflict = true;
        infoB.hasConflict = true;
      } else if (a.keys.startsWith(b.keys)) {
        infoB.blocks.push({ id: a.id, name: a.name, keys: a.keys });
        infoA.blockedBy.push({ id: b.id, name: b.name, keys: b.keys });
        infoA.hasConflict = true;
        infoB.hasConflict = true;
      }
    }
  }

  return map;
}

/**
 * Evaluates conflicts for a single draft snippet against all other saved snippets.
 */
export function analyzeDraftConflicts(draftId, draftKeys, snippets) {
  const result = {
    hasConflict: false,
    exactDuplicates: [],
    blocks: [],
    blockedBy: [],
  };
  if (!draftKeys) return result;

  for (const other of snippets || []) {
    if (other.id === draftId || !other.keys) continue;
    if (other.keys === draftKeys) {
      result.exactDuplicates.push({ id: other.id, name: other.name, keys: other.keys });
      result.hasConflict = true;
    } else if (other.keys.startsWith(draftKeys)) {
      result.blocks.push({ id: other.id, name: other.name, keys: other.keys });
      result.hasConflict = true;
    } else if (draftKeys.startsWith(other.keys)) {
      result.blockedBy.push({ id: other.id, name: other.name, keys: other.keys });
      result.hasConflict = true;
    }
  }

  return result;
}

/**
 * Formats a concise human-readable explanation of a snippet's conflict state.
 */
export function formatConflictSummary(conflictInfo) {
  if (!conflictInfo || !conflictInfo.hasConflict) return '';
  const parts = [];
  if (conflictInfo.exactDuplicates.length > 0) {
    const names = conflictInfo.exactDuplicates.map((c) => `"${c.name}" (${c.keys})`).join(', ');
    parts.push(`Same key sequence as ${names}`);
  }
  if (conflictInfo.blockedBy.length > 0) {
    const names = conflictInfo.blockedBy.map((c) => `"${c.name}" (${c.keys})`).join(', ');
    parts.push(`Unreachable because shorter sequence ${names} triggers first`);
  }
  if (conflictInfo.blocks.length > 0) {
    const names = conflictInfo.blocks.map((c) => `"${c.name}" (${c.keys})`).join(', ');
    parts.push(`Blocks longer sequence ${names}`);
  }
  return `${parts.join('. ')}.`;
}
