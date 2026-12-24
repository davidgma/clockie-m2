/**
 * Clockie m2 — Snippet Icon Picker Controller (Emoji, Lucide, URL Cache & Raw SVG)
 *
 * Purpose:
 * - Loads offline Unicode Emoji and Lucide SVG catalogs, preserves independent per-tab icon drafts,
 *   recolours Lucide grids in-place at 60fps, validates and caches external icon URLs offline,
 *   and sanitizes raw SVG markup in real time.
 */

import { DEFAULT_CLOCK_SVG_INNER } from '../shared/constants.js';
import { renderIconElement } from '../shared/icon_renderer.js';
import { normalizeIcon } from '../shared/snippet_model.js';
import { sanitizeIconUrl, sanitizeRawSvg } from '../shared/svg_sanitizer.js';

const DEFAULT_URL_STATUS_TIP =
  'Tip: Click "Fetch & cache" to embed the icon offline so it displays reliably on strict-CSP sites like Google Docs.';

const ALLOWED_CACHE_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

function encodeUtf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export class IconPickerController {
  constructor({ elements, onDraftChanged }) {
    this._els = elements;
    this._onDraftChanged = onDraftChanged;

    this._draftIcon = normalizeIcon({
      type: 'lucide',
      value: 'clock',
      color: '#2563EB',
      svgInner: DEFAULT_CLOCK_SVG_INNER,
    });
    this._tabDrafts = this._createDefaultTabDrafts(this._draftIcon);

    this._emojiCatalog = [];
    this._emojiFiltered = [];
    this._emojiVisibleLimit = 160;

    this._lucideCatalog = [];
    this._lucideByName = new Map();
    this._lucideFiltered = [];
    this._lucideVisibleLimit = 120;
  }

  _createDefaultTabDrafts(activeIcon) {
    const defaultLucideColor = activeIcon.type === 'lucide' ? activeIcon.color : '#2563EB';
    return {
      emoji:
        activeIcon.type === 'emoji'
          ? { ...activeIcon }
          : { type: 'emoji', value: '✨', color: '#2563EB', svgInner: '', cachedDataUrl: '' },
      lucide:
        activeIcon.type === 'lucide'
          ? { ...activeIcon }
          : {
              type: 'lucide',
              value: 'clock',
              color: defaultLucideColor,
              svgInner: (this._lucideByName.get('clock') && this._lucideByName.get('clock').s) || DEFAULT_CLOCK_SVG_INNER,
              cachedDataUrl: '',
            },
      url:
        activeIcon.type === 'url'
          ? { ...activeIcon }
          : { type: 'url', value: '', color: '#2563EB', svgInner: '', cachedDataUrl: '' },
      svg:
        activeIcon.type === 'svg'
          ? { ...activeIcon }
          : { type: 'svg', value: '', color: '#2563EB', svgInner: '', cachedDataUrl: '' },
    };
  }

  init() {
    this._els.iconTabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setActiveTab(btn.getAttribute('data-icon-tab'));
      });
    });

    this._els.emojiSearchInput.addEventListener('input', () => this._filterEmojis(true));
    this._els.emojiGroupSelect.addEventListener('change', () => this._filterEmojis(true));
    this._els.emojiLoadMoreBtn.addEventListener('click', () => {
      this._emojiVisibleLimit += 160;
      this._renderEmojiGrid();
    });

    this._els.lucideSearchInput.addEventListener('input', () => this._filterLucide(true));
    this._els.lucideLoadMoreBtn.addEventListener('click', () => {
      this._lucideVisibleLimit += 120;
      this._renderLucideGrid();
    });
    this._els.lucideColorPicker.addEventListener('input', (e) => this._applyLucideColor(e.target.value));
    this._els.lucideColorHex.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      const prefixed = raw.startsWith('#') ? raw : `#${raw}`;
      if (/^#[0-9A-Fa-f]{6}$/.test(prefixed)) {
        this._applyLucideColor(prefixed);
      }
    });
    this._els.lucideColorHex.addEventListener('blur', () => {
      this._els.lucideColorHex.value = this._els.lucideColorPicker.value.toUpperCase();
    });
    this._els.lucideSwatchButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.getAttribute('data-lucide-color');
        if (col) this._applyLucideColor(col);
      });
    });

    this._els.iconUrlInput.addEventListener('input', () => {
      const clean = sanitizeIconUrl(this._els.iconUrlInput.value);
      this._draftIcon = normalizeIcon({ type: 'url', value: clean, cachedDataUrl: '' });
      this._tabDrafts.url = { ...this._draftIcon };
      this._els.clearIconCacheBtn.hidden = true;
      this._els.iconUrlStatus.textContent = DEFAULT_URL_STATUS_TIP;
      this.refreshPreview();
      this._onDraftChanged();
    });

    this._els.cacheIconUrlBtn.addEventListener('click', () => this._handleCacheExternalUrl());
    this._els.clearIconCacheBtn.addEventListener('click', () => {
      this._draftIcon.cachedDataUrl = '';
      this._tabDrafts.url = { ...this._draftIcon };
      this._els.clearIconCacheBtn.hidden = true;
      this._els.iconUrlStatus.textContent = 'Offline cache cleared. Direct URL will be used.';
      this.refreshPreview();
      this._onDraftChanged();
    });

    this._els.iconRawSvgInput.addEventListener('input', () => {
      const sanitized = sanitizeRawSvg(this._els.iconRawSvgInput.value);
      if (sanitized.valid) {
        this._draftIcon = normalizeIcon({ type: 'svg', value: sanitized.svg });
        this._els.iconSvgStatus.textContent = 'Valid SVG markup (sanitized preview shown above).';
      } else {
        this._draftIcon = normalizeIcon({ type: 'svg', value: '' });
        this._els.iconSvgStatus.textContent = sanitized.error;
      }
      this._tabDrafts.svg = { ...this._draftIcon };
      this.refreshPreview();
      this._onDraftChanged();
    });
  }

  async loadCatalogs() {
    try {
      const [emojiRes, lucideRes] = await Promise.all([
        fetch(chrome.runtime.getURL('emoji-data.json')),
        fetch(chrome.runtime.getURL('lucide-data.json')),
      ]);

      if (emojiRes.ok) {
        this._emojiCatalog = await emojiRes.json();
      }
      if (lucideRes.ok) {
        this._lucideCatalog = await lucideRes.json();
        this._lucideByName = new Map();
        for (const item of this._lucideCatalog) {
          this._lucideByName.set(item.n, item);
        }
      }
    } catch (err) {
      console.error('Clockie m2 failed to load offline icon catalogs:', err);
    }

    this._filterEmojis(true);
    this._filterLucide(true);
  }

  getLucideSvgInner(iconName) {
    const entry = this._lucideByName.get(iconName);
    return entry ? entry.s : '';
  }

  loadFromSnippetIcon(rawIcon) {
    this._draftIcon = normalizeIcon(rawIcon);
    if (this._draftIcon.type === 'lucide' && !this._draftIcon.svgInner && this._lucideByName.has(this._draftIcon.value)) {
      this._draftIcon.svgInner = this._lucideByName.get(this._draftIcon.value).s;
    }

    this._tabDrafts = this._createDefaultTabDrafts(this._draftIcon);
    this._els.lucideColorPicker.value = this._tabDrafts.lucide.color;
    this._els.lucideColorHex.value = this._tabDrafts.lucide.color;
    this._els.iconUrlInput.value = this._tabDrafts.url.value;
    this._els.clearIconCacheBtn.hidden = !this._tabDrafts.url.cachedDataUrl;
    this._els.iconUrlStatus.textContent = this._tabDrafts.url.cachedDataUrl
      ? 'Cached offline as a data URL — works reliably on strict-CSP sites like Google Docs.'
      : DEFAULT_URL_STATUS_TIP;
    this._els.iconRawSvgInput.value = this._tabDrafts.svg.value;
    this._els.iconSvgStatus.textContent =
      'Paste valid SVG markup. Scripts and event attributes are automatically stripped for safety.';

    this.setActiveTab(this._draftIcon.type, { notify: false });
    this.refreshPreview();
  }

  getSnapshotPart() {
    return {
      type: this._draftIcon.type,
      value:
        this._draftIcon.type === 'url'
          ? this._els.iconUrlInput.value.trim()
          : this._draftIcon.type === 'svg'
            ? this._els.iconRawSvgInput.value.trim()
            : this._draftIcon.value,
      color: this._draftIcon.color,
      cachedDataUrl: this._draftIcon.cachedDataUrl || '',
    };
  }

  /**
   * Validates and resolves the active icon draft for saving.
   * Returns { valid, icon, error }.
   */
  resolveForSave() {
    const finalIcon = { ...this._draftIcon };
    if (finalIcon.type === 'svg') {
      const sanitized = sanitizeRawSvg(this._els.iconRawSvgInput.value);
      if (!sanitized.valid) {
        return { valid: false, error: sanitized.error };
      }
      finalIcon.value = sanitized.svg;
    } else if (finalIcon.type === 'url') {
      const cleanUrl = sanitizeIconUrl(this._els.iconUrlInput.value);
      if (!cleanUrl) {
        return { valid: false, error: 'Please enter a valid https:// or http:// icon URL.' };
      }
      finalIcon.value = cleanUrl;
    } else if (finalIcon.type === 'lucide') {
      const entry = this._lucideByName.get(finalIcon.value);
      if (entry) {
        finalIcon.svgInner = entry.s;
      }
    }
    return { valid: true, icon: normalizeIcon(finalIcon), error: '' };
  }

  refreshPreview() {
    this._els.iconPreviewSlot.innerHTML = '';
    this._els.iconPreviewSlot.appendChild(renderIconElement(document, this._draftIcon, 22));

    this._els.editorHeaderIcon.innerHTML = '';
    this._els.editorHeaderIcon.appendChild(renderIconElement(document, this._draftIcon, 24));

    if (this._draftIcon.type === 'emoji') {
      this._els.iconPreviewLabel.textContent = `Emoji: ${this._draftIcon.value || '✨'}`;
    } else if (this._draftIcon.type === 'lucide') {
      this._els.iconPreviewLabel.textContent = `Lucide: ${this._draftIcon.value || 'clock'} (${this._draftIcon.color})`;
    } else if (this._draftIcon.type === 'url') {
      this._els.iconPreviewLabel.textContent = this._draftIcon.cachedDataUrl
        ? 'External URL (cached offline)'
        : 'External URL';
    } else if (this._draftIcon.type === 'svg') {
      this._els.iconPreviewLabel.textContent = 'Custom raw SVG';
    }
  }

  setActiveTab(tabName, { notify = true } = {}) {
    if (this._draftIcon && this._draftIcon.type && this._tabDrafts[this._draftIcon.type]) {
      this._tabDrafts[this._draftIcon.type] = { ...this._draftIcon };
    }

    this._els.iconTabButtons.forEach((btn) => {
      const active = btn.getAttribute('data-icon-tab') === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    this._els.iconPaneEmoji.hidden = tabName !== 'emoji';
    this._els.iconPaneLucide.hidden = tabName !== 'lucide';
    this._els.iconPaneUrl.hidden = tabName !== 'url';
    this._els.iconPaneSvg.hidden = tabName !== 'svg';

    if (this._draftIcon.type !== tabName) {
      if (tabName === 'emoji') {
        this._draftIcon = normalizeIcon(this._tabDrafts.emoji || { type: 'emoji', value: '✨' });
      } else if (tabName === 'lucide') {
        const savedLucide = this._tabDrafts.lucide || { type: 'lucide', value: 'clock', color: '#2563EB' };
        const chosen = this._lucideByName.get(savedLucide.value) || this._lucideByName.get('clock');
        const activeColor = /^#[0-9A-Fa-f]{6}$/.test(savedLucide.color)
          ? savedLucide.color.toUpperCase()
          : (this._els.lucideColorPicker.value || '#2563EB').toUpperCase();
        this._els.lucideColorPicker.value = activeColor;
        this._els.lucideColorHex.value = activeColor;
        this._draftIcon = normalizeIcon({
          type: 'lucide',
          value: chosen ? chosen.n : savedLucide.value || 'clock',
          color: activeColor,
          svgInner: (chosen && chosen.s) || savedLucide.svgInner || DEFAULT_CLOCK_SVG_INNER,
        });
      } else if (tabName === 'url') {
        const savedUrl = this._tabDrafts.url || { type: 'url', value: '', cachedDataUrl: '' };
        this._draftIcon = normalizeIcon({
          type: 'url',
          value: this._els.iconUrlInput.value.trim() || savedUrl.value,
          cachedDataUrl: savedUrl.cachedDataUrl || '',
        });
        this._els.clearIconCacheBtn.hidden = !this._draftIcon.cachedDataUrl;
      } else if (tabName === 'svg') {
        const savedSvg = this._tabDrafts.svg || { type: 'svg', value: '' };
        this._draftIcon = normalizeIcon({
          type: 'svg',
          value: this._els.iconRawSvgInput.value.trim() || savedSvg.value,
        });
      }
      this.refreshPreview();
      if (notify) this._onDraftChanged();
    }

    if (tabName === 'emoji') {
      this._updateEmojiSelectionHighlight();
    } else if (tabName === 'lucide') {
      this._updateLucideGridColors(this._els.lucideColorPicker.value);
      this._updateLucideSelectionHighlight();
    }
  }

  _filterEmojis(resetLimit = true) {
    if (resetLimit) this._emojiVisibleLimit = 160;
    const query = this._els.emojiSearchInput.value.trim().toLowerCase();
    const groupVal = this._els.emojiGroupSelect.value;
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

    this._emojiFiltered = this._emojiCatalog.filter((item) => {
      if (groupVal !== 'all' && String(item.g) !== groupVal) return false;
      if (tokens.length === 0) return true;
      const haystack = `${item.n} ${item.t}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });

    this._renderEmojiGrid();
  }

  _updateEmojiSelectionHighlight() {
    const selectedChar = this._draftIcon.type === 'emoji' ? this._draftIcon.value : '';
    this._els.emojiGrid.querySelectorAll('.icon-cell').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.getAttribute('data-emoji') === selectedChar);
    });
  }

  _renderEmojiGrid() {
    const prevScrollTop = this._els.emojiGrid.scrollTop;
    this._els.emojiGrid.innerHTML = '';
    const slice = this._emojiFiltered.slice(0, this._emojiVisibleLimit);
    const frag = document.createDocumentFragment();

    for (const item of slice) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-cell';
      btn.setAttribute('data-emoji', item.c);
      if (this._draftIcon.type === 'emoji' && this._draftIcon.value === item.c) {
        btn.classList.add('is-selected');
      }
      btn.textContent = item.c;
      btn.title = item.n;
      btn.setAttribute('aria-label', item.n);
      btn.addEventListener('click', () => {
        this._draftIcon = normalizeIcon({ type: 'emoji', value: item.c });
        this._tabDrafts.emoji = { ...this._draftIcon };
        this.refreshPreview();
        this._updateEmojiSelectionHighlight();
        this._onDraftChanged();
      });
      frag.appendChild(btn);
    }

    this._els.emojiGrid.appendChild(frag);
    this._els.emojiGrid.scrollTop = prevScrollTop;
    this._els.emojiCountText.textContent = `Showing ${slice.length} of ${this._emojiFiltered.length} emojis`;
    this._els.emojiLoadMoreBtn.hidden = slice.length >= this._emojiFiltered.length;
  }

  _filterLucide(resetLimit = true) {
    if (resetLimit) this._lucideVisibleLimit = 120;
    const query = this._els.lucideSearchInput.value.trim().toLowerCase();
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

    this._lucideFiltered = this._lucideCatalog.filter((item) => {
      if (tokens.length === 0) return true;
      const haystack = `${item.n} ${item.t}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });

    this._renderLucideGrid();
  }

  _updateLucideSelectionHighlight() {
    const selectedName = this._draftIcon.type === 'lucide' ? this._draftIcon.value : '';
    this._els.lucideGrid.querySelectorAll('.icon-cell').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.getAttribute('data-lucide') === selectedName);
    });
  }

  _updateLucideGridColors(hexColor) {
    const clean = /^#[0-9A-Fa-f]{6}$/.test(hexColor) ? hexColor.toUpperCase() : '#2563EB';
    this._els.lucideGrid.querySelectorAll('svg').forEach((svg) => {
      svg.setAttribute('stroke', clean);
    });
  }

  _renderLucideGrid() {
    const prevScrollTop = this._els.lucideGrid.scrollTop;
    this._els.lucideGrid.innerHTML = '';
    const slice = this._lucideFiltered.slice(0, this._lucideVisibleLimit);
    const activeColor = /^#[0-9A-Fa-f]{6}$/.test(this._els.lucideColorPicker.value)
      ? this._els.lucideColorPicker.value.toUpperCase()
      : '#2563EB';

    const frag = document.createDocumentFragment();
    for (const item of slice) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-cell';
      btn.setAttribute('data-lucide', item.n);
      if (this._draftIcon.type === 'lucide' && this._draftIcon.value === item.n) {
        btn.classList.add('is-selected');
      }
      btn.title = item.n;
      btn.setAttribute('aria-label', item.n);
      btn.appendChild(
        renderIconElement(
          document,
          { type: 'lucide', value: item.n, color: activeColor, svgInner: item.s },
          20,
        ),
      );
      btn.addEventListener('click', () => {
        const currentColor = /^#[0-9A-Fa-f]{6}$/.test(this._els.lucideColorPicker.value)
          ? this._els.lucideColorPicker.value.toUpperCase()
          : '#2563EB';
        this._draftIcon = normalizeIcon({
          type: 'lucide',
          value: item.n,
          color: currentColor,
          svgInner: item.s,
        });
        this._tabDrafts.lucide = { ...this._draftIcon };
        this.refreshPreview();
        this._updateLucideSelectionHighlight();
        this._onDraftChanged();
      });
      frag.appendChild(btn);
    }

    this._els.lucideGrid.appendChild(frag);
    this._els.lucideGrid.scrollTop = prevScrollTop;
    this._els.lucideCountText.textContent = `Showing ${slice.length} of ${this._lucideFiltered.length} Lucide icons`;
    this._els.lucideLoadMoreBtn.hidden = slice.length >= this._lucideFiltered.length;
  }

  _applyLucideColor(hex) {
    const clean = hex.toUpperCase();
    this._els.lucideColorPicker.value = clean;
    this._els.lucideColorHex.value = clean;
    this._tabDrafts.lucide.color = clean;
    if (this._draftIcon.type === 'lucide') {
      this._draftIcon.color = clean;
      this.refreshPreview();
      this._onDraftChanged();
    }
    this._updateLucideGridColors(clean);
  }

  async _handleCacheExternalUrl() {
    const cleanUrl = sanitizeIconUrl(this._els.iconUrlInput.value);
    if (!cleanUrl) {
      this._els.iconUrlStatus.textContent = 'Enter a valid https:// or http:// icon URL first.';
      return;
    }

    this._els.cacheIconUrlBtn.disabled = true;
    this._els.iconUrlStatus.textContent = 'Fetching icon...';
    try {
      const response = await fetch(cleanUrl);
      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }
      const blob = await response.blob();
      if (blob.size === 0) throw new Error('Server returned an empty file.');
      if (blob.size > 256 * 1024) {
        throw new Error('Icon file is larger than 256 KB. Please choose a smaller icon.');
      }

      const rawMime = (blob.type || '').split(';')[0].trim().toLowerCase();
      const looksLikeSvgUrl = /\.svg(\?|#|$)/i.test(cleanUrl);
      let dataUrl = '';

      if (
        rawMime === 'image/svg+xml' ||
        (looksLikeSvgUrl && (!rawMime || rawMime === 'text/plain' || rawMime === 'application/octet-stream'))
      ) {
        const svgText = await blob.text();
        const sanitized = sanitizeRawSvg(svgText);
        if (!sanitized.valid) throw new Error('Fetched SVG is not valid SVG markup.');
        dataUrl = `data:image/svg+xml;base64,${encodeUtf8ToBase64(sanitized.svg)}`;
      } else if (ALLOWED_CACHE_IMAGE_TYPES.has(rawMime)) {
        dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to encode icon data.'));
          reader.readAsDataURL(blob);
        });
      } else {
        throw new Error(
          `URL returned unsupported content type (${rawMime || 'unknown'}). Expected PNG, SVG, WebP, GIF, JPEG, or ICO.`,
        );
      }

      const nextIcon = normalizeIcon({ type: 'url', value: cleanUrl, cachedDataUrl: dataUrl });
      if (!nextIcon.cachedDataUrl) {
        throw new Error('Fetched icon did not pass safety validation for offline caching.');
      }

      this._draftIcon = nextIcon;
      this._tabDrafts.url = { ...this._draftIcon };
      this._els.clearIconCacheBtn.hidden = false;
      this._els.iconUrlStatus.textContent =
        'Cached offline as a data URL — ready for Google Docs and all sites.';
      this.refreshPreview();
      this._onDraftChanged();
    } catch (err) {
      this._draftIcon = normalizeIcon({ type: 'url', value: cleanUrl, cachedDataUrl: '' });
      this._tabDrafts.url = { ...this._draftIcon };
      this._els.clearIconCacheBtn.hidden = true;
      this._els.iconUrlStatus.textContent = `Could not cache offline (${err && err.message ? err.message : 'CORS blocked'}). Direct URL will still be used where allowed.`;
      this.refreshPreview();
      this._onDraftChanged();
    } finally {
      this._els.cacheIconUrlBtn.disabled = false;
    }
  }

  dispose() {}
}
