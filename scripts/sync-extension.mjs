/**
 * Clockie m2 — Extension Version Sync, Module Emitter & ZIP Manifest Generator
 *
 * Purpose:
 * - Reads the single source of truth version from /version.json and derives Chrome MV3's 4-part numeric version.
 * - Updates public/extension/manifest.json (preserving its pinned RSA-2048 key) and package.json.
 * - Copies native ES modules from extension-src/ (when present) into public/extension/ and bundles the classic content script.
 * - Generates public/extension-manifest.json so the ZIP downloader always packages every file in public/extension/.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const VERSION_FILE = path.join(ROOT_DIR, 'version.json');
const PACKAGE_FILE = path.join(ROOT_DIR, 'package.json');
const EXT_SRC_DIR = path.join(ROOT_DIR, 'extension-src');
const EXT_DIST_DIR = path.join(ROOT_DIR, 'public', 'extension');
const EXT_MANIFEST_FILE = path.join(EXT_DIST_DIR, 'manifest.json');
const ZIP_INDEX_FILE = path.join(ROOT_DIR, 'public', 'extension-manifest.json');

const BINARY_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.wasm']);

/**
 * Maps a human-readable 3-decimal version string (major.XYZ) to Chrome MV3's 4-part numeric version (major.X.Y.Z).
 * Example: "2.041" -> "2.0.4.1", "3.261" -> "3.2.6.1".
 */
export function mapVersionToMv3Numeric(versionString) {
  if (typeof versionString !== 'string') {
    throw new Error('Version must be a string in major.XYZ format.');
  }
  const match = versionString.trim().match(/^(\d+)\.(\d)(\d)(\d)$/);
  if (!match) {
    throw new Error(`Invalid version "${versionString}". Expected major.XYZ (3 minor digits, e.g. 2.041).`);
  }
  const [, major, d1, d2, d3] = match;
  return `${Number(major)}.${Number(d1)}.${Number(d2)}.${Number(d3)}`;
}

/**
 * Maps major.XYZ to valid semver major.0.XYZ (without leading zeros on the patch segment) for package.json.
 * Example: "2.041" -> "2.0.41".
 */
export function mapVersionToPackageSemver(versionString) {
  const match = String(versionString).trim().match(/^(\d+)\.(\d{3})$/);
  if (!match) {
    throw new Error(`Invalid version "${versionString}". Expected major.XYZ.`);
  }
  return `${Number(match[1])}.0.${Number(match[2])}`;
}

/**
 * Recursively lists every file inside a directory as POSIX-style relative paths.
 */
function walkFiles(baseDir, currentDir = baseDir) {
  const results = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(baseDir, absPath));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, absPath).split(path.sep).join('/');
      results.push(rel);
    }
  }
  return results.sort();
}

/**
 * Synchronizes native ES-module folders from extension-src/ into public/extension/
 * and compiles the classic content script bundle (unminified IIFE) when extension-src/content exists.
 */
async function syncExtensionSources() {
  if (!fs.existsSync(EXT_SRC_DIR)) {
    return;
  }

  // Copy native ES-module directories (shared/, services/, ui/) cleanly so deleted source modules do not linger.
  const moduleDirs = ['shared', 'services', 'ui'];
  for (const dirName of moduleDirs) {
    const srcSubdir = path.join(EXT_SRC_DIR, dirName);
    const dstSubdir = path.join(EXT_DIST_DIR, dirName);
    if (fs.existsSync(srcSubdir)) {
      fs.rmSync(dstSubdir, { recursive: true, force: true });
      fs.cpSync(srcSubdir, dstSubdir, { recursive: true, force: true });
    }
  }

  // Copy top-level ES-module entry files (e.g. combined.js, offscreen.js) if present in extension-src/.
  for (const entryName of ['combined.js', 'offscreen.js']) {
    const srcFile = path.join(EXT_SRC_DIR, entryName);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(EXT_DIST_DIR, entryName));
    }
  }

  // Copy root GPLv3 LICENSE and THIRD-PARTY-NOTICES.txt into the extension bundle so every ZIP is self-contained.
  for (const legalFile of ['LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
    const srcLegal = path.join(ROOT_DIR, legalFile);
    if (fs.existsSync(srcLegal)) {
      fs.copyFileSync(srcLegal, path.join(EXT_DIST_DIR, legalFile));
    }
  }

  // Bundle the classic content script entry into a single readable, self-contained ES6-class IIFE file.
  const contentEntry = path.join(EXT_SRC_DIR, 'content', 'timestamp_shortcut_entry.js');
  if (fs.existsSync(contentEntry)) {
    const { build } = await import('vite');
    await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        emptyOutDir: false,
        outDir: EXT_DIST_DIR,
        minify: false,
        sourcemap: false,
        lib: {
          entry: contentEntry,
          name: 'ClockieContentScript',
          formats: ['iife'],
          fileName: () => 'timestamp_shortcut.js',
        },
      },
    });
  }
}

export async function runSync() {
  const versionPayload = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
  const versionName = String(versionPayload.version || '').trim();
  const mv3Version = mapVersionToMv3Numeric(versionName);
  const pkgSemver = mapVersionToPackageSemver(versionName);

  // Sync extension sources before indexing files.
  await syncExtensionSources();

  // Update public/extension/manifest.json while preserving the pinned RSA-2048 "key" verbatim.
  const manifest = JSON.parse(fs.readFileSync(EXT_MANIFEST_FILE, 'utf8'));
  manifest.version = mv3Version;
  manifest.version_name = versionName;
  fs.writeFileSync(EXT_MANIFEST_FILE, `${JSON.stringify(manifest, null, '\t')}\n`, 'utf8');

  // Keep package.json version aligned with version.json.
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_FILE, 'utf8'));
  if (pkg.version !== pkgSemver) {
    pkg.version = pkgSemver;
    fs.writeFileSync(PACKAGE_FILE, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  }

  // Emit public/extension-manifest.json so the ZIP downloader dynamically packs every file in public/extension/.
  const relativePaths = walkFiles(EXT_DIST_DIR);
  const files = relativePaths.map((relPath) => ({
    path: relPath,
    binary: BINARY_EXTENSIONS.has(path.extname(relPath).toLowerCase()),
  }));

  const zipIndex = {
    version: versionName,
    mv3Version,
    files,
  };
  fs.writeFileSync(ZIP_INDEX_FILE, `${JSON.stringify(zipIndex, null, 2)}\n`, 'utf8');

  return zipIndex;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runSync()
    .then((result) => {
      console.log(
        `Synced Clockie m2 v${result.version} (MV3 ${result.mv3Version}) — ${result.files.length} extension files indexed.`,
      );
    })
    .catch((err) => {
      console.error('sync-extension failed:', err);
      process.exit(1);
    });
}
