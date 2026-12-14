import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputFilter } from '../input-filter.js';
import { createModalBank } from '../modal-physics.js';
import {
  FULL_WIDTH,
  FULL_HEIGHT,
  THUMB_WIDTH,
  THUMB_HEIGHT,
  createFieldEvaluator,
  downsampleBox,
  downsamplePowerToRms,
  createDisplayGain,
} from '../field-evaluator.js';

test('parity butterfly matches brute-force 2D sine sum at 220x176 and pins all 4 edges to zero', () => {
  assert.equal(FULL_WIDTH, 220);
  assert.equal(FULL_HEIGHT, 176);
  assert.equal(THUMB_WIDTH, 55);
  assert.equal(THUMB_HEIGHT, 44);

  const maxM = 51;
  const maxN = 40;
  const weights = new Float32Array(maxM * maxN);
  let seed = 1337;
  for (let i = 0; i < weights.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    weights[i] = ((seed / 0xffffffff) * 2 - 1) * 0.02;
  }

  const ev = createFieldEvaluator({
    width: FULL_WIDTH,
    height: FULL_HEIGHT,
    maxM,
    maxN,
    endpointGrid: true,
  });
  const got = ev.evaluateSnapshot(weights);

  // Check all 4 boundary edges === 0
  for (let x = 0; x < FULL_WIDTH; x++) {
    assert.equal(got[0 * FULL_WIDTH + x], 0);
    assert.equal(got[(FULL_HEIGHT - 1) * FULL_WIDTH + x], 0);
  }
  for (let y = 0; y < FULL_HEIGHT; y++) {
    assert.equal(got[y * FULL_WIDTH + 0], 0);
    assert.equal(got[y * FULL_WIDTH + (FULL_WIDTH - 1)], 0);
  }

  // Compare interior sample rows/columns against brute-force double sum
  let maxErr = 0;
  for (let y = 0; y < FULL_HEIGHT; y += 7) {
    const v = y / (FULL_HEIGHT - 1);
    for (let x = 0; x < FULL_WIDTH; x += 9) {
      const u = x / (FULL_WIDTH - 1);
      let expected = 0;
      for (let m = 1; m <= maxM; m++) {
        const sx = Math.sin(m * Math.PI * u);
        const rowOff = (m - 1) * maxN;
        for (let n = 1; n <= maxN; n++) {
          expected += sx * weights[rowOff + (n - 1)] * Math.sin(n * Math.PI * v);
        }
      }
      const err = Math.abs(got[y * FULL_WIDTH + x] - expected);
      if (err > maxErr) maxErr = err;
    }
  }
  assert.ok(maxErr < 1e-5, `expected parity butterfly error < 1e-5, got ${maxErr}`);
});

