/**
 * Clockie m2 — Extension Downloader SPA Main Entry Point
 * Copyright (C) 2026 David Ma
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Main Use Cases:
 * - Displays the permanent Chrome Extension ID and OAuth redirect URI derived from manifest.json's pinned RSA-2048 key.
 * - Packages all files from /public/extension/ into a versioned, DEFLATE-compressed ZIP archive for local Chrome installation.
 *
 * Official Documentation Links (Downloader SPA Core Technologies):
 * - React 19: https://react.dev/reference/react
 * - TypeScript: https://www.typescriptlang.org/docs/
 * - Vite: https://vite.dev/guide/
 * - Tailwind CSS v4: https://tailwindcss.com/docs/installation/using-vite
 * - JSZip: https://stuk.github.io/jszip/
 * - Web Crypto API (SHA-256): https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest
 * - Chrome MV3 Manifest "key" & Extension IDs: https://developer.chrome.com/docs/extensions/reference/manifest/key
 */

import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
