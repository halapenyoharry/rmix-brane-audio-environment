import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEMBRANE_ASPECT_A,
  MEMBRANE_ASPECT_B,
  buildModeCatalog,
  createModalBank,
} from '../modal-physics.js';

test('buildModeCatalog counts 1,602 modes up to 2,560 Hz on 5:4 rectangle with exact degeneracies', () => {
  assert.equal(MEMBRANE_ASPECT_A, 1.0);
  assert.equal(MEMBRANE_ASPECT_B, 0.8);

  const cat = buildModeCatalog({ fundamentalHz: 80, maxHz: 2560, detail: 'high' });
  assert.equal(cat.count, 1602);
  assert.equal(cat.maxM, 51);
  assert.equal(cat.maxN, 40);

  let f11 = -1;
  let f3232 = -1;
  let f5_8 = -1;
  let f10_4 = -2;
  for (let i = 0; i < cat.count; i++) {
    if (cat.m[i] === 1 && cat.n[i] === 1) f11 = cat.freqHz[i];
    if (cat.m[i] === 32 && cat.n[i] === 32) f3232 = cat.freqHz[i];
    if (cat.m[i] === 5 && cat.n[i] === 8) f5_8 = cat.freqHz[i];
    if (cat.m[i] === 10 && cat.n[i] === 4) f10_4 = cat.freqHz[i];
  }
  assert.ok(Math.abs(f11 - 80) < 1e-12);
  assert.ok(Math.abs(f3232 - 2560) < 1e-10);
  const expectedDeg = 80 * Math.sqrt(2000 / 41);
  assert.ok(Math.abs(f5_8 - expectedDeg) < 1e-10);
  assert.equal(f5_8, f10_4);

  const lowCat = buildModeCatalog({ fundamentalHz: 80, maxHz: 2560, detail: 'low' });
  assert.ok(lowCat.count >= 350 && lowCat.count <= 450, `expected ~400 low-detail modes, got ${lowCat.count}`);
  for (let i = 0; i < lowCat.count; i++) {
    assert.ok(lowCat.freqHz[i] <= 1280 + 1e-9);
  }
});

test('single-mode impulse response decays at gamma/2 and rings at omega_d', () => {
  const modeRate = 8000;
  const dt = 1 / modeRate;
  const gamma = 20;
  const bank = createModalBank({
    modeRate,
    fundamentalHz: 80,
    maxHz: 85,
    damping: gamma,
    actuator: { x: 0.5, y: 0.5 },
    sigmaRatio: 0,
  });
  assert.equal(bank.count, 1);

  const omega = 2 * Math.PI * 80;
  const wd = Math.sqrt(omega * omega - 0.25 * gamma * gamma);
  const c11 = 4 / (MEMBRANE_ASPECT_A * MEMBRANE_ASPECT_B); // 5.0

  const qRe = new Float32Array(bank.maxM * bank.maxN);
  const qIm = new Float32Array(bank.maxM * bank.maxN);
  const vRe = new Float32Array(bank.maxM * bank.maxN);
  const vIm = new Float32Array(bank.maxM * bank.maxN);

  for (let k = 0; k < 400; k++) {
    bank.step(k === 0 ? 1 : 0, 0);
    bank.writeWeights('displacement', qRe, qIm);
    bank.writeWeights('velocity', vRe, vIm);

    const t = (k + 1) * dt;
    const env = c11 * dt * Math.exp(-0.5 * gamma * t);
    const exactQ = (env * Math.sin(wd * t)) / wd;
    const exactV = env * (Math.cos(wd * t) - (0.5 * gamma * Math.sin(wd * t)) / wd);

    assert.ok(Math.abs(qRe[0] - exactQ) < 1e-10, `sample ${k}: q=${qRe[0]} vs ${exactQ}`);
    assert.ok(Math.abs(vRe[0] - exactV) < 1e-8, `sample ${k}: v=${vRe[0]} vs ${exactV}`);
    assert.equal(qIm[0], 0);
  }
});

