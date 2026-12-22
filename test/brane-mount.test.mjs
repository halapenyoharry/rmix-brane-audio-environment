import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const LOCAL_THREE_URL = new URL('../src/vendor/three.module.js', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') {
      return nextResolve(LOCAL_THREE_URL, context);
    }
    return nextResolve(specifier, context);
  },
});

function findTscBinary() {
  const candidates = [
    '/opt/homebrew/bin/tsc',
    '/opt/homebrew/Cellar/code-server/4.112.0_1/libexec/node_modules/.bin/tsc',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function matchesSingleSelector(el, token) {
  let tag = null;
  const classes = [];
  let rest = token.trim();
  const attrMatches = [];
  rest = rest.replace(/\[([a-zA-Z0-9_-]+)="([^"]*)"\]/g, (_, k, v) => {
    attrMatches.push([k, v]);
    return '';
  });
  const parts = rest.split(/(?=\.)/).filter(Boolean);
  for (const p of parts) {
    if (p.startsWith('.')) classes.push(p.slice(1));
    else tag = p.toUpperCase();
  }
  if (tag && el.tagName !== tag) return false;
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const [k, v] of attrMatches) {
    if (k.startsWith('data-')) {
      const dk = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (String(el.dataset[dk] ?? '') !== v) return false;
    } else if (String(el.getAttribute(k) ?? '') !== v) {
      return false;
    }
  }
  return true;
}

function querySubtree(root, selector, all = false) {
  const chains = selector.split(',').map((s) => s.trim().split(/\s+/).filter(Boolean));
  const results = [];

  function matchChain(el, tokens, idx) {
    if (!matchesSingleSelector(el, tokens[idx])) return false;
    if (idx === 0) return true;
    let p = el.parentNode;
    while (p && p !== root.parentNode) {
      if (matchChain(p, tokens, idx - 1)) return true;
      p = p.parentNode;
    }
    return false;
  }

  function walk(node) {
    for (const child of node.children || []) {
      for (const tokens of chains) {
        if (tokens.length && matchChain(child, tokens, tokens.length - 1)) {
          results.push(child);
          if (!all) return true;
          break;
        }
      }
      if (walk(child) && !all) return true;
    }
    return false;
  }

  walk(root);
  return all ? results : (results[0] ?? null);
}

/**
 * Lightweight DOM + rAF + Web Audio harness so mount() runs its real Three.js scene,
 * physics, tile creation, audio input routing, and OSC control surface in Node.
 */
