/**
 * Clockie m2 — Extension Archive & Metadata Service (Infrastructure Layer)
 *
 * Purpose:
 * - Encapsulates external I/O (fetching extension assets with bounded concurrency, SHA-256 Extension ID derivation,
 *   DEFLATE ZIP packaging via JSZip, and browser blob download lifecycle with dispose() cleanup).
 */

import JSZip from 'jszip';
import {ArchiveBuildError, NetworkError} from '../shared/errors';
import {
  decodeBase64ToBytes,
  digestBytesToExtensionId,
  parseExtensionFileIndex,
  PINNED_EXTENSION_ID,
  type ExtensionFileIndex,
  type ExtensionManifestFileEntry,
  type ExtensionMetadata,
} from '../shared/extensionId';
import {APP_VERSION, buildExtensionZipFilename} from '../shared/version';

export interface IExtensionArchiveService {
  loadMetadata(): Promise<ExtensionMetadata>;
  downloadExtensionZip(version: string): Promise<void>;
  dispose(): void;
}

const DEFAULT_FETCH_CONCURRENCY = 6;

export class ExtensionArchiveService implements IExtensionArchiveService {
  private readonly activeRevokeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Loads /extension/manifest.json and /extension-manifest.json, verifying the permanent Extension ID via Web Crypto.
   */
  async loadMetadata(): Promise<ExtensionMetadata> {
    const [manifestRes, indexRes] = await Promise.all([
      fetch('/extension/manifest.json', {cache: 'no-cache'}),
      fetch('/extension-manifest.json', {cache: 'no-cache'}),
    ]);

    if (!manifestRes.ok) {
      throw new NetworkError('Unable to load /extension/manifest.json.', manifestRes.status);
    }

    const manifest = (await manifestRes.json()) as {
      name?: string;
      version?: string;
      version_name?: string;
      key?: string;
    };

    let fileCount = 0;
    if (indexRes.ok) {
      const parsedIndex = parseExtensionFileIndex(await indexRes.json());
      fileCount = parsedIndex.files.length;
    }

    const derivedId = manifest.key
      ? await this.deriveExtensionId(manifest.key)
      : PINNED_EXTENSION_ID;

    return {
      name: manifest.name || 'Clockie m2',
      version: manifest.version_name || manifest.version || APP_VERSION,
      extensionId: derivedId,
      fileCount,
    };
  }

  /**
   * Fetches every file listed in /extension-manifest.json using bounded concurrency, packs a DEFLATE ZIP,
   * and triggers a browser download named <zipBaseName>_v{version}.zip.
   */
  async downloadExtensionZip(version: string): Promise<void> {
    const index = await this.loadFileIndex();
    const blob = await this.buildZipBlob(index.files);
    const resolvedVersion = version || index.version || APP_VERSION;
    this.triggerBrowserDownload(blob, buildExtensionZipFilename(resolvedVersion));
  }

  /**
   * Revokes any pending object URLs and clears timers when the app unmounts.
   */
  dispose(): void {
    for (const [objectUrl, timerId] of this.activeRevokeTimers.entries()) {
      clearTimeout(timerId);
      URL.revokeObjectURL(objectUrl);
    }
    this.activeRevokeTimers.clear();
  }

  private async deriveExtensionId(base64Key: string): Promise<string> {
    const keyBytes = decodeBase64ToBytes(base64Key);
    const hashBuffer = await crypto.subtle.digest('SHA-256', keyBytes.buffer as ArrayBuffer);
    return digestBytesToExtensionId(new Uint8Array(hashBuffer));
  }

  private async loadFileIndex(): Promise<ExtensionFileIndex> {
    const res = await fetch('/extension-manifest.json', {cache: 'no-cache'});
    if (!res.ok) {
      throw new NetworkError('Failed to load /extension-manifest.json.', res.status);
    }
    return parseExtensionFileIndex(await res.json());
  }

  /**
   * Downloads extension files in bounded concurrent batches (Promise.allSettled) to avoid saturating connections
   * while surfacing any missing or failed files clearly.
   */
  private async buildZipBlob(files: ExtensionManifestFileEntry[]): Promise<Blob> {
    const zip = new JSZip();
    const failedPaths: string[] = [];

    for (let offset = 0; offset < files.length; offset += DEFAULT_FETCH_CONCURRENCY) {
      const batch = files.slice(offset, offset + DEFAULT_FETCH_CONCURRENCY);
      const settled = await Promise.allSettled(
        batch.map(async (entry) => {
          const res = await fetch(`/extension/${entry.path}`, {cache: 'no-cache'});
          if (!res.ok) {
            throw new NetworkError(`HTTP ${res.status} loading /extension/${entry.path}`, res.status);
          }
          const payload = entry.binary ? await res.arrayBuffer() : await res.text();
          return {path: entry.path, payload};
        }),
      );

      for (let i = 0; i < settled.length; i++) {
        const outcome = settled[i];
        if (outcome.status === 'fulfilled') {
          zip.file(outcome.value.path, outcome.value.payload);
        } else {
          failedPaths.push(batch[i].path);
        }
      }
    }

    if (failedPaths.length > 0) {
      throw new ArchiveBuildError(
        `Failed to package ${failedPaths.length} extension file(s): ${failedPaths.slice(0, 3).join(', ')}`,
        failedPaths,
      );
    }

    return zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: {level: 6},
    });
  }

  private triggerBrowserDownload(blob: Blob, filename: string): void {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    // Defer revocation briefly so browsers finish initiating the blob download cleanly.
    const timerId = setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      this.activeRevokeTimers.delete(objectUrl);
    }, 1000);
    this.activeRevokeTimers.set(objectUrl, timerId);
  }
}
