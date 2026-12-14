/**
 * Layer 2: Unmodified 2D Damped Wave-Equation Modal Engine on a 5:4 Fixed-Edge Rectangle.
 *
 * Solves ∂²u/∂t² = c²∇²u − γ ∂u/∂t + f(x, y, t) on [0, a] × [0, b] (a=1.0, b=0.8)
 * with Dirichlet boundary conditions u = 0 on ∂Ω, decomposed into exact eigenmodes
 * φ_mn(x, y) = sin(mπx/a) sin(nπy/b). No −ku stiffness term is ever added.
 */

export const MEMBRANE_ASPECT_A = 1.0;
export const MEMBRANE_ASPECT_B = 0.8;

const LN_1000 = 3 * Math.LN10; // ln(10^3) = 6.907755278982137 (60 dB amplitude ratio)
const IDLE_INPUT_EPS = 1e-11;
const IDLE_STATE_Z2_FLOOR = 1e-14;

/**
 * @typedef {object} ModeCatalog
 * @property {number} count
 * @property {number} maxM
 * @property {number} maxN
 * @property {Int32Array} m
 * @property {Int32Array} n
 * @property {Float64Array} freqHz
 * @property {Float64Array} omega
 */

/**
 * @typedef {object} ModalBankOptions
 * @property {number} [modeRate]
 * @property {number} [fundamentalHz]
 * @property {number} [maxHz]
 * @property {number} [ringSeconds]
 * @property {number} [damping]
 * @property {{ x: number, y: number }} [actuator]
 * @property {'high' | 'low'} [detail]
 * @property {number} [sigmaRatio]
 */

/**
 * @typedef {object} ModalBank
 * @property {number} count
 * @property {number} maxM
 * @property {number} maxN
 * @property {Int32Array} m
 * @property {Int32Array} n
 * @property {Float64Array} freqHz
 * @property {number} gamma
 * @property {boolean} isIdle
 * @property {(opts: ModalBankOptions) => void} configure
 * @property {() => void} reset
 * @property {(sReal: number, sImag?: number) => void} step
 * @property {(inReal: Float64Array, inImag: Float64Array, length: number) => void} stepBlock
 * @property {(kind: 'displacement' | 'velocity', outRe: Float32Array, outIm: Float32Array) => number} writeWeights
 */

/**
 * Clamp a numeric value into [min, max], using fallback if non-finite.
 *
 * @param {number | undefined} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampFinite(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * @typedef {object} SanitizedModalParams
 * @property {number} fundamentalHz
 * @property {number} maxHz
 * @property {number} ringSeconds
 * @property {number | undefined} damping
 * @property {{ x: number, y: number }} actuator
 * @property {'high' | 'low'} detail
 * @property {number} targetFps
 */

/**
 * Sanitize and clamp user/facade modal & frame parameters consistently across
 * main-thread state, Layer-1 anti-alias filtering, and Layer-2 modal physics.
 *
 * @param {{
 *   fundamentalHz?: number,
 *   maxHz?: number,
 *   ringSeconds?: number,
 *   damping?: number,
 *   actuator?: { x?: number, y?: number },
 *   detail?: 'high' | 'low',
 *   targetFps?: number,
 * }} [patch]
 * @param {Partial<SanitizedModalParams>} [prev]
 * @returns {SanitizedModalParams}
 */
export function sanitizeModalParams(patch = {}, prev = {}) {
  const prevF = typeof prev.fundamentalHz === 'number' ? prev.fundamentalHz : 80;
  const fundamentalHz = clampFinite(patch.fundamentalHz, 10, 1000, prevF);

  const prevMax = typeof prev.maxHz === 'number' ? prev.maxHz : 2560;
  const maxHz =
    patch.maxHz !== undefined
      ? clampFinite(patch.maxHz, fundamentalHz, 12000, Math.max(fundamentalHz, prevMax))
      : Math.max(fundamentalHz, Math.min(12000, prevMax));

  const prevRing = typeof prev.ringSeconds === 'number' ? prev.ringSeconds : 0.3;
  const ringSeconds = clampFinite(patch.ringSeconds, 0.03, 10.0, prevRing);

  const maxCritDamping = 1.95 * 2 * Math.PI * fundamentalHz;
  /** @type {number | undefined} */
  let damping;
  if (typeof patch.damping === 'number' && Number.isFinite(patch.damping)) {
    damping = clampFinite(patch.damping, 0.2, maxCritDamping, 0.2);
  } else if (patch.ringSeconds !== undefined && patch.damping === undefined) {
    damping = undefined;
  } else if (typeof prev.damping === 'number' && Number.isFinite(prev.damping)) {
    damping = clampFinite(prev.damping, 0.2, maxCritDamping, prev.damping);
  } else {
    damping = undefined;
  }

  const prevX = typeof prev.actuator?.x === 'number' ? prev.actuator.x : 0.38;
  const prevY = typeof prev.actuator?.y === 'number' ? prev.actuator.y : 0.42;
  const actuator = {
    x: clampFinite(patch.actuator?.x, 0.02, 0.98, prevX),
    y: clampFinite(patch.actuator?.y, 0.02, 0.98, prevY),
  };

  /** @type {'high' | 'low'} */
  const detail =
    patch.detail === 'low'
      ? 'low'
      : patch.detail === 'high'
        ? 'high'
        : prev.detail === 'low'
          ? 'low'
          : 'high';

  const prevFps = typeof prev.targetFps === 'number' ? prev.targetFps : 60;
  const targetFps = clampFinite(patch.targetFps, 15, 144, prevFps);

  return {
    fundamentalHz,
    maxHz,
    ringSeconds,
    damping,
    actuator,
    detail,
    targetFps,
  };
}

