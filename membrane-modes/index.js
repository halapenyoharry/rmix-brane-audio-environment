/**
 * Public ES Module Entrypoint: createMembrane({ audioContext, source, ...options })
 *
 * Non-intrusive 220 × 176 modal membrane visualizer with synced 55 × 44 anti-aliased
 * thumbnail and two-finger flat-to-3D tilt. Leaves narration audio untouched.
 */

import { buildModeCatalog, sanitizeModalParams } from './modal-physics.js';
import {
  FULL_WIDTH,
  FULL_HEIGHT,
  THUMB_WIDTH,
  THUMB_HEIGHT,
  createFieldEvaluator,
  downsampleBox,
  downsamplePowerToRms,
  createDisplayGain,
} from './field-evaluator.js';
import { createTiltController } from './colour-map.js';
import { createThumbnailView } from './thumbnail-view.js';
import { createWebglView } from './webgl-view.js';

const MID_WIDTH = 110;
const MID_HEIGHT = 88;

/**
 * Cache MediaElementAudioSourceNode per HTMLMediaElement so remounting never
 * throws InvalidStateError and narration stays connected to destination.
 *
 * @type {WeakMap<object, { node: AudioNode, connectedContexts: WeakSet<BaseAudioContext> }>}
 */
const mediaElementSourceCache = new WeakMap();

/**
 * Cache audioWorklet.addModule promise per BaseAudioContext so multiple mounts
 * or React StrictMode double-invocations never register the processor twice.
 *
 * @type {WeakMap<BaseAudioContext, Promise<void>>}
 */
const workletModuleCache = new WeakMap();

/**
 * @typedef {object} MembraneSettingsPatch
 * @property {number} [fundamentalHz]
 * @property {number} [maxHz]
 * @property {number} [ringSeconds]
 * @property {number} [damping]
 * @property {{ x: number, y: number }} [actuator]
 * @property {'strength' | 'energy' | 'snapshot'} [display]
 * @property {'spectral' | 'amber' | 'wireframe'} [colour]
 * @property {'high' | 'low'} [detail]
 * @property {number} [targetFps]
 * @property {'loudness' | 'frame'} [brightness]
 * @property {{ tiltDeg?: number, azimuthDeg?: number }} [tilt]
 */

/**
 * @typedef {object} MembraneCreateOptions
 * @property {BaseAudioContext} audioContext
 * @property {AudioNode | HTMLMediaElement} source
 * @property {number} [fundamentalHz]
 * @property {number} [maxHz]
 * @property {number} [ringSeconds]
 * @property {number} [damping]
 * @property {{ x: number, y: number }} [actuator]
 * @property {'strength' | 'energy' | 'snapshot'} [display]
 * @property {'spectral' | 'amber' | 'wireframe'} [colour]
 * @property {'high' | 'low'} [detail]
 * @property {number} [targetFps]
 * @property {'loudness' | 'frame'} [brightness]
 * @property {'auto' | 'worklet' | 'worker'} [engine]
 * @property {{ tiltDeg?: number, azimuthDeg?: number }} [tilt]
 */

/**
 * @typedef {'starting' | 'worklet' | 'worker' | 'none'} MembraneEngineKind
 */

/**
 * @typedef {object} MembraneEngine
 * @property {'worklet' | 'worker'} kind
 * @property {(message: any, transfer?: Transferable[]) => void} post
 * @property {() => void} teardown
 */

/**
 * @typedef {object} MembraneStateSnapshot
 * @property {number} fundamentalHz
 * @property {number} maxHz
 * @property {number} ringSeconds
 * @property {number | undefined} damping
 * @property {{ x: number, y: number }} actuator
 * @property {'strength' | 'energy' | 'snapshot'} display
 * @property {'spectral' | 'amber' | 'wireframe'} colour
 * @property {'high' | 'low'} detail
 * @property {number} tiltDeg
 * @property {number} azimuthDeg
 * @property {number} modeCount
 * @property {boolean} isIdle
 * @property {boolean} ready
 * @property {MembraneEngineKind} engine
 * @property {'loudness' | 'frame'} brightness
 * @property {number} framesDrawn
 */

