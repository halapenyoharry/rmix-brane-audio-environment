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
export const DISPLACEMENT_NOISE_FLOOR = 8e-8;
export const VELOCITY_NOISE_FLOOR = 1.5e-4;

/**
 * @typedef {object} FieldEvaluator
 * @property {number} width
 * @property {number} height
 * @property {Float32Array} field
 * @property {Float32Array} power
 * @property {() => void} reset
 * @property {(weightsRe: Float32Array, weightsIm: Float32Array, dtFrameSeconds: number) => Float32Array} evaluateCoherent
 * @property {(weightsRe: Float32Array) => Float32Array} evaluateSnapshot
 */

/**
 * @typedef {object} DisplayGain
 * @property {(src: Float32Array, dst: Float32Array, signed: boolean, dtFrameSeconds: number) => number} normalize
 * @property {(mode: 'displacement' | 'velocity') => void} setMode
 * @property {(brightness: 'loudness' | 'frame') => void} setBrightness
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

  const activeNo = new Int32Array(NO);
  const activeNe = new Int32Array(NE);

  const emaPower = new Float32Array(W * H);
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
    // Sub-LSB display threshold (-66 dB below dominant active mode, < 1/8th of an 8-bit pixel step)
    let peakMag2 = 0;
    const wLen = M * N;
    for (let i = 0; i < wLen; i++) {
      const vr = weightsRe[i] || 0;
      const vi = weightsIm[i] || 0;
      const m2 = vr * vr + vi * vi;
      if (m2 > peakMag2) peakMag2 = m2;
    }
    const cutoffMag2 = peakMag2 * 2.5e-7; // (5e-4)^2 = -66 dB

    let maxActiveNo = 0;
    for (let kn = 0; kn < NO; kn++) {
      const n0 = 2 * kn;
      const baseOo = kn * MO;
      let lastOo = 0;
      for (let km = 0; km < MO; km++) {
        const idx = 2 * km * N + n0;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        const keep = vr * vr + vi * vi > cutoffMag2;
        WooR[baseOo + km] = keep ? vr : 0;
        WooI[baseOo + km] = keep ? vi : 0;
        if (keep) lastOo = km + 1;
      }
      limOo[kn] = lastOo;

      const baseEo = kn * ME;
      let lastEo = 0;
      for (let km = 0; km < ME; km++) {
        const idx = (2 * km + 1) * N + n0;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        const keep = vr * vr + vi * vi > cutoffMag2;
        WeoR[baseEo + km] = keep ? vr : 0;
        WeoI[baseEo + km] = keep ? vi : 0;
        if (keep) lastEo = km + 1;
      }
      limEo[kn] = lastEo;
      if (lastOo > 0 || lastEo > 0) {
        maxActiveNo = kn + 1;
      }
    }

    let maxActiveNe = 0;
    for (let kn = 0; kn < NE; kn++) {
      const n1 = 2 * kn + 1;
      const baseOe = kn * MO;
      let lastOe = 0;
      for (let km = 0; km < MO; km++) {
        const idx = 2 * km * N + n1;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        const keep = vr * vr + vi * vi > cutoffMag2;
        WoeR[baseOe + km] = keep ? vr : 0;
        WoeI[baseOe + km] = keep ? vi : 0;
        if (keep) lastOe = km + 1;
      }
      limOe[kn] = lastOe;

      const baseEe = kn * ME;
      let lastEe = 0;
      for (let km = 0; km < ME; km++) {
        const idx = (2 * km + 1) * N + n1;
        const vr = weightsRe[idx] || 0;
        const vi = weightsIm[idx] || 0;
        const keep = vr * vr + vi * vi > cutoffMag2;
        WeeR[baseEe + km] = keep ? vr : 0;
        WeeI[baseEe + km] = keep ? vi : 0;
        if (keep) lastEe = km + 1;
      }
      limEe[kn] = lastEe;
      if (lastOe > 0 || lastEe > 0) {
        maxActiveNe = kn + 1;
      }
    }

    // X transform over half-domain [0..HX-1], mirrored to W - 1 - x, stored [x * NO + kn] in Float64
    for (let x = 0; x < HX; x++) {
      const mx = W - 1 - x;
      const xoOff = x * MO;
      const xeOff = x * ME;
      const xNo = x * NO;
      const mxNo = mx * NO;

      for (let kn = 0; kn < maxActiveNo; kn++) {
        const mOo = limOo[kn];
        const mEo = limEo[kn];
        if (mOo === 0 && mEo === 0) {
          ToR[xNo + kn] = 0;
          ToI[xNo + kn] = 0;
          if (mx !== x) {
            ToR[mxNo + kn] = 0;
            ToI[mxNo + kn] = 0;
          }
          continue;
        }
        const wOo = kn * MO;
        const wEo = kn * ME;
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

      for (let kn = maxActiveNo; kn < NO; kn++) {
        ToR[xNo + kn] = 0;
        ToI[xNo + kn] = 0;
        if (mx !== x) {
          ToR[mxNo + kn] = 0;
          ToI[mxNo + kn] = 0;
        }
      }

      const xNe = x * NE;
      const mxNe = mx * NE;
      for (let kn = 0; kn < maxActiveNe; kn++) {
        const mOe = limOe[kn];
        const mEe = limEe[kn];
        if (mOe === 0 && mEe === 0) {
          TeR[xNe + kn] = 0;
          TeI[xNe + kn] = 0;
          if (mx !== x) {
            TeR[mxNe + kn] = 0;
            TeI[mxNe + kn] = 0;
          }
          continue;
        }
        const wOe = kn * MO;
        const wEe = kn * ME;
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
      for (let kn = maxActiveNe; kn < NE; kn++) {
        TeR[xNe + kn] = 0;
        TeI[xNe + kn] = 0;
        if (mx !== x) {
          TeR[mxNe + kn] = 0;
          TeI[mxNe + kn] = 0;
        }
      }
    }

    const dtSafe = dtFrameSeconds > 0 ? dtFrameSeconds : 1 / 60;
    const alpha = !emaInitialized ? 1.0 : 1 - Math.exp(-dtSafe / shutterSeconds);
    const oneMinusAlpha = 1 - alpha;
    emaInitialized = true;

    // Zero-inner-loop register-hoisted Y pass for standard 40-mode bank (NO === 20 && NE === 20):
    // always evaluates n=1..24 (kn=0..11) in registers, and adds n=25..40 (kn=12..19) in registers only when active.
    if (NO === 20 && NE === 20 && (H & 1) === 0) {
      const hasHighN = maxActiveNo > 12 || maxActiveNe > 12;
      for (let y = 0; y < HY; y++) {
        const my = H - 1 - y;
        const yOff = y * 20;
        const yo0 = Yo[yOff], yo1 = Yo[yOff + 1], yo2 = Yo[yOff + 2], yo3 = Yo[yOff + 3];
        const yo4 = Yo[yOff + 4], yo5 = Yo[yOff + 5], yo6 = Yo[yOff + 6], yo7 = Yo[yOff + 7];
        const yo8 = Yo[yOff + 8], yo9 = Yo[yOff + 9], yo10 = Yo[yOff + 10], yo11 = Yo[yOff + 11];

        const ye0 = Ye[yOff], ye1 = Ye[yOff + 1], ye2 = Ye[yOff + 2], ye3 = Ye[yOff + 3];
        const ye4 = Ye[yOff + 4], ye5 = Ye[yOff + 5], ye6 = Ye[yOff + 6], ye7 = Ye[yOff + 7];
        const ye8 = Ye[yOff + 8], ye9 = Ye[yOff + 9], ye10 = Ye[yOff + 10], ye11 = Ye[yOff + 11];

        const rowTop = y * W;
        const rowBot = my * W;

        if (!hasHighN) {
          for (let x = 0; x < W; x++) {
            const t = x * 20;
            const uor =
              ToR[t] * yo0 + ToR[t + 1] * yo1 + ToR[t + 2] * yo2 + ToR[t + 3] * yo3 +
              ToR[t + 4] * yo4 + ToR[t + 5] * yo5 + ToR[t + 6] * yo6 + ToR[t + 7] * yo7 +
              ToR[t + 8] * yo8 + ToR[t + 9] * yo9 + ToR[t + 10] * yo10 + ToR[t + 11] * yo11;
            const uoi =
              ToI[t] * yo0 + ToI[t + 1] * yo1 + ToI[t + 2] * yo2 + ToI[t + 3] * yo3 +
              ToI[t + 4] * yo4 + ToI[t + 5] * yo5 + ToI[t + 6] * yo6 + ToI[t + 7] * yo7 +
              ToI[t + 8] * yo8 + ToI[t + 9] * yo9 + ToI[t + 10] * yo10 + ToI[t + 11] * yo11;
            const uer =
              TeR[t] * ye0 + TeR[t + 1] * ye1 + TeR[t + 2] * ye2 + TeR[t + 3] * ye3 +
              TeR[t + 4] * ye4 + TeR[t + 5] * ye5 + TeR[t + 6] * ye6 + TeR[t + 7] * ye7 +
              TeR[t + 8] * ye8 + TeR[t + 9] * ye9 + TeR[t + 10] * ye10 + TeR[t + 11] * ye11;
            const uei =
              TeI[t] * ye0 + TeI[t + 1] * ye1 + TeI[t + 2] * ye2 + TeI[t + 3] * ye3 +
              TeI[t + 4] * ye4 + TeI[t + 5] * ye5 + TeI[t + 6] * ye6 + TeI[t + 7] * ye7 +
              TeI[t + 8] * ye8 + TeI[t + 9] * ye9 + TeI[t + 10] * ye10 + TeI[t + 11] * ye11;

            const tr = uor + uer;
            const ti = uoi + uei;
            const topIdx = rowTop + x;
            const eTop = oneMinusAlpha * emaPower[topIdx] + alpha * 0.5 * (tr * tr + ti * ti);
            emaPower[topIdx] = eTop;
            field[topIdx] = eTop > 0 ? Math.sqrt(eTop) : 0;

            const br = uor - uer;
            const bi = uoi - uei;
            const botIdx = rowBot + x;
            const eBot = oneMinusAlpha * emaPower[botIdx] + alpha * 0.5 * (br * br + bi * bi);
            emaPower[botIdx] = eBot;
            field[botIdx] = eBot > 0 ? Math.sqrt(eBot) : 0;
          }
        } else {
          const yo12 = Yo[yOff + 12], yo13 = Yo[yOff + 13], yo14 = Yo[yOff + 14], yo15 = Yo[yOff + 15];
          const yo16 = Yo[yOff + 16], yo17 = Yo[yOff + 17], yo18 = Yo[yOff + 18], yo19 = Yo[yOff + 19];
          const ye12 = Ye[yOff + 12], ye13 = Ye[yOff + 13], ye14 = Ye[yOff + 14], ye15 = Ye[yOff + 15];
          const ye16 = Ye[yOff + 16], ye17 = Ye[yOff + 17], ye18 = Ye[yOff + 18], ye19 = Ye[yOff + 19];

          for (let x = 0; x < W; x++) {
            const t = x * 20;
            const uor =
              ToR[t] * yo0 + ToR[t + 1] * yo1 + ToR[t + 2] * yo2 + ToR[t + 3] * yo3 +
              ToR[t + 4] * yo4 + ToR[t + 5] * yo5 + ToR[t + 6] * yo6 + ToR[t + 7] * yo7 +
              ToR[t + 8] * yo8 + ToR[t + 9] * yo9 + ToR[t + 10] * yo10 + ToR[t + 11] * yo11 +
              ToR[t + 12] * yo12 + ToR[t + 13] * yo13 + ToR[t + 14] * yo14 + ToR[t + 15] * yo15 +
              ToR[t + 16] * yo16 + ToR[t + 17] * yo17 + ToR[t + 18] * yo18 + ToR[t + 19] * yo19;
            const uoi =
              ToI[t] * yo0 + ToI[t + 1] * yo1 + ToI[t + 2] * yo2 + ToI[t + 3] * yo3 +
              ToI[t + 4] * yo4 + ToI[t + 5] * yo5 + ToI[t + 6] * yo6 + ToI[t + 7] * yo7 +
              ToI[t + 8] * yo8 + ToI[t + 9] * yo9 + ToI[t + 10] * yo10 + ToI[t + 11] * yo11 +
              ToI[t + 12] * yo12 + ToI[t + 13] * yo13 + ToI[t + 14] * yo14 + ToI[t + 15] * yo15 +
              ToI[t + 16] * yo16 + ToI[t + 17] * yo17 + ToI[t + 18] * yo18 + ToI[t + 19] * yo19;
            const uer =
              TeR[t] * ye0 + TeR[t + 1] * ye1 + TeR[t + 2] * ye2 + TeR[t + 3] * ye3 +
              TeR[t + 4] * ye4 + TeR[t + 5] * ye5 + TeR[t + 6] * ye6 + TeR[t + 7] * ye7 +
              TeR[t + 8] * ye8 + TeR[t + 9] * ye9 + TeR[t + 10] * ye10 + TeR[t + 11] * ye11 +
              TeR[t + 12] * ye12 + TeR[t + 13] * ye13 + TeR[t + 14] * ye14 + TeR[t + 15] * ye15 +
              TeR[t + 16] * ye16 + TeR[t + 17] * ye17 + TeR[t + 18] * ye18 + TeR[t + 19] * ye19;
            const uei =
              TeI[t] * ye0 + TeI[t + 1] * ye1 + TeI[t + 2] * ye2 + TeI[t + 3] * ye3 +
              TeI[t + 4] * ye4 + TeI[t + 5] * ye5 + TeI[t + 6] * ye6 + TeI[t + 7] * ye7 +
              TeI[t + 8] * ye8 + TeI[t + 9] * ye9 + TeI[t + 10] * ye10 + TeI[t + 11] * ye11 +
              TeI[t + 12] * ye12 + TeI[t + 13] * ye13 + TeI[t + 14] * ye14 + TeI[t + 15] * ye15 +
              TeI[t + 16] * ye16 + TeI[t + 17] * ye17 + TeI[t + 18] * ye18 + TeI[t + 19] * ye19;

            const tr = uor + uer;
            const ti = uoi + uei;
            const topIdx = rowTop + x;
            const eTop = oneMinusAlpha * emaPower[topIdx] + alpha * 0.5 * (tr * tr + ti * ti);
            emaPower[topIdx] = eTop;
            field[topIdx] = eTop > 0 ? Math.sqrt(eTop) : 0;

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

    const no4 = maxActiveNo & ~3;
    const ne4 = maxActiveNe & ~3;
    for (let y = 0; y < HY; y++) {
      const my = H - 1 - y;
      const yoOff = y * NO;
      const yeOff = y * NE;
      const rowTop = y * W;
      const rowBot = my * W;
      const sameRow = my === y;
      for (let x = 0; x < W; x++) {
        const toOff = x * NO;
        const teOff = x * NE;
        let uor = 0;
        let uoi = 0;
        for (let kn = 0; kn < no4; kn += 4) {
          const y0 = Yo[yoOff + kn], y1 = Yo[yoOff + kn + 1], y2 = Yo[yoOff + kn + 2], y3 = Yo[yoOff + kn + 3];
          uor += ToR[toOff + kn] * y0 + ToR[toOff + kn + 1] * y1 + ToR[toOff + kn + 2] * y2 + ToR[toOff + kn + 3] * y3;
          uoi += ToI[toOff + kn] * y0 + ToI[toOff + kn + 1] * y1 + ToI[toOff + kn + 2] * y2 + ToI[toOff + kn + 3] * y3;
        }
        for (let kn = no4; kn < maxActiveNo; kn++) {
          const yv = Yo[yoOff + kn];
          uor += ToR[toOff + kn] * yv;
          uoi += ToI[toOff + kn] * yv;
        }

        let uer = 0;
        let uei = 0;
        for (let kn = 0; kn < ne4; kn += 4) {
          const y0 = Ye[yeOff + kn], y1 = Ye[yeOff + kn + 1], y2 = Ye[yeOff + kn + 2], y3 = Ye[yeOff + kn + 3];
          uer += TeR[teOff + kn] * y0 + TeR[teOff + kn + 1] * y1 + TeR[teOff + kn + 2] * y2 + TeR[teOff + kn + 3] * y3;
          uei += TeI[teOff + kn] * y0 + TeI[teOff + kn + 1] * y1 + TeI[teOff + kn + 2] * y2 + TeI[teOff + kn + 3] * y3;
        }
        for (let kn = ne4; kn < maxActiveNe; kn++) {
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
        if (!sameRow) {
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
    if (rx === 4 && ry === 4) {
      for (let dy = 0; dy < dstH; dy++) {
        const sy = dy * 4;
        const r0 = sy * srcW;
        const r1 = r0 + srcW;
        const r2 = r1 + srcW;
        const r3 = r2 + srcW;
        const dstRow = dy * dstW;
        for (let dx = 0; dx < dstW; dx++) {
          const sx = dx * 4;
          dst[dstRow + dx] =
            (src[r0 + sx] + src[r0 + sx + 1] + src[r0 + sx + 2] + src[r0 + sx + 3] +
              src[r1 + sx] + src[r1 + sx + 1] + src[r1 + sx + 2] + src[r1 + sx + 3] +
              src[r2 + sx] + src[r2 + sx + 1] + src[r2 + sx + 2] + src[r2 + sx + 3] +
              src[r3 + sx] + src[r3 + sx + 1] + src[r3 + sx + 2] + src[r3 + sx + 3]) *
            0.0625;
        }
      }
      return dst;
    }
    if (rx === 2 && ry === 2) {
      for (let dy = 0; dy < dstH; dy++) {
        const r0 = dy * 2 * srcW;
        const r1 = r0 + srcW;
        const dstRow = dy * dstW;
        for (let dx = 0; dx < dstW; dx++) {
          const sx = dx * 2;
          dst[dstRow + dx] =
            (src[r0 + sx] + src[r0 + sx + 1] + src[r1 + sx] + src[r1 + sx + 1]) * 0.25;
        }
      }
      return dst;
    }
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
 * Two brightness behaviours:
 * - 'loudness' (default): the gain remembers the loudest recent moment and lets
 *   go of it over ~10 s, so a quiet passage looks quiet, silence goes dark, and
 *   beats flash against what came before. Brightness follows loudness.
 * - 'frame': the gain catches up with each moment within ~0.35 s, so every
 *   passage fills the screen whatever its loudness (the original behaviour).
 *
 * @param {{ noiseFloor?: number, mode?: 'displacement' | 'velocity', attackSeconds?: number, releaseSeconds?: number, loudnessReleaseSeconds?: number, brightness?: 'loudness' | 'frame' }} [options]
 * @returns {DisplayGain}
 */
