/**
 * Layer 3: Coherent Analytic Parity-Butterfly Field Evaluator, Anti-Aliased
 * Box Downsampler, and Noise-Gated Automatic Display Gain.
 *
 * Evaluates U_r(x, y) = Σ W_re[m,n] sin(mπx/a) sin(nπy/b) and U_i(x, y) via
 * exact reflection symmetry sin(mπ(1 − u)) = (−1)^(m+1) sin(mπu), cutting
 * operations in half with zero approximation while preserving curved Chladni
 * nodal lines and off-centre actuator asymmetry.
 */

export const FULL_WIDTH = 220;
export const FULL_HEIGHT = 176;
export const THUMB_WIDTH = 55;
export const THUMB_HEIGHT = 44;

const HISTOGRAM_BINS = 128;

/**
 * @typedef {object} FieldEvaluator
 * @property {number} width
 * @property {number} height
 * @property {Float32Array} field
 * @property {Float64Array} power
 * @property {() => void} reset
 * @property {(weightsRe: Float32Array, weightsIm: Float32Array, dtFrameSeconds: number) => Float32Array} evaluateCoherent
 * @property {(weightsRe: Float32Array) => Float32Array} evaluateSnapshot
 */

/**
 * @typedef {object} DisplayGain
 * @property {(src: Float32Array, dst: Float32Array, signed: boolean, dtFrameSeconds: number) => number} normalize
 * @property {() => void} reset
 */

/**
 * Create a reusable parity-butterfly spatial field evaluator.
 *
 * @param {{
 *   width: number,
 *   height: number,
 *   maxM: number,
 *   maxN: number,
 *   endpointGrid?: boolean,
 *   shutterSeconds?: number,
 * }} options
 * @returns {FieldEvaluator}
 */
