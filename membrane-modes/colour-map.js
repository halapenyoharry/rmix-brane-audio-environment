/**
 * Layer 3: Spectral & Amber Colour Ramps, Gimbal-Lock-Free Spherical Tilt Camera,
 * and Two-Finger / Trackpad / Keyboard Tilt Gesture Controller.
 */

const LUT_SIZE = 256;
const MAX_TILT_DEG = 75;
const CAMERA_DISTANCE = 2.6;

/** @type {readonly [number, number, number, number][]} */
const UNSIGNED_SPECTRAL_STOPS = [
  [0.0, 10, 14, 39], // #0a0e27 midnight rest (nodal lines stay dark)
  [0.18, 22, 56, 168], // deep indigo-blue
  [0.42, 0, 229, 255], // rmix-BAE cyan
  [0.65, 64, 245, 136], // emerald-lime
  [0.84, 255, 202, 36], // gold
  [1.0, 255, 244, 252], // incandescent peak
];

/** @type {readonly [number, number, number, number][]} */
const UNSIGNED_AMBER_STOPS = [
  [0.0, 17, 19, 21], // #111315 spoken-ipod dark ground
  [0.24, 78, 44, 10], // deep bronze
  [0.5, 180, 96, 10], // warm copper
  [0.72, 245, 158, 11], // #f59e0b spoken-ipod phosphor amber
  [1.0, 254, 243, 199], // #fef3c7 highlight
];

/** @type {Map<string, Uint8Array>} */
const lutCache = new Map();

/**
 * @typedef {object} CameraProjection
 * @property {Float32Array} mvp
 * @property {number} reliefScale
 * @property {boolean} isFlat
 */

/**
 * @typedef {object} TiltState
 * @property {number} tiltDeg
 * @property {number} azimuthDeg
 */

/**
 * @typedef {object} TiltController
 * @property {(element: HTMLElement | null) => void} attach
 * @property {(angles: { tiltDeg?: number, azimuthDeg?: number }) => void} set
 * @property {() => TiltState} getState
 * @property {() => void} dispose
 */

/**
 * Convert HSL (all in [0, 1]) to RGB bytes [0..255], matching src/visual/renderer.js.
 *
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @param {Uint8ClampedArray | Uint8Array} out
 * @param {number} offset
 */
function writeHslRgba(h, s, l, out, offset) {
  const h6 = (((h % 1) + 1) % 1) * 6;
  const r0 = Math.min(1, Math.max(0, Math.abs(((h6 + 0) % 6) - 3) - 1));
  const g0 = Math.min(1, Math.max(0, Math.abs(((h6 + 4) % 6) - 3) - 1));
  const b0 = Math.min(1, Math.max(0, Math.abs(((h6 + 2) % 6) - 3) - 1));
  const chromaScale = s * (1 - Math.abs(2 * l - 1));
  out[offset] = Math.round((l + chromaScale * (r0 - 0.5)) * 255);
  out[offset + 1] = Math.round((l + chromaScale * (g0 - 0.5)) * 255);
  out[offset + 2] = Math.round((l + chromaScale * (b0 - 0.5)) * 255);
  out[offset + 3] = 255;
}

/**
 * Interpolate piecewise-linear RGB stops for u in [0, 1].
 *
 * @param {number} u
 * @param {readonly [number, number, number, number][]} stops
 * @param {Uint8ClampedArray | Uint8Array} out
 * @param {number} offset
 */
function interpolateStops(u, stops, out, offset) {
  const clamped = u <= 0 ? 0 : u >= 1 ? 1 : u;
  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (clamped <= s1[0] || i === stops.length - 2) {
      const span = s1[0] - s0[0];
      const f = span > 0 ? (clamped - s0[0]) / span : 0;
      out[offset] = Math.round(s0[1] + (s1[1] - s0[1]) * f);
      out[offset + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * f);
      out[offset + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * f);
      out[offset + 3] = 255;
      return;
    }
  }
}

/**
 * Sample RGBA colour for normalized scalar t ([0, 1] unsigned or [-1, 1] signed).
 *
 * @param {number} t
 * @param {'spectral' | 'amber' | 'wireframe'} scheme
 * @param {boolean} signed
 * @param {Uint8ClampedArray | Uint8Array} out
 * @param {number} offset
 */
