import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDecimation, createInputFilter } from '../input-filter.js';

test('computeDecimation chooses integer decimation for 48 kHz, 44.1 kHz, and 96 kHz', () => {
  const d48 = computeDecimation(48000, 2560);
  assert.equal(d48.factor, 6);
  assert.equal(d48.modeRate, 8000);
  assert.ok(Math.abs(d48.dt - 1 / 8000) < 1e-12);

  const d44 = computeDecimation(44100, 2560);
  assert.equal(d44.factor, 5);
  assert.equal(d44.modeRate, 8820);
  assert.ok(Math.abs(d44.dt - 5 / 44100) < 1e-12);

  const d96 = computeDecimation(96000, 2560);
  assert.equal(d96.factor, 12);
  assert.equal(d96.modeRate, 8000);
});

test('stereo downmix with silence and empty channel arrays produces exact zero', () => {
  const filt = createInputFilter({ sampleRate: 48000, maxHz: 2560 });
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  const outR = new Float64Array(64);
  const outI = new Float64Array(64);

  const n1 = filt.processBlock([left, right], 128, outR, outI);
  assert.ok(n1 >= 21 && n1 <= 22);
  for (let i = 0; i < n1; i++) {
    assert.equal(outR[i], 0);
    assert.equal(outI[i], 0);
  }

  const n2 = filt.processBlock([], 128, outR, outI);
  assert.ok(n2 >= 21 && n2 <= 22);
  for (let i = 0; i < n2; i++) {
    assert.equal(outR[i], 0);
    assert.equal(outI[i], 0);
  }
});

test('constant DC step input settles below 1e-3 within 0.35 seconds', () => {
  const sampleRate = 48000;
  const filt = createInputFilter({ sampleRate, maxHz: 2560, dcCutoffHz: 8 });
  const block = new Float32Array(128).fill(0.42);
  const outR = new Float64Array(64);
  const outI = new Float64Array(64);

  const totalBlocks = Math.ceil((0.35 * sampleRate) / 128);
  let lastMax = 1;
  for (let b = 0; b < totalBlocks; b++) {
    const count = filt.processBlock([block], 128, outR, outI);
    if (b === totalBlocks - 1) {
      lastMax = 0;
      for (let i = 0; i < count; i++) {
        lastMax = Math.max(lastMax, Math.abs(outR[i]), Math.abs(outI[i]));
      }
    }
  }
  assert.ok(lastMax < 1e-3, `expected DC settled < 1e-3, got ${lastMax}`);
});

test('anti-alias low-pass rejects 6.2 kHz sibilants > 45 dB and preserves 440 Hz across 128-sample blocks at 48 kHz and 44.1 kHz', () => {
  for (const sampleRate of [48000, 44100]) {
    // 1. Out-of-band 6200 Hz sibilant (would fold onto 1800 Hz or 2620 Hz without LPF!)
    const filtHi = createInputFilter({ sampleRate, maxHz: 2560 });
    const block = new Float32Array(128);
    const outR = new Float64Array(64);
    const outI = new Float64Array(64);
    let sampleIdx = 0;
    let peakHi = 0;
    const blocks = Math.ceil((0.4 * sampleRate) / 128);
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < 128; i++) {
        block[i] = Math.sin((2 * Math.PI * 6200 * sampleIdx++) / sampleRate);
      }
      const n = filtHi.processBlock([block], 128, outR, outI);
      if (b > blocks / 2) {
        for (let i = 0; i < n; i++) {
          peakHi = Math.max(peakHi, Math.abs(outR[i]), Math.abs(outI[i]));
        }
      }
    }
    assert.ok(peakHi < 0.0056, `at ${sampleRate}Hz expected >45 dB rejection (<0.0056), got ${peakHi}`);

    // 2. In-band 440 Hz tone continuity across non-divisible 128-sample blocks
    const filtIn = createInputFilter({ sampleRate, maxHz: 2560 });
    sampleIdx = 0;
    let peakIn = 0;
    let maxStep = 0;
    let prevR = null;
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < 128; i++) {
        block[i] = Math.sin((2 * Math.PI * 440 * sampleIdx++) / sampleRate);
      }
      const n = filtIn.processBlock([block], 128, outR, outI);
      if (b > blocks / 2) {
        for (let i = 0; i < n; i++) {
          peakIn = Math.max(peakIn, Math.abs(outR[i]));
          if (prevR !== null) {
            maxStep = Math.max(maxStep, Math.abs(outR[i] - prevR));
          }
          prevR = outR[i];
        }
      }
    }
    const maxTheoreticalStep = 2 * Math.PI * 440 * filtIn.dt * 1.15;
    assert.ok(peakIn >= 0.92 && peakIn <= 1.05, `expected 440Hz gain ~1.0, got ${peakIn}`);
    assert.ok(
      maxStep <= maxTheoreticalStep,
      `block boundary discontinuity at ${sampleRate}Hz: maxStep=${maxStep} > ${maxTheoreticalStep}`,
    );
  }
});

test('Hilbert pair keeps instantaneous analytic envelope ripple < 4% across fundamental 80 Hz through 2200 Hz', () => {
  const sampleRate = 48000;
  for (const freq of [80, 120, 440, 1000, 2200]) {
    const filt = createInputFilter({ sampleRate, maxHz: 2560 });
    const block = new Float32Array(128);
    const outR = new Float64Array(64);
    const outI = new Float64Array(64);
    let sampleIdx = 0;
    let minEnv = Infinity;
    let maxEnv = 0;
    let sumEnv = 0;
    let countEnv = 0;
    const blocks = Math.ceil((0.45 * sampleRate) / 128);
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < 128; i++) {
        block[i] = Math.sin((2 * Math.PI * freq * sampleIdx++) / sampleRate);
      }
      const n = filt.processBlock([block], 128, outR, outI);
      if (b > (blocks * 2) / 3) {
        for (let i = 0; i < n; i++) {
          const env = Math.hypot(outR[i], outI[i]);
          minEnv = Math.min(minEnv, env);
          maxEnv = Math.max(maxEnv, env);
          sumEnv += env;
          countEnv++;
        }
      }
    }
    const meanEnv = sumEnv / countEnv;
    const ripple = (maxEnv - minEnv) / meanEnv;
    assert.ok(
      ripple < 0.04,
      `freq=${freq}Hz analytic envelope ripple=${(ripple * 100).toFixed(2)}% >= 4%`,
    );
  }
});