/**
 * Build the mode catalog for all rectangular modes (m, n) with f_mn <= effectiveMaxHz.
 *
 * @param {{ fundamentalHz?: number, maxHz?: number, detail?: 'high' | 'low' }} [options]
 * @returns {ModeCatalog}
 */
export function buildModeCatalog(options = {}) {
  const f11 = clampFinite(options.fundamentalHz, 10, 1000, 80);
  const rawMaxHz = clampFinite(options.maxHz, f11, 12000, 32 * f11);
  const detailScale = options.detail === 'low' ? 0.5 : 1.0;
  const effectiveMaxHz = Math.max(f11, rawMaxHz * detailScale);

  const a = MEMBRANE_ASPECT_A;
  const b = MEMBRANE_ASPECT_B;
  const baseHypot = Math.hypot(1 / a, 1 / b);
  const ratioLimit = effectiveMaxHz / f11;
  const upperM = Math.max(1, Math.ceil(ratioLimit * a * baseHypot));
  const upperN = Math.max(1, Math.ceil(ratioLimit * b * baseHypot));

  /** @type {number[]} */
  const ms = [];
  /** @type {number[]} */
  const ns = [];
  /** @type {number[]} */
  const freqs = [];

  let maxM = 1;
  let maxN = 1;

  for (let m = 1; m <= upperM; m++) {
    const kx = m / a;
    for (let n = 1; n <= upperN; n++) {
      const ky = n / b;
      const f = (f11 * Math.hypot(kx, ky)) / baseHypot;
      if (f <= effectiveMaxHz + 1e-9) {
        ms.push(m);
        ns.push(n);
        freqs.push(f);
        if (m > maxM) maxM = m;
        if (n > maxN) maxN = n;
      }
    }
  }

  const count = ms.length;
  const mArr = Int32Array.from(ms);
  const nArr = Int32Array.from(ns);
  const freqArr = Float64Array.from(freqs);
  const omegaArr = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    omegaArr[i] = 2 * Math.PI * freqArr[i];
  }

  return {
    count,
    maxM,
    maxN,
    m: mArr,
    n: nArr,
    freqHz: freqArr,
    omega: omegaArr,
  };
}

/**
 * Create a Layer-2 modal resonator bank using Float64Array state.
 *
 * @param {ModalBankOptions} [initialOptions]
 * @returns {ModalBank}
 */