export function sampleColourRgba(t, scheme, signed, out, offset) {
  if (scheme === 'wireframe') {
    const mag = signed ? Math.min(1, Math.abs(t)) : Math.min(1, Math.max(0, t));
    if (mag < 0.05) {
      out[offset] = 17;
      out[offset + 1] = 19;
      out[offset + 2] = 21;
      out[offset + 3] = 255;
      return;
    }
    // 6 crisp topographic contour rings on #111315 matching spoken-ipod #e5e7eb ink + #f59e0b amber peaks
    const phase = (mag * 6.0) % 1.0;
    const dist = Math.abs(phase - 0.5);
    const line = dist < 0.14 ? 1 - dist / 0.14 : 0;
    const amberMix = Math.min(1, Math.max(0, (mag - 0.55) / 0.35));
    const lineR = 229 + (245 - 229) * amberMix;
    const lineG = 231 + (158 - 231) * amberMix;
    const lineB = 235 + (11 - 235) * amberMix;
    out[offset] = Math.round(17 + (lineR - 17) * line);
    out[offset + 1] = Math.round(19 + (lineG - 19) * line);
    out[offset + 2] = Math.round(21 + (lineB - 21) * line);
    out[offset + 3] = 255;
    return;
  }

  if (!signed) {
    const stops = scheme === 'amber' ? UNSIGNED_AMBER_STOPS : UNSIGNED_SPECTRAL_STOPS;
    interpolateStops(t, stops, out, offset);
    return;
  }

  const clamped = t < -1 ? -1 : t > 1 ? 1 : t;
  if (scheme === 'amber') {
    if (clamped >= 0) {
      interpolateStops(clamped, UNSIGNED_AMBER_STOPS, out, offset);
    } else {
      // Negative phase: spoken-ipod charcoal #111315 -> cool wireframe bone-blue
      const mag = -clamped;
      out[offset] = Math.round(17 + (196 - 17) * mag);
      out[offset + 1] = Math.round(19 + (214 - 19) * mag);
      out[offset + 2] = Math.round(21 + (235 - 21) * mag);
      out[offset + 3] = 255;
    }
    return;
  }

  // rmix-BAE signed spectral sweep centred on cyan at rest (t = 0 -> u = 0.5 -> hue = 0.5)
  const u = (clamped + 1) * 0.5;
  const hue = 0.5 + (u - 0.5) * 0.75;
  writeHslRgba(hue, 1.0, 0.5, out, offset);
}

/**
 * Build (and cache) a 256 × 1 RGBA8 colour lookup table shared by WebGL2 and 2D thumbnail.
 *
 * @param {'spectral' | 'amber' | 'wireframe'} scheme
 * @param {boolean} signed
 * @returns {Uint8Array}
 */
export function buildColourLut(scheme, signed) {
  const safeScheme =
    scheme === 'amber' ? 'amber' : scheme === 'wireframe' ? 'wireframe' : 'spectral';
  const key = `${safeScheme}:${signed ? 'signed' : 'unsigned'}`;
  const cached = lutCache.get(key);
  if (cached) return cached;

  const lut = new Uint8Array(LUT_SIZE * 4);
  for (let i = 0; i < LUT_SIZE; i++) {
    const u = i / (LUT_SIZE - 1);
    const t = signed ? u * 2 - 1 : u;
    sampleColourRgba(t, safeScheme, signed, lut, i * 4);
  }
  lutCache.set(key, lut);
  return lut;
}

/**
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} x
 * @returns {number}
 */
function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Compute gimbal-lock-free column-major 4×4 model-view-projection matrix for the
 * 1.0 × 0.8 (5:4) membrane. At tiltDeg = 0, docks into exact edge-to-edge flat
 * framing; as tiltDeg increases up to 75°, introduces 3D relief and foreshortening
 * while guaranteeing zero corner clipping across all azimuths.
 *
 * @param {{ tiltDeg: number, azimuthDeg: number, aspect?: number }} options
 * @returns {CameraProjection}
 */