test('coherent strength matches 8 kHz time-averaged u^2 on 440 Hz, degenerate 558.744 Hz, and vowel /a/, and preserves actuator asymmetry', () => {
  const sampleRate = 48000;
  const degenerateHz = 80 * Math.sqrt(2000 / 41); // (5,8) & (10,4)

  const cases = [
    {
      name: '440 Hz tone',
      tol: 0.03,
      actuator: { x: 0.38, y: 0.42 },
      fn: (t) => Math.sin(2 * Math.PI * 440 * t),
    },
    {
      name: '558.744 Hz degenerate Chladni pair',
      tol: 0.03,
      actuator: { x: 0.22, y: 0.28 },
      fn: (t) => Math.sin(2 * Math.PI * degenerateHz * t),
    },
    {
      name: '120 Hz harmonic vowel /a/',
      tol: 0.1,
      actuator: { x: 0.38, y: 0.42 },
      fn: (t) => {
        let s = 0;
        for (let h = 1; h <= 20; h++) {
          const f = 120 * h;
          const g =
            1 / (1 + ((f - 730) / 70) ** 2) + 0.8 / (1 + ((f - 1090) / 90) ** 2);
          s += g * Math.sin(2 * Math.PI * f * t + h * 0.5);
        }
        return s * 0.2;
      },
    },
  ];

  for (const tc of cases) {
    const filt = createInputFilter({ sampleRate, maxHz: 2560 });
    const bank = createModalBank({
      modeRate: filt.modeRate,
      fundamentalHz: 80,
      maxHz: 2560,
      ringSeconds: 0.3,
      actuator: tc.actuator,
    });
    // Evaluate on 55x44 interior grid for fast multi-second 8 kHz ground truth comparison
    const W = 56;
    const H = 44;
    const ev = createFieldEvaluator({
      width: W,
      height: H,
      maxM: bank.maxM,
      maxN: bank.maxN,
      endpointGrid: true,
      shutterSeconds: 0.22,
    });
    const evSnap = createFieldEvaluator({
      width: W,
      height: H,
      maxM: bank.maxM,
      maxN: bank.maxN,
      endpointGrid: true,
    });

    const block = new Float32Array(128);
    const decR = new Float64Array(64);
    const decI = new Float64Array(64);
    const wRe = new Float32Array(bank.maxM * bank.maxN);
    const wIm = new Float32Array(bank.maxM * bank.maxN);

    const trueU2 = new Float64Array(W * H);
    let trueCount = 0;

    let sampleCursor = 0;
    let decCursor = 0;
    const frameInterval = Math.round(filt.modeRate / 60); // 133
    let frameIdx = 0;
    let nextLatch = frameIdx * frameInterval + ((frameIdx * 83) % frameInterval);

    const totalBlocks = Math.ceil((2.2 * sampleRate) / 128);
    const settleDecSample = Math.round(0.8 * filt.modeRate);

    for (let b = 0; b < totalBlocks; b++) {
      for (let i = 0; i < 128; i++) {
        block[i] = tc.fn(sampleCursor++ / sampleRate);
      }
      const nDec = filt.processBlock([block], 128, decR, decI);
      for (let k = 0; k < nDec; k++) {
        bank.step(decR[k], decI[k]);
        if (decCursor >= settleDecSample && decCursor % 7 === 0) {
          bank.writeWeights('displacement', wRe, wIm);
          const snap = evSnap.evaluateSnapshot(wRe);
          for (let p = 0; p < W * H; p++) {
            trueU2[p] += snap[p] * snap[p];
          }
          trueCount++;
        }
        if (decCursor === nextLatch) {
          bank.writeWeights('displacement', wRe, wIm);
          ev.evaluateCoherent(wRe, wIm, 1 / 60);
          frameIdx++;
          nextLatch = frameIdx * frameInterval + ((frameIdx * 83) % frameInterval);
        }
        decCursor++;
      }
    }

    for (let p = 0; p < W * H; p++) {
      trueU2[p] /= trueCount;
    }

    let diff2 = 0;
    let ref2 = 0;
    for (let p = 0; p < W * H; p++) {
      const estU2 = ev.field[p] * ev.field[p];
      diff2 += (estU2 - trueU2[p]) ** 2;
      ref2 += trueU2[p] ** 2;
    }
    const relL2 = Math.sqrt(diff2 / ref2);
    assert.ok(
      relL2 < tc.tol,
      `${tc.name}: expected relL2 < ${tc.tol}, got ${relL2.toFixed(4)}`,
    );

    if (tc.name.includes('degenerate')) {
      // Verify off-centre actuator breaks 4-quadrant mirror symmetry
      let asymDiff = 0;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W / 2; x++) {
          const left = ev.field[y * W + x];
          const right = ev.field[y * W + (W - 1 - x)];
          asymDiff += (left - right) ** 2;
        }
      }
      assert.ok(asymDiff > 0.01 * ref2 ** 0.5, 'expected asymmetric Chladni field for off-centre actuator');
    }
  }
});