function createTestHarness({ rect = { left: 0, top: 0, width: 1280, height: 800 } } = {}) {
  let nextRafId = 1;
  const rafCallbacks = new Map();
  let nowMs = 1000;

  function stepFrames(count = 1, dtMs = 16.6667) {
    for (let i = 0; i < count; i++) {
      nowMs += dtMs;
      const entries = [...rafCallbacks.entries()];
      rafCallbacks.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
    }
  }

  function createFakeElement(tagName, ownerDoc, elemRect = rect) {
    const listeners = new Map();
    const children = [];
    const attrs = new Map();
    let innerHTMLValue = '';

    const classSet = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      ownerDocument: ownerDoc,
      parentNode: null,
      get parentElement() {
        return this.parentNode;
      },
      children,
      dataset: {},
      tabIndex: -1,
      width: elemRect.width,
      height: elemRect.height,
      clientWidth: elemRect.width,
      clientHeight: elemRect.height,
      offsetLeft: 0,
      offsetTop: 0,
      offsetWidth: 280,
      offsetHeight: 220,
      textContent: '',
      value: '',
      title: '',
      get className() {
        return [...classSet].join(' ');
      },
      set className(v) {
        classSet.clear();
        for (const t of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(t);
      },
      get innerHTML() {
        return innerHTMLValue;
      },
      set innerHTML(v) {
        innerHTMLValue = String(v || '');
        children.length = 0;
        // Parse inspector classes when inspector template is assigned so querySelector finds inputs/buttons
        const tagClassRe = /<([a-z0-9]+)\s+[^>]*class="([^"]+)"[^>]*>/gi;
        let m;
        while ((m = tagClassRe.exec(innerHTMLValue)) !== null) {
          const sub = createFakeElement(m[1], ownerDoc, elemRect);
          sub.className = m[2];
          el.appendChild(sub);
        }
      },
      style: {
        cssText: '',
        setProperty(k, v) {
          this[k] = v;
        },
      },
      classList: {
        add(...names) {
          for (const n of names) if (n) classSet.add(n);
        },
        remove(...names) {
          for (const n of names) classSet.delete(n);
        },
        toggle(name, force) {
          const on = force !== undefined ? Boolean(force) : !classSet.has(name);
          if (on) classSet.add(name);
          else classSet.delete(name);
          return on;
        },
        contains(name) {
          return classSet.has(name);
        },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        if (!children.includes(child)) children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      focus() {},
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSingleSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return querySubtree(el, sel, false);
      },
      querySelectorAll(sel) {
        return querySubtree(el, sel, true);
      },
      getBoundingClientRect() {
        const w = el.clientWidth || elemRect.width;
        const h = el.clientHeight || elemRect.height;
        return {
          left: elemRect.left,
          top: elemRect.top,
          width: w,
          height: h,
          right: elemRect.left + w,
          bottom: elemRect.top + h,
        };
      },
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => listeners.get(type)?.delete(fn), { once: true });
        }
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const event = {
          preventDefault() {},
          stopPropagation() {},
          target: el,
          ...ev,
        };
        for (const fn of [...(listeners.get(event.type) ?? [])]) {
          fn(event);
        }
        return true;
      },
      getContext(kind) {
        if (kind === '2d') {
          return {
            clearRect() {},
            fillRect() {},
            beginPath() {},
            moveTo() {},
            lineTo() {},
            arc() {},
            stroke() {},
            fill() {},
            fillText() {},
            createImageData(w, h) {
              return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
            },
            putImageData() {},
            getImageData(x, y, w, h) {
              return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
            },
          };
        }
        return null;
      },
    };
    return el;
  }

  let forbiddenOutsideLookups = 0;
  const docListeners = new Map();
  const fakeDoc = {
    activeElement: null,
    fullscreenElement: null,
    createElement(tag) {
      return createFakeElement(tag, fakeDoc, rect);
    },
    createElementNS(_ns, tag) {
      return createFakeElement(tag, fakeDoc, rect);
    },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts && opts.signal) {
        opts.signal.addEventListener('abort', () => docListeners.get(type)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    getElementById() {
      forbiddenOutsideLookups++;
      throw new Error('mount() must not call document.getElementById');
    },
    querySelector() {
      forbiddenOutsideLookups++;
      throw new Error('mount() must not call document.querySelector');
    },
    querySelectorAll() {
      forbiddenOutsideLookups++;
      throw new Error('mount() must not call document.querySelectorAll');
    },
    body: {
      appendChild() {
        forbiddenOutsideLookups++;
        throw new Error('mount() must not append to document.body');
      },
    },
  };

  function makeAudioNode(kind, signalFn = null) {
    const connections = [];
    const disconnectCalls = [];
    const node = {
      kind,
      connections,
      disconnectCalls,
      _signalFn: signalFn,
      _upstream: [],
      channelCount: 2,
      channelCountMode: 'max',
      channelInterpretation: 'speakers',
      connect(target, output = 0, input = 0) {
        connections.push({ target, output, input });
        if (target && Array.isArray(target._upstream)) {
          target._upstream.push(node);
        }
        return target;
      },
      disconnect(...args) {
        disconnectCalls.push(args);
        if (args.length === 0) {
          for (const c of connections) {
            if (c.target && Array.isArray(c.target._upstream)) {
              c.target._upstream = c.target._upstream.filter((u) => u !== node);
            }
          }
          connections.length = 0;
        } else {
          for (let i = connections.length - 1; i >= 0; i--) {
            if (connections[i].target === args[0]) {
              if (args[0] && Array.isArray(args[0]._upstream)) {
                args[0]._upstream = args[0]._upstream.filter((u) => u !== node);
              }
              connections.splice(i, 1);
            }
          }
        }
      },
    };
    return node;
  }

  function resolveUpstreamSample(node) {
    if (!node) return 0;
    if (typeof node._signalFn === 'function') return node._signalFn();
    for (const u of node._upstream || []) {
      const s = resolveUpstreamSample(u);
      if (s !== 0) return s;
    }
    return 0;
  }

  let audioContextClosed = false;
  const createdAnalysers = [];

  const audioContext = {
    sampleRate: 48000,
    state: 'running',
    get currentTime() {
      return nowMs / 1000;
    },
    destination: makeAudioNode('destination'),
    close() {
      audioContextClosed = true;
      this.state = 'closed';
      return Promise.resolve();
    },
    resume() {
      this.state = 'running';
      return Promise.resolve();
    },
    createGain() {
      const node = makeAudioNode('gain');
      node.gain = {
        value: 1,
        setValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        cancelScheduledValues() {},
      };
      return node;
    },
    createChannelSplitter() {
      return makeAudioNode('splitter');
    },
    createChannelMerger() {
      return makeAudioNode('merger');
    },
    createAnalyser() {
      const node = makeAudioNode('analyser');
      node.fftSize = 256;
      node.smoothingTimeConstant = 0.3;
      node.frequencyBinCount = 128;
      node.getFloatTimeDomainData = (arr) => {
        arr.fill(resolveUpstreamSample(node));
      };
      createdAnalysers.push(node);
      return node;
    },
  };

  const createdRenderers = [];
  function createFakeRenderer({ canvas }) {
    let disposed = false;
    let renderCalls = 0;
    let width = canvas.width || rect.width;
    let height = canvas.height || rect.height;
    const renderer = {
      domElement: canvas,
      get disposed() {
        return disposed;
      },
      get renderCalls() {
        return renderCalls;
      },
      get size() {
        return { width, height };
      },
      setPixelRatio() {},
      setSize(w, h) {
        width = w;
        height = h;
        canvas.width = w;
        canvas.height = h;
        canvas.clientWidth = w;
        canvas.clientHeight = h;
      },
      render() {
        renderCalls++;
      },
      dispose() {
        disposed = true;
      },
      forceContextLoss() {},
      getContext() {
        return null;
      },
    };
    createdRenderers.push(renderer);
    return renderer;
  }

  return {
    fakeDoc,
    docListeners,
    createContainer(customRect = rect) {
      return createFakeElement('div', fakeDoc, customRect);
    },
    makeAudioNode,
    audioContext,
    get audioContextClosed() {
      return audioContextClosed;
    },
    get forbiddenOutsideLookups() {
      return forbiddenOutsideLookups;
    },
    createdAnalysers,
    createdRenderers,
    rafCallbacks,
    stepFrames,
    scheduler: {
      requestAnimationFrame(cb) {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      },
      cancelAnimationFrame(id) {
        rafCallbacks.delete(id);
      },
      now() {
        return nowMs;
      },
    },
    createRenderer: createFakeRenderer,
  };
}

