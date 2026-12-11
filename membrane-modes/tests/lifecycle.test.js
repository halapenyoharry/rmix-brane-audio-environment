import test from 'node:test';
import assert from 'node:assert/strict';
import { createMembrane } from '../index.js';
import { MembraneModesProcessorCore } from '../processor.js';

/**
 * Build realistic deterministic Web Audio doubles that track exact graph edges
 * so we can assert source -> destination is never severed by dispose().
 */
function createFakeAudioEnv() {
  let addModuleCalls = 0;
  let createMediaElementCalls = 0;
  /** @type {(() => void) | null} */
  let resolveAddModule = null;
  let immediateAddModule = true;

  function makeFakeNode(label) {
    /** @type {Set<any>} */
    const edges = new Set();
    /** @type {any[][]} */
    const disconnectCalls = [];
    return {
      label,
      edges,
      disconnectCalls,
      connect(target) {
        edges.add(target);
        return target;
      },
      disconnect(...args) {
        disconnectCalls.push(args);
        if (args.length === 0) {
          edges.clear();
        } else {
          edges.delete(args[0]);
        }
      },
    };
  }

  const destination = makeFakeNode('destination');
  /** @type {FakeWorkletNode[]} */
  const workletNodes = [];

  class FakeWorkletNode {
    constructor(ctx, name, options) {
      this.context = ctx;
      this.name = name;
      this.options = options;
      this.node = makeFakeNode('worklet');
      /** @type {any[]} */
      this.postedMessages = [];
      this.portClosed = false;
      this.port = {
        onmessage: null,
        postMessage: (msg) => {
          this.postedMessages.push(msg);
        },
        close: () => {
          this.portClosed = true;
        },
      };
      workletNodes.push(this);
    }
    connect(target) {
      return this.node.connect(target);
    }
    disconnect(...args) {
      return this.node.disconnect(...args);
    }
  }

  const audioContext = {
    sampleRate: 48000,
    state: 'running',
    destination,
    resumeCalls: 0,
    async resume() {
      this.resumeCalls++;
      this.state = 'running';
    },
    audioWorklet: {
      addModule() {
        addModuleCalls++;
        if (immediateAddModule) {
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          resolveAddModule = resolve;
        });
      },
    },
    createMediaElementSource(el) {
      createMediaElementCalls++;
      if (el._boundToMediaSource) {
        const err = new Error('InvalidStateError: HTMLMediaElement already connected');
        err.name = 'InvalidStateError';
        throw err;
      }
      el._boundToMediaSource = true;
      return makeFakeNode('mediaElementSource');
    },
  };

  function makeFakeAudioElement() {
    /** @type {Map<string, Set<() => void>>} */
    const listeners = new Map();
    return {
      _boundToMediaSource: false,
      paused: false,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      emit(type) {
        for (const fn of listeners.get(type) ?? []) fn();
      },
    };
  }

  return {
    audioContext,
    destination,
    workletNodes,
    FakeWorkletNode,
    makeFakeAudioElement,
    makeFakeNode,
    getStats: () => ({ addModuleCalls, createMediaElementCalls }),
    setDeferredAddModule(deferred) {
      immediateAddModule = !deferred;
    },
    flushAddModule() {
      resolveAddModule?.();
      resolveAddModule = null;
    },
  };
}

