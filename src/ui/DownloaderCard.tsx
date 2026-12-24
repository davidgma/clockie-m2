/**
 * Clockie m2 — Extension Download Card (Declarative UI Layer)
 *
 * Purpose:
 * - Purely declarative React view displaying extension version, permanent Extension ID, OAuth redirect URI,
 *   the blue Download .zip button, and the green Bash deploy script download button.
 */

import {Download, Terminal} from 'lucide-react';
import {useExtensionDownloader} from '../state/useExtensionDownloader';

export function DownloaderCard() {
  const {
    metadata,
    redirectUri,
    zipFilename,
    deployScriptFilename,
    isZipping,
    downloadError,
    downloadZip,
    downloadDeployScript,
  } = useExtensionDownloader();

  return (
    <main className="min-h-screen bg-white text-slate-900 flex items-center justify-center p-6">
      <section className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="flex items-center gap-4">
          <img
            src="/extension/N4.svg"
            alt="Clockie m2 icon"
            className="w-12 h-12 shrink-0"
          />
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">{metadata.name}</h1>
            <p className="text-sm text-slate-600">
              Version {metadata.version}
              {metadata.fileCount > 0 ? ` · ${metadata.fileCount} files` : ''}
            </p>
          </div>
        </div>

        <dl className="space-y-4 text-sm border-t border-b border-slate-200 py-5">
          <div>
            <dt className="text-slate-500 font-medium mb-1">Extension ID</dt>
            <dd className="font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 break-all">
              {metadata.extensionId}
            </dd>
          </div>

          <div>
            <dt className="text-slate-500 font-medium mb-1">OAuth redirect URI</dt>
            <dd className="font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 break-all">
              {redirectUri}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={downloadZip}
            disabled={isZipping}
            title={`Download ${zipFilename}`}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium px-5 py-2.5 text-sm transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isZipping ? 'Preparing .zip...' : `Download .zip (${zipFilename})`}
          </button>

          <button
            type="button"
            onClick={downloadDeployScript}
            title={`Download ${deployScriptFilename}`}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium px-5 py-2.5 text-sm transition-colors cursor-pointer"
          >
            <Terminal className="w-4 h-4" />
            {`Download deploy script (${deployScriptFilename})`}
          </button>

          {downloadError && (
            <p className="text-sm text-red-600" role="alert">
              {downloadError}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
