/**
 * Membrane AudioWorklet Processor
 *
 * Runs the membrane at the audio sample rate. All physics lives in
 * src/physics/membrane.js; this file only connects it to audio and messages.
 *
 * Audio I/O:
 *   inputs[0]  — actuator signal (one channel per actuator, or mono)
 *   outputs[0] — collector pickup (one channel per collector)
 *
 * MessagePort commands (main → worklet):
 *   { type: 'configure', gridSize, waveSpeed, damping, boundaryType, shape }
 *   { type: 'setActuators',  actuators: [{ gridX, gridY, radius, channel }] }
 *   { type: 'setCollectors', collectors: [{ gridX, gridY, mode }] }
 *   { type: 'setParam', key: 'waveSpeed'|'damping'|'actuatorGain'|'display', value }
 *   { type: 'setSnapshotRate', rate: Number }
 *   { type: 'reset' }
 *   { type: 'strike', gridX, gridY, force, radius }
 *
 * MessagePort events (worklet → main):
 *   { type: 'snapshot', heights: ArrayBuffer of Float32 }
 *     display 'amplitude' (default): RMS displacement per point over the frame,
 *     how far each point moved; display 'instant': displacement right now.
 *   { type: 'ready' }
 */

import { Membrane } from '../physics/membrane.js';

const POINT = { di: new Int32Array([0]), dj: new Int32Array([0]), w: new Float64Array([1]), count: 1 };

const BOUNDARY = { fixed: 'fixed', infinite: 'absorbing', absorbing: 'absorbing', free: 'fixed' };

class MembraneWorkletProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const p = options.processorOptions || {};
        this.membrane = new Membrane({
            size: p.gridSize || 64,
            waveSpeed: p.waveSpeed || 0.3,
            damping: p.damping || 0.00265,
            shape: p.shape || 'square', // the whole sheet; waves reach the corners
            boundary: BOUNDARY[p.boundaryType] || 'fixed',
        });
        this.actuatorGain = p.actuatorGain || 3.0;
        this.coupling = p.coupling || 1.0; // actuator spring stiffness per step
        this.display = 'amplitude';
        this.actuators = [];
        this.collectors = [];

        this.blockRate = sampleRate / 128;
        this.snapshotInterval = Math.max(1, Math.round(this.blockRate / 60));
        this.blockCount = 0;

        this.port.onmessage = (e) => this._handleMessage(e.data);
        this.port.postMessage({ type: 'ready' });
    }

    _handleMessage(msg) {
        const m = this.membrane;
        switch (msg.type) {
            case 'configure': {
                if (msg.waveSpeed != null) m.waveSpeed = msg.waveSpeed;
                if (msg.damping != null) m.damping = msg.damping;
                const size = msg.gridSize != null ? msg.gridSize : m.size;
                const shape = msg.shape || m.shape;
                const boundary = msg.boundaryType ? (BOUNDARY[msg.boundaryType] || 'fixed') : m.boundary;
                if (size !== m.size || shape !== m.shape || boundary !== m.boundary) {
                    m.resize(size, shape, boundary);
                }
                break;
            }
            case 'setActuators': {
                this.actuators = (msg.actuators || []).map(a => {
                    let ch = -1;
                    if (a.channel === 'left' || a.channel === 0) ch = 0;
                    else if (a.channel === 'right' || a.channel === 1) ch = 1;
                    // The actuator is a point: it moves the one membrane point it touches.
                    return { gridX: Math.round(a.gridX), gridY: Math.round(a.gridY), channel: ch, fp: POINT };
                });
                break;
            }
            case 'setCollectors': {
                this.collectors = (msg.collectors || []).map(c => ({
                    gridX: c.gridX, gridY: c.gridY, mode: c.mode || 'velocity'
                }));
                break;
            }
            case 'setParam': {
                if (msg.key === 'waveSpeed') m.waveSpeed = msg.value;
                else if (msg.key === 'damping') m.damping = msg.value;
                else if (msg.key === 'actuatorGain') this.actuatorGain = msg.value;
                else if (msg.key === 'display') this.display = msg.value === 'instant' ? 'instant' : 'amplitude';
                // 'smoothFactor' is no longer used: the display shows amplitude instead.
                break;
            }
            case 'setSnapshotRate': {
                const hz = Math.max(1, Math.min(375, msg.rate));
                this.snapshotInterval = Math.max(1, Math.round(this.blockRate / hz));
                break;
            }
            case 'reset': m.reset(); break;
            case 'strike': {
                m.addForce(msg.gridX, msg.gridY, Membrane.footprint((msg.radius || 6) / 2),
                           (msg.force || 2.0) * 0.1);
                break;
            }
        }
    }

    process(inputs, outputs) {
        const m = this.membrane;
        const input = inputs[0];
        const output = outputs[0];
        const hasInput = input && input.length > 0;
        const gain = this.actuatorGain;
        const k = this.coupling;

        for (let s = 0; s < 128; s++) {
            // 1. Actuators move to the audio sample's position and pull the membrane
            //    toward it through a Gaussian-spread spring.
            if (hasInput) {
                for (let a = 0; a < this.actuators.length; a++) {
                    const act = this.actuators[a];
                    let x;
                    if (act.channel === -1) {
                        x = 0;
                        for (let c = 0; c < input.length; c++) x += input[c][s];
                        x /= input.length;
                    } else {
                        x = input[Math.min(act.channel, input.length - 1)][s];
                    }
                    m.drive(act.gridX, act.gridY, act.fp, x * gain, k);
                }
            }

            // 2. One step of the wave equation.
            m.step();

            // 3. Collectors pick up the membrane.
            if (output) {
                for (let c = 0; c < this.collectors.length; c++) {
                    const ch = output[Math.min(c, output.length - 1)];
                    if (!ch) continue;
                    const col = this.collectors[c];
                    const inGrid = col.gridX >= 0 && col.gridY >= 0 &&
                                   col.gridX <= m.size && col.gridY <= m.size;
                    ch[s] = !inGrid ? 0 : col.mode === 'displacement'
                        ? m.displacementAt(col.gridX, col.gridY)
                        : m.velocityAt(col.gridX, col.gridY);
                }
            }
        }

        // 4. Send the display at the screen's rate.
        if (++this.blockCount >= this.snapshotInterval) {
            this.blockCount = 0;
            const frame = this.display === 'instant' ? m.instant() : m.amplitude();
            this.port.postMessage({ type: 'snapshot', heights: frame.buffer.slice(0) });
        }
        return true;
    }
}

registerProcessor('membrane-worklet-processor', MembraneWorkletProcessor);
