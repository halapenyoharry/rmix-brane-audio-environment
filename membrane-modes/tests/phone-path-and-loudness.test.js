import test from 'node:test';
import assert from 'node:assert/strict';
import { createMembrane } from '../index.js';
import { createWorkerHost } from '../worker-host.js';
import { createDisplayGain } from '../field-evaluator.js';
import { sanitizeModalParams } from '../modal-physics.js';

function makeFakeNode(label) {
  /** @type {Set<any>} */
  const edges = new Set();
  return {
    label,
    edges,
    connect(target) {
      edges.add(target);
      return target;
    },
    disconnect(...args) {
      if (args.length === 0) edges.clear();
      else edges.delete(args[0]);
    },
  };
}

/**
 * An insecure-page AudioContext: no audioWorklet, but ScriptProcessorNode exists,
 * as on a phone opening the Mac's LAN address over http.
 */
function createInsecureContext({ withScriptProcessor = true } = {}) {
  const destination = makeFakeNode('destination');
  /** @type {any[]} */
  const taps = [];
  /** @type {any} */
  const ctx = {
    sampleRate: 44100,
    state: 'running',
    destination,
    async resume() {},
  };
  if (withScriptProcessor) {
    ctx.createScriptProcessor = (bufferSize, inCh, outCh) => {
      const tap = makeFakeNode('scriptProcessor');
      Object.assign(tap, { bufferSize, inCh, outCh, onaudioprocess: null });
      taps.push(tap);
      return tap;
    };
  }
  return { ctx, destination, taps };
}

