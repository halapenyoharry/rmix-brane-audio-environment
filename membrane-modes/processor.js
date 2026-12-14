/**
 * AudioWorklet Processor & Testable Core for membrane-modes.
 *
 * Composes Layer 1 (input-filter.js) and Layer 2 (modal-physics.js), latches
 * modal weights at ~60 Hz with Golden-ratio sub-block phase jitter so voice
 * harmonics never beat-lock to display refresh, and recycles 2 transferable
 * Float32Array pairs for zero audio-thread GC and automatic background-tab
 * backpressure.
 */

import { createInputFilter } from './input-filter.js';
import { createModalBank, sanitizeModalParams } from './modal-physics.js';

const GOLDEN_STEP = 83; // coprime with typical frame intervals (~133, ~178)

/**
 * @typedef {object} ProcessorCoreOptions
 * @property {number} sampleRate
 * @property {(message: any, transfer?: Transferable[]) => void} postMessage
 * @property {number} [fundamentalHz]
 * @property {number} [maxHz]
 * @property {number} [ringSeconds]
 * @property {number} [damping]
 * @property {{ x: number, y: number }} [actuator]
 * @property {'strength' | 'energy' | 'snapshot'} [display]
 * @property {'high' | 'low'} [detail]
 * @property {number} [targetFps]
 */

export class MembraneModesProcessorCore {
  /**
   * @param {ProcessorCoreOptions} options
   */
  constructor(options) {
    this.sampleRate = options.sampleRate || 48000;
    this.postMessage = options.postMessage;
    /** @type {'strength' | 'energy' | 'snapshot'} */
    this.display = options.display ?? 'strength';

    this.params = sanitizeModalParams(options);
    this.targetFps = this.params.targetFps;

    this.inputFilter = createInputFilter({
      sampleRate: this.sampleRate,
      maxHz: this.params.maxHz,
    });

    this.modalBank = createModalBank({
      modeRate: this.inputFilter.modeRate,
      fundamentalHz: this.params.fundamentalHz,
      maxHz: this.params.maxHz,
      ringSeconds: this.params.ringSeconds,
      damping: this.params.damping,
      actuator: this.params.actuator,
      detail: this.params.detail,
    });

    this.decReal = new Float64Array(256);
    this.decImag = new Float64Array(256);

    /** @type {{ re: Float32Array, im: Float32Array }[]} */
    this.pool = [];
    this._rebuildPool();

    this.frameInterval = Math.max(1, Math.round(this.inputFilter.modeRate / this.targetFps));
    this.decCursor = 0;
    this.frameIndex = 0;
    this.nextLatch = this._latchSampleForFrame(0);
    this.idleNotified = true;
  }

  /**
   * @param {number} frameIdx
   * @returns {number}
   */
  _latchSampleForFrame(frameIdx) {
    const jitter = (frameIdx * GOLDEN_STEP) % this.frameInterval;
    return frameIdx * this.frameInterval + jitter;
  }

  _rebuildPool() {
    const len = this.modalBank.maxM * this.modalBank.maxN;
    this.pool = [
      { re: new Float32Array(len), im: new Float32Array(len) },
      { re: new Float32Array(len), im: new Float32Array(len) },
    ];
  }