test('resonant steady-state displacement and velocity match continuous 1/(gamma*omega) and 1/gamma', () => {
  const modeRate = 8000;
  const dt = 1 / modeRate;
  const gamma = 30;
  const f0 = 80;
  const omega = 2 * Math.PI * f0;
  const c11 = 4 / (MEMBRANE_ASPECT_A * MEMBRANE_ASPECT_B);

  const bank = createModalBank({
    modeRate,
    fundamentalHz: f0,
    maxHz: 85,
    damping: gamma,
    actuator: { x: 0.5, y: 0.5 },
    sigmaRatio: 0,
  });

  const qRe = new Float32Array(1);
  const qIm = new Float32Array(1);
  const vRe = new Float32Array(1);
  const vIm = new Float32Array(1);

  let peakQ = 0;
  let peakV = 0;
  const totalSteps = Math.round(1.5 * modeRate);
  for (let k = 0; k < totalSteps; k++) {
    const s = Math.sin(omega * k * dt);
    bank.step(s, 0);
    if (k > Math.round(1.1 * modeRate)) {
      bank.writeWeights('displacement', qRe, qIm);
      bank.writeWeights('velocity', vRe, vIm);
      peakQ = Math.max(peakQ, Math.abs(qRe[0]));
      peakV = Math.max(peakV, Math.abs(vRe[0]));
    }
  }

  const expectedQ = c11 / (gamma * omega);
  const expectedV = c11 / gamma;
  assert.ok(
    Math.abs(peakQ - expectedQ) / expectedQ < 0.002,
    `peakQ=${peakQ} expected=${expectedQ}`,
  );
  assert.ok(
    Math.abs(peakV - expectedV) / expectedV < 0.002,
    `peakV=${peakV} expected=${expectedV}`,
  );
});

test('extreme or out-of-range parameters clamp safely without NaN or empty mode catalog', () => {
  const bank = createModalBank({
    modeRate: 8000,
    fundamentalHz: 80,
    maxHz: 10, // below fundamentalHz
    damping: 1e6, // massively overdamped if unclamped
    actuator: { x: -2, y: 9 },
  });
  assert.ok(bank.count >= 1);
  assert.ok(Number.isFinite(bank.gamma) && bank.gamma < 2 * 2 * Math.PI * 80);

  const inR = new Float64Array(64).fill(0.5);
  const inI = new Float64Array(64).fill(-0.25);
  bank.stepBlock(inR, inI, 64);

  const outR = new Float32Array(bank.maxM * bank.maxN);
  const outI = new Float32Array(bank.maxM * bank.maxN);
  const energy = bank.writeWeights('displacement', outR, outI);
  assert.ok(Number.isFinite(energy));
  for (let i = 0; i < outR.length; i++) {
    assert.ok(Number.isFinite(outR[i]) && Number.isFinite(outI[i]));
  }

  bank.configure({ ringSeconds: -5 });
  assert.ok(Number.isFinite(bank.gamma) && bank.gamma > 0);
});

test('idle ring-out puts modal bank to sleep after decay and wakes immediately on new signal', () => {
  const modeRate = 8000;
  const bank = createModalBank({
    modeRate,
    fundamentalHz: 80,
    maxHz: 400,
    ringSeconds: 0.2,
  });

  // Strike with an impulse block
  const impulseR = new Float64Array(128);
  const impulseI = new Float64Array(128);
  impulseR[0] = 1.0;
  bank.stepBlock(impulseR, impulseI, 128);
  assert.equal(bank.isIdle, false);

  // Feed 2 seconds of silence
  const zero = new Float64Array(128);
  const blocks = Math.ceil((2.0 * modeRate) / 128);
  for (let b = 0; b < blocks; b++) {
    bank.stepBlock(zero, zero, 128);
  }
  assert.equal(bank.isIdle, true);

  // Wake up on non-zero audio
  const wake = new Float64Array(128);
  wake[10] = 0.25;
  bank.stepBlock(wake, zero, 128);
  assert.equal(bank.isIdle, false);
});