export function createFieldEvaluator(options) {
  const W = Math.max(2, Math.floor(options.width));
  const H = Math.max(2, Math.floor(options.height));
  const M = Math.max(1, Math.floor(options.maxM));
  const N = Math.max(1, Math.floor(options.maxN));
  const endpointGrid = options.endpointGrid ?? true;
  const shutterSeconds =
    typeof options.shutterSeconds === 'number' && options.shutterSeconds > 0
      ? options.shutterSeconds
      : 0.05;

  const HX = Math.ceil(W / 2);
  const HY = Math.ceil(H / 2);
  const MO = Math.ceil(M / 2); // odd m = 1, 3, ...
  const ME = Math.floor(M / 2); // even m = 2, 4, ...
  const NO = Math.ceil(N / 2); // odd n = 1, 3, ...
  const NE = Math.floor(N / 2); // even n = 2, 4, ...

  const Xo = new Float64Array(HX * MO);
  const Xe = new Float64Array(HX * ME);
  for (let x = 0; x < HX; x++) {
    const u = endpointGrid ? x / (W - 1) : (x + 0.5) / W;
    for (let km = 0; km < MO; km++) {
      Xo[x * MO + km] = x === 0 && endpointGrid ? 0 : Math.sin((2 * km + 1) * Math.PI * u);
    }
    for (let km = 0; km < ME; km++) {
      Xe[x * ME + km] = x === 0 && endpointGrid ? 0 : Math.sin((2 * km + 2) * Math.PI * u);
    }
  }

  const Yo = new Float64Array(HY * NO);
  const Ye = new Float64Array(HY * NE);
  for (let y = 0; y < HY; y++) {
    const v = endpointGrid ? y / (H - 1) : (y + 0.5) / H;
    for (let kn = 0; kn < NO; kn++) {
      Yo[y * NO + kn] = y === 0 && endpointGrid ? 0 : Math.sin((2 * kn + 1) * Math.PI * v);
    }
    for (let kn = 0; kn < NE; kn++) {
      Ye[y * NE + kn] = y === 0 && endpointGrid ? 0 : Math.sin((2 * kn + 2) * Math.PI * v);
    }
  }

  // Transposed parity weight buffers [kn * MO + km] for contiguous inner products
  const WooR = new Float64Array(NO * MO);
  const WooI = new Float64Array(NO * MO);
  const WeoR = new Float64Array(NO * ME);
  const WeoI = new Float64Array(NO * ME);
  const WoeR = new Float64Array(NE * MO);
  const WoeI = new Float64Array(NE * MO);
  const WeeR = new Float64Array(NE * ME);
  const WeeI = new Float64Array(NE * ME);

  const limOo = new Int32Array(NO);
  const limEo = new Int32Array(NO);
  const limOe = new Int32Array(NE);
  const limEe = new Int32Array(NE);

  const ToR = new Float64Array(W * NO);
  const ToI = new Float64Array(W * NO);
  const TeR = new Float64Array(W * NE);
  const TeI = new Float64Array(W * NE);

  const emaPower = new Float64Array(W * H);
  const field = new Float32Array(W * H);
  let emaInitialized = false;

  function reset() {
    emaPower.fill(0);
    field.fill(0);
    emaInitialized = false;
  }

  /**
   * Evaluate coherent RMS envelope sqrt(EMA(0.5 * (Ur^2 + Ui^2))).
   *
   * @param {Float32Array} weightsRe
   * @param {Float32Array} weightsIm
   * @param {number} dtFrameSeconds
   * @returns {Float32Array}
   */
  function evaluateCoherent(weightsRe, weightsIm, dtFrameSeconds) {
    for (let kn = 0; kn < NO; kn++) {
      const n0 = 2 * kn;
      const baseOo = kn * MO;
      let lastOo = 0;
      for (let km = 0; km < MO; km++) {
        const idx = 2 * km * N + n0;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        WooR[baseOo + km] = vr;
        WooI[baseOo + km] = vi;
        if (vr !== 0 || vi !== 0) lastOo = km + 1;
      }
      limOo[kn] = lastOo;

      const baseEo = kn * ME;
      let lastEo = 0;
      for (let km = 0; km < ME; km++) {
        const idx = (2 * km + 1) * N + n0;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        WeoR[baseEo + km] = vr;
        WeoI[baseEo + km] = vi;
        if (vr !== 0 || vi !== 0) lastEo = km + 1;
      }
      limEo[kn] = lastEo;
    }

    for (let kn = 0; kn < NE; kn++) {
      const n1 = 2 * kn + 1;
      const baseOe = kn * MO;
      let lastOe = 0;
      for (let km = 0; km < MO; km++) {
        const idx = 2 * km * N + n1;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        WoeR[baseOe + km] = vr;
        WoeI[baseOe + km] = vi;
        if (vr !== 0 || vi !== 0) lastOe = km + 1;
      }
      limOe[kn] = lastOe;

      const baseEe = kn * ME;
      let lastEe = 0;
      for (let km = 0; km < ME; km++) {
        const idx = (2 * km + 1) * N + n1;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        WeeR[baseEe + km] = vr;
        WeeI[baseEe + km] = vi;
        if (vr !== 0 || vi !== 0) lastEe = km + 1;
      }
      limEe[kn] = lastEe;
    }

    // X transform over half-domain [0..HX-1], mirrored to W - 1 - x
    for (let x = 0; x < HX; x++) {
      const mx = W - 1 - x;
      const xoOff = x * MO;
      const xeOff = x * ME;
      const xNo = x * NO;
      const mxNo = mx * NO;

      for (let kn = 0; kn < NO; kn++) {
        const wOo = kn * MO;
        const wEo = kn * ME;
        const mOo = limOo[kn];
        const mEo = limEo[kn];
        let sor = 0;
        let soi = 0;
        let ser = 0;
        let sei = 0;
        for (let km = 0; km < mOo; km++) {
          const xv = Xo[xoOff + km];
          sor += xv * WooR[wOo + km];
          soi += xv * WooI[wOo + km];
        }
        for (let km = 0; km < mEo; km++) {
          const xv = Xe[xeOff + km];
          ser += xv * WeoR[wEo + km];
          sei += xv * WeoI[wEo + km];
        }
        ToR[xNo + kn] = sor + ser;
        ToI[xNo + kn] = soi + sei;
        if (mx !== x) {
          ToR[mxNo + kn] = sor - ser;
          ToI[mxNo + kn] = soi - sei;
        }
      }

      const xNe = x * NE;
      const mxNe = mx * NE;
      for (let kn = 0; kn < NE; kn++) {
        const wOe = kn * MO;
        const wEe = kn * ME;
        const mOe = limOe[kn];
        const mEe = limEe[kn];
        let sor = 0;
        let soi = 0;
        let ser = 0;
        let sei = 0;
        for (let km = 0; km < mOe; km++) {
          const xv = Xo[xoOff + km];
          sor += xv * WoeR[wOe + km];
          soi += xv * WoeI[wOe + km];
        }
        for (let km = 0; km < mEe; km++) {
          const xv = Xe[xeOff + km];
          ser += xv * WeeR[wEe + km];
          sei += xv * WeeI[wEe + km];
        }
        TeR[xNe + kn] = sor + ser;
        TeI[xNe + kn] = soi + sei;
        if (mx !== x) {
          TeR[mxNe + kn] = sor - ser;
          TeI[mxNe + kn] = soi - sei;
        }
      }
    }

    const dtSafe = dtFrameSeconds > 0 ? dtFrameSeconds : 1 / 60;
    const alpha = !emaInitialized ? 1.0 : 1 - Math.exp(-dtSafe / shutterSeconds);
    const oneMinusAlpha = 1 - alpha;
    emaInitialized = true;

    // Y transform over half-domain [0..HY-1], mirrored to H - 1 - y
    for (let y = 0; y < HY; y++) {
      const my = H - 1 - y;
      const yoOff = y * NO;
      const yeOff = y * NE;
      const rowTop = y * W;
      const rowBot = my * W;

      for (let x = 0; x < W; x++) {
        const toOff = x * NO;
        const teOff = x * NE;
        let uor = 0;
        let uoi = 0;
        for (let kn = 0; kn < NO; kn++) {
          const yv = Yo[yoOff + kn];
          uor += ToR[toOff + kn] * yv;
          uoi += ToI[toOff + kn] * yv;
        }
        let uer = 0;
        let uei = 0;
        for (let kn = 0; kn < NE; kn++) {
          const yv = Ye[yeOff + kn];
          uer += TeR[teOff + kn] * yv;
          uei += TeI[teOff + kn] * yv;
        }

        const tr = uor + uer;
        const ti = uoi + uei;
        const topIdx = rowTop + x;
        const eTop = oneMinusAlpha * emaPower[topIdx] + alpha * 0.5 * (tr * tr + ti * ti);
        emaPower[topIdx] = eTop;
        field[topIdx] = eTop > 0 ? Math.sqrt(eTop) : 0;

        if (my !== y) {
          const br = uor - uer;
          const bi = uoi - uei;
          const botIdx = rowBot + x;
          const eBot = oneMinusAlpha * emaPower[botIdx] + alpha * 0.5 * (br * br + bi * bi);
          emaPower[botIdx] = eBot;
          field[botIdx] = eBot > 0 ? Math.sqrt(eBot) : 0;
        }
      }
    }

    return field;
  }

  /**
   * Evaluate instantaneous signed displacement snapshot u(x, y) = Σ W_re[m,n] φ_mn(x, y).
   *
   * @param {Float32Array} weightsRe
   * @returns {Float32Array}
   */
  function evaluateSnapshot(weightsRe) {
    for (let kn = 0; kn < NO; kn++) {
      const n0 = 2 * kn;
      const baseOo = kn * MO;
      let lastOo = 0;
      for (let km = 0; km < MO; km++) {
        const vr = weightsRe[2 * km * N + n0] || 0;
        WooR[baseOo + km] = vr;
        if (vr !== 0) lastOo = km + 1;
      }
      limOo[kn] = lastOo;

      const baseEo = kn * ME;
      let lastEo = 0;
      for (let km = 0; km < ME; km++) {
        const vr = weightsRe[(2 * km + 1) * N + n0] || 0;
        WeoR[baseEo + km] = vr;
        if (vr !== 0) lastEo = km + 1;
      }
      limEo[kn] = lastEo;
    }

    for (let kn = 0; kn < NE; kn++) {
      const n1 = 2 * kn + 1;
      const baseOe = kn * MO;
      let lastOe = 0;
      for (let km = 0; km < MO; km++) {
        const vr = weightsRe[2 * km * N + n1] || 0;
        WoeR[baseOe + km] = vr;
        if (vr !== 0) lastOe = km + 1;
      }
      limOe[kn] = lastOe;

      const baseEe = kn * ME;
      let lastEe = 0;
      for (let km = 0; km < ME; km++) {
        const vr = weightsRe[(2 * km + 1) * N + n1] || 0;
        WeeR[baseEe + km] = vr;
        if (vr !== 0) lastEe = km + 1;
      }
      limEe[kn] = lastEe;
    }

    for (let x = 0; x < HX; x++) {
      const mx = W - 1 - x;
      const xoOff = x * MO;
      const xeOff = x * ME;
      const xNo = x * NO;
      const mxNo = mx * NO;

      for (let kn = 0; kn < NO; kn++) {
        const wOo = kn * MO;
        const wEo = kn * ME;
        const mOo = limOo[kn];
        const mEo = limEo[kn];
        let sor = 0;
        let ser = 0;
        for (let km = 0; km < mOo; km++) sor += Xo[xoOff + km] * WooR[wOo + km];
        for (let km = 0; km < mEo; km++) ser += Xe[xeOff + km] * WeoR[wEo + km];
        ToR[xNo + kn] = sor + ser;
        if (mx !== x) ToR[mxNo + kn] = sor - ser;
      }

      const xNe = x * NE;
      const mxNe = mx * NE;
      for (let kn = 0; kn < NE; kn++) {
        const wOe = kn * MO;
        const wEe = kn * ME;
        const mOe = limOe[kn];
        const mEe = limEe[kn];
        let sor = 0;
        let ser = 0;
        for (let km = 0; km < mOe; km++) sor += Xo[xoOff + km] * WoeR[wOe + km];
        for (let km = 0; km < mEe; km++) ser += Xe[xeOff + km] * WeeR[wEe + km];
        TeR[xNe + kn] = sor + ser;
        if (mx !== x) TeR[mxNe + kn] = sor - ser;
      }
    }

    for (let y = 0; y < HY; y++) {
      const my = H - 1 - y;
      const yoOff = y * NO;
      const yeOff = y * NE;
      const rowTop = y * W;
      const rowBot = my * W;
      for (let x = 0; x < W; x++) {
        const toOff = x * NO;
        const teOff = x * NE;
        let uo = 0;
        let ue = 0;
        for (let kn = 0; kn < NO; kn++) uo += ToR[toOff + kn] * Yo[yoOff + kn];
        for (let kn = 0; kn < NE; kn++) ue += TeR[teOff + kn] * Ye[yeOff + kn];
        field[rowTop + x] = uo + ue;
        if (my !== y) field[rowBot + x] = uo - ue;
      }
    }

    return field;
  }

  return {
    get width() {
      return W;
    },
    get height() {
      return H;
    },
    get field() {
      return field;
    },
    get power() {
      return emaPower;
    },
    reset,
    evaluateCoherent,
    evaluateSnapshot,
  };
}