/**
 * @typedef {object} MembraneInstance
 * @property {(canvas: HTMLCanvasElement | null) => void} attachFull
 * @property {(canvas: HTMLCanvasElement | null) => void} attachThumbnail
 * @property {(patch: MembraneSettingsPatch) => void} set
 * @property {() => MembraneStateSnapshot} getState
 * @property {() => void} dispose
 */

/**
 * Check whether source is an AudioNode (duck-typed via .connect) vs HTMLMediaElement.
 *
 * @param {AudioNode | HTMLMediaElement} source
 * @returns {source is AudioNode}
 */
function isAudioNode(source) {
  return typeof (/** @type {any} */ (source)).connect === 'function';
}

/**
 * Ensure processor.js is loaded once into audioContext.audioWorklet.
 *
 * @param {BaseAudioContext} audioContext
 * @returns {Promise<void>}
 */
function ensureWorkletLoaded(audioContext) {
  let pending = workletModuleCache.get(audioContext);
  if (!pending) {
    const processorUrl = new URL('./processor.js', import.meta.url);
    pending = audioContext.audioWorklet.addModule(processorUrl.href).catch((err) => {
      workletModuleCache.delete(audioContext);
      throw err;
    });
    workletModuleCache.set(audioContext, pending);
  }
  return pending;
}

/**
 * Resolve (or create & cache) the AudioNode feeding the worklet, preserving
 * direct playback to audioContext.destination for HTMLMediaElements.
 *
 * @param {BaseAudioContext} audioContext
 * @param {AudioNode | HTMLMediaElement} source
 * @returns {{ sourceNode: AudioNode, mediaElement: HTMLMediaElement | null }}
 */
function resolveSourceNode(audioContext, source) {
  if (isAudioNode(source)) {
    return { sourceNode: source, mediaElement: null };
  }

  let entry = mediaElementSourceCache.get(source);
  if (!entry) {
    const ctxWithMedia = /** @type {AudioContext} */ (audioContext);
    const created = ctxWithMedia.createMediaElementSource(source);
    entry = {
      node: created,
      connectedContexts: new WeakSet(),
    };
    mediaElementSourceCache.set(source, entry);
  }

  if (!entry.connectedContexts.has(audioContext)) {
    entry.node.connect(audioContext.destination);
    entry.connectedContexts.add(audioContext);
  }

  return { sourceNode: entry.node, mediaElement: source };
}

/**
 * Create a standalone or embeddable 220 × 176 modal membrane component.
 *
 * @param {MembraneCreateOptions} options
 * @returns {MembraneInstance}
 */
