/**
 * Clockie m2 — Popup Digit Colour Picker & Live SVG Preview Controller (UI Layer)
 *
 * Purpose:
 * - Loads N0.svg..N9.svg once, builds inline SVG tiles with unique per-digit filter IDs,
 *   updates path fill attributes in-place during 60fps colour dragging, and persists updates via
 *   SnippetStorageService and MessageBus with pending-save flush on dispose().
 */

import { DEFAULT_DIGIT_COLOR } from '../shared/constants.js';
import { normalizeDigitColor } from '../shared/snippet_model.js';
import { MESSAGE_TARGETS, MESSAGE_TYPES } from '../services/message_bus.js';
import { applyFillColorToSvg } from '../services/toolbar_icon_controller.js';

export class ColorPickerViewController {
  constructor({ elements, storageService, messageBus }) {
    this._els = elements;
    this._storage = storageService;
    this._bus = messageBus;
    this._rawSvgs = [];
    this._tileRefs = [];
    this._currentColor = DEFAULT_DIGIT_COLOR;
    this._pendingTimer = null;
    this._pendingColor = null;
  }

  async init(initialColor) {
    this._els.colorToggleBtn.addEventListener('click', () => {
      const isOpening = this._els.colorDrawer.hidden;
      this._els.colorDrawer.hidden = !isOpening;
      this._els.colorToggleBtn.setAttribute('aria-expanded', String(isOpening));
    });

    this._els.colorPicker.addEventListener('input', (event) => {
      this._applyColorUpdate(event.target.value, { immediate: false });
    });

    this._els.hexInput.addEventListener('input', (event) => {
      const raw = event.target.value.trim();
      const withHash = raw.startsWith('#') ? raw : `#${raw}`;
      if (/^#[0-9A-Fa-f]{6}$/.test(withHash)) {
        this._applyColorUpdate(withHash, { immediate: true });
      }
    });

    this._els.hexInput.addEventListener('blur', () => {
      this._els.hexInput.value = this._currentColor;
    });

    this._els.swatchButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.getAttribute('data-color');
        if (chosen) {
          this._applyColorUpdate(chosen, { immediate: true });
        }
      });
    });

    this._els.resetColorBtn.addEventListener('click', () => {
      this._applyColorUpdate(DEFAULT_DIGIT_COLOR, { immediate: true });
    });

    await this._loadAllSvgs();
    this.syncExternalColor(initialColor);
  }

  async _loadAllSvgs() {
    try {
      const settled = await Promise.allSettled(
        Array.from({ length: 10 }, (_, digit) => {
          const url = chrome.runtime.getURL(`N${digit}.svg`);
          return fetch(url).then((res) => {
            if (!res.ok) {
              throw new Error(`HTTP ${res.status} loading N${digit}.svg`);
            }
            return res.text();
          });
        }),
      );
      const texts = [];
      for (const outcome of settled) {
        if (outcome.status !== 'fulfilled') {
          throw outcome.reason;
        }
        texts.push(outcome.value);
      }
      this._rawSvgs = texts;
    } catch (err) {
      console.warn('Clockie m2 popup: unable to load digit SVG previews:', err);
    }
  }

  _buildDigitStripOnce(hexColor) {
    if (this._rawSvgs.length !== 10) return false;
    this._els.digitsStrip.innerHTML = '';
    this._tileRefs = [];
    const parser = new DOMParser();

    for (let digit = 0; digit <= 9; digit++) {
      const tile = document.createElement('div');
      tile.className = 'digit-tile';

      // Scope each inline SVG's filter ID per digit so 10 SVGs in one document never collide.
      const uniqueFilterId = `left-shadow-${digit}`;
      const namespacedSvg = applyFillColorToSvg(this._rawSvgs[digit], hexColor)
        .replace(/id="left-shadow"/g, `id="${uniqueFilterId}"`)
        .replace(/url\(#left-shadow\)/g, `url(#${uniqueFilterId})`);

      const doc = parser.parseFromString(namespacedSvg, 'image/svg+xml');
      const svgEl = doc.documentElement;
      let paths = [];
      if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
        const imported = document.importNode(svgEl, true);
        paths = Array.from(imported.querySelectorAll('path'));
        tile.appendChild(imported);
      }

      const label = document.createElement('span');
      label.className = 'digit-label';
      label.textContent = String(digit);
      tile.appendChild(label);

      this._els.digitsStrip.appendChild(tile);
      this._tileRefs.push({ tile, paths, label });
    }
    return true;
  }

  renderPreviews(hexColor = this._currentColor) {
    const clean = normalizeDigitColor(hexColor);
    this._currentColor = clean;
    if (this._rawSvgs.length !== 10) return;

    if (this._tileRefs.length !== 10 && !this._buildDigitStripOnce(clean)) {
      return;
    }

    const currentSecondDigit = new Date().getMinutes() % 10;
    for (let digit = 0; digit <= 9; digit++) {
      const ref = this._tileRefs[digit];
      const isNow = digit === currentSecondDigit;
      ref.tile.classList.toggle('active-digit', isNow);
      ref.label.textContent = isNow ? `${digit} (now)` : String(digit);
      for (const pathEl of ref.paths) {
        pathEl.setAttribute('fill', clean);
      }
    }

    const updatedActiveSvg = applyFillColorToSvg(this._rawSvgs[currentSecondDigit], clean);
    const pathMatch = updatedActiveSvg.match(/<path[\s\S]*?\/>/);
    this._els.svgSnippet.textContent = pathMatch ? pathMatch[0] : updatedActiveSvg;
  }

  syncExternalColor(hexColor) {
    const normalized = normalizeDigitColor(hexColor);
    this._currentColor = normalized;
    this._els.colorPicker.value = normalized;
    this._els.hexInput.value = normalized;
    this._els.toggleColorDot.style.backgroundColor = normalized;
    this.renderPreviews(normalized);
  }

  _persistNow(normalizedColor) {
    this._pendingColor = null;
    this._storage.setDigitColor(normalizedColor).catch((err) => {
      console.warn('Clockie m2 popup: failed to save digit colour:', err);
    });
    this._bus
      .send(MESSAGE_TARGETS.BACKGROUND, MESSAGE_TYPES.UPDATE_ICON_COLOR, { color: normalizedColor })
      .catch((err) => {
        console.warn('Clockie m2 popup: background icon refresh notice:', err && err.message ? err.message : err);
      });
  }

  _applyColorUpdate(hexColor, { immediate = false } = {}) {
    const normalized = normalizeDigitColor(hexColor);
    this._currentColor = normalized;
    this._els.colorPicker.value = normalized;
    this._els.hexInput.value = normalized;
    this._els.toggleColorDot.style.backgroundColor = normalized;
    this.renderPreviews(normalized);

    if (this._pendingTimer !== null) {
      clearTimeout(this._pendingTimer);
      this._pendingTimer = null;
    }

    if (immediate) {
      this._persistNow(normalized);
      return;
    }

    this._pendingColor = normalized;
    this._pendingTimer = setTimeout(() => {
      this._pendingTimer = null;
      this._persistNow(normalized);
    }, 40);
  }

  dispose() {
    if (this._pendingTimer !== null && this._pendingColor) {
      clearTimeout(this._pendingTimer);
      this._pendingTimer = null;
      this._persistNow(this._pendingColor);
    }
  }
}
