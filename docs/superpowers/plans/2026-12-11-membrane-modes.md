# membrane-modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-contained, zero-dependency `220 × 176` modal 2D wave-equation membrane component (`membrane-modes/`) with flat-to-3D two-finger tilt, synced `55 × 44` anti-aliased thumbnail, non-intrusive Web Audio tap, strict JSDoc TypeScript checking, and headless Chrome verification under 1 MB memory and 5% CPU.

**Architecture:** Audio tapped in parallel from an `AudioNode` or `HTMLMediaElement` passes through a Layer-1 input filter (mono downmix, 8 Hz DC blocker, 6th-order Butterworth anti-alias LPF, integer decimator to ~8 kHz, and 63-tap odd Hilbert FIR) into Layer-2 `Float64Array` modal wave-equation resonators (`1,602` modes on a `5 : 4` fixed-edge rectangle, zero `−ku` term) inside an `AudioWorkletProcessor` using 2-buffer transferable `ArrayBuffer` ping-pong. On the main thread, Layer-3 evaluates coherent analytic modal fields via an exact Even/Odd parity butterfly onto a `220 × 176` endpoint grid for a bufferless WebGL2 `R32F`/`texelFetch` 3D surface (flat at `0°` tilt, tilting to `75°`) and box-averages onto a `55 × 44` 2D thumbnail canvas.

**Tech Stack:** Plain ES2023 JavaScript modules with strict JSDoc types (`tsc --checkJs --strict --noEmit`), Web Audio API (`AudioWorkletNode`, `MediaElementAudioSourceNode`), WebGL2 (`R32F` + `texelFetch` + `drawArraysInstanced`), 2D Canvas, Node built-in test runner (`node --test`), Headless Chrome CDP smoke & performance harness.

**Spec:** `docs/superpowers/specs/2026-12-11-membrane-modes-design.md`

## Global Constraints

- Pure 2D damped wave equation `∂²u/∂t² = c²∇²u − γ ∂u/∂t + f(x, y, t)` on rectangle `a × b = 1.0 × 0.8` (`220 : 176 = 5 : 4`) with fixed Dirichlet edges; never add a `−ku` stiffness term.
- Zero runtime dependencies; self-contained inside `membrane-modes/` so existing repository files (`package.json`, `brane.html`, `src/`, `test/`) stay untouched.
- Narration audio must pass to `audioContext.destination` untouched; `membrane.dispose()` must call targeted `sourceNode.disconnect(workletNode)` and never sever `sourceNode → destination`.
- Memory owned by the component must stay `< 1 MB`; steady-state CPU target `< 5%` of one core per thread on `lothal`; worklet and `requestAnimationFrame` must idle after ring-out when silent or paused.
- Strict JSDoc type check via `/Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json` (`--checkJs --strict --noEmit`) with zero errors.
- All git commits authored as `halapenyoharry` alone, lower-case, first person, plain, with zero AI attribution lines.

## Review Focus

1. Non-48 kHz `AudioContext` sample rates (`44,100 Hz`, `96,000 Hz`) where `128` samples is not divisible by decimation factor `D`: decimator phase and filter states must persist seamlessly across 128-sample blocks without discontinuities (tested in Task 1).
2. Out-of-range or extreme `membrane.set(...)` inputs (`damping >= 2 ω₁₁`, `ringSeconds <= 0`, `actuator` outside `(0, 1)`, `maxHz < fundamentalHz`): parameters must clamp safely without producing `NaN`, `Infinity`, or an empty mode bank (tested in Task 2).
3. Sentence pauses and quiet ring-out (`AGC` silence inflation): automatic display gain must freeze/floor below quiet noise so pauses decay cleanly to dark rest `< 0.02` rather than amplifying residual `-80 dB` hiss to full brightness (tested in Task 3).
4. Interrupted multi-touch gestures (`pointercancel` / `lostpointercapture`) and `spoken-ipod` keyboard shortcut collisions (`ArrowLeft` triggers `MENU` in `spoken-ipod`): cancelled pointers must clear cleanly and `Arrow*` must `stopPropagation()` while leaving `Escape`/`Backspace` unstopped (tested in Task 4).
5. React StrictMode double-mount and early `dispose()` before `audioWorklet.addModule()` resolves on a shared `<audio>` element: must reuse one `MediaElementAudioSourceNode` via `WeakMap`, abort pending attach cleanly without unhandled rejections, and keep `source → destination` connected (tested in Task 5).

---

### Task 1: Module Scaffold, Strict TypeScript Config, and Layer 1 Input Filter (`input-filter.js`)

