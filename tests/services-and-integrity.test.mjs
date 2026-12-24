/**
 * Clockie m2 — Services & Static Codebase Integrity Tests (node:test)
 *
 * Purpose:
 * - Verifies MessageBus, SnippetStorageService, and H2ExtensionBridgeClient with lightweight Chrome API
 *   stubs, plus static regression checks for ES import resolution, HTML DOM ID wiring, CSS rules, and
 *   module line-count hygiene.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MessageBus, MESSAGE_TARGETS, MESSAGE_TYPES } from '../extension-src/services/message_bus.js';
import { SnippetStorageService } from '../extension-src/services/storage_service.js';
import { H2ExtensionBridgeClient } from '../extension-src/services/h2_bridge_client.js';
import {
  BridgeError,
  ExtensionContextInvalidatedError,
  TimeoutError,
  ValidationError,
} from '../extension-src/shared/errors.js';
import {
  DEFAULT_DIGIT_COLOR,
  STORAGE_KEY_CONFIG,
  STORAGE_KEY_LEGACY_SHORTCUT,
} from '../extension-src/shared/constants.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, results);
    else results.push(full);
  }
  return results;
}

test('MessageBus routes async handlers, validates inputs, wraps invalidated context, and cleans up on dispose()', async () => {
  const listeners = new Set();
  const sentMessages = [];
  const runtimeMock = {
    onMessage: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
    },
    sendMessage: async (msg) => {
      sentMessages.push(msg);
      if (msg.type === 'FAIL_CTX') {
        throw new Error('Extension context invalidated.');
      }
      return { ok: true, echoed: msg };
    },
  };

  const bus = new MessageBus(runtimeMock);
  assert.throws(() => bus.registerHandler('', 'TYPE', () => {}), ValidationError);

  const unsubscribe = bus.registerHandler(
    MESSAGE_TARGETS.BACKGROUND,
    MESSAGE_TYPES.UPDATE_ICON_COLOR,
    async (msg) => ({ ok: true, applied: msg.color }),
  );
  assert.equal(listeners.size, 1);

  const [listener] = [...listeners];
  assert.equal(listener({ target: 'other', type: 'UNKNOWN' }, {}, () => {}), false);

  const response = await new Promise((resolve) => {
    const keepOpen = listener(
      {
        target: MESSAGE_TARGETS.BACKGROUND,
        type: MESSAGE_TYPES.UPDATE_ICON_COLOR,
        color: '#2563eb',
      },
      {},
      resolve,
    );
    assert.equal(keepOpen, true);
  });
  assert.deepEqual(response, { ok: true, applied: '#2563eb' });

  const sendResult = await bus.send(MESSAGE_TARGETS.BACKGROUND, MESSAGE_TYPES.UPDATE_ICON_COLOR, {
    color: '#16a34a',
  });
  assert.equal(sendResult.ok, true);
  assert.equal(sentMessages.length, 1);

  await assert.rejects(
    () => bus.send(MESSAGE_TARGETS.BACKGROUND, 'FAIL_CTX'),
    ExtensionContextInvalidatedError,
  );

  unsubscribe();
  assert.equal(listeners.size, 0);

  bus.registerHandler(MESSAGE_TARGETS.OFFSCREEN, MESSAGE_TYPES.RASTERIZE_SVG, () => ({ ok: true }));
  assert.equal(listeners.size, 1);
  bus.dispose();
  assert.equal(listeners.size, 0);
});

test('SnippetStorageService migrates legacy shortcuts, normalizes colors, filters subscriptions, and disposes cleanly', async () => {
  const store = {
    [STORAGE_KEY_LEGACY_SHORTCUT]: { alt: true, ctrl: false, shift: true, meta: false, code: 'KeyT' },
  };
  const changeListeners = new Set();

  const storageMock = {
    local: {
      get: async (keys) => {
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) {
            if (k in store) out[k] = store[k];
          }
          return out;
        }
        const out = { ...keys };
        for (const k of Object.keys(keys)) {
          if (k in store) out[k] = store[k];
        }
        return out;
      },
      set: async (patch) => {
        Object.assign(store, patch);
      },
    },
    onChanged: {
      addListener: (fn) => changeListeners.add(fn),
      removeListener: (fn) => changeListeners.delete(fn),
    },
  };

  const service = new SnippetStorageService(storageMock);
  const migrated = await service.loadConfig();
  assert.equal(migrated.trigger.alt, true);
  assert.equal(migrated.trigger.shift, true);
  assert.equal(migrated.trigger.code, 'KeyT');
  assert.ok(store[STORAGE_KEY_CONFIG], 'migrated snippetConfig should be persisted');

  assert.equal(await service.getDigitColor(), DEFAULT_DIGIT_COLOR);
  const savedColor = await service.setDigitColor('#1d4ed8');
  assert.equal(savedColor, '#1D4ED8');
  assert.equal(await service.getDigitColor(), '#1D4ED8');
  assert.equal(await service.setDigitColor('not-a-hex'), DEFAULT_DIGIT_COLOR);

  const received = [];
  const unsub = service.subscribe((changes) => received.push(changes));
  assert.equal(changeListeners.size, 1);

  const [onChanged] = [...changeListeners];
  onChanged({ digitColor: { newValue: '#dc2626' } }, 'sync');
  assert.equal(received.length, 0);
  onChanged({ digitColor: { newValue: '#dc2626' } }, 'local');
  assert.equal(received.length, 1);

  unsub();
  assert.equal(changeListeners.size, 0);
  service.dispose();
});

test('H2ExtensionBridgeClient reconnects on SESSION_EXPIRED, surfaces CONFLICT metadata, enforces timeouts, and disposes cleanly', async () => {
  const sent = [];
  let connectCount = 0;
  let readAttempt = 0;

  const runtimeMock = {
    lastError: null,
    sendMessage: (_extId, msg, callback) => {
      sent.push(msg);
      if (msg.type === 'H2_CONNECT_REQ') {
        assert.equal('sessionId' in msg, false, 'H2_CONNECT_REQ must omit sessionId');
        connectCount++;
        callback({
          success: true,
          sessionId: `sess_${connectCount}`,
          accessMode: 'readwrite',
          capabilities: { createFolders: true },
          drives: {
            pcloud: { connected: true, visible: true },
            gdrive: { connected: true, visible: false },
            dropbox: { connected: false, visible: true },
          },
        });
        return;
      }

      if (msg.type === 'H2_READ_FILE_REQ') {
        readAttempt++;
        if (readAttempt === 1) {
          callback({ success: false, reasonCode: 'SESSION_EXPIRED', error: 'Session expired.' });
          return;
        }
        callback({ success: true, content: '{"snippets":[]}' });
        return;
      }

      if (msg.type === 'H2_SAVE_FILE_REQ') {
        callback({
          success: false,
          reasonCode: 'CONFLICT',
          error: 'Revision mismatch.',
          fileId: 'file_99',
          currentRevision: 'rev_7',
          modifiedMs: 1700000000000,
        });
        return;
      }

      if (msg.type === 'H2_DISCONNECT_REQ') {
        callback({ success: true });
      }
    },
  };

  const client = new H2ExtensionBridgeClient('Clockie m2', 'target_ext', {
    runtimeApi: runtimeMock,
    timeoutMs: 80,
  });

  const probe = await client.probeStatus();
  assert.equal(probe.available, true);
  assert.deepEqual(probe.activeCloudDrives, [{ id: 'pcloud', label: 'pCloud' }]);

  const readRes = await client.readFile({ provider: 'pcloud', relativePath: 'backup.json' });
  assert.equal(readRes.content, '{"snippets":[]}');
  assert.equal(connectCount, 2, 'should reconnect once after SESSION_EXPIRED');

  await assert.rejects(
    () =>
      client.saveFile({
        provider: 'pcloud',
        relativePath: 'backup.json',
        content: '{}',
        expectedRevision: 'rev_6',
      }),
    (err) =>
      err instanceof BridgeError &&
      err.reasonCode === 'CONFLICT' &&
      err.fileId === 'file_99' &&
      err.currentRevision === 'rev_7' &&
      err.modifiedMs === 1700000000000,
  );

  client.dispose();
  assert.equal(client.sessionId, null);
  assert.equal(
    sent.some((m) => m.type === 'H2_DISCONNECT_REQ'),
    true,
    'dispose() should send a best-effort H2_DISCONNECT_REQ',
  );

  const hangingClient = new H2ExtensionBridgeClient('Clockie m2', 'target_ext', {
    runtimeApi: { lastError: null, sendMessage: () => {} },
    timeoutMs: 30,
  });
  await assert.rejects(() => hangingClient.reconnect(), TimeoutError);
  hangingClient.dispose();
});

test('Static integrity: ES imports, HTML DOM IDs, CSS preferences, and file size hygiene', () => {
  const extDir = path.join(ROOT_DIR, 'public/extension');
  const extJsFiles = walkFiles(extDir).filter((f) => f.endsWith('.js'));
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;

  for (const file of extJsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = importRe.exec(content))) {
      const target = path.resolve(path.dirname(file), match[1]);
      assert.ok(
        fs.existsSync(target),
        `Broken relative ES import in ${path.relative(ROOT_DIR, file)}: ${match[1]}`,
      );
    }
  }

  const verifyDomIds = (htmlRelPath, jsRelPaths) => {
    const html = fs.readFileSync(path.join(ROOT_DIR, htmlRelPath), 'utf8');
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const jsRel of jsRelPaths) {
      const src = fs.readFileSync(path.join(ROOT_DIR, jsRel), 'utf8');
      for (const m of src.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
        assert.ok(htmlIds.has(m[1]), `Missing DOM id "#${m[1]}" referenced in ${jsRel}`);
      }
    }
  };

  verifyDomIds('public/extension/popup.html', [
    'extension-src/ui/popup_app.js',
    'extension-src/ui/calendar_view.js',
    'extension-src/ui/color_picker_view.js',
  ]);
  verifyDomIds('public/extension/manager.html', [
    'extension-src/ui/manager_app.js',
    'extension-src/ui/trigger_settings_bar.js',
    'extension-src/ui/snippet_list_view.js',
    'extension-src/ui/icon_picker_controller.js',
    'extension-src/ui/snippet_editor_view.js',
    'extension-src/ui/cloud_backup_modal.js',
    'extension-src/ui/cloud_folder_browser.js',
    'extension-src/ui/import_confirm_modal.js',
  ]);

  const codeFiles = [
    ...walkFiles(path.join(ROOT_DIR, 'src')),
    ...walkFiles(path.join(ROOT_DIR, 'extension-src')),
    ...walkFiles(extDir),
  ].filter((f) => /\.(css|html|js|ts|tsx)$/.test(f));

  for (const file of codeFiles) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(
      /user-select\s*:\s*none/i.test(src),
      false,
      `Disallowed user-select: none found in ${path.relative(ROOT_DIR, file)}`,
    );
    assert.equal(
      /text-transform\s*:\s*uppercase/i.test(src),
      false,
      `Disallowed text-transform: uppercase found in ${path.relative(ROOT_DIR, file)}`,
    );
  }

  for (const root of ['src', 'extension-src']) {
    for (const file of walkFiles(path.join(ROOT_DIR, root))) {
      const lineCount = fs.readFileSync(file, 'utf8').split('\n').length;
      assert.ok(
        lineCount <= 600,
        `Module exceeds 600 lines (${lineCount}): ${path.relative(ROOT_DIR, file)}`,
      );
    }
  }

  for (const legalRel of ['LICENSE', 'THIRD-PARTY-NOTICES.txt', 'public/extension/LICENSE', 'public/extension/THIRD-PARTY-NOTICES.txt']) {
    const abs = path.join(ROOT_DIR, legalRel);
    assert.ok(fs.existsSync(abs), `Missing required license/notice file: ${legalRel}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'GPL-3.0-or-later');
  assert.equal(pkg.author, 'David Ma');
});
