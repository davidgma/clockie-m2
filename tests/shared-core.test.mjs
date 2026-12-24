/**
 * Clockie m2 — Unit Tests for Core Extension ES Modules
 *
 * Purpose:
 * - Verifies typed error subclasses, trigger matching (including UK ISO keys and IME composing),
 *   SVG & URL sanitization guards, snippet normalization & prefix conflicts, single-pass placeholders,
 *   and backup JSON boundary parsing.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TRIGGER } from '../extension-src/shared/constants.js';
import {
  BridgeError,
  ExtensionContextInvalidatedError,
  isContextInvalidatedError,
  StorageError,
  TimeoutError,
  ValidationError,
} from '../extension-src/shared/errors.js';
import {
  detectDeadKeyChars,
  formatTriggerCombo,
  matchesTriggerEvent,
  normalizeTrigger,
} from '../extension-src/shared/trigger.js';
import { sanitizeIconUrl, sanitizeLucideSvgInner } from '../extension-src/shared/svg_sanitizer.js';
import {
  analyzeDraftConflicts,
  analyzeKeyConflicts,
  formatConflictSummary,
  normalizeIcon,
  normalizeSnippet,
  normalizeSnippetConfig,
} from '../extension-src/shared/snippet_model.js';
import { previewSnippetTextSync, resolveSnippetText } from '../extension-src/shared/placeholders.js';
import {
  buildBackupPayload,
  buildTimestampedBackupFilename,
  parseBackupPayload,
} from '../extension-src/shared/backup_codec.js';
import { applyFillColorToSvg } from '../extension-src/services/toolbar_icon_controller.js';

test('typed custom Error subclasses preserve names, codes, and metadata', () => {
  const valErr = new ValidationError('Bad key', 'keys');
  assert.equal(valErr.name, 'ValidationError');
  assert.equal(valErr.code, 'VALIDATION_ERROR');
  assert.equal(valErr.field, 'keys');

  const storeErr = new StorageError('Quota exceeded');
  assert.equal(storeErr.code, 'STORAGE_ERROR');

  const timeoutErr = new TimeoutError();
  assert.equal(timeoutErr instanceof BridgeError, true);
  assert.equal(timeoutErr.reasonCode, 'TIMEOUT');

  const bridgeErr = new BridgeError('Conflict', 'CONFLICT', { fileId: 'f1', currentRevision: 'r2' });
  assert.equal(bridgeErr.fileId, 'f1');
  assert.equal(bridgeErr.currentRevision, 'r2');

  assert.equal(isContextInvalidatedError(new ExtensionContextInvalidatedError()), true);
  assert.equal(isContextInvalidatedError(new Error('Extension context invalidated.')), true);
  assert.equal(isContextInvalidatedError(new Error('Other failure')), false);
});

test('trigger helpers support UK ISO keys, ignore IME composing, and detect dead keys', () => {
  assert.equal(
    formatTriggerCombo({ enabled: true, ctrl: true, shift: true, alt: false, meta: false, code: 'Backslash' }),
    'Ctrl+Shift+#',
  );
  assert.equal(
    formatTriggerCombo({ enabled: true, ctrl: true, shift: true, alt: false, meta: false, code: 'IntlBackslash' }),
    'Ctrl+Shift+\\',
  );
  assert.equal(
    matchesTriggerEvent(
      { ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, code: 'Comma', isComposing: true },
      DEFAULT_TRIGGER,
    ),
    false,
  );
  assert.equal(
    matchesTriggerEvent(
      { ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, code: 'Comma', isComposing: false, repeat: false },
      DEFAULT_TRIGGER,
    ),
    true,
  );
  assert.deepEqual(detectDeadKeyChars("a'b~c"), ["'", '~']);
  assert.equal(normalizeTrigger({ code: 'InvalidKey' }).code, 'Comma');
});

test('SVG & icon URL sanitizers reject javascript: URLs and executable Lucide fragments', () => {
  assert.equal(sanitizeIconUrl('https://example.com/icon.png'), 'https://example.com/icon.png');
  assert.equal(sanitizeIconUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeIconUrl('data:text/html;base64,PHNjcmlwdD4='), '');
  assert.equal(sanitizeLucideSvgInner('<path d="M0 0"/><script>alert(1)</script>'), '');
  assert.equal(sanitizeLucideSvgInner('<path onclick="alert(1)" d="M0 0"/>'), '');
  assert.equal(sanitizeLucideSvgInner('<path d="M12 6v6"/>'), '<path d="M12 6v6"/>');
});

test('snippet normalization enforces invariants and detects exact and prefix conflicts', () => {
  assert.equal(normalizeSnippet({ name: 'Bad', keys: 'a\nb', text: 'hello' }), null);
  assert.equal(normalizeSnippet({ name: 'Bad', keys: 'a', text: '' }), null);
  assert.equal(normalizeIcon({ type: 'lucide', value: '   ' }).value, 'clock');

  const fallbackCfg = normalizeSnippetConfig({});
  assert.equal(fallbackCfg.snippets.length, 1);
  assert.equal(fallbackCfg.snippets[0].name, 'Timestamp');

  const emptyCfg = normalizeSnippetConfig({ snippets: [] });
  assert.equal(emptyCfg.snippets.length, 0);

  const list = [
    { id: '1', name: 'Short', keys: 'a', text: 'one' },
    { id: '2', name: 'Long', keys: 'ab', text: 'two' },
    { id: '3', name: 'Dup', keys: 'ab', text: 'three' },
  ];
  const conflicts = analyzeKeyConflicts(list);
  assert.equal(conflicts.get('1').blocks.length, 2);
  assert.equal(conflicts.get('2').blockedBy.length, 1);
  assert.equal(conflicts.get('2').exactDuplicates.length, 1);
  assert.match(formatConflictSummary(conflicts.get('2')), /Same key sequence/);

  const draftConflict = analyzeDraftConflicts('new', 'a', list);
  assert.equal(draftConflict.hasConflict, true);
  assert.equal(draftConflict.exactDuplicates.length, 1);
});

test('single-pass placeholder resolution preserves $& and $$ and prevents double expansion', async () => {
  const fixedDate = new Date(2026, 11, 21, 9, 5, 3);
  const resolved = await resolveSnippetText('Clip: {{clipboard}} | Date: {{date}}', {
    now: fixedDate,
    clipboardOverride: 'price $$100 & $& {{date}}',
  });
  assert.equal(resolved, 'Clip: price $$100 & $& {{date}} | Date: 21/12/2026');

  const preview = previewSnippetTextSync('{{day}} {{time}} {{clipboard}}', fixedDate);
  assert.equal(preview, 'Monday 09:05:03 [clipboard text]');
});

test('backup codec round-trips valid snippets and reports skippedCount for malformed items', () => {
  const payload = buildBackupPayload({
    trigger: DEFAULT_TRIGGER,
    snippets: [{ id: 's1', name: 'Agree', keys: 'g', text: 'go ahead' }],
  });
  const parsed = parseBackupPayload(
    JSON.stringify({
      ...payload,
      snippets: [...payload.snippets, { id: 'bad', name: 'Broken', keys: '', text: '' }],
    }),
  );
  assert.equal(parsed.valid, true);
  assert.equal(parsed.snippets.length, 1);
  assert.equal(parsed.skippedCount, 1);
  assert.equal(parsed.hasTrigger, true);
});

test('buildTimestampedBackupFilename formats clockie-m2-config YYYYMMDD HHMM and migrates legacy defaults', () => {
  const decDate = new Date(2026, 11, 24, 15, 12, 0);
  assert.equal(
    buildTimestampedBackupFilename('clockie-m2-config.json', decDate),
    'clockie-m2-config 20261224 1512.json',
  );
  assert.equal(
    buildTimestampedBackupFilename('clockie-m2-config 20261220 0930.json', decDate),
    'clockie-m2-config 20261224 1512.json',
  );
  assert.equal(
    buildTimestampedBackupFilename('clockie-m2-snippets.json', decDate),
    'clockie-m2-config 20261224 1512.json',
  );
  assert.equal(
    buildTimestampedBackupFilename('clockie-m2-snippets 20261220 0930.json', decDate),
    'clockie-m2-config 20261224 1512.json',
  );
  assert.equal(
    buildTimestampedBackupFilename('work-snippets 20261220 09-30.json', new Date(2026, 0, 5, 8, 4)),
    'work-snippets 20260105 0804.json',
  );
  assert.equal(
    buildTimestampedBackupFilename('', decDate),
    'clockie-m2-config 20261224 1512.json',
  );
});

test('applyFillColorToSvg updates fill without altering fill-rule', () => {
  const svg = '<path fill-rule="evenodd" d="M0 0" fill="#FF0000" />';
  assert.equal(
    applyFillColorToSvg(svg, '#2563eb'),
    '<path fill-rule="evenodd" d="M0 0" fill="#2563EB" />',
  );
});
