/**
 * Worker host for membrane-modes: runs MembraneModesProcessorCore off the main
 * thread when the page cannot use an AudioWorklet.
 *
 * Browsers only offer AudioWorklet to secure pages (https or localhost). A phone
 * opening the demo by the Mac's LAN address (http://192.168.x.x) is not secure,
 * so the page captures raw samples with a ScriptProcessorNode instead and hands
 * them here. This host speaks the same message protocol as the worklet
 * ('frame', 'idle', 'configured' out; 'recycle', 'configure', 'reset' in), so
 * index.js treats both engines alike.
 *
 * Incoming sample buffers are cut into 128-sample sub-blocks, the AudioWorklet
 * render quantum, because the core latches at most one frame per process()
 * call: feeding a 512- or 1024-sample buffer whole would silently drop frames.
 */

import { MembraneModesProcessorCore } from './processor.js';

export const WORKER_SUB_BLOCK = 128;

/**
 * @typedef {object} WorkerHost
 * @property {(msg: any) => void} handleMessage
 * @property {() => boolean} isRunning
 */

/**
 * @param {(message: any, transfer?: Transferable[]) => void} postMessage
 * @param {() => void} [onDispose]
 * @returns {WorkerHost}
 */
export function createWorkerHost(postMessage, onDispose) {
  /** @type {MembraneModesProcessorCore | null} */
  let core = null;
  /** @type {Float32Array[][]} */
  const inputs = [[new Float32Array(WORKER_SUB_BLOCK)]];

  /**
   * @param {Float32Array} samples
   */
  function feed(samples) {
    if (!core) return;
    const total = samples.length;
    for (let start = 0; start < total; start += WORKER_SUB_BLOCK) {
      const end = Math.min(total, start + WORKER_SUB_BLOCK);
      inputs[0][0] = samples.subarray(start, end);
      core.process(inputs);
    }
  }

  return {
    handleMessage(msg) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'init') {
        const opts = msg.options && typeof msg.options === 'object' ? msg.options : {};
        core = new MembraneModesProcessorCore({
          ...opts,
          sampleRate: typeof opts.sampleRate === 'number' ? opts.sampleRate : 48000,
          postMessage,
        });
        return;
      }

      if (msg.type === 'audio') {
        if (msg.samples instanceof Float32Array) {
          feed(msg.samples);
        }
        return;
      }

      if (msg.type === 'dispose') {
        core = null;
        if (onDispose) onDispose();
        return;
      }

      if (core) {
        core.handleMessage(msg);
      }
    },

    isRunning() {
      return core !== null;
    },
  };
}