test('remounting on the same HTMLMediaElement reuses one MediaElementSource and never disconnects narration from destination', async (t) => {
  const env = createFakeAudioEnv();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const audioEl = env.makeFakeAudioElement();

  // First mount
  const m1 = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (audioEl),
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(m1.getState().ready, true);
  assert.equal(m1.getState().modeCount, 1602);
  assert.equal(env.getStats().createMediaElementCalls, 1);
  assert.equal(env.getStats().addModuleCalls, 1);
  assert.equal(env.workletNodes.length, 1);

  const wn1 = env.workletNodes[0];
  assert.equal(wn1.options.numberOfInputs, 1);
  assert.equal(wn1.options.numberOfOutputs, 1);
  // Silent output connected to destination so Web Audio pulls process()
  assert.equal(wn1.node.edges.has(env.destination), true);

  // Dispose m1: narration MUST stay connected to destination!
  m1.dispose();
  assert.equal(wn1.node.edges.has(env.destination), false);
  assert.equal(wn1.portClosed, true);

  // Second mount on SAME audioEl and SAME audioContext (e.g. React remount)
  const m2 = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (audioEl),
    colour: 'amber',
    display: 'energy',
  });
  await new Promise((r) => setTimeout(r, 0));

  // Must NOT call createMediaElementSource or addModule a second time
  assert.equal(env.getStats().createMediaElementCalls, 1);
  assert.equal(env.getStats().addModuleCalls, 1);
  assert.equal(env.workletNodes.length, 2);
  assert.equal(m2.getState().colour, 'amber');
  assert.equal(m2.getState().display, 'energy');

  m2.dispose();
});

test('AudioNode source disconnect on dispose uses targeted disconnect(workletNode), never bare disconnect()', async (t) => {
  const env = createFakeAudioEnv();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const externalSource = env.makeFakeNode('externalSource');
  // Caller already connected their AudioNode to destination for playback
  externalSource.connect(env.destination);

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (externalSource),
  });
  await new Promise((r) => setTimeout(r, 0));

  const wn = env.workletNodes[0];
  assert.equal(externalSource.edges.has(env.destination), true);
  assert.equal(externalSource.edges.has(wn), true);

  m.dispose();

  // Narration link to destination MUST remain intact!
  assert.equal(externalSource.edges.has(env.destination), true);
  assert.equal(externalSource.edges.has(wn), false);
  for (const args of externalSource.disconnectCalls) {
    assert.equal(args.length, 1, 'must never call 0-arg source.disconnect()');
    assert.equal(args[0], wn);
  }
});

test('calling set() and dispose() before addModule resolves leaves zero leaked worklet connections', async (t) => {
  const env = createFakeAudioEnv();
  env.setDeferredAddModule(true);
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const audioEl = env.makeFakeAudioElement();
  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (audioEl),
  });

  // Queue updates and immediately unmount before addModule resolves (React StrictMode pattern)
  m.set({ colour: 'amber', tilt: { tiltDeg: 35, azimuthDeg: -20 } });
  assert.equal(m.getState().tiltDeg, 35);
  m.dispose();

  // Now resolve addModule
  env.flushAddModule();
  await new Promise((r) => setTimeout(r, 0));

  // No AudioWorkletNode should have been instantiated after early dispose
  assert.equal(env.workletNodes.length, 0);
});

test('MembraneModesProcessorCore enforces 2-buffer ping-pong backpressure when backgrounded and resumes on recycle', () => {
  /** @type {{ msg: any, transfer: any[] }[]} */
  const posted = [];
  const core = new MembraneModesProcessorCore({
    sampleRate: 48000,
    postMessage(msg, transfer) {
      posted.push({ msg, transfer: transfer ?? [] });
    },
  });

  // Feed 0.5 seconds of active 440 Hz audio WITHOUT recycling any buffers back
  const block = new Float32Array(128);
  let idx = 0;
  const totalBlocks = Math.ceil((0.5 * 48000) / 128);
  for (let b = 0; b < totalBlocks; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.5 * Math.sin((2 * Math.PI * 440 * idx++) / 48000);
    }
    const keepAlive = core.process([[block]]);
    assert.equal(keepAlive, true);
  }

  // Only 2 frame messages may be in flight (pool exhausted -> zero unbounded queue bloat!)
  const frameMsgs = posted.filter((p) => p.msg.type === 'frame');
  assert.equal(frameMsgs.length, 2);
  assert.equal(frameMsgs[0].transfer.length, 2);

  // Recycle 1 buffer pair back -> next frame interval posts again immediately!
  core.handleMessage({
    type: 'recycle',
    reBuffer: frameMsgs[0].msg.weightsRe.buffer,
    imBuffer: frameMsgs[0].msg.weightsIm.buffer,
  });

  for (let b = 0; b < 12; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.5 * Math.sin((2 * Math.PI * 440 * idx++) / 48000);
    }
    core.process([[block]]);
  }

  const afterRecycleFrames = posted.filter((p) => p.msg.type === 'frame');
  assert.equal(afterRecycleFrames.length, 3);
});