/**
 * Anti-aliased RMS downsample from strictly bandlimited mean-square power (srcW × srcH)
 * into RMS amplitude (dstW × dstH): averages additive energy per pixel box, then takes sqrt.
 *
 * @param {Float64Array | Float32Array} powerSrc
 * @param {number} srcW
 * @param {number} srcH
 * @param {Float32Array} dst
 * @param {number} dstW
 * @param {number} dstH
 * @returns {Float32Array}
 */
export function downsamplePowerToRms(powerSrc, srcW, srcH, dst, dstW, dstH) {
  downsampleBox(/** @type {Float32Array} */ (powerSrc), srcW, srcH, dst, dstW, dstH);
  for (let i = 0; i < dst.length; i++) {
    dst[i] = dst[i] > 0 ? Math.sqrt(dst[i]) : 0;
  }
  return dst;
}

/**
 * Anti-aliased area/box downsample from (srcW × srcH) into (dstW × dstH).
 * Uses fast exact integer block averaging when srcW % dstW === 0 and srcH % dstH === 0,
 * and exact fractional box coverage otherwise. Zero heap allocations.
 *
 * @param {Float32Array | Float64Array} src
 * @param {number} srcW
 * @param {number} srcH
 * @param {Float32Array} dst
 * @param {number} dstW
 * @param {number} dstH
 * @returns {Float32Array}
 */
