/**
 * Clockie m2 — Offscreen SVG Rasterizer Service (Infrastructure Layer)
 *
 * Purpose:
 * - Decodes dynamically recoloured SVG XML strings via HTMLImageElement + HTML5 Canvas inside the
 *   hidden MV3 offscreen document so SVG drop-shadow filters rasterize cleanly into RGBA arrays.
 */

import { RasterizeError, ValidationError } from '../shared/errors.js';
import { MESSAGE_TARGETS, MESSAGE_TYPES } from './message_bus.js';

export class OffscreenSvgRenderer {
  constructor({ messageBus }) {
    this._bus = messageBus;
    this._unsubscribe = null;
  }

  start() {
    if (this._unsubscribe) return;
    this._unsubscribe = this._bus.registerHandler(
      MESSAGE_TARGETS.OFFSCREEN,
      MESSAGE_TYPES.RASTERIZE_SVG,
      async (message) => {
        const icons = await this.rasterizeSvgToSizes(message.svgText, message.sizes || [16, 32]);
        return { ok: true, icons };
      },
    );
  }

  /**
   * Rasterizes an SVG XML string at each requested positive integer pixel size (up to 512px).
   */
  rasterizeSvgToSizes(svgText, sizes) {
    return new Promise((resolve, reject) => {
      if (typeof svgText !== 'string' || !svgText.trim()) {
        reject(new ValidationError('Invalid or empty SVG markup supplied for rasterization.', 'svgText'));
        return;
      }

      const validSizes = Array.isArray(sizes)
        ? sizes.filter((s) => Number.isInteger(s) && s > 0 && s <= 512)
        : [];
      if (validSizes.length === 0) {
        reject(new ValidationError('No valid positive icon sizes supplied for rasterization.', 'sizes'));
        return;
      }

      const img = new Image();

      img.onload = () => {
        try {
          const icons = {};
          for (const size of validSizes) {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              throw new RasterizeError(`Unable to obtain 2D canvas context for ${size}x${size} icon.`);
            }
            ctx.clearRect(0, 0, size, size);
            ctx.drawImage(img, 0, 0, size, size);

            // Convert Uint8ClampedArray to a plain Array for Chrome JSON runtime messaging.
            const imageData = ctx.getImageData(0, 0, size, size);
            icons[size] = Array.from(imageData.data);
          }
          resolve(icons);
        } catch (err) {
          reject(err instanceof Error ? err : new RasterizeError(String(err)));
        }
      };

      img.onerror = () => {
        reject(new RasterizeError('Failed to decode SVG markup into an Image element.'));
      };

      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    });
  }

  dispose() {
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }
}