/**
 * Create a lightweight 2D thumbnail canvas double and WebGL2 full-view canvas double
 * for deterministic main-thread lifecycle & rAF tests in Node.
 */
function createFakeCanvases() {
  function makeThumbCanvas() {
    /** @type {Uint8ClampedArray | null} */
    let lastPixels = null;
    const ctx2d = {
      createImageData(w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData(img) {
        lastPixels = new Uint8ClampedArray(img.data);
      },
    };
    return {
      width: 55,
      height: 44,
      getContext(kind) {
        return kind === '2d' ? ctx2d : null;
      },
      getLastPixels() {
        return lastPixels;
      },
    };
  }

  function makeFullCanvas() {
    const gl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      UNPACK_ALIGNMENT: 0x0cf5,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      LINEAR: 0x2601,
      CLAMP_TO_EDGE: 0x812f,
      R32F: 0x822e,
      RED: 0x1903,
      FLOAT: 0x1406,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      DEPTH_TEST: 0x0b71,
      COLOR_BUFFER_BIT: 0x4000,
      DEPTH_BUFFER_BIT: 0x0100,
      TRIANGLE_STRIP: 0x0005,
      createShader: () => ({}),
      shaderSource() {},
      compileShader() {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      deleteShader() {},
      createProgram: () => ({}),
      attachShader() {},
      linkProgram() {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      deleteProgram() {},
      getUniformLocation: (_p, name) => ({ name }),
      createVertexArray: () => ({}),
      deleteVertexArray() {},
      createTexture: () => ({}),
      deleteTexture() {},
      pixelStorei() {},
      activeTexture() {},
      bindTexture() {},
      texParameteri() {},
      texImage2D() {},
      texSubImage2D() {},
      viewport() {},
      clearColor() {},
      enable() {},
      clear() {},
      useProgram() {},
      uniform1i() {},
      uniform1f() {},
      uniform2i() {},
      uniformMatrix4fv() {},
      bindVertexArray() {},
      drawArraysInstanced() {},
    };
    return {
      width: 220,
      height: 176,
      clientWidth: 220,
      clientHeight: 176,
      style: { touchAction: '' },
      tabIndex: 0,
      addEventListener() {},
      removeEventListener() {},
      setPointerCapture() {},
      releasePointerCapture() {},
      getContext(kind) {
        return kind === 'webgl2' ? gl : null;
      },
    };
  }

  return { makeThumbCanvas, makeFullCanvas };
}

test('dynamic maxHz/fundamentalHz and targetFps updates keep steady frame delivery without freezing and forward targetFps', async (t) => {
  let framesAfterJump = 0;
  let countingAfterJump = false;

  /** @type {MembraneModesProcessorCore} */
  let coreRef;
  const core = new MembraneModesProcessorCore({
    sampleRate: 48000,
    postMessage(msg) {
      if (msg.type === 'frame') {
        if (countingAfterJump) framesAfterJump++;
        coreRef.handleMessage({
          type: 'recycle',
          reBuffer: msg.weightsRe.buffer,
          imBuffer: msg.weightsIm.buffer,
        });
      }
    },
  });
  coreRef = core;

  const block = new Float32Array(128);
  let sampleIdx = 0;
  // Play 2.0 seconds of active 440 Hz tone at default f11=80, maxHz=2560 (modeRate=8000)
  const preBlocks = Math.ceil((2.0 * 48000) / 128);
  for (let b = 0; b < preBlocks; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.4 * Math.sin((2 * Math.PI * 440 * sampleIdx++) / 48000);
    }
    core.process([[block]]);
  }

  // Dynamically double f11 -> 160 Hz, maxHz -> 5120 Hz (modeRate jumps 8000 -> 16000, frameInterval doubles)
  core.handleMessage({
    type: 'configure',
    patch: { fundamentalHz: 160, maxHz: 5120 },
  });

  countingAfterJump = true;
  // Step 0.25 seconds (~11 frames expected at 45 Hz); must NOT freeze waiting for old frameIndex * newFrameInterval!
  const postBlocks = Math.ceil((0.25 * 48000) / 128);
  for (let b = 0; b < postBlocks; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.4 * Math.sin((2 * Math.PI * 440 * sampleIdx++) / 48000);
    }
    core.process([[block]]);
  }
  assert.ok(
    framesAfterJump >= 8,
    `expected >= 8 frames in 0.25 s after maxHz jump, got ${framesAfterJump}`,
  );

  // Also verify createMembrane and set() forward targetFps to worklet processorOptions and configure patch
  const env = createFakeAudioEnv();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (env.makeFakeAudioElement()),
    targetFps: 60,
  });
  await new Promise((r) => setTimeout(r, 0));
  const wn = env.workletNodes[0];
  assert.equal(wn.options.processorOptions.targetFps, 60);

  m.set({ targetFps: 30 });
  const cfgMsg = wn.postedMessages.find((x) => x.type === 'configure');
  assert.ok(cfgMsg, 'expected configure message when updating targetFps');
  assert.equal(cfgMsg.patch.targetFps, 30);
  m.dispose();
});

