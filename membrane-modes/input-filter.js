/**
 * Layer 1: Audio Input Hygiene, Anti-Alias Decimator, and 1D Hilbert Quadrature Pair.
 *
 * Keeps DC rejection, stereo downmixing, anti-alias sibilant filtering, and
 * analytic quadrature strictly outside Layer 2 (the modal wave equation).
 */

const BUTTERWORTH_8_QS = [0.50979558, 0.60134489, 0.89997622, 2.56291545];
const HILBERT_HALF = 127;
const HILBERT_ODD_COUNT = 64;
const HILBERT_RING_SIZE = 256;
const HILBERT_RING_MASK = 255;

/** @type {Float64Array} */
const HILBERT_ODD_TAPS = (() => {
  const taps = new Float64Array(HILBERT_ODD_COUNT);
  for (let idx = 0; idx < HILBERT_ODD_COUNT; idx++) {
    const k = 2 * idx + 1;
    const window = 0.54 + 0.46 * Math.cos((Math.PI * k) / HILBERT_HALF);
    taps[idx] = (2 / (Math.PI * k)) * window;
  }
  return taps;
})();

/**
 * @typedef {object} DecimationSpec
 * @property {number} factor
 * @property {number} modeRate
 * @property {number} dt
 * @property {number} cutoffHz
 */

/**
 * @typedef {object} InputFilter
 * @property {number} factor
 * @property {number} modeRate
 * @property {number} dt
 * @property {(opts: { sampleRate?: number, maxHz?: number, dcCutoffHz?: number }) => void} reconfigure
 * @property {() => void} reset
 * @property {(channels: readonly Float32Array[], blockLength: number, outReal: Float64Array, outImag: Float64Array) => number} processBlock
 */

/**
 * Compute integer decimation factor, resulting modal sample rate, timestep, and anti-alias cutoff.
 *
 * @param {number} sampleRate
 * @param {number} [maxHz=2560]
 * @returns {DecimationSpec}
 */
export function computeDecimation(sampleRate, maxHz = 2560) {
  const safeSr = Number.isFinite(sampleRate) && sampleRate > 1000 ? sampleRate : 48000;
  const safeMax = Number.isFinite(maxHz) && maxHz > 40 ? maxHz : 2560;
  const targetRate = Math.max(8000, Math.ceil(3.125 * safeMax));
  const factor = Math.max(1, Math.floor(safeSr / targetRate));
  const modeRate = safeSr / factor;
  const dt = 1 / modeRate;
  const cutoffHz = Math.min(0.39 * modeRate, Math.max(120, 1.05 * safeMax), 0.45 * safeSr);
  return { factor, modeRate, dt, cutoffHz };
}

/**
 * Compute bilinear-transformed low-pass biquad coefficients.
 *
 * @param {number} sampleRate
 * @param {number} cutoffHz
 * @param {number} q
 * @returns {{ b0: number, b1: number, b2: number, a1: number, a2: number }}
 */
function designLowpassBiquad(sampleRate, cutoffHz, q) {
  const k = Math.tan((Math.PI * cutoffHz) / sampleRate);
  const k2 = k * k;
  const norm = 1 / (1 + k / q + k2);
  const b0 = k2 * norm;
  const b1 = 2 * b0;
  const b2 = b0;
  const a1 = 2 * (k2 - 1) * norm;
  const a2 = (1 - k / q + k2) * norm;
  return { b0, b1, b2, a1, a2 };
}

/**
 * Create a Layer-1 audio input filter with zero per-block heap allocations.
 *
 * @param {{ sampleRate: number, maxHz?: number, dcCutoffHz?: number }} options
 * @returns {InputFilter}
 */
