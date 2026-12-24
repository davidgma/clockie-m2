/**
 * Clockie m2 — Safe DOM Icon Renderer (Emoji, Lucide, Raw SVG & External URL)
 *
 * Purpose:
 * - Renders any normalized snippet icon into a clean DOM node on any target Document
 *   (extension pages or Shadow DOM overlays mounted in host webpages) using sanitized SVG markup.
 */

import { DEFAULT_CLOCK_SVG_INNER } from './constants.js';
import { normalizeIcon } from './snippet_model.js';
import { sanitizeRawSvg } from './svg_sanitizer.js';

export function renderIconElement(doc, rawIcon, sizePx = 20) {
  const icon = normalizeIcon(rawIcon);
  const wrapper = doc.createElement('span');
  wrapper.style.display = 'inline-flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.width = `${sizePx}px`;
  wrapper.style.height = `${sizePx}px`;
  wrapper.style.flexShrink = '0';
  wrapper.style.lineHeight = '1';

  if (icon.type === 'emoji') {
    wrapper.textContent = icon.value || '✨';
    wrapper.style.fontSize = `${Math.round(sizePx * 0.88)}px`;
    return wrapper;
  }

  if (icon.type === 'lucide') {
    const inner = icon.svgInner || DEFAULT_CLOCK_SVG_INNER;
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${icon.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
    const sanitized = sanitizeRawSvg(svgMarkup);
    if (sanitized.valid) {
      try {
        const parsed = new DOMParser().parseFromString(sanitized.svg, 'image/svg+xml');
        const svgEl = parsed.documentElement;
        if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
          svgEl.setAttribute('width', String(sizePx));
          svgEl.setAttribute('height', String(sizePx));
          svgEl.style.display = 'block';
          wrapper.appendChild(doc.importNode(svgEl, true));
          return wrapper;
        }
      } catch (err) {
        console.warn('Clockie m2: failed to render Lucide icon SVG:', err);
      }
    }
    wrapper.textContent = '•';
    return wrapper;
  }

  if (icon.type === 'svg') {
    const sanitized = sanitizeRawSvg(icon.value);
    if (sanitized.valid) {
      try {
        const parsed = new DOMParser().parseFromString(sanitized.svg, 'image/svg+xml');
        const svgEl = parsed.documentElement;
        if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
          svgEl.setAttribute('width', String(sizePx));
          svgEl.setAttribute('height', String(sizePx));
          svgEl.style.display = 'block';
          wrapper.appendChild(doc.importNode(svgEl, true));
          return wrapper;
        }
      } catch (err) {
        console.warn('Clockie m2: failed to render custom SVG icon:', err);
      }
    }
    wrapper.textContent = '◇';
    wrapper.style.color = '#64748b';
    return wrapper;
  }

  if (icon.type === 'url') {
    const src = icon.cachedDataUrl || icon.value;
    if (src) {
      const img = doc.createElement('img');
      img.src = src;
      img.alt = '';
      img.width = sizePx;
      img.height = sizePx;
      img.style.width = `${sizePx}px`;
      img.style.height = `${sizePx}px`;
      img.style.objectFit = 'contain';
      img.style.display = 'block';
      img.addEventListener('error', () => {
        wrapper.textContent = '🖼';
        wrapper.style.fontSize = `${Math.round(sizePx * 0.8)}px`;
      });
      wrapper.appendChild(img);
      return wrapper;
    }
    wrapper.textContent = '🖼';
    wrapper.style.fontSize = `${Math.round(sizePx * 0.8)}px`;
    return wrapper;
  }

  wrapper.textContent = '✨';
  return wrapper;
}
