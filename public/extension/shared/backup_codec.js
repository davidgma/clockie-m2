/**
 * Clockie m2 — Snippet Backup JSON Serialization & Boundary Validation
 *
 * Purpose:
 * - Builds portable JSON backup payloads and validates/parses imported JSON files,
 *   tracking how many malformed snippet entries were skipped during import.
 */

import { BACKUP_FORMAT_ID, BACKUP_SCHEMA_VERSION } from './constants.js';
import { normalizeSnippet, normalizeSnippetConfig } from './snippet_model.js';
import { normalizeTrigger } from './trigger.js';

export const DEFAULT_BACKUP_BASE_NAME = 'clockie-m2-config';
const LEGACY_BACKUP_BASE_NAME = 'clockie-m2-snippets';

function pad2(num) {
  return String(num).padStart(2, '0');
}

/**
 * Formats a local-time timestamped backup filename: "<base> YYYYMMDD HHMM.json".
 * Strips any existing .json suffix and previous trailing timestamp so repeated exports never stack timestamps,
 * and transparently migrates the legacy "clockie-m2-snippets" default to "clockie-m2-config".
 */
export function buildTimestampedBackupFilename(
  baseFileName = `${DEFAULT_BACKUP_BASE_NAME}.json`,
  now = new Date(),
) {
  const raw = typeof baseFileName === 'string' ? baseFileName.trim() : '';
  const withoutExt = raw.replace(/\.json$/i, '');
  const cleanedBase = withoutExt.replace(/\s+\d{8}\s+\d{2}[:-]?\d{2}$/, '').trim();
  const baseName =
    !cleanedBase || cleanedBase.toLowerCase() === LEGACY_BACKUP_BASE_NAME
      ? DEFAULT_BACKUP_BASE_NAME
      : cleanedBase;

  const yyyy = String(now.getFullYear());
  const mm = pad2(now.getMonth() + 1);
  const dd = pad2(now.getDate());
  const hh = pad2(now.getHours());
  const min = pad2(now.getMinutes());

  return `${baseName} ${yyyy}${mm}${dd} ${hh}${min}.json`;
}

/**
 * Builds a portable JSON backup payload (snippets + trigger shortcut + schema metadata).
 */
export function buildBackupPayload(config) {
  const normalized = normalizeSnippetConfig(config);
  return {
    format: BACKUP_FORMAT_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    trigger: normalized.trigger,
    snippets: normalized.snippets,
  };
}

/**
 * Parses and validates an imported backup JSON string at the file/bridge boundary.
 * Returns { valid, error, snippets, skippedCount, trigger, hasTrigger }.
 */
export function parseBackupPayload(jsonText) {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { valid: false, error: 'Backup file is empty.' };
  }
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, error: 'Backup file does not contain a valid JSON object.' };
    }
    if (!Array.isArray(parsed.snippets)) {
      return { valid: false, error: 'Backup file is missing the "snippets" list.' };
    }
    const snippets = [];
    let skippedCount = 0;
    for (const item of parsed.snippets) {
      const norm = normalizeSnippet(item);
      if (norm) {
        snippets.push(norm);
      } else {
        skippedCount++;
      }
    }
    const hasTrigger = Boolean(parsed.trigger && typeof parsed.trigger === 'object');
    const trigger = hasTrigger ? normalizeTrigger(parsed.trigger) : null;
    return {
      valid: true,
      error: '',
      snippets,
      skippedCount,
      trigger,
      hasTrigger,
    };
  } catch (err) {
    return {
      valid: false,
      error: `Could not parse JSON: ${err && err.message ? err.message : 'invalid syntax'}`,
    };
  }
}
