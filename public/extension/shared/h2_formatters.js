/**
 * Clockie m2 — Clockie H2 Entry Parsing & Display Formatters (Shared Pure Edge Helpers)
 *
 * Purpose:
 * - Normalizes Clockie H2 folder-listing payloads into sorted folder/file entries and formats
 *   file sizes and timestamps for UI rendering without side effects.
 */

export function extractH2Entries(res, baseFolderPath) {
  const combinedFoldersAndFiles =
    res && (Array.isArray(res.folders) || Array.isArray(res.files))
      ? [...(Array.isArray(res.folders) ? res.folders : []), ...(Array.isArray(res.files) ? res.files : [])]
      : null;

  const rawList =
    (Array.isArray(res && res.items) && res.items) ||
    (Array.isArray(res && res.entries) && res.entries) ||
    (Array.isArray(res && res.children) && res.children) ||
    (Array.isArray(res && res.nodes) && res.nodes) ||
    (res && res.tree && Array.isArray(res.tree.children) && res.tree.children) ||
    combinedFoldersAndFiles ||
    [];

  return rawList
    .map((item) => {
      const rawType = (item.itemType || item.type || '').toLowerCase();
      const isFolder =
        rawType === 'folder' || rawType === 'directory' || rawType === 'dir' || Boolean(item.isFolder);
      const name = item.name || (item.relativePath ? item.relativePath.split('/').pop() : '');
      const relPath =
        typeof item.relativePath === 'string'
          ? item.relativePath.replace(/^\/+/, '')
          : baseFolderPath
            ? `${baseFolderPath}/${name}`
            : name;

      return {
        isFolder,
        name,
        relativePath: relPath,
        fileId: item.fileId || item.id || undefined,
        folderId: item.folderId || item.id || undefined,
        sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : null,
        modifiedMs: typeof item.modifiedMs === 'number' ? item.modifiedMs : null,
        revision: item.revision || null,
      };
    })
    .filter((entry) => Boolean(entry.name))
    .sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
}

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatModifiedTime(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '';
  return new Date(ms).toLocaleString();
}
