/**
 * Layer 3: Plain 2D Canvas Thumbnail View (default 55 × 44).
 *
 * Reuses a single pre-allocated ImageData buffer and maps normalized scalar
 * fields through the shared 256-entry colour LUT with zero per-frame allocations.
 */

import { THUMB_WIDTH, THUMB_HEIGHT } from './field-evaluator.js';
import { buildColourLut } from './colour-map.js';

/**
 * @typedef {object} ThumbnailView
 * @property {(normField: Float32Array, scheme: 'spectral' | 'amber' | 'wireframe', signed: boolean) => void} render
 * @property {() => void} dispose
 */

/**
 * Create a 2D canvas thumbnail renderer.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{ width?: number, height?: number }} [options]
 * @returns {ThumbnailView}
 */
export function createThumbnailView(canvas, options = {}) {
  const width = Math.max(1, Math.floor(options.width ?? THUMB_WIDTH));
  const height = Math.max(1, Math.floor(options.height ?? THUMB_HEIGHT));
  canvas.width = width;
  canvas.height = height;

  const rawCtx = canvas.getContext('2d');
  if (!rawCtx) {
    throw new Error('2D canvas context unavailable for membrane thumbnail');
  }
  const ctx = rawCtx;

  const imageData = ctx.createImageData(width, height);
  const rgba = imageData.data;
  const pixelCount = width * height;
  let disposed = false;

  /**
   * @param {Float32Array} normField
   * @param {'spectral' | 'amber' | 'wireframe'} scheme
   * @param {boolean} signed
   */
  function render(normField, scheme, signed) {
    if (disposed) return;
    const lut = buildColourLut(scheme, signed);
    const limit = Math.min(pixelCount, normField.length);

    if (signed) {
      for (let i = 0; i < limit; i++) {
        const u = (normField[i] + 1) * 0.5;
        const idx = (u <= 0 ? 0 : u >= 1 ? 255 : (u * 255 + 0.5) | 0) * 4;
        const dst = i * 4;
        rgba[dst] = lut[idx];
        rgba[dst + 1] = lut[idx + 1];
        rgba[dst + 2] = lut[idx + 2];
        rgba[dst + 3] = 255;
      }
    } else {
      for (let i = 0; i < limit; i++) {
        const u = normField[i];
        const idx = (u <= 0 ? 0 : u >= 1 ? 255 : (u * 255 + 0.5) | 0) * 4;
        const dst = i * 4;
        rgba[dst] = lut[idx];
        rgba[dst + 1] = lut[idx + 1];
        rgba[dst + 2] = lut[idx + 2];
        rgba[dst + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }

  function dispose() {
    disposed = true;
  }

  return {
    render,
    dispose,
  };
}