test('idle message while requestAnimationFrame is suspended recycles queued frame buffer and keeps rest dark when rAF fires', async (t) => {
  const env = createFakeAudioEnv();
  const { makeThumbCanvas } = createFakeCanvases();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  /** @type {Map<number, FrameRequestCallback>} */
  const rafQueue = new Map();
  let nextRafId = 1;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  });

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (env.makeFakeAudioElement()),
  });
  await new Promise((r) => setTimeout(r, 0));

  const thumb = makeThumbCanvas();
  m.attachThumbnail(/** @type {any} */ (thumb));
  const wn = env.workletNodes[0];

  // Simulate background tab: active frame arrives while rAF does not fire
  const weightsRe = new Float32Array(51 * 40);
  const weightsIm = new Float32Array(51 * 40);
  weightsRe[0] = 0.02; // strong fundamental displacement
  wn.port.onmessage?.({
    data: {
      type: 'frame',
      weightsRe,
      weightsIm,
      maxM: 51,
      maxN: 40,
      modeCount: 1602,
      isIdle: false,
    },
  });

  // Audio finishes/pauses while still backgrounded -> worklet posts 'idle'
  wn.port.onmessage?.({
    data: { type: 'idle', modeCount: 1602 },
  });

  const recycles = wn.postedMessages.filter((x) => x.type === 'recycle');
  assert.equal(recycles.length, 1, 'idle must recycle any unrendered frame buffer back to pool');

  // Listener returns to tab -> flush any remaining rAF callbacks
  let now = 100;
  for (const cb of [...rafQueue.values()]) {
    rafQueue.clear();
    cb((now += 16.67));
  }

  const px = thumb.getLastPixels();
  assert.ok(px, 'thumbnail should have rendered pixels');
  // Centre pixel (27, 22) in spectral unsigned rest MUST remain dark #0a0e27 ([10, 14, 39, 255])
  const centreOff = (22 * 55 + 27) * 4;
  assert.deepEqual(
    [px[centreOff], px[centreOff + 1], px[centreOff + 2], px[centreOff + 3]],
    [10, 14, 39, 255],
  );
  m.dispose();
});