class FakeWorker {
  /** @type {FakeWorker[]} */
  static instances = [];
  constructor(url, opts) {
    this.url = String(url);
    this.opts = opts;
    /** @type {any[]} */
    this.received = [];
    this.terminated = false;
    /** @type {((ev: { data: any }) => void) | null} */
    this.onmessage = null;
    FakeWorker.instances.push(this);
  }
  postMessage(msg) {
    this.received.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
}

function withFakeWorker(t) {
  const prev = globalThis.Worker;
  FakeWorker.instances = [];
  globalThis.Worker = /** @type {any} */ (FakeWorker);
  t.after(() => {
    globalThis.Worker = prev;
  });
}

test('default target frame rate is 60 so frames divide evenly into 60 Hz and 120 Hz screens', () => {
  assert.equal(sanitizeModalParams({}).targetFps, 60);
});

test('insecure page without AudioWorklet starts the phone-path worker engine instead of throwing', (t) => {
  withFakeWorker(t);
  const { ctx, destination, taps } = createInsecureContext();
  const source = makeFakeNode('source');
  source.connect(destination);

  const m = createMembrane({ audioContext: ctx, source });
  const st = m.getState();
  assert.equal(st.engine, 'worker');
  assert.equal(st.ready, true);

  assert.equal(FakeWorker.instances.length, 1);
  const worker = FakeWorker.instances[0];
  assert.match(worker.url, /membrane-worker\.js$/);
  assert.deepEqual(worker.opts, { type: 'module' });
  const init = worker.received[0];
  assert.equal(init.type, 'init');
  assert.equal(init.options.sampleRate, 44100);
  assert.equal(init.options.targetFps, 60);

  assert.equal(taps.length, 1);
  const tap = taps[0];
  assert.equal(tap.bufferSize, 512);
  assert.ok(source.edges.has(tap), 'source should feed the tap in parallel');
  assert.ok(tap.edges.has(destination), 'tap must reach destination to be pulled');
  assert.ok(source.edges.has(destination), 'narration path must stay intact');

  // The tap copies samples to the worker and writes silence to its own output
  const input = new Float32Array(512).fill(0.25);
  const output = new Float32Array(512).fill(9);
  tap.onaudioprocess({
    inputBuffer: { getChannelData: () => input },
    outputBuffer: { getChannelData: () => output },
  });
  const audioMsg = worker.received.find((msg) => msg.type === 'audio');
  assert.ok(audioMsg, 'expected an audio message');
  assert.ok(audioMsg.samples instanceof Float32Array);
  assert.equal(audioMsg.samples.length, 512);
  assert.equal(audioMsg.samples[0], 0.25);
  assert.ok(output.every((v) => v === 0), 'tap output must be silent');

  // A frame from the worker is accepted; configure goes to the worker
  worker.onmessage?.({
    data: {
      type: 'frame',
      weightsRe: new Float32Array(4),
      weightsIm: new Float32Array(4),
      maxM: 2,
      maxN: 2,
      modeCount: 3,
      isIdle: false,
    },
  });
  m.set({ ringSeconds: 0.5 });
  assert.ok(
    worker.received.some((msg) => msg.type === 'configure' && msg.patch.ringSeconds === 0.5),
    'expected configure to reach the worker',
  );

  m.dispose();
  assert.equal(worker.terminated, true);
  assert.equal(tap.onaudioprocess, null);
  assert.ok(!source.edges.has(tap), 'tap should be disconnected on dispose');
  assert.ok(source.edges.has(destination), 'narration path must survive dispose');
});

test('without AudioWorklet, Worker or ScriptProcessor the membrane reports no engine and does not throw', () => {
  const prev = globalThis.Worker;
  globalThis.Worker = /** @type {any} */ (undefined);
  try {
    const { ctx, destination } = createInsecureContext({ withScriptProcessor: false });
    const source = makeFakeNode('source');
    source.connect(destination);
    const m = createMembrane({ audioContext: ctx, source });
    assert.equal(m.getState().engine, 'none');
    assert.equal(m.getState().ready, false);
    m.dispose();
    assert.ok(source.edges.has(destination));
  } finally {
    globalThis.Worker = prev;
  }
});

test('engine: worker forces the phone path even where AudioWorklet exists', (t) => {
  withFakeWorker(t);
  const { ctx, destination } = createInsecureContext();
  ctx.audioWorklet = {
    addModule() {
      throw new Error('worklet should not be loaded when engine is worker');
    },
  };
  const source = makeFakeNode('source');
  source.connect(destination);
  const m = createMembrane({ audioContext: ctx, source, engine: 'worker' });
  assert.equal(m.getState().engine, 'worker');
  m.dispose();
});

test('worker host delivers about 60 frames per second of audio from 512-sample buffers', () => {
  let frames = 0;
  /** @type {any[]} */
  const configured = [];
  let disposed = false;
  /** @type {ReturnType<typeof createWorkerHost>} */
  let host;
  host = createWorkerHost(
    (msg) => {
      if (msg.type === 'frame') {
        frames++;
        host.handleMessage({
          type: 'recycle',
          reBuffer: msg.weightsRe.buffer,
          imBuffer: msg.weightsIm.buffer,
        });
      }
      if (msg.type === 'configured') configured.push(msg);
    },
    () => {
      disposed = true;
    },
  );
  host.handleMessage({ type: 'init', options: { sampleRate: 48000 } });
  assert.equal(host.isRunning(), true);

  const sr = 48000;
  let n = 0;
  const seconds = 2;
  for (let b = 0; b < (seconds * sr) / 512; b++) {
    const samples = new Float32Array(512);
    for (let i = 0; i < 512; i++, n++) {
      samples[i] = 0.4 * Math.sin((2 * Math.PI * 220 * n) / sr) + 0.05 * Math.sin(n * 0.37);
    }
    host.handleMessage({ type: 'audio', samples });
  }
  const perSecond = frames / seconds;
  assert.ok(perSecond >= 57 && perSecond <= 62, `expected ~60 frames/s, got ${perSecond}`);

  host.handleMessage({ type: 'configure', patch: { ringSeconds: 0.2 } });
  assert.equal(configured.length, 1);

  host.handleMessage({ type: 'dispose' });
  assert.equal(disposed, true);
  assert.equal(host.isRunning(), false);
});

/**
 * Run a gain over a sequence of uniform fields and return the brightest normalized value
 * on the last frame.
 *
 * @param {'loudness' | 'frame'} brightness
 */
function brightnessAfterQuietPassage(brightness) {
  const gain = createDisplayGain({ mode: 'displacement', brightness, noiseFloor: 1e-6 });
  const src = new Float32Array(4096);
  const dst = new Float32Array(4096);
  const dt = 1 / 60;
  // Two seconds loud, then two seconds at a tenth of the level
  for (let f = 0; f < 120; f++) {
    src.fill(1);
    gain.normalize(src, dst, false, dt);
  }
  for (let f = 0; f < 120; f++) {
    src.fill(0.1);
    gain.normalize(src, dst, false, dt);
  }
  let max = 0;
  for (const v of dst) if (v > max) max = v;
  return { max, gain, src, dst, dt };
}

test('brightness follows loudness: a quiet passage after a loud one stays dim', () => {
  const { max } = brightnessAfterQuietPassage('loudness');
  assert.ok(max < 0.2, `expected a dim quiet passage, got ${max}`);
});

test('fills-each-frame brightness (the original behaviour) brings a quiet passage to full brightness', () => {
  const { max } = brightnessAfterQuietPassage('frame');
  // Steady state is 1 / 1.08 headroom = 0.926
  assert.ok(max > 0.85, `expected a full-bright quiet passage, got ${max}`);
});

test('a loud hit after a quiet stretch flashes at full brightness in loudness mode', () => {
  const { gain, src, dst, dt } = brightnessAfterQuietPassage('loudness');
  src.fill(1.2);
  gain.normalize(src, dst, false, dt);
  let max = 0;
  for (const v of dst) if (v > max) max = v;
  assert.ok(max > 0.9, `expected a bright hit, got ${max}`);
});

test('setBrightness switches behaviour on a running gain', () => {
  const gain = createDisplayGain({ mode: 'displacement', noiseFloor: 1e-6 });
  const src = new Float32Array(1024);
  const dst = new Float32Array(1024);
  for (let f = 0; f < 120; f++) {
    src.fill(1);
    gain.normalize(src, dst, false, 1 / 60);
  }
  gain.setBrightness('frame');
  for (let f = 0; f < 120; f++) {
    src.fill(0.1);
    gain.normalize(src, dst, false, 1 / 60);
  }
  assert.ok(dst[0] > 0.85, `expected frame mode to catch up, got ${dst[0]}`);
});