export function computeCameraMatrix(options) {
  const rawTilt = Number.isFinite(options.tiltDeg) ? options.tiltDeg : 0;
  const tiltDeg = Math.min(MAX_TILT_DEG, Math.max(0, rawTilt));
  const rawAz = Number.isFinite(options.azimuthDeg) ? options.azimuthDeg : 0;
  const aspect =
    typeof options.aspect === 'number' && Number.isFinite(options.aspect) && options.aspect > 0.1
      ? options.aspect
      : 1.25;

  const mvp = new Float32Array(16);
  if (tiltDeg < 0.05) {
    // Exact flat 5:4 orthographic clip mapping: (±0.5, ±0.4, 0) -> (±1, ±1, 0)
    mvp[0] = 2.0;
    mvp[5] = 2.5;
    mvp[10] = -0.5;
    mvp[15] = 1.0;
    return { mvp, reliefScale: 0, isFlat: true };
  }

  const theta = (tiltDeg * Math.PI) / 180;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  // Smoothly dock azimuth to 0 as tilt returns to flat 0°
  const azBlend = smoothstep(0, 10, tiltDeg);
  const phi = ((rawAz * Math.PI) / 180) * azBlend;
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  // Orthonormal camera basis (R = screen right, U = screen up, B = toward camera eye)
  const Rx = cosP;
  const Ry = sinP;
  const Rz = 0;

  const Ux = -cosT * sinP;
  const Uy = cosT * cosP;
  const Uz = sinT;

  const Bx = sinT * sinP;
  const By = -sinT * cosP;
  const Bz = cosT;

  const reliefScale = 0.22 * sinT;
  const hx = 0.5;
  const hy = 0.4;
  const hz = reliefScale;

  // Exact camera-space bounding half-extents of the tilted membrane box
  const boundX = hx * Math.abs(Rx) + hy * Math.abs(Ry);
  const boundY = hx * Math.abs(Ux) + hy * Math.abs(Uy) + hz * Math.abs(Uz);
  const boundZ = hx * Math.abs(Bx) + hy * Math.abs(By) + hz * Math.abs(Bz);

  const perspK = sinT / CAMERA_DISTANCE;
  const wMin = Math.max(0.4, 1 - perspK * boundZ);
  const margin = 1 + 0.08 * sinT;

  const scaleY = wMin / (Math.max(boundY, boundX / aspect) * margin);
  const scaleX = scaleY / aspect;
  const scaleZ = -0.25;

  // Column-major 4×4 matrix multiplying (x, y, z, 1)^T -> (x_clip, y_clip, z_clip, w_clip)^T
  // Row 0: scaleX * R
  mvp[0] = scaleX * Rx;
  mvp[4] = scaleX * Ry;
  mvp[8] = scaleX * Rz;
  mvp[12] = 0;

  // Row 1: scaleY * U
  mvp[1] = scaleY * Ux;
  mvp[5] = scaleY * Uy;
  mvp[9] = scaleY * Uz;
  mvp[13] = 0;

  // Row 2: scaleZ * B (depth test: closer points have larger B·p -> smaller clip z)
  mvp[2] = scaleZ * Bx;
  mvp[6] = scaleZ * By;
  mvp[10] = scaleZ * Bz;
  mvp[14] = 0;

  // Row 3: w = 1 - perspK * (B · p)
  mvp[3] = -perspK * Bx;
  mvp[7] = -perspK * By;
  mvp[11] = -perspK * Bz;
  mvp[15] = 1.0;

  return { mvp, reliefScale, isFlat: false };
}

/**
 * Project a 3D world point through a column-major 4×4 MVP matrix into NDC.
 *
 * @param {Float32Array} mvp
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {{ ndcX: number, ndcY: number, ndcZ: number, w: number }}
 */
export function projectPoint(mvp, x, y, z) {
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
  const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  const invW = cw !== 0 ? 1 / cw : 1;
  return {
    ndcX: cx * invW,
    ndcY: cy * invW,
    ndcZ: cz * invW,
    w: cw,
  };
}

/**
 * Create a two-finger touch, trackpad two-finger wheel, and arrow-key tilt controller.
 *
 * @param {{
 *   initialTiltDeg?: number,
 *   initialAzimuthDeg?: number,
 *   onChange?: (state: TiltState) => void,
 * }} [options]
 * @returns {TiltController}
 */