test('out-of-range and NaN parameters in createMembrane and set() clamp safely in getState() and never starve fundamentalHz in inputFilter', async (t) => {
  const env = createFakeAudioEnv();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (env.makeFakeAudioElement()),
    fundamentalHz: -50,
    maxHz: 5,
    ringSeconds: -2,
    actuator: { x: -3, y: 5 },
  });

  let st = m.getState();
  assert.equal(st.fundamentalHz, 10);
  assert.equal(st.maxHz, 10);
  assert.equal(st.ringSeconds, 0.03);
  assert.equal(st.actuator.x, 0.02);
  assert.equal(st.actuator.y, 0.98);

  m.set({
    fundamentalHz: 300,
    maxHz: 150, // < fundamentalHz: must clamp up to 300!
    ringSeconds: 999,
    damping: 1e7,
    actuator: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
  });

  st = m.getState();
  assert.equal(st.fundamentalHz, 300);
  assert.equal(st.maxHz, 300);
  assert.equal(st.ringSeconds, 10);
  assert.ok(
    typeof st.damping === 'number' && Number.isFinite(st.damping) && st.damping <= 1.95 * 2 * Math.PI * 300 + 1e-6,
  );
  assert.equal(st.actuator.x, 0.02);
  assert.equal(st.actuator.y, 0.98);
  m.dispose();

  // Verify processor inputFilter does not starve fundamentalHz=300 when patch passes maxHz=150 < fundamentalHz=300
  /** @type {Float32Array | null} */
  let lastRe = null;
  /** @type {Float32Array | null} */
  let lastIm = null;
  /** @type {MembraneModesProcessorCore} */
  let coreRef;
  const core = new MembraneModesProcessorCore({
    sampleRate: 48000,
    postMessage(msg) {
      if (msg.type === 'frame') {
        lastRe = new Float32Array(msg.weightsRe);
        lastIm = new Float32Array(msg.weightsIm);
        coreRef.handleMessage({
          type: 'recycle',
          reBuffer: msg.weightsRe.buffer,
          imBuffer: msg.weightsIm.buffer,
        });
      }
    },
  });
  coreRef = core;

  core.handleMessage({
    type: 'configure',
    patch: { fundamentalHz: 300, maxHz: 150, actuator: { x: 0.5, y: 0.5 } },
  });

  const block = new Float32Array(128);
  let idx = 0;
  const blocks = Math.ceil((0.25 * 48000) / 128);
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < 128; i++) {
      block[i] = 0.5 * Math.sin((2 * Math.PI * 300 * idx++) / 48000);
    }
    core.process([[block]]);
  }
  assert.ok(lastRe && lastIm, 'expected frame output');
  const amp11 = Math.hypot(lastRe[0], lastIm[0]);
  // Exact resonant displacement F11 * A / (gamma * omega11) = (5.0 * 0.5) / (46.0517 * 2*pi*300) = 2.88e-5
  // (versus ~1.7e-7 when inputFilter was starved at 150 Hz cutoff)
  const theoreticalAmp11 = (5.0 * 0.5) / (46.0517 * 2 * Math.PI * 300);
  assert.ok(
    amp11 > 0.7 * theoreticalAmp11,
    `expected mode (1,1) at 300 Hz >= 70% of theoretical ${theoreticalAmp11.toExponential(2)}, got ${amp11.toExponential(2)}`,
  );
});

test('configured dimension upgrade while low-detail frame is queued recycles stale-stride frame instead of reading out of stride', async (t) => {
  const env = createFakeAudioEnv();
  const { makeThumbCanvas } = createFakeCanvases();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  /** @type {Map<number, FrameRequestCallback>} */
  const rafQueue = new Map();
  let nextRafId = 1;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  });

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (env.makeFakeAudioElement()),
    detail: 'low',
  });
  await new Promise((r) => setTimeout(r, 0));

  const thumb = makeThumbCanvas();
  m.attachThumbnail(/** @type {any} */ (thumb));
  const wn = env.workletNodes[0];

  // Queue a low-detail 25x20 frame (stride 20, index 25 = m=2,n=6)
  const lowRe = new Float32Array(25 * 20);
  const lowIm = new Float32Array(25 * 20);
  lowRe[25] = 0.05;
  wn.port.onmessage?.({
    data: {
      type: 'frame',
      weightsRe: lowRe,
      weightsIm: lowIm,
      maxM: 25,
      maxN: 20,
      modeCount: 392,
      isIdle: false,
    },
  });

  // Before rAF fires, worklet confirms upgrade to high-detail 51x40 (stride 40!)
  wn.port.onmessage?.({
    data: {
      type: 'configured',
      modeCount: 1602,
      maxM: 51,
      maxN: 40,
      gamma: 46,
    },
  });

  const recycles = wn.postedMessages.filter((x) => x.type === 'recycle');
  assert.equal(recycles.length, 1, 'dimension change must discard & recycle queued old-stride frame');

  for (const cb of [...rafQueue.values()]) {
    rafQueue.clear();
    cb(116.67);
  }

  // Must NOT have evaluated the stale 25x20 buffer under 51x40 stride
  const px = thumb.getLastPixels();
  assert.ok(px);
  let maxDeltaFromRest = 0;
  for (let i = 0; i < px.length; i += 4) {
    maxDeltaFromRest = Math.max(
      maxDeltaFromRest,
      Math.abs(px[i] - 10),
      Math.abs(px[i + 1] - 14),
      Math.abs(px[i + 2] - 39),
    );
  }
  assert.equal(maxDeltaFromRest, 0, 'stale old-stride frame must not paint corrupted modes');
  m.dispose();
});