test('two independent brane panels run side-by-side on one shared AudioContext with separate AudioNode inputs, OSC set/trigger, and targeted disconnect', async () => {
  const { mount, BRANE_CONTROLS, BRANE_TILE_GROUPS } = await import('../src/brane/index.js');
  assert.ok(BRANE_CONTROLS.length >= 25, 'expected full OSC control table');
  assert.equal(BRANE_TILE_GROUPS.length, 8, 'expected 8 spatial tile groups from 2026-12-22 arrangement');

  const h = createTestHarness();
  const keysBefore = new Set(Object.keys(globalThis));

  const panelA = h.createContainer({ left: 20, top: 30, width: 800, height: 600 });
  const panelB = h.createContainer({ left: 840, top: 30, width: 800, height: 600 });

  let sampleA = 0.65;
  const inputA = h.makeAudioNode('wheelzSourceA', () => sampleA);
  const downstreamSpeaker = h.makeAudioNode('hostDestinationTap');
  inputA.connect(downstreamSpeaker);

  const oscEventsA = [];
  const braneA = mount(panelA, {
    audioContext: h.audioContext,
    input: inputA,
    oscPrefix: '/brane/panelA',
    onControlChange(ev) {
      oscEventsA.push(ev);
    },
    params: {
      waveSpeed: 0.24,
      damping: 0.01,
      actuatorGain: 20,
      gridResolution: 50,
      actuators: [{ x: 0, y: 0, channel: 'mono' }],
    },
    _createRenderer: h.createRenderer,
    _scheduler: h.scheduler,
  });

  const braneB = mount(panelB, {
    audioContext: h.audioContext,
    oscPrefix: '/brane/panelB',
    showControls: false,
    params: {
      waveSpeed: 0.12,
      damping: 0.03,
      actuatorGain: 8,
      gridResolution: 40,
      palette: 'heat',
      coupling: 'glue',
      boundary: 'free',
      ballColor: 'emerald',
      actuators: [{ x: 0, y: 0, channel: 'mono' }],
    },
    _createRenderer: h.createRenderer,
    _scheduler: h.scheduler,
  });

  const newGlobals = Object.keys(globalThis).filter((k) => !keysBefore.has(k));
  assert.deepEqual(newGlobals, [], `mount() must not leak globals onto globalThis/window: ${newGlobals.join(', ')}`);
  assert.equal(globalThis.THREE, undefined);
  assert.equal(h.forbiddenOutsideLookups, 0, 'mount() must never query outside element');
  assert.equal(oscEventsA.length, 0, 'initial programmatic params must not echo onControlChange');
  assert.equal(braneB.get('controlsVisible'), false);

  // Setting controls via OSC paths on panel A leaves panel B untouched
  braneA.set('/brane/panelA/waveSpeed', 0.34);
  braneA.set('/brane/panelA/palette', 'viridis');
  braneA.set('/brane/panelA/synth/cutoff', 3200);
  assert.equal(braneA.get('waveSpeed'), 0.34);
  assert.equal(braneA.get('/brane/panelA/palette'), 'viridis');
  assert.equal(braneA.get('synth.cutoff'), 3200);
  assert.equal(braneB.get('waveSpeed'), 0.12);
  assert.equal(braneB.get('palette'), 'heat');
  assert.equal(braneB.get('coupling'), 'glue');
  assert.equal(braneB.get('boundary'), 'free');
  assert.equal(braneB.get('ballColor'), 'emerald');

  // Panel A receives audio from inputA -> waves propagate on panel A while silent panel B stays flat at 0
  h.stepFrames(8);
  sampleA = -0.65;
  h.stepFrames(8);

  const heightsA = braneA.debug.physics.getHeightMap();
  const heightsB = braneB.debug.physics.getHeightMap();
  const maxAbsA = Math.max(...heightsA.map(Math.abs));
  const maxAbsB = Math.max(...heightsB.map(Math.abs));
  assert.ok(maxAbsA > 0.05, `expected panel A audio input to excite membrane, got maxAbsA=${maxAbsA}`);
  assert.equal(maxAbsB, 0, 'silent panel B must stay exact zero while panel A plays');

  // removeBalls trigger removes actuator balls WITHOUT flattening propagating waves
  braneA.trigger('/brane/panelA/removeBalls');
  assert.equal(braneA.getValues().actuators.length, 0, 'removeBalls must remove all balls');
  const maxAfterRemoveBalls = Math.max(...braneA.debug.physics.getHeightMap().map(Math.abs));
  assert.ok(maxAfterRemoveBalls > 0.02, 'removeBalls must leave existing membrane waves propagating');

  // Disposing panel A leaves shared AudioContext open, keeps inputA -> downstreamSpeaker intact, and leaves panel B running
  braneA.dispose();
  assert.equal(h.audioContextClosed, false, 'dispose() must NEVER close a host-provided AudioContext');
  assert.equal(
    inputA.connections.some((c) => c.target === downstreamSpeaker),
    true,
    'dispose() must use targeted input.disconnect(adapter), preserving host audio graph connections',
  );
  assert.equal(inputA.connections.length, 1, 'braneA tap connection must be removed from inputA');
  assert.equal(h.createdRenderers[0].disposed, true);
  assert.equal(panelA.children.length, 0);

  const rendersBBefore = h.createdRenderers[1].renderCalls;
  h.stepFrames(3);
  assert.ok(h.createdRenderers[1].renderCalls > rendersBBefore, 'panel B must keep rendering after panel A disposes');

  braneB.dispose();
  assert.equal(h.createdRenderers[1].disposed, true);
  assert.equal(h.docListeners.get('mousemove')?.size ?? 0, 0, 'all document listeners must abort on dispose');
});

