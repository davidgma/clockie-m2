/**
 * Clockie m2 — Pure Extension Metadata & ID Formatting Helpers
 *
 * Purpose:
 * - Pure edge helpers for validating manifest/index JSON boundaries and formatting Chrome Extension IDs and OAuth redirect URIs.
 */

import {ValidationError} from './errors';
import {APP_VERSION} from './version';

export interface ExtensionMetadata {
  name: string;
  version: string;
  extensionId: string;
  fileCount: number;
}

export interface ExtensionManifestFileEntry {
  path: string;
  binary: boolean;
}

export interface ExtensionFileIndex {
  version: string;
  mv3Version: string;
  files: ExtensionManifestFileEntry[];
}

export const PINNED_EXTENSION_ID = 'fomfpjcpjeffhlepkaefcojedggajggi';

/**
 * Decodes a Base64 SPKI DER public key string into raw bytes for SHA-256 hashing.
 */
export function decodeBase64ToBytes(base64Key: string): Uint8Array {
  const trimmed = base64Key.trim();
  if (!trimmed) {
    throw new ValidationError('Manifest public key must be a non-empty Base64 string.');
  }
  const binaryString = atob(trimmed);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Converts the first 16 bytes of a SHA-256 digest into Chrome's 32-character a..p Extension ID.
 */
export function digestBytesToExtensionId(hashBytes: Uint8Array): string {
  if (hashBytes.length < 16) {
    throw new ValidationError('SHA-256 digest must contain at least 16 bytes.');
  }
  let extensionId = '';
  for (let i = 0; i < 16; i++) {
    const byte = hashBytes[i];
    const highNibble = (byte >> 4) & 0x0f;
    const lowNibble = byte & 0x0f;
    extensionId += String.fromCharCode(97 + highNibble) + String.fromCharCode(97 + lowNibble);
  }
  return extensionId;
}

export function formatOAuthRedirectUri(extensionId: string): string {
  return `https://${extensionId}.chromiumapp.org/`;
}

/**
 * Validates the parsed JSON returned by /extension-manifest.json at the network boundary.
 */
export function parseExtensionFileIndex(raw: unknown): ExtensionFileIndex {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Extension file index payload is not an object.');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    throw new ValidationError('Extension file index contains no files.');
  }

  const files: ExtensionManifestFileEntry[] = [];
  for (const item of obj.files) {
    if (!item || typeof item !== 'object') {
      throw new ValidationError('Malformed entry inside extension file index.');
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.path !== 'string' || !entry.path.trim() || entry.path.includes('..')) {
      throw new ValidationError(`Invalid extension file path: ${String(entry.path)}`);
    }
    files.push({
      path: entry.path,
      binary: Boolean(entry.binary),
    });
  }

  return {
    version: typeof obj.version === 'string' && obj.version.trim() ? obj.version : APP_VERSION,
    mv3Version: typeof obj.mv3Version === 'string' ? obj.mv3Version : '',
    files,
  };
}
