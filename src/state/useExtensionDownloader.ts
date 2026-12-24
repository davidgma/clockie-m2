/**
 * Clockie m2 — Thin Downloader Hook (Hooks Layer)
 *
 * Purpose:
 * - Bridges ExtensionArchiveService and DeployScriptService into React state for metadata loading,
 *   ZIP archive download, and Bash deploy script download actions.
 */

import {useCallback, useEffect, useState} from 'react';
import {
  formatOAuthRedirectUri,
  PINNED_EXTENSION_ID,
  type ExtensionMetadata,
} from '../shared/extensionId';
import {
  APP_VERSION,
  buildDeployScriptFilename,
  buildExtensionZipFilename,
} from '../shared/version';
import {useAppServices} from './ServicesContext';

export interface DownloaderViewModel {
  metadata: ExtensionMetadata;
  redirectUri: string;
  zipFilename: string;
  deployScriptFilename: string;
  isZipping: boolean;
  downloadError: string | null;
  downloadZip: () => Promise<void>;
  downloadDeployScript: () => void;
}

const INITIAL_METADATA: ExtensionMetadata = {
  name: 'Clockie m2',
  version: APP_VERSION,
  extensionId: PINNED_EXTENSION_ID,
  fileCount: 0,
};

export function useExtensionDownloader(): DownloaderViewModel {
  const {archiveService, deployScriptService} = useAppServices();
  const [metadata, setMetadata] = useState<ExtensionMetadata>(INITIAL_METADATA);
  const [isZipping, setIsZipping] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    archiveService
      .loadMetadata()
      .then((loaded) => {
        if (active) {
          setMetadata(loaded);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          console.warn('Clockie m2 metadata refresh failed, using fallback metadata:', error);
        }
      });

    return () => {
      active = false;
    };
  }, [archiveService]);

  const downloadZip = useCallback(async () => {
    setIsZipping(true);
    setDownloadError(null);
    try {
      await archiveService.downloadExtensionZip(metadata.version);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Unable to build the extension zip archive.';
      setDownloadError(message);
    } finally {
      setIsZipping(false);
    }
  }, [archiveService, metadata.version]);

  const downloadDeployScript = useCallback(() => {
    setDownloadError(null);
    try {
      deployScriptService.downloadDeployScript();
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Unable to prepare the deployment script.';
      setDownloadError(message);
    }
  }, [deployScriptService]);

  const scriptDescriptor = deployScriptService.getDescriptor();

  return {
    metadata,
    redirectUri: formatOAuthRedirectUri(metadata.extensionId),
    zipFilename: buildExtensionZipFilename(metadata.version),
    deployScriptFilename: scriptDescriptor.filename || buildDeployScriptFilename(),
    isZipping,
    downloadError,
    downloadZip,
    downloadDeployScript,
  };
}