test('setRunning(false) pauses frames while hidden and resize(w, h) updates camera, renderer, and perimeter tile layout', async () => {
  const { mount } = await import('../src/brane/index.js');
  const h = createTestHarness();
  const container = h.createContainer({ left: 0, top: 0, width: 1200, height: 760 });

  const brane = mount(container, {
    audioContext: h.audioContext,
    params: {
      gridResolution: 50,
      demoMode: true,
      actuators: [{ x: 0, y: 0, channel: 'mono' }],
    },
    _createRenderer: h.createRenderer,
    _scheduler: h.scheduler,
  });

  h.stepFrames(8);
  const rendersWhileRunning = h.createdRenderers[0].renderCalls;
  assert.ok(rendersWhileRunning >= 8);

  brane.setRunning(false);
  assert.equal(brane.isRunning(), false);
  assert.equal(h.rafCallbacks.size, 0, 'setRunning(false) must cancel scheduled rAF immediately');

  h.stepFrames(8);
  assert.equal(h.createdRenderers[0].renderCalls, rendersWhileRunning, 'zero frames may render while paused');

  brane.resize(1720, 820);
  assert.deepEqual(h.createdRenderers[0].size, { width: 1720, height: 820 });

  brane.setRunning(true);
  assert.equal(brane.isRunning(), true);
  h.stepFrames(4);
  assert.ok(h.createdRenderers[0].renderCalls >= rendersWhileRunning + 4);

  brane.dispose();
});

