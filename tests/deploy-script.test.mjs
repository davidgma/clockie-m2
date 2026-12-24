/**
 * Clockie m2 — Bash Deployment Script Syntax, Metadata & End-to-End Sandbox Tests (node:test)
 *
 * Purpose:
 * - Verifies Unix LF endings, single-source-of-truth metadata alignment between src/shared/version.ts
 *   and scripts/deploy-clockie-m2.sh, bash -n syntax validation, and full sandbox execution including
 *   version-first sorting, duplicate-suffix mtime tie-breaking, untouched source ZIPs, clean staging/sync
 *   (both rsync and fallback paths), and corrupted-archive protection.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts/deploy-clockie-m2.sh');
const VERSION_TS_PATH = path.join(ROOT_DIR, 'src/shared/version.ts');

async function writeZipFile(filePath, entries) {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content);
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(filePath, buffer);
}

test('scripts/deploy-clockie-m2.sh passes bash -n, uses Unix LF, and matches src/shared/version.ts metadata', () => {
  const scriptSrc = fs.readFileSync(SCRIPT_PATH, 'utf8');
  const versionTsSrc = fs.readFileSync(VERSION_TS_PATH, 'utf8');

  assert.equal(scriptSrc.includes('\r'), false, 'deploy script must use Unix LF line endings');
  assert.ok(scriptSrc.startsWith('#!/usr/bin/env bash\n'), 'must use #!/usr/bin/env bash');
  assert.ok(scriptSrc.includes('set -euo pipefail'), 'must enable strict bash mode');

  const expectedScriptVersion = versionTsSrc.match(/DEPLOY_SCRIPT_VERSION\s*=\s*'([^']+)'/)?.[1];
  const expectedTargetDir = versionTsSrc.match(/TARGET_DIRECTORY\s*=\s*'([^']+)'/)?.[1];
  const expectedZipBase = versionTsSrc.match(/ZIP_BASE_NAME\s*=\s*'([^']+)'/)?.[1];

  assert.equal(expectedScriptVersion, '1.000');
  assert.equal(expectedTargetDir, 'clockie-m2');
  assert.equal(expectedZipBase, 'clockie-m2');

  assert.equal(scriptSrc.match(/^DEPLOY_SCRIPT_VERSION="([^"]+)"$/m)?.[1], expectedScriptVersion);
  assert.equal(scriptSrc.match(/^targetDirectory="\$\{1:-([^}]+)\}"$/m)?.[1], expectedTargetDir);
  assert.equal(scriptSrc.match(/^zipBaseName="([^"]+)"$/m)?.[1], expectedZipBase);

  execFileSync('bash', ['-n', SCRIPT_PATH], { stdio: 'pipe' });
});

test('deploy-clockie-m2.sh end-to-end sandbox: version sort, mtime tie-break, untouched source ZIP, and clean sync', async () => {
  const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), 'clockie-m2-deploy-test-'));
  try {
    const downloadsDir = path.join(sandboxHome, 'pCloudDrive/2026/downloads');
    const targetBaseDir = path.join(sandboxHome, 'local/setup/chrome');
    const pcloudBaseDir = path.join(sandboxHome, 'pCloudDrive/2026/subjects/computers/setup/chrome');
    const targetDir = path.join(targetBaseDir, 'clockie-m2');
    const pcloudDir = path.join(pcloudBaseDir, 'clockie-m2');

    fs.mkdirSync(downloadsDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });
    fs.mkdirSync(pcloudDir, { recursive: true });

    // Seed stale files that must be removed on sync.
    fs.writeFileSync(path.join(targetDir, 'obsolete-local.txt'), 'old');
    fs.writeFileSync(path.join(pcloudDir, 'obsolete-pcloud.txt'), 'old');

    // Create 3 archives:
    // - 2.046 has the NEWEST mtime, but lower version -> must NOT win.
    // - 2.047 (1) has the same highest version as 2.047 and NEWER mtime -> MUST win!
    const oldVersionZip = path.join(downloadsDir, 'clockie-m2_v2.046.zip');
    const highOlderZip = path.join(downloadsDir, 'clockie-m2_v2.047.zip');
    const highNewerDupZip = path.join(downloadsDir, 'clockie-m2_v2.047 (1).zip');

    await writeZipFile(oldVersionZip, {
      'manifest.json': '{"version":"2.0.4.6"}',
      'marker.txt': 'from-2.046',
    });
    await writeZipFile(highOlderZip, {
      'manifest.json': '{"version":"2.0.4.7"}',
      'marker.txt': 'from-2.047-first',
    });
    await writeZipFile(highNewerDupZip, {
      'manifest.json': '{"version":"2.0.4.7"}',
      'marker.txt': 'from-2.047-dup-newest',
      'ui/popup_app.js': 'export const ok = true;\n',
    });

    // Set deterministic modification times (seconds since epoch).
    fs.utimesSync(highOlderZip, 1700000100, 1700000100);
    fs.utimesSync(highNewerDupZip, 1700000200, 1700000200);
    fs.utimesSync(oldVersionZip, 1700000900, 1700000900);

    const stdout = execFileSync('bash', [SCRIPT_PATH], {
      env: { ...process.env, HOME: sandboxHome },
      encoding: 'utf8',
    });

    assert.ok(stdout.includes('v1.000'), 'output should include deploy script version');
    assert.ok(stdout.includes('clockie-m2_v2.047 (1).zip'), 'should select highest version + newest mtime');
    assert.ok(stdout.includes(targetDir), 'output should include local destination path');
    assert.ok(stdout.includes(pcloudDir), 'output should include pCloud destination path');
    assert.ok(stdout.includes('marker.txt'), 'output should include ls -la listing');

    // Original ZIP archives must remain untouched in downloadsDir.
    assert.equal(fs.existsSync(oldVersionZip), true);
    assert.equal(fs.existsSync(highOlderZip), true);
    assert.equal(fs.existsSync(highNewerDupZip), true);

    // Neither destination may contain any .zip files or stale files.
    for (const dest of [targetDir, pcloudDir]) {
      const entries = fs.readdirSync(dest);
      assert.equal(entries.some((name) => name.endsWith('.zip')), false, `no .zip allowed in ${dest}`);
      assert.equal(fs.existsSync(path.join(dest, 'obsolete-local.txt')), false);
      assert.equal(fs.existsSync(path.join(dest, 'obsolete-pcloud.txt')), false);
      assert.equal(fs.readFileSync(path.join(dest, 'marker.txt'), 'utf8'), 'from-2.047-dup-newest');
      assert.equal(fs.existsSync(path.join(dest, 'ui/popup_app.js')), true);
    }

    // Corrupt higher-version archive must fail integrity check without touching existing valid files.
    const corruptZip = path.join(downloadsDir, 'clockie-m2_v2.099.zip');
    fs.writeFileSync(corruptZip, 'not-a-valid-zip');
    assert.throws(() => {
      execFileSync('bash', [SCRIPT_PATH], {
        env: { ...process.env, HOME: sandboxHome },
        stdio: 'pipe',
      });
    });
    assert.equal(fs.readFileSync(path.join(targetDir, 'marker.txt'), 'utf8'), 'from-2.047-dup-newest');
    assert.equal(fs.readFileSync(path.join(pcloudDir, 'marker.txt'), 'utf8'), 'from-2.047-dup-newest');
    fs.unlinkSync(corruptZip);

    // Verify fallback sync path when rsync is unavailable in PATH.
    const noRsyncBinDir = path.join(sandboxHome, 'bin-no-rsync');
    fs.mkdirSync(noRsyncBinDir, { recursive: true });
    for (const tool of ['bash', 'basename', 'stat', 'sort', 'unzip', 'mktemp', 'rm', 'mkdir', 'find', 'cp', 'ls']) {
      const resolved = execFileSync('which', [tool], { encoding: 'utf8' }).trim();
      fs.symlinkSync(resolved, path.join(noRsyncBinDir, tool));
    }
    fs.writeFileSync(path.join(targetDir, 'extra-stale.txt'), 'stale');
    execFileSync('bash', [SCRIPT_PATH], {
      env: { ...process.env, HOME: sandboxHome, PATH: noRsyncBinDir },
      stdio: 'pipe',
    });
    assert.equal(fs.existsSync(path.join(targetDir, 'extra-stale.txt')), false);
    assert.equal(fs.readFileSync(path.join(targetDir, 'marker.txt'), 'utf8'), 'from-2.047-dup-newest');
  } finally {
    fs.rmSync(sandboxHome, { recursive: true, force: true });
  }
});