**Files:**
- Create: `membrane-modes/package.json`
- Create: `membrane-modes/tsconfig.json`
- Create: `membrane-modes/worklet-env.d.ts`
- Create: `membrane-modes/input-filter.js`
- Test: `membrane-modes/tests/input-filter.test.js`

**Interfaces:**
- Consumes: none
- Produces:
  - `computeDecimation(sampleRate: number, maxHz: number): { factor: number, modeRate: number, dt: number, cutoffHz: number }`
  - `createInputFilter(options: { sampleRate: number, maxHz?: number, dcCutoffHz?: number }): InputFilter`
  - `InputFilter`: `{ readonly factor: number, readonly modeRate: number, readonly dt: number, reconfigure(opts: { sampleRate?: number, maxHz?: number }): void, reset(): void, processBlock(channels: readonly Float32Array[], blockLength: number, outReal: Float64Array, outImag: Float64Array): number }` (returns number of decimated analytic pairs written into `outReal[0..count-1]` and `outImag[0..count-1]`)

- [ ] **Step 1: Create `membrane-modes/package.json`, `membrane-modes/tsconfig.json`, and `membrane-modes/worklet-env.d.ts`, then write the failing tests in `membrane-modes/tests/input-filter.test.js`**

`membrane-modes/package.json` sets `{ "name": "membrane-modes", "private": true, "type": "module" }`.
`membrane-modes/tsconfig.json` enables `"target": "ES2023"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"lib": ["ES2023", "DOM"]`, `"allowJs": true`, `"checkJs": true`, `"strict": true`, `"noEmit": true`, including `["./*.js", "./*.d.ts", "./tests/*.js", "./tools/*.mjs"]`.
`membrane-modes/worklet-env.d.ts` declares ambient Web Audio worklet globals (`AudioWorkletProcessor`, `registerProcessor`, `sampleRate`, `currentTime`, `currentFrame`).