export function createMembrane(options) {
  if (!options || !options.audioContext || !options.source) {
    throw new Error('createMembrane requires { audioContext, source }');
  }

  const audioContext = options.audioContext;
  const { sourceNode, mediaElement } = resolveSourceNode(audioContext, options.source);

  let params = sanitizeModalParams(options);
  /** @type {'strength' | 'energy' | 'snapshot'} */
  let display =
    options.display === 'energy' || options.display === 'snapshot' ? options.display : 'strength';
  /** @type {'spectral' | 'amber' | 'wireframe'} */
  let colour =
    options.colour === 'amber' || options.colour === 'wireframe' ? options.colour : 'spectral';

  const initialCat = buildModeCatalog({
    fundamentalHz: params.fundamentalHz,
    maxHz: params.maxHz,
    detail: params.detail,
  });
  let currentMaxM = initialCat.maxM;
  let currentMaxN = initialCat.maxN;
  let modeCount = initialCat.count;

  let isIdle = true;
  let ready = false;
  let disposed = false;

  /** @type {AudioWorkletNode | null} */
  /** @type {MembraneEngine | null} */
  let engine = null;
  /** @type {MembraneEngineKind} */
  let engineKind = 'starting';
  /** @type {'auto' | 'worklet' | 'worker'} */
  const enginePreference =
    options.engine === 'worklet' || options.engine === 'worker' ? options.engine : 'auto';
  /** @type {'loudness' | 'frame'} */
  let brightness = options.brightness === 'frame' ? 'frame' : 'loudness';
  /** @type {HTMLCanvasElement | null} */
  let currentFullCanvas = null;
  /** @type {HTMLCanvasElement | null} */
  let currentThumbCanvas = null;
  /** @type {ReturnType<typeof createWebglView> | null} */
  let webglView = null;
  /** @type {ReturnType<typeof createThumbnailView> | null} */
  let thumbnailView = null;

  /** @type {ReturnType<typeof createFieldEvaluator> | null} */
  let evFull = null;
  /** @type {ReturnType<typeof createFieldEvaluator> | null} */
  let evMid = null;

  function getEvFull() {
    if (!evFull) {
      evFull = createFieldEvaluator({
        width: FULL_WIDTH,
        height: FULL_HEIGHT,
        maxM: currentMaxM,
        maxN: currentMaxN,
        endpointGrid: true,
        shutterSeconds: 0.05,
      });
    }
    return evFull;
  }

  function getEvMid() {
    if (!evMid) {
      evMid = createFieldEvaluator({
        width: MID_WIDTH,
        height: MID_HEIGHT,
        maxM: currentMaxM,
        maxN: currentMaxN,
        endpointGrid: false,
        shutterSeconds: 0.05,
      });
    }
    return evMid;
  }

  const initialAgcMode = display === 'energy' ? 'velocity' : 'displacement';
  const agcFull = createDisplayGain({ mode: initialAgcMode, brightness });
  const agcThumb = createDisplayGain({ mode: initialAgcMode, brightness });

  const normFull = new Float32Array(FULL_WIDTH * FULL_HEIGHT);
  const rawThumb = new Float32Array(THUMB_WIDTH * THUMB_HEIGHT);
  const normThumb = new Float32Array(THUMB_WIDTH * THUMB_HEIGHT);

  /** @type {Float32Array | null} */
  let latestWeightsRe = null;
  /** @type {Float32Array | null} */
  let latestWeightsIm = null;
  let weightsDirty = false;
  let viewOnlyDirty = true;
  let rafId = 0;
  let framesDrawn = 0;
  let lastRenderTimeMs = 0;

  const tiltController = createTiltController({
    initialTiltDeg: options.tilt?.tiltDeg ?? 0,
    initialAzimuthDeg: options.tilt?.azimuthDeg ?? 0,
    onChange() {
      viewOnlyDirty = true;
      scheduleRender();
    },
  });

  function onMediaPlay() {
    if (disposed) return;
    const maybeCtx = /** @type {AudioContext} */ (audioContext);
    if (maybeCtx.state === 'suspended' && typeof maybeCtx.resume === 'function') {
      maybeCtx.resume().catch(() => {});
    }
  }
  if (mediaElement && typeof mediaElement.addEventListener === 'function') {
    mediaElement.addEventListener('play', onMediaPlay);
  }

  /**
   * @param {number} maxM
   * @param {number} maxN
   */
  function ensureEvaluatorDimensions(maxM, maxN) {
    if (maxM === currentMaxM && maxN === currentMaxN) return;
    recycleLatestBuffers();
    weightsDirty = false;
    currentMaxM = maxM;
    currentMaxN = maxN;
    evFull = null;
    evMid = null;
    agcFull.reset();
    agcThumb.reset();
  }

  function recycleLatestBuffers() {
    if (latestWeightsRe && latestWeightsIm && engine) {
      const reBuf = latestWeightsRe.buffer;
      const imBuf = latestWeightsIm.buffer;
      latestWeightsRe = null;
      latestWeightsIm = null;
      try {
        engine.post({ type: 'recycle', reBuffer: reBuf, imBuffer: imBuf }, [reBuf, imBuf]);
      } catch {
        // Ignore postMessage errors during teardown
      }
    } else {
      latestWeightsRe = null;
      latestWeightsIm = null;
    }
  }

  /**
   * @param {number} nowMs
   */
  function renderFrame(nowMs) {
    rafId = 0;
    if (disposed) return;

    const dt =
      lastRenderTimeMs > 0 ? Math.min(0.1, Math.max(1 / 240, (nowMs - lastRenderTimeMs) / 1000)) : 1 / 60;
    lastRenderTimeMs = nowMs;

    const signed = display === 'snapshot';
    const tiltState = tiltController.getState();

    if (weightsDirty && latestWeightsRe && latestWeightsIm) {
      if (webglView) {
        const fullEv = getEvFull();
        const fieldFull = signed
          ? fullEv.evaluateSnapshot(latestWeightsRe)
          : fullEv.evaluateCoherent(latestWeightsRe, latestWeightsIm, dt);
        agcFull.normalize(fieldFull, normFull, signed, dt);
        webglView.render(normFull, {
          scheme: colour,
          signed,
          tiltDeg: tiltState.tiltDeg,
          azimuthDeg: tiltState.azimuthDeg,
        });

        if (thumbnailView) {
          if (signed) {
            downsampleBox(fieldFull, FULL_WIDTH, FULL_HEIGHT, rawThumb, THUMB_WIDTH, THUMB_HEIGHT);
          } else {
            downsamplePowerToRms(
              fullEv.power,
              FULL_WIDTH,
              FULL_HEIGHT,
              rawThumb,
              THUMB_WIDTH,
              THUMB_HEIGHT,
            );
          }
          agcThumb.normalize(rawThumb, normThumb, signed, dt);
          thumbnailView.render(normThumb, colour, signed);
        }
      } else if (thumbnailView) {
        const midEv = getEvMid();
        if (signed) {
          const fieldMid = midEv.evaluateSnapshot(latestWeightsRe);
          downsampleBox(fieldMid, MID_WIDTH, MID_HEIGHT, rawThumb, THUMB_WIDTH, THUMB_HEIGHT);
        } else {
          midEv.evaluateCoherent(latestWeightsRe, latestWeightsIm, dt);
          downsamplePowerToRms(
            midEv.power,
            MID_WIDTH,
            MID_HEIGHT,
            rawThumb,
            THUMB_WIDTH,
            THUMB_HEIGHT,
          );
        }
        agcThumb.normalize(rawThumb, normThumb, signed, dt);
        thumbnailView.render(normThumb, colour, signed);
      }

      recycleLatestBuffers();
      weightsDirty = false;
      viewOnlyDirty = false;
      framesDrawn++;
    } else if (viewOnlyDirty) {
      if (webglView) {
        // Re-render existing GPU R32F texture (or initial zero field) at zero matrix cost
        webglView.render(null, {
          scheme: colour,
          signed,
          tiltDeg: tiltState.tiltDeg,
          azimuthDeg: tiltState.azimuthDeg,
        });
      }
      if (thumbnailView) {
        thumbnailView.render(normThumb, colour, signed);
      }
      viewOnlyDirty = false;
    }

    if (!isIdle && (weightsDirty || viewOnlyDirty)) {
      scheduleRender();
    }
  }

  function scheduleRender() {
    if (disposed || rafId !== 0) return;
    if (!webglView && !thumbnailView) return;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(renderFrame);
    } else {
      // Headless / Node synchronous fallback
      renderFrame(typeof performance !== 'undefined' ? performance.now() : Date.now());
    }
  }

  /**
   * Handle a message from either engine (AudioWorklet port or phone-path Worker).
   *
   * @param {any} data
   */
  function handleEngineMessage(data) {
    if (disposed) return;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'frame') {
      // If an unrendered frame was still waiting, recycle it first so pool never leaks
      recycleLatestBuffers();

      ensureEvaluatorDimensions(data.maxM, data.maxN);
      modeCount = data.modeCount;
      isIdle = Boolean(data.isIdle);
      latestWeightsRe = data.weightsRe;
      latestWeightsIm = data.weightsIm;

      if (!webglView && !thumbnailView) {
        recycleLatestBuffers();
        return;
      }
      weightsDirty = true;
      scheduleRender();
      return;
    }

    if (data.type === 'idle') {
      recycleLatestBuffers();
      weightsDirty = false;
      viewOnlyDirty = false;
      if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      modeCount = data.modeCount ?? modeCount;
      isIdle = true;
      evFull?.reset();
      evMid?.reset();
      agcFull.reset();
      agcThumb.reset();
      normFull.fill(0);
      normThumb.fill(0);
      if (webglView) {
        const ts = tiltController.getState();
        webglView.render(normFull, {
          scheme: colour,
          signed: display === 'snapshot',
          tiltDeg: ts.tiltDeg,
          azimuthDeg: ts.azimuthDeg,
        });
      }
      if (thumbnailView) {
        thumbnailView.render(normThumb, colour, display === 'snapshot');
      }
      return;
    }

    if (data.type === 'configured') {
      ensureEvaluatorDimensions(data.maxM, data.maxN);
      modeCount = data.modeCount;
    }
  }

  /**
   * Run the physics in an AudioWorklet (secure pages: https or localhost).
   *
   * @returns {Promise<void>}
   */
  function startWorkletEngine() {
    return ensureWorkletLoaded(audioContext).then(() => {
      if (disposed) return;
      const WorkletCtor = globalThis.AudioWorkletNode;
      if (typeof WorkletCtor !== 'function') {
        throw new Error('AudioWorkletNode is not available in this environment');
      }

      const node = new WorkletCtor(audioContext, 'membrane-modes-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: {
          fundamentalHz: params.fundamentalHz,
          maxHz: params.maxHz,
          ringSeconds: params.ringSeconds,
          damping: params.damping,
          actuator: params.actuator,
          display,
          detail: params.detail,
          targetFps: params.targetFps,
        },
      });

      node.port.onmessage = (ev) => {
        handleEngineMessage(ev.data);
      };

      // Tap source in parallel; connect silent zero output to destination so graph pulls process()
      sourceNode.connect(node);
      node.connect(audioContext.destination);

      engine = {
        kind: 'worklet',
        post(message, transfer) {
          if (transfer && transfer.length > 0) {
            node.port.postMessage(message, transfer);
          } else {
            node.port.postMessage(message);
          }
        },
        teardown() {
          try {
            // CRITICAL: disconnect ONLY the worklet node so sourceNode -> destination stays intact!
            sourceNode.disconnect(node);
          } catch {
            // Ignore if already disconnected
          }
          try {
            node.disconnect();
          } catch {
            // Ignore
          }
          node.port.onmessage = null;
          try {
            node.port.close();
          } catch {
            // Ignore
          }
        },
      };
      engineKind = 'worklet';
      ready = true;
    });
  }

  /**
   * Phone path: when the page is not secure (a phone opening the Mac's LAN
   * address over http), browsers withhold AudioWorklet. A ScriptProcessorNode
   * copies raw samples to a module Worker that runs the same physics core, so
   * the main thread only copies 512 samples about 94 times a second.
   *
   * @returns {boolean} whether the Worker engine started
   */
  function startWorkerEngine() {
    if (disposed) return false;
    const WorkerCtor = globalThis.Worker;
    const ctx = /** @type {AudioContext} */ (audioContext);
    if (typeof WorkerCtor !== 'function' || typeof ctx.createScriptProcessor !== 'function') {
      return false;
    }

    /** @type {Worker} */
    let worker;
    /** @type {ScriptProcessorNode} */
    let tap;
    try {
      worker = new WorkerCtor(new URL('./membrane-worker.js', import.meta.url), { type: 'module' });
      tap = ctx.createScriptProcessor(512, 1, 1);
    } catch {
      return false;
    }

    worker.onmessage = (ev) => {
      handleEngineMessage(ev.data);
    };
    worker.postMessage({
      type: 'init',
      options: {
        sampleRate: ctx.sampleRate,
        fundamentalHz: params.fundamentalHz,
        maxHz: params.maxHz,
        ringSeconds: params.ringSeconds,
        damping: params.damping,
        actuator: params.actuator,
        display,
        detail: params.detail,
        targetFps: params.targetFps,
      },
    });

    tap.onaudioprocess = (ev) => {
      ev.outputBuffer.getChannelData(0).fill(0);
      const samples = new Float32Array(ev.inputBuffer.getChannelData(0));
      worker.postMessage({ type: 'audio', samples }, [samples.buffer]);
    };

    // Tap source in parallel; the tap outputs silence but must reach destination to be pulled
    sourceNode.connect(tap);
    tap.connect(ctx.destination);

    engine = {
      kind: 'worker',
      post(message, transfer) {
        worker.postMessage(message, transfer ?? []);
      },
      teardown() {
        tap.onaudioprocess = null;
        try {
          // CRITICAL: disconnect ONLY the tap so sourceNode -> destination stays intact!
          sourceNode.disconnect(tap);
        } catch {
          // Ignore if already disconnected
        }
        try {
          tap.disconnect();
        } catch {
          // Ignore
        }
        worker.onmessage = null;
        worker.terminate();
      },
    };
    engineKind = 'worker';
    ready = true;
    return true;
  }

  /**
   * @returns {boolean}
   */
  function hasAudioWorklet() {
    try {
      return Boolean(
        /** @type {any} */ (audioContext).audioWorklet &&
          typeof (/** @type {any} */ (audioContext).audioWorklet.addModule) === 'function',
      );
    } catch {
      return false;
    }
  }

  // Start the physics engine without mutating narration output: AudioWorklet where the
  // page is secure, the phone-path Worker where it is not (or when forced for comparison).
  if (enginePreference !== 'worker' && hasAudioWorklet()) {
    startWorkletEngine().catch(() => {
      if (disposed) return;
      if (enginePreference === 'auto' && startWorkerEngine()) return;
      engineKind = 'none';
    });
  } else if (enginePreference !== 'worklet' && startWorkerEngine()) {
    // Worker engine running
  } else {
    engineKind = 'none';
  }

  /**
   * @param {HTMLCanvasElement | null} canvas
   */
  function attachFull(canvas) {
    if (disposed || canvas === currentFullCanvas) return;
    currentFullCanvas = canvas;
    if (webglView) {
      webglView.dispose();
      webglView = null;
    }
    tiltController.attach(canvas);
    if (canvas) {
      // Full view evaluates 220x176 and 4x4 downsamples thumbnail -> release 110x88 evMid to stay < 1 MB
      evMid = null;
      webglView = createWebglView(canvas);
      // Upload current normFull once so immediate camera drags show current field
      const ts = tiltController.getState();
      webglView.render(normFull, {
        scheme: colour,
        signed: display === 'snapshot',
        tiltDeg: ts.tiltDeg,
        azimuthDeg: ts.azimuthDeg,
      });
    } else {
      // Detaching full view releases 220x176 evFull so thumbnail-only runs in ~595 KB without ghost EMA
      evFull = null;
    }
  }

  /**
   * @param {HTMLCanvasElement | null} canvas
   */
  function attachThumbnail(canvas) {
    if (disposed || canvas === currentThumbCanvas) return;
    currentThumbCanvas = canvas;
    if (thumbnailView) {
      thumbnailView.dispose();
      thumbnailView = null;
    }
    if (canvas) {
      thumbnailView = createThumbnailView(canvas);
      thumbnailView.render(normThumb, colour, display === 'snapshot');
    } else {
      evMid = null;
    }
  }

  /**
   * @param {MembraneSettingsPatch} patch
   */
  function set(patch) {
    if (disposed || !patch || typeof patch !== 'object') return;

    let workletPatchNeeded = false;
    const modalKeysTouched =
      patch.fundamentalHz !== undefined ||
      patch.maxHz !== undefined ||
      patch.ringSeconds !== undefined ||
      patch.damping !== undefined ||
      patch.actuator !== undefined ||
      patch.detail !== undefined ||
      patch.targetFps !== undefined;

    if (modalKeysTouched) {
      const nextParams = sanitizeModalParams(patch, params);
      if (
        nextParams.fundamentalHz !== params.fundamentalHz ||
        nextParams.maxHz !== params.maxHz ||
        nextParams.ringSeconds !== params.ringSeconds ||
        nextParams.damping !== params.damping ||
        nextParams.actuator.x !== params.actuator.x ||
        nextParams.actuator.y !== params.actuator.y ||
        nextParams.detail !== params.detail ||
        nextParams.targetFps !== params.targetFps
      ) {
        params = nextParams;
        workletPatchNeeded = true;
      }
    }

    if (
      patch.display === 'strength' ||
      patch.display === 'energy' ||
      patch.display === 'snapshot'
    ) {
      if (patch.display !== display) {
        display = patch.display;
        const agcMode = display === 'energy' ? 'velocity' : 'displacement';
        evFull?.reset();
        evMid?.reset();
        agcFull.setMode(agcMode);
        agcThumb.setMode(agcMode);
        agcFull.reset();
        agcThumb.reset();
        workletPatchNeeded = true;
        viewOnlyDirty = true;
      }
    }
    if ((patch.brightness === 'loudness' || patch.brightness === 'frame') && patch.brightness !== brightness) {
      brightness = patch.brightness;
      agcFull.setBrightness(brightness);
      agcThumb.setBrightness(brightness);
      viewOnlyDirty = true;
    }
    if (patch.colour === 'spectral' || patch.colour === 'amber' || patch.colour === 'wireframe') {
      if (patch.colour !== colour) {
        colour = patch.colour;
        viewOnlyDirty = true;
      }
    }
    if (patch.tilt && typeof patch.tilt === 'object') {
      tiltController.set(patch.tilt);
      viewOnlyDirty = true;
    }

    if (workletPatchNeeded) {
      const cat = buildModeCatalog({
        fundamentalHz: params.fundamentalHz,
        maxHz: params.maxHz,
        detail: params.detail,
      });
      modeCount = cat.count;
      if (engine) {
        engine.post({
          type: 'configure',
          patch: {
            fundamentalHz: params.fundamentalHz,
            maxHz: params.maxHz,
            ringSeconds: params.ringSeconds,
            damping: params.damping,
            actuator: params.actuator,
            display,
            detail: params.detail,
            targetFps: params.targetFps,
          },
        });
      }
    }

    if (viewOnlyDirty) {
      scheduleRender();
    }
  }

  /**
   * @returns {MembraneStateSnapshot}
   */
  function getState() {
    const ts = tiltController.getState();
    return {
      fundamentalHz: params.fundamentalHz,
      maxHz: params.maxHz,
      ringSeconds: params.ringSeconds,
      damping: params.damping,
      actuator: { x: params.actuator.x, y: params.actuator.y },
      display,
      colour,
      detail: params.detail,
      tiltDeg: ts.tiltDeg,
      azimuthDeg: ts.azimuthDeg,
      modeCount,
      isIdle,
      ready,
      engine: engineKind,
      brightness,
      framesDrawn,
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (mediaElement && typeof mediaElement.removeEventListener === 'function') {
      mediaElement.removeEventListener('play', onMediaPlay);
    }

    tiltController.dispose();
    if (webglView) {
      webglView.dispose();
      webglView = null;
    }
    if (thumbnailView) {
      thumbnailView.dispose();
      thumbnailView = null;
    }

    currentFullCanvas = null;
    currentThumbCanvas = null;
    evFull = null;
    evMid = null;
    latestWeightsRe = null;
    latestWeightsIm = null;

    if (engine) {
      engine.teardown();
      engine = null;
    }
    ready = false;
  }

  return {
    attachFull,
    attachThumbnail,
    set,
    getState,
    dispose,
  };
}