test('offset panel click raycasts against canvas bounding rect rather than window dimensions', async () => {
  const { mount } = await import('../src/brane/index.js');
  const rect = { left: 400, top: 250, width: 600, height: 400 };
  const h = createTestHarness({ rect });
  const container = h.createContainer(rect);

  const brane = mount(container, {
    audioContext: h.audioContext,
    params: { gridResolution: 50 },
    _createRenderer: h.createRenderer,
    _scheduler: h.scheduler,
  });

  h.stepFrames(1);
  const canvas = h.createdRenderers[0].domElement;

  canvas.dispatchEvent({
    type: 'click',
    clientX: 400 + 300,
    clientY: 250 + 200,
    shiftKey: false,
  });

  const values = brane.getValues();
  assert.equal(values.actuators.length, 1, 'center click in offset panel must hit membrane and add actuator');
  assert.ok(Math.abs(values.actuators[0].x) < 5, `center click x should be near 0, got ${values.actuators[0].x}`);

  brane.dispose();
});

test('src/brane/index.d.ts exists and type-checks cleanly when tsc is present', (t) => {
  const dtsPath = path.join(REPO_ROOT, 'src', 'brane', 'index.d.ts');
  assert.equal(fs.existsSync(dtsPath), true, 'src/brane/index.d.ts must exist');

  const tsc = findTscBinary();
  if (!tsc) {
    t.skip('tsc binary not installed on this machine');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brane-dts-check-'));
  t.after(() => {
    spawnSync('/usr/bin/trash', [tmpDir]);
  });

  const consumerTs = path.join(tmpDir, 'exo-host.ts');
  const braneImport = path.join(REPO_ROOT, 'src', 'brane', 'index.js');
  fs.writeFileSync(
    consumerTs,
    `import { mount, BRANE_CONTROLS, type BraneHandle } from ${JSON.stringify(braneImport)};

export function hostInExoskeletonPanel(
  panelEl: HTMLElement,
  audioContext: AudioContext,
  input: AudioNode,
): BraneHandle {
  const handle = mount(panelEl, {
    audioContext,
    input,
    oscPrefix: '/brane/exo-1',
    showControls: false,
    onControlChange(ev) {
      void ev.address;
    },
    params: {
      waveSpeed: 0.193,
      damping: 0.02217,
      actuatorGain: 15,
      gridResolution: 150,
      palette: 'spectrum',
      coupling: 'bonded',
      boundary: 'fixed',
      ballColor: 'emerald',
      ballOpacity: 0.68,
      wireframe: true,
    },
  });

  void BRANE_CONTROLS.length;
  handle.set('/brane/exo-1/waveSpeed', 0.25);
  handle.trigger('/brane/exo-1/placeCenterBall');
  handle.trigger('/brane/exo-1/removeBalls');
  handle.setRunning(false);
  handle.resize(800, 600);
  handle.setRunning(true);
  return handle;
}
`,
  );

  const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
  fs.writeFileSync(
    tsconfigPath,
    JSON.stringify({
      compilerOptions: {
        target: 'ES2023',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2023', 'DOM'],
        strict: true,
        noEmit: true,
        types: [],
      },
      include: [consumerTs],
    }),
  );

  execFileSync(tsc, ['-p', tsconfigPath], { stdio: 'pipe' });
});