export function createModalBank(initialOptions = {}) {
  let modeRate = clampFinite(initialOptions.modeRate, 1000, 192000, 8000);
  let fundamentalHz = clampFinite(initialOptions.fundamentalHz, 10, 1000, 80);
  let maxHz = clampFinite(initialOptions.maxHz, fundamentalHz, 12000, 2560);
  /** @type {'high' | 'low'} */
  let detail = initialOptions.detail === 'low' ? 'low' : 'high';
  let sigmaRatio = clampFinite(initialOptions.sigmaRatio, 0, 0.2, 0.008);
  let actuatorX = clampFinite(initialOptions.actuator?.x, 0.02, 0.98, 0.38);
  let actuatorY = clampFinite(initialOptions.actuator?.y, 0.02, 0.98, 0.42);

  let explicitDamping =
    typeof initialOptions.damping === 'number' && Number.isFinite(initialOptions.damping)
      ? initialOptions.damping
      : null;
  let ringSeconds = clampFinite(initialOptions.ringSeconds, 0.03, 10.0, 0.3);

  /** @type {ModeCatalog} */
  let catalog = buildModeCatalog({ fundamentalHz, maxHz, detail });
  let gamma = 46.0517;
  let idle = true;

  /** @type {Float64Array} */
  let poleRe = new Float64Array(0);
  /** @type {Float64Array} */
  let poleIm = new Float64Array(0);
  /** @type {Float64Array} */
  let invWd = new Float64Array(0);
  /** @type {Float64Array} */
  let driveDt = new Float64Array(0);
  /** @type {Int32Array} */
  let gridIndex = new Int32Array(0);

  /** @type {Float64Array} */
  let zrR = new Float64Array(0);
  /** @type {Float64Array} */
  let ziR = new Float64Array(0);
  /** @type {Float64Array} */
  let zrI = new Float64Array(0);
  /** @type {Float64Array} */
  let ziI = new Float64Array(0);

  /**
   * @param {boolean} rebuildCatalogFlag
   */
  function rebuildParameters(rebuildCatalogFlag) {
    if (rebuildCatalogFlag) {
      catalog = buildModeCatalog({ fundamentalHz, maxHz, detail });
    }
    const count = catalog.count;
    if (zrR.length !== count) {
      poleRe = new Float64Array(count);
      poleIm = new Float64Array(count);
      invWd = new Float64Array(count);
      driveDt = new Float64Array(count);
      gridIndex = new Int32Array(count);
      zrR = new Float64Array(count);
      ziR = new Float64Array(count);
      zrI = new Float64Array(count);
      ziI = new Float64Array(count);
      idle = true;
    }

    const omega11 = 2 * Math.PI * fundamentalHz;
    const rawGamma =
      explicitDamping !== null ? explicitDamping : (2 * LN_1000) / ringSeconds;
    gamma = clampFinite(rawGamma, 0.2, 1.95 * omega11, (2 * LN_1000) / 0.3);

    const dt = 1 / modeRate;
    const a = MEMBRANE_ASPECT_A;
    const b = MEMBRANE_ASPECT_B;
    const normFactor = 4 / (a * b);
    const sigma = sigmaRatio * a;
    const halfSigma2 = 0.5 * sigma * sigma;
    const decay = Math.exp(-0.5 * gamma * dt);
    const maxN = catalog.maxN;

    for (let i = 0; i < count; i++) {
      const m = catalog.m[i];
      const n = catalog.n[i];
      const w = catalog.omega[i];
      const wd = Math.sqrt(Math.max(1e-6, w * w - 0.25 * gamma * gamma));
      const theta = wd * dt;

      poleRe[i] = decay * Math.cos(theta);
      poleIm[i] = decay * Math.sin(theta);
      invWd[i] = 1 / wd;

      const phiAct = Math.sin(m * Math.PI * actuatorX) * Math.sin(n * Math.PI * actuatorY);
      let footprint = 1.0;
      if (halfSigma2 > 0) {
        const kx = (m * Math.PI) / a;
        const ky = (n * Math.PI) / b;
        footprint = Math.exp(-halfSigma2 * (kx * kx + ky * ky));
      }
      driveDt[i] = normFactor * phiAct * footprint * dt;
      gridIndex[i] = (m - 1) * maxN + (n - 1);
    }
  }

  function reset() {
    zrR.fill(0);
    ziR.fill(0);
    zrI.fill(0);
    ziI.fill(0);
    idle = true;
  }

  /**
   * @param {ModalBankOptions} opts
   */
  function configure(opts) {
    let needCatalog = false;
    if (opts.modeRate !== undefined) {
      modeRate = clampFinite(opts.modeRate, 1000, 192000, modeRate);
    }
    if (opts.fundamentalHz !== undefined) {
      const nextF = clampFinite(opts.fundamentalHz, 10, 1000, fundamentalHz);
      if (nextF !== fundamentalHz) {
        fundamentalHz = nextF;
        needCatalog = true;
      }
    }
    if (opts.maxHz !== undefined) {
      const nextMax = clampFinite(opts.maxHz, fundamentalHz, 12000, maxHz);
      if (nextMax !== maxHz) {
        maxHz = nextMax;
        needCatalog = true;
      }
    } else if (maxHz < fundamentalHz) {
      maxHz = fundamentalHz;
      needCatalog = true;
    }
    if (opts.detail !== undefined) {
      const nextDetail = opts.detail === 'low' ? 'low' : 'high';
      if (nextDetail !== detail) {
        detail = nextDetail;
        needCatalog = true;
      }
    }
    if (opts.sigmaRatio !== undefined) {
      sigmaRatio = clampFinite(opts.sigmaRatio, 0, 0.2, sigmaRatio);
    }
    if (opts.actuator !== undefined) {
      actuatorX = clampFinite(opts.actuator.x, 0.02, 0.98, actuatorX);
      actuatorY = clampFinite(opts.actuator.y, 0.02, 0.98, actuatorY);
    }
    if (opts.damping !== undefined) {
      explicitDamping =
        typeof opts.damping === 'number' && Number.isFinite(opts.damping)
          ? opts.damping
          : null;
    }
    if (opts.ringSeconds !== undefined) {
      ringSeconds = clampFinite(opts.ringSeconds, 0.03, 10.0, ringSeconds);
      if (opts.damping === undefined) {
        explicitDamping = null;
      }
    }
    rebuildParameters(needCatalog);
  }

  /**
   * Step one decimated sample pair (sReal, sImag).
   *
   * @param {number} sReal
   * @param {number} [sImag=0]
   */
  function step(sReal, sImag = 0) {
    if (idle && Math.abs(sReal) <= IDLE_INPUT_EPS && Math.abs(sImag) <= IDLE_INPUT_EPS) {
      return;
    }
    idle = false;
    const count = catalog.count;
    for (let i = 0; i < count; i++) {
      const pr = poleRe[i];
      const pi = poleIm[i];
      const d = driveDt[i];

      const xr = zrR[i] + d * sReal;
      const xi = ziR[i];
      zrR[i] = pr * xr - pi * xi;
      ziR[i] = pi * xr + pr * xi;

      const yr = zrI[i] + d * sImag;
      const yi = ziI[i];
      zrI[i] = pr * yr - pi * yi;
      ziI[i] = pi * yr + pr * yi;
    }
  }

  /**
   * Step a block of decimated analytic audio samples and update idle state.
   *
   * @param {Float64Array} inReal
   * @param {Float64Array} inImag
   * @param {number} length
   */
  function stepBlock(inReal, inImag, length) {
    if (length <= 0) return;

    let maxIn = 0;
    for (let k = 0; k < length; k++) {
      const ar = Math.abs(inReal[k]);
      const ai = Math.abs(inImag[k]);
      if (ar > maxIn) maxIn = ar;
      if (ai > maxIn) maxIn = ai;
    }

    if (idle && maxIn <= IDLE_INPUT_EPS) {
      return;
    }
    idle = false;

    const count = catalog.count;
    for (let k = 0; k < length; k++) {
      const sr = inReal[k];
      const si = inImag[k];
      for (let i = 0; i < count; i++) {
        const pr = poleRe[i];
        const pi = poleIm[i];
        const d = driveDt[i];

        const xr = zrR[i] + d * sr;
        const xi = ziR[i];
        zrR[i] = pr * xr - pi * xi;
        ziR[i] = pi * xr + pr * xi;

        const yr = zrI[i] + d * si;
        const yi = ziI[i];
        zrI[i] = pr * yr - pi * yi;
        ziI[i] = pi * yr + pr * yi;
      }
    }

    if (maxIn <= IDLE_INPUT_EPS) {
      let maxZ2 = 0;
      for (let i = 0; i < count; i++) {
        const z2 =
          zrR[i] * zrR[i] + ziR[i] * ziR[i] + zrI[i] * zrI[i] + ziI[i] * ziI[i];
        if (z2 > maxZ2) maxZ2 = z2;
      }
      if (maxZ2 < IDLE_STATE_Z2_FLOOR) {
        reset();
      }
    }
  }

  /**
   * Write current modal displacement or velocity weights into maxM × maxN Float32Arrays.
   *
   * @param {'displacement' | 'velocity'} kind
   * @param {Float32Array} outRe
   * @param {Float32Array} outIm
   * @returns {number} Total dimensionless squared state norm
   */
  function writeWeights(kind, outRe, outIm) {
    outRe.fill(0);
    outIm.fill(0);
    if (idle) {
      return 0;
    }

    const count = catalog.count;
    const halfGamma = 0.5 * gamma;
    let energy = 0;

    if (kind === 'velocity') {
      for (let i = 0; i < count; i++) {
        const idx = gridIndex[i];
        const iwd = invWd[i];
        const qr = ziR[i] * iwd;
        const qi = ziI[i] * iwd;
        const vr = zrR[i] - halfGamma * qr;
        const vi = zrI[i] - halfGamma * qi;
        outRe[idx] = vr;
        outIm[idx] = vi;
        energy += vr * vr + vi * vi;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const idx = gridIndex[i];
        const iwd = invWd[i];
        const qr = ziR[i] * iwd;
        const qi = ziI[i] * iwd;
        outRe[idx] = qr;
        outIm[idx] = qi;
        energy += qr * qr + qi * qi;
      }
    }
    return energy;
  }

  rebuildParameters(false);

  return {
    get count() {
      return catalog.count;
    },
    get maxM() {
      return catalog.maxM;
    },
    get maxN() {
      return catalog.maxN;
    },
    get m() {
      return catalog.m;
    },
    get n() {
      return catalog.n;
    },
    get freqHz() {
      return catalog.freqHz;
    },
    get gamma() {
      return gamma;
    },
    get isIdle() {
      return idle;
    },
    configure,
    reset,
    step,
    stepBlock,
    writeWeights,
  };
}
