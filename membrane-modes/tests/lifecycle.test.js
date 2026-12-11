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