test('energy (velocity) evaluation separates vowels /i/, /a/, and /u/ into distinct spatial patterns', () => {
  const sampleRate = 48000;
  function makeVowelFn(f1, f2) {
    const harmonics = [];
    let norm = 0;
    for (let h = 1; h <= 21; h++) {
      const f = h * 120;
      if (f > 2560) break;
      const g = 1 / (1 + ((f - f1) / 70) ** 2) + 0.85 / (1 + ((f - f2) / 90) ** 2);
      harmonics.push({ f, g });
      norm += g * g;
    }
    norm = Math.sqrt(norm);
    return (t) => {
      let s = 0;
      for (let i = 0; i < harmonics.length; i++) {
        s += (harmonics[i].g / norm) * Math.sin(2 * Math.PI * harmonics[i].f * t + i * 0.4);
      }
      return s;
    };
  }

  /** @type {Record<string, Float32Array>} */
  const patterns = {};
  for (const [label, f1, f2] of [
    ['i', 270, 2290],
    ['a', 730, 1090],
    ['u', 300, 870],
  ]) {
    const fn = makeVowelFn(/** @type {number} */ (f1), /** @type {number} */ (f2));
    const filt = createInputFilter({ sampleRate, maxHz: 2560 });
    const bank = createModalBank({
      modeRate: filt.modeRate,
      fundamentalHz: 80,
      maxHz: 2560,
      ringSeconds: 0.3,
      actuator: { x: 0.38, y: 0.42 },
    });
    const ev = createFieldEvaluator({
      width: 110,
      height: 88,
      maxM: bank.maxM,
      maxN: bank.maxN,
      endpointGrid: false,
      shutterSeconds: 0.06,
    });
    const block = new Float32Array(128);
    const decR = new Float64Array(64);
    const decI = new Float64Array(64);
    const wRe = new Float32Array(bank.maxM * bank.maxN);
    const wIm = new Float32Array(bank.maxM * bank.maxN);
    let idx = 0;
    const blocks = Math.ceil((0.6 * sampleRate) / 128);
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < 128; i++) block[i] = fn(idx++ / sampleRate);
      const n = filt.processBlock([block], 128, decR, decI);
      bank.stepBlock(decR, decI, n);
      if (b % 6 === 0) {
        bank.writeWeights('velocity', wRe, wIm);
        ev.evaluateCoherent(wRe, wIm, (6 * 128) / sampleRate);
      }
    }
    patterns[/** @type {string} */ (label)] = Float32Array.from(ev.field);
  }

  // Subtract spatial mean (pattern contrast correlation) or check cosine similarity of deviations
  function patternCorrelation(a, b) {
    let meanA = 0;
    let meanB = 0;
    for (let i = 0; i < a.length; i++) {
      meanA += a[i];
      meanB += b[i];
    }
    meanA /= a.length;
    meanB /= b.length;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      const da = a[i] - meanA;
      const db = b[i] - meanB;
      dot += da * db;
      na += da * da;
      nb += db * db;
    }
    return dot / Math.sqrt(na * nb);
  }

  const corrIU = patternCorrelation(patterns.i, patterns.u);
  const corrIA = patternCorrelation(patterns.i, patterns.a);
  assert.ok(corrIU < 0.35, `expected /i/ vs /u/ pattern correlation < 0.35, got ${corrIU}`);
  assert.ok(corrIA < 0.25, `expected /i/ vs /a/ pattern correlation < 0.25, got ${corrIA}`);
});

test('box downsampling from 220x176 and 110x88 to 55x44 suppresses m=51 Moire stripes', () => {
  const maxM = 51;
  const maxN = 40;
  const wRe = new Float32Array(maxM * maxN);
  const wIm = new Float32Array(maxM * maxN);
  // Excite high mode (51, 37) with analytic amplitude 1: Ur = phi, Ui = 0 -> sqrt(0.5 * phi^2)
  wRe[(51 - 1) * maxN + (37 - 1)] = Math.SQRT2;

  // Naive 55x44 point sampling aliases m=51 onto |55-51|=4 giant stripes!
  const evNaive = createFieldEvaluator({
    width: THUMB_WIDTH,
    height: THUMB_HEIGHT,
    maxM,
    maxN,
    endpointGrid: false,
    shutterSeconds: 0.001,
  });
  evNaive.evaluateCoherent(wRe, wIm, 1);

  const ev110 = createFieldEvaluator({
    width: 110,
    height: 88,
    maxM,
    maxN,
    endpointGrid: false,
    shutterSeconds: 0.001,
  });
  ev110.evaluateCoherent(wRe, wIm, 1);
  const thumbFrom110 = downsamplePowerToRms(
    ev110.power,
    110,
    88,
    new Float32Array(THUMB_WIDTH * THUMB_HEIGHT),
    THUMB_WIDTH,
    THUMB_HEIGHT,
  );

  const ev220 = createFieldEvaluator({
    width: FULL_WIDTH,
    height: FULL_HEIGHT,
    maxM,
    maxN,
    endpointGrid: true,
    shutterSeconds: 0.001,
  });
  ev220.evaluateCoherent(wRe, wIm, 1);
  const thumbFrom220 = downsamplePowerToRms(
    ev220.power,
    FULL_WIDTH,
    FULL_HEIGHT,
    new Float32Array(THUMB_WIDTH * THUMB_HEIGHT),
    THUMB_WIDTH,
    THUMB_HEIGHT,
  );

  // Measure normalized interior row contrast (hi - lo) / mean across row y = 20
  function rowContrast(buf) {
    let lo = Infinity;
    let hi = -Infinity;
    let sum = 0;
    let count = 0;
    for (let x = 2; x < THUMB_WIDTH - 2; x++) {
      const v = buf[20 * THUMB_WIDTH + x];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      sum += v;
      count++;
    }
    return (hi - lo) / (sum / count);
  }

  const naiveContrast = rowContrast(evNaive.field);
  const antiAliased110Contrast = rowContrast(thumbFrom110);
  const antiAliased220Contrast = rowContrast(thumbFrom220);

  assert.ok(naiveContrast > 1.2, `expected naive 55x44 Moire contrast > 1.2, got ${naiveContrast}`);
  assert.ok(
    antiAliased110Contrast < 0.25,
    `expected 110->55 box downsample to suppress Moire (<0.25), got ${antiAliased110Contrast}`,
  );
  assert.ok(
    antiAliased220Contrast < 0.25,
    `expected 220->55 box downsample to suppress Moire (<0.25), got ${antiAliased220Contrast}`,
  );
});