test('transitioning thumbnail-only -> attachFull(canvas) -> attachFull(null) releases inactive evaluator without ghost EMA bleed', async (t) => {
  const env = createFakeAudioEnv();
  const { makeThumbCanvas, makeFullCanvas } = createFakeCanvases();
  const prevWorkletCtor = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = /** @type {any} */ (env.FakeWorkletNode);
  t.after(() => {
    globalThis.AudioWorkletNode = prevWorkletCtor;
  });

  const m = createMembrane({
    audioContext: /** @type {any} */ (env.audioContext),
    source: /** @type {any} */ (env.makeFakeAudioElement()),
  });
  await new Promise((r) => setTimeout(r, 0));

  const thumb = makeThumbCanvas();
  const full = makeFullCanvas();
  const wn = env.workletNodes[0];

  // 1. Start thumbnail-only and drive a strong frame into evMid
  m.attachThumbnail(/** @type {any} */ (thumb));
  const brightRe = new Float32Array(51 * 40);
  const brightIm = new Float32Array(51 * 40);
  brightRe[0] = 0.05;
  wn.port.onmessage?.({
    data: {
      type: 'frame',
      weightsRe: brightRe,
      weightsIm: brightIm,
      maxM: 51,
      maxN: 40,
      modeCount: 1602,
      isIdle: false,
    },
  });

  // 2. Open full view while audio continues (no 'idle' event!) and let fullscreen + thumbnail decay over 25 quiet frames
  m.attachFull(/** @type {any} */ (full));
  for (let f = 0; f < 25; f++) {
    const stepQuietRe = new Float32Array(51 * 40);
    const stepQuietIm = new Float32Array(51 * 40);
    stepQuietRe[0] = 1e-10;
    wn.port.onmessage?.({
      data: {
        type: 'frame',
        weightsRe: stepQuietRe,
        weightsIm: stepQuietIm,
        maxM: 51,
        maxN: 40,
        modeCount: 1602,
        isIdle: false,
      },
    });
  }

  // 3. Close full view back to thumbnail-only while still playing quiet -90 dB audio
  m.attachFull(null);
  const quietRe = new Float32Array(51 * 40);
  const quietIm = new Float32Array(51 * 40);
  quietRe[0] = 1e-10;
  wn.port.onmessage?.({
    data: {
      type: 'frame',
      weightsRe: quietRe,
      weightsIm: quietIm,
      maxM: 51,
      maxN: 40,
      modeCount: 1602,
      isIdle: false,
    },
  });

  const px = thumb.getLastPixels();
  assert.ok(px);
  const centreOff = (22 * 55 + 27) * 4;
  assert.deepEqual(
    [px[centreOff], px[centreOff + 1], px[centreOff + 2], px[centreOff + 3]],
    [10, 14, 39, 255],
    'returning to thumbnail-only must not bleed stale pre-fullscreen evMid EMA energy',
  );
  m.dispose();
});
