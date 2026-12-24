/**
 * Clockie m2 — SVG & Icon URL Security Sanitizer (Single Source of Truth)
 *
 * Purpose:
 * - Validates external icon URLs and strips executable tags, event handlers, inline styles,
 *   and external URI references from raw SVG markup and Lucide SVG inner fragments.
 */

const BLOCKED_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'style',
  'image',
  'feimage',
  'audio',
  'video',
  'canvas',
  'set',
  'animate',
  'animatemotion',
  'animatetransform',
]);

/**
 * Validates and sanitizes an external icon URL (allowing https://, http://, or safe base64 data:image/*).
 */
export function sanitizeIconUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

/**
 * Strips dangerous attributes from both the root <svg> and every descendant element,
 * inspecting both localName and full qualified attribute name so prefixed attributes (e.g. x:href) cannot bypass.
 */
function cleanElementAttributes(el) {
  const attrs = Array.from(el.attributes || []);
  for (const attr of attrs) {
    const fullName = attr.name.toLowerCase();
    const localName = (attr.localName || attr.name).toLowerCase();
    const val = (attr.value || '').trim();

    if (localName.startsWith('on') || fullName.startsWith('on') || localName === 'style') {
      el.removeAttribute(attr.name);
    } else if (
      (localName === 'href' || fullName === 'xlink:href' || localName === 'src') &&
      !/^#/.test(val)
    ) {
      el.removeAttribute(attr.name);
    } else if (
      /javascript:|vbscript:|data:\s*text\/html|expression\s*\(/i.test(val) ||
      (/url\s*\(/i.test(val) && !/^url\s*\(\s*#[^)]+\s*\)$/i.test(val))
    ) {
      el.removeAttribute(attr.name);
    }
  }
}

function cleanChildNodes(node) {
  const children = Array.from(node.childNodes || []);
  for (const child of children) {
    if (child.nodeType === 1) {
      const tag = child.localName ? child.localName.toLowerCase() : child.nodeName.toLowerCase();
      if (BLOCKED_SVG_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      cleanElementAttributes(child);
      cleanChildNodes(child);
    } else if (child.nodeType === 8) {
      child.remove();
    }
  }
}

/**
 * Sanitizes user-supplied raw SVG markup using DOMParser so scripts, event handlers,
 * foreignObject blocks, and external URLs can never execute in extension or webpage DOMs.
 * Returns { valid, svg, error }.
 */
export function sanitizeRawSvg(rawSvg) {
  const trimmed = typeof rawSvg === 'string' ? rawSvg.trim() : '';
  if (!trimmed) {
    return { valid: false, svg: '', error: 'Enter SVG markup starting with <svg ...>.' };
  }

  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    return { valid: false, svg: '', error: 'SVG parser unavailable in this context.' };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'image/svg+xml');
  const parseError = doc.querySelector('parsererror');
  const rootEl = doc.documentElement;

  if (parseError || !rootEl || rootEl.nodeName.toLowerCase() !== 'svg') {
    return {
      valid: false,
      svg: '',
      error: 'Invalid SVG markup. Make sure it is a well-formed <svg>...</svg> element.',
    };
  }

  cleanElementAttributes(rootEl);
  cleanChildNodes(rootEl);

  if (!rootEl.getAttribute('viewBox')) {
    const w = parseFloat(rootEl.getAttribute('width') || '24') || 24;
    const h = parseFloat(rootEl.getAttribute('height') || '24') || 24;
    rootEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  rootEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  rootEl.removeAttribute('width');
  rootEl.removeAttribute('height');

  const serializer = new XMLSerializer();
  return {
    valid: true,
    svg: serializer.serializeToString(rootEl),
    error: '',
  };
}

/**
 * Sanitizes Lucide inner SVG fragments (e.g. <path .../><circle .../>) through sanitizeRawSvg(),
 * preventing untrusted JSON backups from injecting scripts or event handlers via svgInner.
 */
export function sanitizeLucideSvgInner(rawInner) {
  const trimmed = typeof rawInner === 'string' ? rawInner.trim() : '';
  if (!trimmed) return '';
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    if (/<script|on[a-z]+\s*=|javascript:|vbscript:|<foreignobject|<image|<feimage|<iframe/i.test(trimmed)) {
      return '';
    }
    return trimmed;
  }

  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${trimmed}</svg>`;
  const sanitized = sanitizeRawSvg(wrapped);
  if (!sanitized.valid) return '';

  try {
    const doc = new DOMParser().parseFromString(sanitized.svg, 'image/svg+xml');
    const rootEl = doc.documentElement;
    if (!rootEl || rootEl.nodeName.toLowerCase() !== 'svg') return '';
    const serializer = new XMLSerializer();
    return Array.from(rootEl.childNodes)
      .map((child) => serializer.serializeToString(child))
      .join('');
  } catch (err) {
    console.warn('Clockie m2: failed to serialize sanitized Lucide SVG inner markup:', err);
    return '';
  }
}