  /**
   * @param {any} msg
   */
  handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'recycle') {
      const expectedLen = this.modalBank.maxM * this.modalBank.maxN;
      if (
        msg.reBuffer instanceof ArrayBuffer &&
        msg.imBuffer instanceof ArrayBuffer &&
        msg.reBuffer.byteLength === expectedLen * 4 &&
        msg.imBuffer.byteLength === expectedLen * 4
      ) {
        if (this.pool.length < 2) {
          this.pool.push({
            re: new Float32Array(msg.reBuffer),
            im: new Float32Array(msg.imBuffer),
          });
        }
      } else if (this.pool.length < 2) {
        this.pool.push({
          re: new Float32Array(expectedLen),
          im: new Float32Array(expectedLen),
        });
      }
      return;
    }

    if (msg.type === 'configure') {
      const patch = msg.patch || {};
      if (patch.display === 'strength' || patch.display === 'energy' || patch.display === 'snapshot') {
        this.display = patch.display;
      }

      const prevGridLen = this.modalBank.maxM * this.modalBank.maxN;
      const prevMaxHz = this.params.maxHz;
      const prevInterval = this.frameInterval;

      this.params = sanitizeModalParams(patch, this.params);
      this.targetFps = this.params.targetFps;

      if (this.params.maxHz !== prevMaxHz) {
        this.inputFilter.reconfigure({ maxHz: this.params.maxHz });
      }
      this.modalBank.configure({
        modeRate: this.inputFilter.modeRate,
        fundamentalHz: this.params.fundamentalHz,
        maxHz: this.params.maxHz,
        ringSeconds: this.params.ringSeconds,
        damping: this.params.damping,
        actuator: this.params.actuator,
        detail: this.params.detail,
      });

      this.frameInterval = Math.max(1, Math.round(this.inputFilter.modeRate / this.targetFps));
      if (this.frameInterval !== prevInterval) {
        this.decCursor = 0;
        this.frameIndex = 0;
        this.nextLatch = this._latchSampleForFrame(0);
      }
      const newGridLen = this.modalBank.maxM * this.modalBank.maxN;
      if (newGridLen !== prevGridLen) {
        this._rebuildPool();
      }
      this.postMessage({
        type: 'configured',
        modeCount: this.modalBank.count,
        maxM: this.modalBank.maxM,
        maxN: this.modalBank.maxN,
        gamma: this.modalBank.gamma,
      });
      return;
    }

    if (msg.type === 'reset') {
      this.inputFilter.reset();
      this.modalBank.reset();
      this.decCursor = 0;
      this.frameIndex = 0;
      this.nextLatch = this._latchSampleForFrame(0);
      this.idleNotified = false;
    }
  }

  /**
   * @param {Float32Array[][]} inputs
   * @returns {boolean}
   */
  process(inputs) {
    const channels = inputs.length > 0 && inputs[0] ? inputs[0] : [];
    const blockLength = channels.length > 0 && channels[0] ? channels[0].length : 128;

    if (this.decReal.length < blockLength) {
      this.decReal = new Float64Array(blockLength);
      this.decImag = new Float64Array(blockLength);
    }

    const nDec = this.inputFilter.processBlock(channels, blockLength, this.decReal, this.decImag);
    if (nDec === 0) {
      return true;
    }

    const blockEnd = this.decCursor + nDec;

    // Fast idle bypass when bank is already asleep and decimated input is silent
    if (this.modalBank.isIdle) {
      let silent = true;
      for (let i = 0; i < nDec; i++) {
        if (Math.abs(this.decReal[i]) > 1e-11 || Math.abs(this.decImag[i]) > 1e-11) {
          silent = false;
          break;
        }
      }
      if (silent) {
        this.decCursor = blockEnd;
        while (this.nextLatch < blockEnd) {
          this.frameIndex++;
          this.nextLatch = this._latchSampleForFrame(this.frameIndex);
        }
        if (!this.idleNotified) {
          this.idleNotified = true;
          this.postMessage({
            type: 'idle',
            modeCount: this.modalBank.count,
          });
        }
        return true;
      }
    }

    this.idleNotified = false;

    // Check whether a latch instant falls within this decimated sub-block
    if (this.nextLatch >= this.decCursor && this.nextLatch < blockEnd && this.pool.length > 0) {
      const latchIndex = this.nextLatch - this.decCursor;
      for (let k = 0; k <= latchIndex; k++) {
        this.modalBank.step(this.decReal[k], this.decImag[k]);
      }

      const slot = this.pool.pop();
      if (slot) {
        const weightKind = this.display === 'energy' ? 'velocity' : 'displacement';
        this.modalBank.writeWeights(weightKind, slot.re, slot.im);
        this.postMessage(
          {
            type: 'frame',
            weightsRe: slot.re,
            weightsIm: slot.im,
            maxM: this.modalBank.maxM,
            maxN: this.modalBank.maxN,
            modeCount: this.modalBank.count,
            isIdle: this.modalBank.isIdle,
          },
          [slot.re.buffer, slot.im.buffer],
        );
      }

      for (let k = latchIndex + 1; k < nDec; k++) {
        this.modalBank.step(this.decReal[k], this.decImag[k]);
      }
    } else {
      this.modalBank.stepBlock(this.decReal, this.decImag, nDec);
    }

    this.decCursor = blockEnd;
    while (this.nextLatch < blockEnd) {
      this.frameIndex++;
      this.nextLatch = this._latchSampleForFrame(this.frameIndex);
    }

    if (this.modalBank.isIdle && !this.idleNotified) {
      this.idleNotified = true;
      this.postMessage({
        type: 'idle',
        modeCount: this.modalBank.count,
      });
    }

    return true;
  }
}

if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
  class MembraneModesWorkletProcessor extends AudioWorkletProcessor {
    /**
     * @param {AudioWorkletNodeOptions} [options]
     */
    constructor(options) {
      super(options);
      const procOpts = (options && options.processorOptions) || {};
      this.core = new MembraneModesProcessorCore({
        sampleRate: typeof sampleRate === 'number' ? sampleRate : 48000,
        fundamentalHz: procOpts.fundamentalHz,
        maxHz: procOpts.maxHz,
        ringSeconds: procOpts.ringSeconds,
        damping: procOpts.damping,
        actuator: procOpts.actuator,
        display: procOpts.display,
        detail: procOpts.detail,
        targetFps: procOpts.targetFps,
        postMessage: (msg, transfer) => {
          if (transfer && transfer.length > 0) {
            this.port.postMessage(msg, transfer);
          } else {
            this.port.postMessage(msg);
          }
        },
      });
      this.port.onmessage = (ev) => {
        this.core.handleMessage(ev.data);
      };
    }

    /**
     * @param {Float32Array[][]} inputs
     * @param {Float32Array[][]} _outputs
     * @returns {boolean}
     */
    process(inputs, _outputs) {
      return this.core.process(inputs);
    }
  }

  registerProcessor('membrane-modes-processor', MembraneModesWorkletProcessor);
}
