// Physics tests for src/physics/membrane.js. Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Membrane } from '../src/physics/membrane.js';

const N = 96;

function strike(m, sigma = 2, f = 1) {
    const c = N / 2;
    m.addForce(c, c, Membrane.footprint(sigma), f);
}

test('a still membrane stays still', () => {
    const m = new Membrane({ size: N });
    for (let t = 0; t < 2000; t++) m.step();
    assert.equal(Math.max(...m.u.map(Math.abs)), 0);
});

test('a strike spreads as a circle, not a square', () => {
    const m = new Membrane({ size: N, damping: 0 });
    strike(m);
    // Let the front travel about 25 cells (c = 0.3 cells/step), short of the edge.
    for (let t = 0; t < 85; t++) m.step();
    const c = N / 2, s = m.stride, r = 25;
    // Peak |u| along the +x axis ring vs the diagonal ring, at the same radius.
    const sample = (dx, dy) => {
        let peak = 0;
        for (let d = r - 6; d <= r + 6; d++) {
            const i = Math.round(c + dx * d), j = Math.round(c + dy * d);
            peak = Math.max(peak, Math.abs(m.u[i * s + j]));
        }
        return peak;
    };
    const axis = sample(1, 0);
    const diag = sample(Math.SQRT1_2, Math.SQRT1_2);
    const ratio = diag / axis;
    assert.ok(axis > 0 && Math.abs(ratio - 1) < 0.1, `diagonal/axis = ${ratio.toFixed(3)}`);
});

test('with no damping, energy holds while the wave is in the interior', () => {
    const m = new Membrane({ size: N, damping: 0 });
    strike(m);
    m.step();
    const e0 = m.energy();
    for (let t = 0; t < 80; t++) m.step();
    const drift = Math.abs(m.energy() - e0) / e0;
    assert.ok(drift < 0.05, `energy drift ${(drift * 100).toFixed(2)}%`);
});

test('damping removes energy at the set rate', () => {
    const gamma = 0.002, steps = 300;
    const m = new Membrane({ size: N, damping: gamma });
    strike(m);
    m.step();
    const e0 = m.energy();
    for (let t = 0; t < steps; t++) m.step();
    // Velocity scales by (1 - γ) per step, so kinetic energy by (1 - γ)^2; energy
    // trades evenly between kinetic and potential, so the total falls by about (1 - γ).
    const expected = Math.pow(1 - gamma, steps);
    const ratio = m.energy() / e0;
    assert.ok(Math.abs(ratio / expected - 1) < 0.1, `energy ratio ${ratio.toFixed(3)}, expected ${expected.toFixed(3)}`);
});

test('points outside the circle never move', () => {
    const m = new Membrane({ size: N, damping: 0 });
    strike(m, 3, 5);
    for (let t = 0; t < 600; t++) m.step();
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        if (!m.isInside(i, j)) assert.equal(m.u[i * m.stride + j], 0);
    }
});

test('the force footprint is a round Gaussian disc', () => {
    const fp = Membrane.footprint(2);
    for (let k = 0; k < fp.count; k++) {
        const d2 = fp.di[k] ** 2 + fp.dj[k] ** 2;
        assert.ok(d2 <= 36 + 1e-9);
        assert.ok(Math.abs(fp.w[k] - Math.exp(-d2 / 8)) < 1e-6);
    }
    // (6,0) is on the disc; (5,5) is past it, though inside the bounding square.
    const has = (a, b) => [...Array(fp.count).keys()].some(k => fp.di[k] === a && fp.dj[k] === b);
    assert.ok(has(6, 0) && !has(5, 5));
});

test('a steady tone shows as a steady amplitude, not a flicker', () => {
    const m = new Membrane({ size: 64 });
    const fp = Membrane.footprint(2);
    const rate = 48000, hz = 261.6, frame = 800; // 60 frames per second
    let t = 0;
    const frames = [];
    for (let f = 0; f < 40; f++) {
        for (let s = 0; s < frame; s++, t++) {
            m.addForce(32, 32, fp, 0.01 * Math.sin(2 * Math.PI * hz * t / rate));
            m.step();
        }
        frames.push(m.amplitude()[32 * m.stride + 32]);
    }
    const last = frames.slice(-10);
    const mean = last.reduce((a, b) => a + b) / last.length;
    const spread = Math.max(...last) - Math.min(...last);
    assert.ok(mean > 0 && spread / mean < 0.1, `frame-to-frame spread ${(spread / mean * 100).toFixed(1)}%`);
});

test('a loudspeaker drive stays bounded by its position', () => {
    const m = new Membrane({ size: 48, waveSpeed: 0.0123, damping: 0.000148 });
    const fp = Membrane.footprint(1.5);
    let peak = 0;
    for (let t = 0; t < 48000; t++) {
        const x = 0.5 + 0.5 * Math.sin(2 * Math.PI * 55 * t / 48000); // bass with an offset
        m.drive(24, 24, fp, x, 0.15);
        m.step();
        peak = Math.max(peak, Math.abs(m.u[24 * m.stride + 24]));
    }
    assert.ok(peak < 2, `peak displacement ${peak.toFixed(2)} for positions up to 1`);
});