export function downsampleBox(src, srcW, srcH, dst, dstW, dstH) {
  if (srcW % dstW === 0 && srcH % dstH === 0) {
    const rx = srcW / dstW;
    const ry = srcH / dstH;
    const invArea = 1 / (rx * ry);
    for (let dy = 0; dy < dstH; dy++) {
      const sy0 = dy * ry;
      const dstRow = dy * dstW;
      for (let dx = 0; dx < dstW; dx++) {
        const sx0 = dx * rx;
        let sum = 0;
        for (let ky = 0; ky < ry; ky++) {
          const srcRow = (sy0 + ky) * srcW + sx0;
          for (let kx = 0; kx < rx; kx++) {
            sum += src[srcRow + kx];
          }
        }
        dst[dstRow + dx] = sum * invArea;
      }
    }
    return dst;
  }

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  const invArea = 1 / (scaleX * scaleY);
  for (let dy = 0; dy < dstH; dy++) {
    const y0 = dy * scaleY;
    const y1 = y0 + scaleY;
    const iy0 = Math.floor(y0);
    const iy1 = Math.min(srcH - 1, Math.ceil(y1) - 1);
    for (let dx = 0; dx < dstW; dx++) {
      const x0 = dx * scaleX;
      const x1 = x0 + scaleX;
      const ix0 = Math.floor(x0);
      const ix1 = Math.min(srcW - 1, Math.ceil(x1) - 1);
      let sum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
        const rowOff = sy * srcW;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, x1) - Math.max(sx, x0);
          sum += src[rowOff + sx] * wx * wy;
        }
      }
      dst[dy * dstW + dx] = sum * invArea;
    }
  }
  return dst;
}