export function createDisplayGain(options = {}) {
  const explicitFloor =
    typeof options.noiseFloor === 'number' && options.noiseFloor > 0 ? options.noiseFloor : null;
  let noiseFloor =
    explicitFloor ??
    (options.mode === 'velocity' ? VELOCITY_NOISE_FLOOR : DISPLACEMENT_NOISE_FLOOR);
  const attackSeconds =
    typeof options.attackSeconds === 'number' && options.attackSeconds > 0
      ? options.attackSeconds
      : 0.035;
  const frameReleaseSeconds =
    typeof options.releaseSeconds === 'number' && options.releaseSeconds > 0
      ? options.releaseSeconds
      : 0.35;
  const loudnessReleaseSeconds =
    typeof options.loudnessReleaseSeconds === 'number' && options.loudnessReleaseSeconds > 0
      ? options.loudnessReleaseSeconds
      : 10;
  /** @type {'loudness' | 'frame'} */
  let brightness = options.brightness === 'frame' ? 'frame' : 'loudness';

  const bins = new Int32Array(HISTOGRAM_BINS);
  let envelope = noiseFloor;
  let initialized = false;

  function reset() {
    envelope = noiseFloor;
    initialized = false;
  }

  /**
   * @param {'displacement' | 'velocity'} mode
   */
  function setMode(mode) {
    if (explicitFloor !== null) return;
    const nextFloor = mode === 'velocity' ? VELOCITY_NOISE_FLOOR : DISPLACEMENT_NOISE_FLOOR;
    if (nextFloor !== noiseFloor) {
      noiseFloor = nextFloor;
      reset();
    }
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

    // Subsample large smooth fields (stride 7, coprime with 220) for fast percentile metering
    const stride = len > 4096 ? 7 : 1;
    let sampleCount = 0;
    let maxAbs = 0;
    if (signed) {
      for (let i = 0; i < len; i += stride) {
        const a = Math.abs(src[i]);
        if (a > maxAbs) maxAbs = a;
        sampleCount++;
      }
    } else {
      for (let i = 0; i < len; i += stride) {
        const a = src[i];
        if (a > maxAbs) maxAbs = a;
        sampleCount++;
      }
    }

    let p995 = 0;
    if (maxAbs > 0) {
      bins.fill(0);
      const scaleBin = (HISTOGRAM_BINS - 1) / maxAbs;
      if (signed) {
        for (let i = 0; i < len; i += stride) {
          const b = Math.min(HISTOGRAM_BINS - 1, (Math.abs(src[i]) * scaleBin) | 0);
          bins[b]++;
        }
      } else {
        for (let i = 0; i < len; i += stride) {
          const b = Math.min(HISTOGRAM_BINS - 1, (src[i] * scaleBin) | 0);
          bins[b]++;
        }
      }
      const targetRank = Math.max(1, Math.floor(sampleCount * 0.005));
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
      const releaseSeconds = brightness === 'loudness' ? loudnessReleaseSeconds : frameReleaseSeconds;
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

  /**
   * @param {'loudness' | 'frame'} next
   */
  function setBrightness(next) {
    brightness = next === 'frame' ? 'frame' : 'loudness';
  }

  return {
    normalize,
    setMode,
    setBrightness,
    reset,
  };
}