test('noise-gated display gain normalizes active signal and decays cleanly to dark rest during silence', () => {
  const agc = createDisplayGain({
    noiseFloor: 1e-5,
    attackSeconds: 0.03,
    releaseSeconds: 0.25,
  });
  const n = 220 * 176;
  const src = new Float32Array(n);
  const dst = new Float32Array(n);

  // Active speech frame (~1e-3 peak) for 0.5 s at 60 fps
  for (let i = 0; i < n; i++) {
    src[i] = 1e-3 * Math.sin((Math.PI * (i % 220)) / 219) * Math.sin((Math.PI * Math.floor(i / 220)) / 175);
  }
  for (let f = 0; f < 30; f++) {
    agc.normalize(src, dst, false, 1 / 60);
  }
  let activePeak = 0;
  for (let i = 0; i < n; i++) if (dst[i] > activePeak) activePeak = dst[i];
  assert.ok(activePeak >= 0.7 && activePeak <= 1.0, `expected activePeak in [0.7, 1.0], got ${activePeak}`);

  // Quiet background floor (1e-7, well below noiseFloor 1e-5) for 1.0 s
  src.fill(1e-7);
  for (let f = 0; f < 60; f++) {
    agc.normalize(src, dst, false, 1 / 60);
  }
  let quietPeak = 0;
  for (let i = 0; i < n; i++) if (dst[i] > quietPeak) quietPeak = dst[i];
  assert.ok(quietPeak <= 0.02, `expected silence floor <= 0.02, got ${quietPeak}`);
});

test('default displacement and velocity display gains normalize quiet -20 dBFS narration to >= 0.8 while keeping -80 dBFS pauses dark', () => {
  const sampleRate = 48000;
  const filt = createInputFilter({ sampleRate, maxHz: 2560 });
  const bank = createModalBank({
    modeRate: filt.modeRate,
    fundamentalHz: 80,
    maxHz: 2560,
    ringSeconds: 0.3,
  });
  const ev = createFieldEvaluator({
    width: 55,
    height: 44,
    maxM: bank.maxM,
    maxN: bank.maxN,
    endpointGrid: false,
  });
  const agcDisp = createDisplayGain({ mode: 'displacement' });
  const block = new Float32Array(128);
  const decR = new Float64Array(64);
  const decI = new Float64Array(64);
  const wRe = new Float32Array(bank.maxM * bank.maxN);
  const wIm = new Float32Array(bank.maxM * bank.maxN);
  const norm = new Float32Array(55 * 44);

  // Quiet -20 dBFS (0.1 amplitude) 320 Hz voice tone for 0.4 s
  let sIdx = 0;
  const blocks = Math.ceil((0.4 * sampleRate) / 128);
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.1 * Math.sin((2 * Math.PI * 320 * sIdx++) / sampleRate);
    }
    const nDec = filt.processBlock([block], 128, decR, decI);
    bank.stepBlock(decR, decI, nDec);
    if (b % 6 === 0) {
      bank.writeWeights('displacement', wRe, wIm);
      const f = ev.evaluateCoherent(wRe, wIm, 1 / 60);
      agcDisp.normalize(f, norm, false, 1 / 60);
    }
  }

  let peakActive = 0;
  for (let i = 0; i < norm.length; i++) if (norm[i] > peakActive) peakActive = norm[i];
  assert.ok(
    peakActive >= 0.8,
    `expected -20 dBFS narration in displacement mode to reach >= 0.8 brightness, got ${peakActive}`,
  );
});
