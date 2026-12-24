/**
 * Clockie m2 — Unit Tests for Version Mapping, Pinned Extension ID & ZIP Manifest Completeness
 *
 * Purpose:
 * - Verifies single-source-of-truth 4-part MV3 version derivation, pinned RSA-2048 Extension ID invariance,
 *   and 1-to-1 completeness between /public/extension/ files and /public/extension-manifest.json.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapVersionToMv3Numeric, mapVersionToPackageSemver } from '../scripts/sync-extension.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('mapVersionToMv3Numeric converts major.XYZ to 4-part MV3 numeric versions', () => {
  assert.equal(mapVersionToMv3Numeric('2.041'), '2.0.4.1');
  assert.equal(mapVersionToMv3Numeric('3.261'), '3.2.6.1');
  assert.equal(mapVersionToMv3Numeric('2.000'), '2.0.0.0');
  assert.equal(mapVersionToMv3Numeric('10.999'), '10.9.9.9');
});

test('mapVersionToMv3Numeric rejects malformed version strings', () => {
  assert.throws(() => mapVersionToMv3Numeric('2.04'), /Expected major\.XYZ/);
  assert.throws(() => mapVersionToMv3Numeric('2.0412'), /Expected major\.XYZ/);
  assert.throws(() => mapVersionToMv3Numeric('v2.041'), /Expected major\.XYZ/);
});

test('mapVersionToPackageSemver maps major.XYZ cleanly to semver', () => {
  assert.equal(mapVersionToPackageSemver('2.041'), '2.0.41');
  assert.equal(mapVersionToPackageSemver('2.001'), '2.0.1');
});

test('manifest.json matches version.json and preserves the permanent Extension ID', () => {
  const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'version.json'), 'utf8'));
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/extension/manifest.json'), 'utf8'),
  );

  assert.equal(manifest.version_name, versionJson.version);
  assert.equal(manifest.version, mapVersionToMv3Numeric(versionJson.version));

  const keyBytes = Buffer.from(manifest.key, 'base64');
  const digest = crypto.createHash('sha256').update(keyBytes).digest().subarray(0, 16);
  let extensionId = '';
  for (const b of digest) {
    extensionId += String.fromCharCode(97 + ((b >> 4) & 0x0f)) + String.fromCharCode(97 + (b & 0x0f));
  }
  assert.equal(extensionId, 'fomfpjcpjeffhlepkaefcojedggajggi');
});

test('extension-manifest.json lists every file inside public/extension/', () => {
  const extDir = path.join(ROOT_DIR, 'public/extension');
  const index = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'public/extension-manifest.json'), 'utf8'));
  const indexedPaths = index.files.map((f) => f.path).sort();

  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(path.relative(extDir, full).split(path.sep).join('/'));
    }
    return out.sort();
  }

  assert.deepEqual(indexedPaths, walk(extDir));
});