export function createInputFilter(options) {
  let currentSr = options.sampleRate || 48000;
  let currentMaxHz = options.maxHz ?? 2560;
  let currentDcHz = options.dcCutoffHz ?? 8;

  let factor = 6;
  let modeRate = 8000;
  let dt = 1 / 8000;
  let dcR = 0.999;

  // 4 cascaded biquads (8th-order Butterworth): 5 coeffs + 2 Direct-Form-II Transposed states each
  const bqCoeffs = new Float64Array(4 * 5);
  const bqState = new Float64Array(4 * 2);

  let dcPrevX = 0;
  let dcPrevY = 0;
  let decimPhase = 0;

  const hilbRing = new Float64Array(HILBERT_RING_SIZE);
  let hilbWrite = 0;

  function rebuildCoefficients() {
    const spec = computeDecimation(currentSr, currentMaxHz);
    factor = spec.factor;
    modeRate = spec.modeRate;
    dt = spec.dt;
    dcR = Math.exp((-2 * Math.PI * Math.max(1, currentDcHz)) / currentSr);

    for (let s = 0; s < 4; s++) {
      const c = designLowpassBiquad(currentSr, spec.cutoffHz, BUTTERWORTH_8_QS[s]);
      const base = s * 5;
      bqCoeffs[base] = c.b0;
      bqCoeffs[base + 1] = c.b1;
      bqCoeffs[base + 2] = c.b2;
      bqCoeffs[base + 3] = c.a1;
      bqCoeffs[base + 4] = c.a2;
    }
    if (decimPhase >= factor) {
      decimPhase = 0;
    }
  }

  function reset() {
    dcPrevX = 0;
    dcPrevY = 0;
    decimPhase = 0;
    bqState.fill(0);
    hilbRing.fill(0);
    hilbWrite = 0;
  }

  /**
   * @param {{ sampleRate?: number, maxHz?: number, dcCutoffHz?: number }} opts
   */
  function reconfigure(opts) {
    let changed = false;
    if (opts.sampleRate !== undefined && opts.sampleRate !== currentSr) {
      currentSr = opts.sampleRate;
      changed = true;
    }
    if (opts.maxHz !== undefined && opts.maxHz !== currentMaxHz) {
      currentMaxHz = opts.maxHz;
      changed = true;
    }
    if (opts.dcCutoffHz !== undefined && opts.dcCutoffHz !== currentDcHz) {
      currentDcHz = opts.dcCutoffHz;
      changed = true;
    }
    if (changed) {
      rebuildCoefficients();
    }
  }

  /**
   * Downmix, DC-block, anti-alias low-pass, decimate, and form analytic pair (sr, si).
   *
   * @param {readonly Float32Array[]} channels
   * @param {number} blockLength
   * @param {Float64Array} outReal
   * @param {Float64Array} outImag
   * @returns {number}
   */
  function processBlock(channels, blockLength, outReal, outImag) {
    const chCount = channels.length;
    const invCh = chCount > 1 ? 1 / chCount : 1;
    let outCount = 0;

    for (let i = 0; i < blockLength; i++) {
      let x = 0;
      if (chCount === 1) {
        x = channels[0][i] || 0;
      } else if (chCount > 1) {
        for (let c = 0; c < chCount; c++) {
          x += channels[c][i] || 0;
        }
        x *= invCh;
      }

      // 1. First-order DC blocker at input boundary
      const dcY = x - dcPrevX + dcR * dcPrevY;
      dcPrevX = x;
      dcPrevY = dcY;

      // 2. 8th-order Butterworth anti-alias filter (DF-II Transposed)
      let v = dcY;
      for (let s = 0; s < 4; s++) {
        const cb = s * 5;
        const sb = s * 2;
        const y = bqCoeffs[cb] * v + bqState[sb];
        bqState[sb] = bqCoeffs[cb + 1] * v - bqCoeffs[cb + 3] * y + bqState[sb + 1];
        bqState[sb + 1] = bqCoeffs[cb + 2] * v - bqCoeffs[cb + 4] * y;
        v = y;
      }

      // 3. Persistent-phase integer decimation + 63-tap odd Hilbert pair
      if (decimPhase === 0) {
        hilbRing[hilbWrite] = v;
        const center = (hilbWrite - HILBERT_HALF) & HILBERT_RING_MASK;
        let imag = 0;
        for (let t = 0; t < HILBERT_ODD_COUNT; t++) {
          const k = 2 * t + 1;
          const past = hilbRing[(center - k) & HILBERT_RING_MASK];
          const fut = hilbRing[(center + k) & HILBERT_RING_MASK];
          imag += HILBERT_ODD_TAPS[t] * (past - fut);
        }
        outReal[outCount] = hilbRing[center];
        outImag[outCount] = imag;
        outCount++;
        hilbWrite = (hilbWrite + 1) & HILBERT_RING_MASK;
      }
      decimPhase++;
      if (decimPhase >= factor) {
        decimPhase = 0;
      }
    }

    return outCount;
  }

  rebuildCoefficients();

  return {
    get factor() {
      return factor;
    },
    get modeRate() {
      return modeRate;
    },
    get dt() {
      return dt;
    },
    reconfigure,
    reset,
    processBlock,
  };
}