/**
 * Noise-gated 99.5th-percentile automatic display gain.
 * Prevents 1-pixel actuator spikes from crushing contrast AND prevents sentence
 * pauses from amplifying near-zero background hiss.
 *
 * @param {{ noiseFloor?: number, attackSeconds?: number, releaseSeconds?: number }} [options]
 * @returns {DisplayGain}
 */
export function createDisplayGain(options = {}) {
  const noiseFloor =
    typeof options.noiseFloor === 'number' && options.noiseFloor > 0
      ? options.noiseFloor
      : 1e-5;
  const attackSeconds =
    typeof options.attackSeconds === 'number' && options.attackSeconds > 0
      ? options.attackSeconds
      : 0.035;
  const releaseSeconds =
    typeof options.releaseSeconds === 'number' && options.releaseSeconds > 0
      ? options.releaseSeconds
      : 0.35;

  const bins = new Int32Array(HISTOGRAM_BINS);
  let envelope = noiseFloor;
  let initialized = false;

  function reset() {
    envelope = noiseFloor;
    initialized = false;
  }

  /**
   * @param {Float32Array} src
   * @param {Float32Array} dst
   * @param {boolean} signed
   * @param {number} dtFrameSeconds
   * @returns {number} Active scale denominator
   */
  function normalize(src, dst, signed, dtFrameSeconds) {
    const len = src.length;
    if (len === 0) return noiseFloor;

    let maxAbs = 0;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(src[i]);
      if (a > maxAbs) maxAbs = a;
    }

    let p995 = 0;
    if (maxAbs > 0) {
      bins.fill(0);
      const scaleBin = (HISTOGRAM_BINS - 1) / maxAbs;
      for (let i = 0; i < len; i++) {
        const b = Math.min(HISTOGRAM_BINS - 1, Math.floor(Math.abs(src[i]) * scaleBin));
        bins[b]++;
      }
      const targetRank = Math.max(1, Math.floor(len * 0.005));
      let acc = 0;
      let chosenBin = HISTOGRAM_BINS - 1;
      for (let b = HISTOGRAM_BINS - 1; b >= 0; b--) {
        acc += bins[b];
        if (acc >= targetRank) {
          chosenBin = b;
          break;
        }
      }
      p995 = ((chosenBin + 1) / HISTOGRAM_BINS) * maxAbs;
    }

    const target = Math.max(noiseFloor, p995 * 1.08);
    const dt = dtFrameSeconds > 0 ? dtFrameSeconds : 1 / 60;
    if (!initialized) {
      envelope = target;
      initialized = true;
    } else {
      const tau = target > envelope ? attackSeconds : releaseSeconds;
      const coeff = 1 - Math.exp(-dt / tau);
      envelope += coeff * (target - envelope);
    }

    const denom = Math.max(noiseFloor, envelope);
    const inv = 1 / denom;

    if (signed) {
      for (let i = 0; i < len; i++) {
        const v = src[i] * inv;
        dst[i] = v < -1 ? -1 : v > 1 ? 1 : v;
      }
    } else {
      for (let i = 0; i < len; i++) {
        const v = src[i] * inv;
        dst[i] = v <= 0 ? 0 : v > 1 ? 1 : v;
      }
    }

    return denom;
  }

  return {
    normalize,
    reset,
  };
}