export function createTiltController(options = {}) {
  let tiltDeg = Math.min(MAX_TILT_DEG, Math.max(0, options.initialTiltDeg ?? 0));
  let azimuthDeg = options.initialAzimuthDeg ?? 0;
  const onChange = options.onChange;

  /** @type {HTMLElement | null} */
  let currentEl = null;
  /** @type {Map<number, { x: number, y: number }>} */
  const activePointers = new Map();
  /** @type {{ x: number, y: number } | null} */
  let prevCentroid = null;

  function notify() {
    if (tiltDeg <= 0.05) {
      tiltDeg = 0;
      azimuthDeg = 0;
    }
    onChange?.({ tiltDeg, azimuthDeg });
  }

  /** @returns {{ x: number, y: number } | null} */
  function computeTwoFingerCentroid() {
    if (activePointers.size < 2) return null;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const pt of activePointers.values()) {
      sumX += pt.x;
      sumY += pt.y;
      count++;
      if (count === 2) break;
    }
    return { x: sumX / 2, y: sumY / 2 };
  }

  /** @param {PointerEvent} ev */
  function onPointerDown(ev) {
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    try {
      currentEl?.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic or non-capturable pointer events
    }
    prevCentroid = computeTwoFingerCentroid();
  }

  /** @param {PointerEvent} ev */
  function onPointerMove(ev) {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (activePointers.size < 2) {
      prevCentroid = null;
      return;
    }
    const nextCentroid = computeTwoFingerCentroid();
    if (prevCentroid && nextCentroid) {
      const dx = nextCentroid.x - prevCentroid.x;
      const dy = nextCentroid.y - prevCentroid.y;
      const nextTilt = Math.min(MAX_TILT_DEG, Math.max(0, tiltDeg - dy * 0.45));
      const nextAz = azimuthDeg + dx * 0.6;
      if (nextTilt !== tiltDeg || nextAz !== azimuthDeg) {
        tiltDeg = nextTilt;
        azimuthDeg = nextAz;
        notify();
      }
    }
    prevCentroid = nextCentroid;
  }

  /** @param {PointerEvent} ev */
  function onPointerEnd(ev) {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.delete(ev.pointerId);
    try {
      currentEl?.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore release errors
    }
    prevCentroid = computeTwoFingerCentroid();
  }

  /** @param {WheelEvent} ev */
  function onWheel(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    const nextTilt = Math.min(MAX_TILT_DEG, Math.max(0, tiltDeg - ev.deltaY * 0.32));
    const nextAz = azimuthDeg + ev.deltaX * 0.45;
    if (nextTilt !== tiltDeg || nextAz !== azimuthDeg) {
      tiltDeg = nextTilt;
      azimuthDeg = nextAz;
      notify();
    }
  }

  /** @param {KeyboardEvent} ev */
  function onKeyDown(ev) {
    let handled = true;
    switch (ev.key) {
      case 'ArrowUp':
        tiltDeg = Math.min(MAX_TILT_DEG, tiltDeg + 5);
        break;
      case 'ArrowDown':
        tiltDeg = Math.max(0, tiltDeg - 5);
        break;
      case 'ArrowLeft':
        azimuthDeg -= 8;
        break;
      case 'ArrowRight':
        azimuthDeg += 8;
        break;
      case '0':
        tiltDeg = 0;
        azimuthDeg = 0;
        break;
      default:
        handled = false;
    }
    if (handled) {
      ev.preventDefault();
      ev.stopPropagation();
      notify();
    }
  }

  function detachCurrent() {
    if (!currentEl) return;
    currentEl.removeEventListener('pointerdown', onPointerDown);
    currentEl.removeEventListener('pointermove', onPointerMove);
    currentEl.removeEventListener('pointerup', onPointerEnd);
    currentEl.removeEventListener('pointercancel', onPointerEnd);
    currentEl.removeEventListener('lostpointercapture', onPointerEnd);
    currentEl.removeEventListener('wheel', onWheel);
    currentEl.removeEventListener('keydown', onKeyDown);
    activePointers.clear();
    prevCentroid = null;
    currentEl = null;
  }

  /**
   * @param {HTMLElement | null} element
   */
  function attach(element) {
    if (element === currentEl) return;
    detachCurrent();
    if (!element) return;
    currentEl = element;
    if (currentEl.style) {
      currentEl.style.touchAction = 'none';
    }
    if (typeof currentEl.tabIndex === 'number' && currentEl.tabIndex < 0) {
      currentEl.tabIndex = 0;
    }
    currentEl.addEventListener('pointerdown', onPointerDown);
    currentEl.addEventListener('pointermove', onPointerMove);
    currentEl.addEventListener('pointerup', onPointerEnd);
    currentEl.addEventListener('pointercancel', onPointerEnd);
    currentEl.addEventListener('lostpointercapture', onPointerEnd);
    currentEl.addEventListener('wheel', onWheel, { passive: false });
    currentEl.addEventListener('keydown', onKeyDown);
  }

  /**
   * @param {{ tiltDeg?: number, azimuthDeg?: number }} angles
   */
  function set(angles) {
    let changed = false;
    if (typeof angles.tiltDeg === 'number' && Number.isFinite(angles.tiltDeg)) {
      const clamped = Math.min(MAX_TILT_DEG, Math.max(0, angles.tiltDeg));
      if (clamped !== tiltDeg) {
        tiltDeg = clamped;
        changed = true;
      }
    }
    if (typeof angles.azimuthDeg === 'number' && Number.isFinite(angles.azimuthDeg)) {
      if (angles.azimuthDeg !== azimuthDeg) {
        azimuthDeg = angles.azimuthDeg;
        changed = true;
      }
    }
    if (changed) {
      notify();
    }
  }

  function getState() {
    return { tiltDeg, azimuthDeg };
  }

  function dispose() {
    detachCurrent();
  }

  return {
    attach,
    set,
    getState,
    dispose,
  };
}