In `membrane-modes/tests/input-filter.test.js`, test:
1. `computeDecimation(48000, 2560)` returns `{ factor: 6, modeRate: 8000, dt: 1/8000 }` and `computeDecimation(44100, 2560)` returns `{ factor: 5, modeRate: 8820, dt: 5/44100 }`.
2. Stereo downmix + silence (`0.0`) produces exact `0.0` in both `outReal` and `outImag`.
3. Constant DC offset (`+0.42` step input at `48000 Hz`) decays below `1e-3` magnitude in `outReal` and `outImag` within `0.35 s` (DC blocker at 8 Hz).
4. Sibilant anti-alias rejection across 128-sample blocks at **both** `48000 Hz` (`128 % 6 = 2`) and `44100 Hz` (`128 % 5 = 3`): a `6200 Hz` unit-amplitude sine wave is attenuated by at least `45 dB` (`peak < 0.0056`), while an in-band `440 Hz` unit-amplitude sine wave passes with amplitude in `[0.92, 1.05]` and smooth block-boundary continuity (no sample jump `> 2 * π * 440 * dt * 1.15`).
5. Hilbert quadrature accuracy: across steady tones at `120 Hz`, `440 Hz`, `1000 Hz`, and `2200 Hz`, the instantaneous analytic envelope `sqrt(sr² + si²)` after filter settle has peak-to-peak ripple `< 4%` relative to its mean.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test membrane-modes/tests/input-filter.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../input-filter.js`

- [ ] **Step 3: Implement `membrane-modes/input-filter.js`**

Implement:
- 1-pole high-pass DC blocker `y[n] = x[n] - x[n-1] + R * y[n-1]` with `R = Math.exp(-2 * Math.PI * dcCutoffHz / sampleRate)` (`dcCutoffHz = 8`).
- 6th-order Butterworth low-pass filter (3 cascaded Direct-Form-II Transposed biquads with exact bilinear-warped Butterworth Q values `0.51763809`, `0.70710678`, `1.93185165` at `cutoffHz = Math.min(0.42 * modeRate, Math.max(200, 1.06 * maxHz))`).
- Persistent `decimPhase` counter across `processBlock` calls; when `channels.length === 0`, feed `0.0` samples of length `blockLength` so ring-out continues cleanly.
- 63-tap symmetric odd Hamming-windowed Hilbert FIR (`mid = 31`, 16 non-zero odd taps `h[k] = (2 / (π * k)) * (0.54 + 0.46 * cos(π * k / 31))` for `k = ±1, ±3, ..., ±31`), outputting `outReal[m] = ring[center]` and `outImag[m] = Σ_{k=1,3..31} h[k] * (ring[center - k] - ring[center + k])` with zero heap allocations inside `processBlock`.

- [ ] **Step 4: Run unit tests and TypeScript check to verify they pass**

Run: `node --test membrane-modes/tests/input-filter.test.js && /Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json`
Expected: PASS (all 5 tests pass, `tsc` exits 0 with no output)

- [ ] **Step 5: Commit**

```bash
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes add membrane-modes/package.json membrane-modes/tsconfig.json membrane-modes/worklet-env.d.ts membrane-modes/input-filter.js membrane-modes/tests/input-filter.test.js
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes commit -m "add membrane-modes input hygiene, anti-alias decimator, and hilbert filter"
```

---

### Task 2: Layer 2 Modal Wave-Equation Engine (`modal-physics.js`)

**Files:**
- Create: `membrane-modes/modal-physics.js`
- Test: `membrane-modes/tests/modal-physics.test.js`

**Interfaces:**
- Consumes: `dt` / `modeRate` from `computeDecimation` (Task 1)
- Produces:
  - `MEMBRANE_ASPECT_A = 1.0`, `MEMBRANE_ASPECT_B = 0.8`
  - `buildModeCatalog(options?: { fundamentalHz?: number, maxHz?: number, detail?: 'high' | 'low' }): { count: number, maxM: number, maxN: number, m: Int32Array, n: Int32Array, freqHz: Float64Array, omega: Float64Array }`
  - `createModalBank(options?: { modeRate?: number, fundamentalHz?: number, maxHz?: number, ringSeconds?: number, damping?: number, actuator?: { x: number, y: number }, detail?: 'high' | 'low', sigmaRatio?: number }): ModalBank`
  - `ModalBank`: `{ readonly count: number, readonly maxM: number, readonly maxN: number, readonly m: Int32Array, readonly n: Int32Array, readonly freqHz: Float64Array, readonly gamma: number, readonly isIdle: boolean, configure(opts: object): void, reset(): void, step(sReal: number, sImag?: number): void, stepBlock(inReal: Float64Array, inImag: Float64Array, length: number): void, writeWeights(kind: 'displacement' | 'velocity', outRe: Float32Array, outIm: Float32Array): number }` (`outRe` and `outIm` have size `maxM * maxN`, indexed `(m - 1) * maxN + (n - 1)`; returns total dimensionless modal energy)

- [ ] **Step 1: Write the failing tests in `membrane-modes/tests/modal-physics.test.js`**

Test:
1. Default `buildModeCatalog({ fundamentalHz: 80, maxHz: 2560, detail: 'high' })` produces `count === 1602`, `maxM === 51`, `maxN === 40`, `freqHz[0]` for `(1,1)` equals `80.0`, `(32,32)` equals `2560.0`, and degenerate pair `(5,8)` and `(10,4)` have identical frequency `80 * sqrt(2000 / 41)` (`≈ 558.7442 Hz`); `'low'` detail halves effective `maxHz` (`<= 1280 Hz`, `~400` modes).
2. Single-mode exact impulse response: configure a bank with `maxHz: 85` (only mode `(1,1)` at `80 Hz`), `damping: 20` (`γ = 20 s⁻¹`), `sigmaRatio: 0`, `actuator: { x: 0.5, y: 0.5 }` (`φ₁₁ = 1, 4/(ab) = 5`), `modeRate: 8000`; feed `sReal = 1` at `k = 0` and `0` thereafter; verify `q[k]` matches analytical `(4/(a*b)) * dt * exp(-0.5 * γ * t_k) * sin(ω_d * t_k) / ω_d` at `t_k = (k + 1) * dt` to `< 1e-10` across `400` samples, and velocity matches `q'(t_k)` to `< 1e-9`.
3. Resonant steady-state amplitude: driving `(1,1)` (`80 Hz, γ = 30, actuator (0.5, 0.5), sigmaRatio: 0`) with `sin(2π * 80 * k * dt)` for `1.5 s` converges to displacement amplitude `(4/(a*b)) / (γ * ω₁₁)` within `0.2%` and velocity amplitude `(4/(a*b)) / γ` within `0.2%`.
4. Parameter safety clamping: passing `damping: 1e6` (far above `2 ω₁₁`), `ringSeconds: -5`, `actuator: { x: -2, y: 9 }`, or `maxHz: 10` with `fundamentalHz: 80` clamps safely, retains at least mode `(1,1)`, and produces finite non-`NaN` weights after stepping.
5. Idle ring-out detection: after an impulse decays for `2.0 s` at `ringSeconds: 0.2`, `bank.isIdle` becomes `true`, silence blocks skip stepping cleanly, and a subsequent non-zero input immediately sets `bank.isIdle === false`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test membrane-modes/tests/modal-physics.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../modal-physics.js`

- [ ] **Step 3: Implement `membrane-modes/modal-physics.js`**

Implement:
- Complex one-pole advance `z[k] = e^{p Δt} (z[k−1] + Δt · F[k])` in `Float64Array` for both real (`zrR, ziR`) and Hilbert (`zrI, ziI`) streams, where `p = -γ/2 + i ω_d`, `q = zi / ω_d`, and `v = zr - 0.5 * γ * q`.
- Physical Gaussian transducer footprint factor `exp(-0.5 * σ² * ((mπ/a)² + (nπ/b)²))` with default `sigmaRatio = 0.008` (`σ = 0.008 * a`).
- `ringSeconds` (`T₆₀ = 0.3` default) converts via `γ = (2 * Math.LN10 * 3) / ringSeconds` (`≈ 13.8155 / 0.3 ≈ 46.0517 s⁻¹`), clamped to `[0.2, 1.95 * ω₁₁]`.
- Dimensionless energy check at the end of `stepBlock`; when input block is zero and modal energy `< 1e-14`, set `isIdle = true` and zero state cleanly to prevent denormals.

- [ ] **Step 4: Run unit tests and TypeScript check to verify they pass**

Run: `node --test membrane-modes/tests/*.test.js && /Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json`
Expected: PASS (all Task 1 & Task 2 tests pass, `tsc` exits 0)

- [ ] **Step 5: Commit**

```bash
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes add membrane-modes/modal-physics.js membrane-modes/tests/modal-physics.test.js
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes commit -m "add 5:4 modal wave-equation resonator bank and physics tests"
```

---

### Task 3: Layer 3 Coherent Field Evaluator, Anti-Aliased Thumbnail Downsampler, and Noise-Gated AGC (`field-evaluator.js`)

**Files:**
- Create: `membrane-modes/field-evaluator.js`
- Test: `membrane-modes/tests/field-evaluator.test.js`

**Interfaces:**
- Consumes: `outRe`, `outIm` (`Float32Array` of `maxM * maxN`) from `ModalBank.writeWeights` (Task 2)
- Produces:
  - `FULL_WIDTH = 220`, `FULL_HEIGHT = 176`, `THUMB_WIDTH = 55`, `THUMB_HEIGHT = 44`
  - `createFieldEvaluator(options: { width: number, height: number, maxM: number, maxN: number, endpointGrid?: boolean, shutterSeconds?: number }): FieldEvaluator`
  - `FieldEvaluator`: `{ readonly width: number, readonly height: number, readonly field: Float32Array, reset(): void, evaluateCoherent(weightsRe: Float32Array, weightsIm: Float32Array, dtFrameSeconds: number): Float32Array, evaluateSnapshot(weightsRe: Float32Array): Float32Array }`
  - `downsampleBox(src: Float32Array, srcW: number, srcH: number, dst: Float32Array, dstW: number, dstH: number): Float32Array`
  - `createDisplayGain(options?: { noiseFloor?: number, attackSeconds?: number, releaseSeconds?: number }): { normalize(src: Float32Array, dst: Float32Array, signed: boolean, dtFrameSeconds: number): number, reset(): void }`

- [ ] **Step 1: Write the failing tests in `membrane-modes/tests/field-evaluator.test.js`**

Test:
1. Parity butterfly exactness & fixed boundary: for pseudo-random asymmetric `51 × 40` weight matrices, `evaluateSnapshot(W)` at `220 × 176` (`endpointGrid: true`) matches a brute-force double loop `Σ W[m,n] sin(mπ x_i) sin(nπ y_j)` to `< 1e-5` max absolute error, and all perimeter pixels (`x = 0, x = 219, y = 0, y = 175`) are identically `0`.
2. Coherent `strength` vs 8 kHz time-averaged `u(x, y, t)²`: connect `createInputFilter` + `createModalBank` + `createFieldEvaluator` (sampling frames with Golden-ratio sub-block jitter as the worklet does) and compare `field²` (`⟨u²⟩`) against a dense 8 kHz reference average of `u(x, y, t)²` on:
   - non-degenerate `440 Hz` sine (`relative L₂ error < 3%`),
   - degenerate `558.744 Hz` Chladni sine exciting `(5,8)` & `(10,4)` (`relative L₂ error < 3%`),
   - multi-harmonic `120 Hz` vowel `/a/` (`relative L₂ error < 10%`),
   and verify off-centre actuator `{ x: 0.22, y: 0.28 }` produces an asymmetric field (`field(x₀, y₀) !== field(a - x₀, y₀)`).
3. Vowel formant separation in `'energy'` (`velocity`) mode: drive the pipeline with equal-RMS synthetic vowels `/i/` (`F1=270, F2=2290`), `/a/` (`F1=730, F2=1090`), and `/u/` (`F1=300, F2=870`) at `F0 = 120 Hz`; verify pairwise spatial field cosine similarity between `/i/` and `/u/` is `< 0.35` (and `/i/` vs `/a/` `< 0.20`).
4. Anti-aliased thumbnail downsampling: excite high spatial mode `(51, 37)` alone; verify naive `55 × 44` point-sampling produces strong low-frequency Moiré stripes (4 cycles across 55 px), whereas `110 × 88` (`endpointGrid: false`) + `downsampleBox(..., 55, 44)` and `220 × 176` + `downsampleBox(..., 55, 44)` both produce a smooth, non-aliased envelope matching within `< 3%`.
5. Noise-gated AGC silence behavior: feed active signal (`peak ~ 1e-3`) for `0.5 s` (normalized peak reaches `[0.7, 1.0]`), then decay into `-85 dB` background floor (`1e-7`) for `0.8 s`; verify normalized output decays below `0.02` rather than inflating the noise floor to `1.0`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test membrane-modes/tests/field-evaluator.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../field-evaluator.js`

- [ ] **Step 3: Implement `membrane-modes/field-evaluator.js`**

Implement:
- Even/Odd parity butterfly in `Float64Array` registers (`HX = width / 2`, `HY = height / 2`), respecting the frequency-ellipse bound per column so zero corners outside `16m² + 25n²` are skipped; `endpointGrid: true` uses `i / (W - 1)` (pinning edges to `0` for `220 × 176`), while `endpointGrid: false` uses `(i + 0.5) / W` (exact pixel-centre quadrature for `110 × 88 → 55 × 44` box integration).
- Exponential display shutter `alpha = 1 - Math.exp(-dtFrameSeconds / shutterSeconds)` (`shutterSeconds = 0.05` default) smoothing `0.5 * (Ur² + Ui²)`, outputting `Math.sqrt(Math.max(0, ema))`.
- Exact integer-ratio `downsampleBox` (`4 × 4` or `2 × 2`) with zero allocations.
- `createDisplayGain`: estimates 99.5th spatial percentile via a fast pre-allocated 128-bin histogram / strided max+RMS envelope (zero sorting allocations), tracks envelope with `attackSeconds = 0.035, releaseSeconds = 0.35`, and enforces `effectiveScale = Math.max(envelope, noiseFloor)` so levels below `noiseFloor` fade proportionally to `0`.

- [ ] **Step 4: Run unit tests and TypeScript check to verify they pass**

Run: `node --test membrane-modes/tests/*.test.js && /Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json`
Expected: PASS (all Task 1–3 tests pass, `tsc` exits 0)

- [ ] **Step 5: Commit**

```bash
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes add membrane-modes/field-evaluator.js membrane-modes/tests/field-evaluator.test.js
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes commit -m "add parity-butterfly coherent field evaluator, box downsampler, and noise-gated agc"
```

---

### Task 4: Layer 3 Colour Maps, Gimbal-Lock-Free Tilt Controller, 2D Thumbnail View, and WebGL2 Full View (`colour-map.js`, `thumbnail-view.js`, `webgl-view.js`)

**Files:**
- Create: `membrane-modes/colour-map.js`
- Create: `membrane-modes/thumbnail-view.js`
- Create: `membrane-modes/webgl-view.js`
- Test: `membrane-modes/tests/views-and-tilt.test.js`

**Interfaces:**
- Consumes: normalized `Float32Array` fields (`220 × 176` and `55 × 44`) from Task 3
- Produces:
  - `sampleColourRgba(t: number, scheme: 'spectral' | 'amber', signed: boolean, out: Uint8ClampedArray | Uint8Array, offset: number): void`
  - `buildColourLut(scheme: 'spectral' | 'amber', signed: boolean): Uint8Array` (`256 * 4` RGBA LUT)
  - `computeCameraMatrix(options: { tiltDeg: number, azimuthDeg: number, aspect?: number }): { mvp: Float32Array, reliefScale: number, isFlat: boolean }`
  - `createTiltController(options?: { initialTiltDeg?: number, initialAzimuthDeg?: number, onChange?: (state: { tiltDeg: number, azimuthDeg: number }) => void }): TiltController` (`attach(element: HTMLElement | null): void`, `set(angles: { tiltDeg?: number, azimuthDeg?: number }): void`, `getState(): { tiltDeg: number, azimuthDeg: number }`, `dispose(): void`)
  - `createThumbnailView(canvas: HTMLCanvasElement, options?: { width?: number, height?: number }): { render(normField: Float32Array, scheme: 'spectral' | 'amber', signed: boolean): void, dispose(): void }`
  - `createWebglView(canvas: HTMLCanvasElement, options?: { gridWidth?: number, gridHeight?: number }): { render(normField: Float32Array | null, opts: { scheme: 'spectral' | 'amber', signed: boolean, tiltDeg: number, azimuthDeg: number }): void, dispose(): void }` (`normField === null` re-renders existing GPU texture with updated camera/colour at zero upload cost)

- [ ] **Step 1: Write the failing tests in `membrane-modes/tests/views-and-tilt.test.js`**

Test:
1. Colour map parity & rest darkness:
   - Unsigned (`signed: false`) `'spectral'` maps `t = 0` to dark midnight `#0a0e27` (`[10, 14, 39, 255]`) so still Chladni nodal lines stay dark, and increases luminance monotonically at peak `t = 1`.
   - Unsigned `'amber'` maps `t = 0` to `spoken-ipod` dark ground `#111315` (`[17, 19, 21, 255]`), passes near `#f59e0b` around mid-high intensity, and reaches warm highlight at `t = 1`.
   - Signed (`signed: true`) `'spectral'` maps rest `t = 0` (midpoint) to cyan (`[0, 255, 255]` matching `rmix-BAE` `hsl(0.5, 1.0, 0.5)`).
2. Gimbal-lock-free spherical camera at `0°`..`75°`:
   - `computeCameraMatrix({ tiltDeg: 0, azimuthDeg: 0 })` contains zero `NaN`/`Infinity`, sets `isFlat === true` and `reliefScale === 0`, and maps membrane corners `(±0.5, ±0.4, 0)` to exact clip-space corners `(±1, ±1)` so flat `0°` fills the `5 : 4` frame cleanly without perspective distortion.
   - Increasing `tiltDeg` to `45°` sets `reliefScale > 0`, lifts `(0, 0, +0.2)` above `(0, 0, 0)` in screen `Y`, keeps all 4 membrane corners inside `[-1, 1]` clip bounds (no corner clipping across `azimuthDeg` `0°..360°`), and setting `tiltDeg` back to `0°` restores `isFlat === true`.
3. Gesture controller (`createTiltController`) against a lightweight event-target stub:
   - Single-pointer drag does **not** tilt (preserving normal taps/clicks); two-pointer vertical drag adjusts `tiltDeg` clamped to `[0, 75]` and horizontal drag adjusts `azimuthDeg`.
   - `pointercancel` on one of two active pointers immediately ends the two-finger gesture so subsequent single-pointer moves do not drift `tiltDeg`.
   - Trackpad `wheel` event calls `preventDefault()` + `stopPropagation()` and adjusts `tiltDeg` / `azimuthDeg`.
   - `keydown` with `ArrowUp` / `ArrowLeft` adjusts angles and calls `stopPropagation()`, whereas `Escape` and `Backspace` are **not** stopped so host navigation (`spoken-ipod` `MENU`) keeps working.
4. `createThumbnailView` against a lightweight 2D canvas context double: renders a `55 × 44` field into the exact `55 * 44 * 4` RGBA buffer using the LUT and reuses the same `ImageData` instance across frames (zero per-frame allocation).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test membrane-modes/tests/views-and-tilt.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../colour-map.js`

- [ ] **Step 3: Implement `membrane-modes/colour-map.js`, `membrane-modes/thumbnail-view.js`, and `membrane-modes/webgl-view.js`**

Implement:
- `colour-map.js`: analytical colour ramps + prebuilt 256-entry `Uint8Array` LUTs + gimbal-lock-free camera matrix blending smoothly from exact `5:4` orthographic at `tiltDeg = 0` into perspective relief as `sin(tilt)` grows, plus `createTiltController` setting `touch-action: none` and cleaning up all listeners on `attach(null)` / `dispose()`.
- `thumbnail-view.js`: caches `ctx = canvas.getContext('2d')` and one `ImageData(width, height)`, maps `[0, 1]` (or `[-1, 1]`) via the 256-entry LUT, and `ctx.putImageData(imageData, 0, 0)`.
- `webgl-view.js`: WebGL2 program (`#version 300 es`), zero extensions required:
  - Field texture: `gl.R32F` (`220 × 176`), `NEAREST`, `CLAMP_TO_EDGE`, `UNPACK_ALIGNMENT = 1`.
  - Palette texture: `256 × 1` `RGBA8` (`LINEAR`, `CLAMP_TO_EDGE`) uploaded from `buildColourLut(scheme, signed)` whenever `(scheme, signed)` changes — **guaranteeing pixel-identical colour ramps between WebGL2 and the 2D thumbnail**!
  - Vertex shader: `ix = gl_VertexID >> 1`, `iy = gl_InstanceID + (gl_VertexID & 1)` via `gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * gridWidth, gridHeight - 1)` with an empty VAO; fetches height via `texelFetch(uField, ivec2(ix, iy), 0).r`, computes central-difference normal from 4 neighbor `texelFetch` calls, and lifts `z = h * uReliefScale`.
  - Fragment shader: samples `uPalette` at normalized height and applies subtle Lambertian relief shading proportional to `sin(tilt)` (`0` shading when flat at `0°`, crisp directional relief when tilted into 3D).
  - Sizes drawingBuffer to `clientWidth * devicePixelRatio` (falling back to `220 × 176` when `clientWidth === 0`) and deletes textures, VAO, shaders, and program on `dispose()`.

- [ ] **Step 4: Run unit tests and TypeScript check to verify they pass**

Run: `node --test membrane-modes/tests/*.test.js && /Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json`
Expected: PASS (all Task 1–4 tests pass, `tsc` exits 0)

- [ ] **Step 5: Commit**

```bash
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes add membrane-modes/colour-map.js membrane-modes/thumbnail-view.js membrane-modes/webgl-view.js membrane-modes/tests/views-and-tilt.test.js
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes commit -m "add spectral and amber colour maps, tilt controller, thumbnail view, and bufferless webgl2 renderer"
```

---

### Task 5: AudioWorklet Processor, Public `createMembrane` Facade, Standalone Demo, and Headless Chrome Verification (`processor.js`, `index.js`, `demo.html`, `tools/smoke-check.mjs`)

**Files:**
- Create: `membrane-modes/processor.js`
- Create: `membrane-modes/index.js`
- Create: `membrane-modes/demo.html`
- Create: `membrane-modes/tools/smoke-check.mjs`
- Test: `membrane-modes/tests/lifecycle.test.js`

**Interfaces:**
- Consumes: Tasks 1–4 modules (`input-filter.js`, `modal-physics.js`, `field-evaluator.js`, `colour-map.js`, `thumbnail-view.js`, `webgl-view.js`)
- Produces:
  - `createMembrane(options: { audioContext: BaseAudioContext, source: AudioNode | HTMLMediaElement, fundamentalHz?: number, maxHz?: number, ringSeconds?: number, damping?: number, actuator?: { x: number, y: number }, display?: 'strength' | 'energy' | 'snapshot', colour?: 'spectral' | 'amber', detail?: 'high' | 'low', tilt?: { tiltDeg?: number, azimuthDeg?: number } }): MembraneInstance`
  - `MembraneInstance`: `{ attachFull(canvas: HTMLCanvasElement | null): void, attachThumbnail(canvas: HTMLCanvasElement | null): void, set(patch: object): void, getState(): { fundamentalHz: number, maxHz: number, ringSeconds: number, damping: number, actuator: { x: number, y: number }, display: 'strength' | 'energy' | 'snapshot', colour: 'spectral' | 'amber', detail: 'high' | 'low', tiltDeg: number, azimuthDeg: number, modeCount: number, isIdle: boolean, ready: boolean }, dispose(): void }`

- [ ] **Step 1: Write the failing tests in `membrane-modes/tests/lifecycle.test.js`**

Using realistic deterministic doubles of `AudioContext`, `AudioWorkletNode`, `MediaElementAudioSourceNode` (recording exact `connect(target)` and `disconnect(target)` argument tuples!), test:
1. `HTMLMediaElement` reuse & narration safety (`Anti-goal #1`): mounting `createMembrane({ audioContext, source: audioEl })`, calling `dispose()`, and mounting a second `createMembrane({ audioContext, source: audioEl })`:
   - calls `audioContext.createMediaElementSource(audioEl)` **exactly once** (cached in `WeakMap`),
   - keeps `mediaSource → audioContext.destination` connected across `dispose()` (`disconnect` is called **only** with `(workletNode)`, never with zero arguments!),
   - caches `audioContext.audioWorklet.addModule(...)` per `audioContext` (`addModule` called **once** across both mounts).
2. Worklet pull-graph keepalive: `AudioWorkletNode` is constructed with `numberOfInputs: 1, numberOfOutputs: 1` and its silent output is connected to `audioContext.destination` while mounted and disconnected on `dispose()`.
3. Async `addModule` race safety (React StrictMode unmount-before-ready): calling `set(...)`, `attachThumbnail(...)`, and `dispose()` **before** `addModule` resolves causes zero unhandled rejections, creates no leaked `AudioWorkletNode` connections once `addModule` settles, and leaves `source → destination` intact.
4. Worklet processor 2-buffer ping-pong backpressure: instantiate the exported processor logic directly in Node, step 20 frames without returning recycled buffers from the main thread, and verify at most 2 frame buffers are posted (no unbounded `MessagePort` queue growth when a tab is backgrounded), and posting resumes immediately when a buffer is recycled via `{ type: 'recycle', buffer }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test membrane-modes/tests/lifecycle.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../index.js`

- [ ] **Step 3: Implement `membrane-modes/processor.js`, `membrane-modes/index.js`, `membrane-modes/demo.html`, and `membrane-modes/tools/smoke-check.mjs`**

Implement:
- `processor.js`: exports `MembraneModesProcessorCore` (testable directly in Node) and registers `'membrane-modes-processor'` when `typeof AudioWorkletProcessor !== 'undefined'`. Uses Golden-ratio sub-block phase offset (`(frameCounter * 83) % frameIntervalSamples`) when latching modal weights `(outRe, outIm)` (selecting `'velocity'` when `display === 'energy'`, `'displacement'` otherwise), and transfers pre-allocated `Float32Array` buffers from a 2-slot pool (`pool.pop()` / `{ type: 'recycle', buffer }`). Stops posting once `isIdle` after sending one final zeroed idle frame.
- `index.js`: implements `createMembrane(...)` with `WeakMap` caches for `MediaElementAudioSourceNode` and `addModule`, auto-resumes suspended `AudioContext` on `<audio>` `'play'` event, manages dirty-flagged `requestAnimationFrame` rendering (evaluating `220 × 176` + `4 × 4` box downsample when full canvas is attached, or `110 × 88` + `2 × 2` box downsample when only thumbnail is attached; re-rendering WebGL camera/colour without matrix evaluation on pure tilt drags; halting `rAF` when `isIdle` and no camera change is pending).
- `demo.html`: clean plain wireframe standalone page (`Atkinson Hyperlegible` / `Lexend` / `OpenDyslexic Nerd Font` / system sans, matching Harold's typography and dark wireframe aesthetic) displaying the `220 × 176` full view (with two-finger/trackpad tilt readout & reset button) beside the `55 × 44` thumbnail, audio source selector (`demo-loops/drums.wav`, `demo-loops/bass.wav`, synthetic spoken vowels `/i/`, `/e/`, `/a/`, `/o/`, `/u/`, and local audio file input), and switches for `display` (`strength` / `energy` / `snapshot`), `colour` (`spectral` / `amber`), `detail` (`high` / `low`), `actuator` presets (`off-centre 0.38, 0.42` vs `centre 0.50, 0.50`), `fundamentalHz`, and `ringSeconds`.
- `tools/smoke-check.mjs`: starts an ephemeral Node static HTTP server on `127.0.0.1:0`, launches headless `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via CDP (`--headless=new --autoplay-policy=no-user-gesture-required --enable-webgl --ignore-gpu-blocklist`), loads `membrane-modes/demo.html`, triggers audio playback (both `demo-loops/bass.wav` and vowel `/i/` vs `/u/`), asserts:
  1. Zero console/page errors and WebGL2 context active (`ready === true`, `modeCount === 1602`).
  2. Both full WebGL2 canvas and `55 × 44` thumbnail canvas transition from dark rest pixels to active non-rest patterns while audio plays, and `audioEl` plays without error.
  3. Dispatching a trackpad wheel tilt gesture changes `tiltDeg` from `0` to `> 30`, visibly alters rendered WebGL2 pixels (3D relief), and resetting `tiltDeg` to `0` restores the flat projection.
  4. Pausing audio lets modes ring out to `isIdle === true`.
  5. Measures component memory (`< 1 MB`) and main-thread frame evaluation CPU (`< 5%` of one core at 60 fps) and prints the exact numbers.

- [ ] **Step 4: Run full unit test suite, baseline repo tests, strict TypeScript check, and headless Chrome smoke check**

Run:
```bash
cd /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes
node --test membrane-modes/tests/*.test.js
npm test
/Users/harold/Projects/toolz/spoken-ipod/node_modules/.bin/tsc -p membrane-modes/tsconfig.json
node membrane-modes/tools/smoke-check.mjs
```
Expected: PASS (all `membrane-modes` tests pass, all 8 existing repo tests pass, `tsc` exits 0, headless Chrome smoke check exits 0 with measured memory `< 1 MB` and CPU `< 5%`).

- [ ] **Step 5: Commit**

```bash
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes add membrane-modes/processor.js membrane-modes/index.js membrane-modes/demo.html membrane-modes/tools/smoke-check.mjs membrane-modes/tests/lifecycle.test.js
git -C /Users/harold/Projects/rmix-brane-audio-environment/temp/membrane-modes commit -m "add membrane-modes worklet processor, component api, demo page, and chrome smoke check"
```
