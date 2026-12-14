# membrane-modes: the brane at 220 × 176, computed from its modes

Design, 2026-12-11. Status: approved by Harold ("proceed with your end of this
project", 2026-12-11), updated with builder-check physics and WebGL2 rulings.

## Intent

A small, efficient membrane view that shows the audio a media player is playing.
One actuator on a rectangular membrane is driven by the playing audio; the
membrane's motion is drawn at 220 × 176, the native screen of the 2004 iPod
Photo, which is the screen `~/Projects/toolz/spoken-ipod` is built around.
It starts flat, seen from straight above; a two-finger drag tilts it into 3D.
A thumbnail and a full-screen view show the same moment.

It is its own component first, so it is interesting on its own, and it is
shaped to drop into spoken-ipod later.

## What carries over from rmix-BAE

- The physics is the wave equation with viscous damping and nothing else:
  ∂²u/∂t² = c²∇²u − γ ∂u/∂t + f(x, y, t). No −ku stiffness term
  (`research/dc-cone-artifact-and-pde-purity.md`).
- Fixes go in the layer where the error is: input hygiene in the input layer,
  smoothing and gain in the display layer, never in the physics.
- Audio enters as floats, so silence is exactly 0. A DC blocker sits at the
  input boundary, where the paper says it belongs.
- A 60 Hz screen cannot show a 200 Hz waveform. Instantaneous snapshots
  strobe; averaging signed heights cancels to flat
  (`docs/worklet-physics-session-log-2026-03-27.md`). What the screen can show
  is how strongly each place is moving.

## Approaches considered

1. **Modes (chosen).** Solve the same equation exactly as a sum of the
   rectangle's standing modes, each a damped resonator driven by the audio.
   Exact (no numerical dispersion), cheap, resolution-independent so the
   thumbnail and full view come from the same numbers, and it separates each
   mode's fast swing from its slow strength, which dissolves the strobing
   problem. Costs: no expanding rings from transients (a click shows as a burst
   of pattern), no glued actuators, rectangles and circles only.
2. **Grid engine on the GPU.** The old finite-difference membrane rebuilt with
   flat buffers. Keeps rings, any shape, glued actuators. At display rate only
   loudness can drive it (pitch would alias); at audio rate it costs the
   battery over hours of listening.
3. **Spectrum-to-pattern at frame rate.** Estimate each mode's steady response
   from an FFT every frame. Cheapest, but an approximation of the physics
   rather than the physics. Dropped.

Harold picked modes on 2026-12-11.

## The physics

Membrane: dimensionless rectangle a × b = 1.0 × 0.8 (a : b = 220 : 176 = 5 : 4),
fixed Dirichlet edges (u = 0 on boundary), uniform tension, viscous damping γ.

Modes: φ_mn(x, y) = sin(mπx/a) · sin(nπy/b), with
ω_mn = cπ √((m/a)² + (n/b)²).

Each modal coordinate obeys q'' + γq' + ω_mn² q = F_mn(t). For one actuator at
normalized coordinates (u₀, v₀) ∈ (0, 1)² (so x₀ = u₀ a, y₀ = v₀ b) pushing
with signal s(t) over a small physical transducer Gaussian footprint of radius
σ = 0.008 a (suppressing the 2D point-load logarithmic spike without modifying
the PDE),
F_mn(t) = (4 / ab) · φ_mn(x₀, y₀) · exp(−½ σ² ((mπ/a)² + (nπ/b)²)) · s(t).

Every mode decays at the same amplitude rate γ/2, because viscous damping is
uniform. Damping is configured either as 60 dB ring-out time `ringSeconds`
(T₆₀ = 0.3 s default ⇒ γ = 2 ln(1000) / T₆₀ ≈ 46.05 s⁻¹, crisp syllable
decay) or directly as `damping` γ (s⁻¹), clamped to (0.1, 1.95 ω₁₁) so every
mode remains underdamped and ω_d is never zero or NaN.

**Exact impulse-invariant two-pole stepping and analytic quadrature.**
Each mode has damped natural frequency ω_d = √(ω_mn² − γ²/4) and pole radius
r = e^{−γΔt/2}. Its exact impulse-invariant second-order recurrence at step Δt
is:
q[k] = 2 r cos(ω_d Δt) q[k−1] − r² q[k−2] + b₁ s[k],
with b₁ = Δt · r · (sin(ω_d Δt) / ω_d) · c_mn, stored in `Float64Array` (faster
in V8 than float32 and immune to subnormal denormal stalls during ring-out).
Modal velocity at frame extraction is recovered exactly from `(q[k], q[k−1])`:
q'[k] = ((r cos(ω_d Δt) − ½ γ (r sin(ω_d Δt) / ω_d)) / (r sin(ω_d Δt) / ω_d)) · q[k]
        − (1 / (Δt · (sin(ω_d Δt) / (ω_d Δt)) · r)) ... equivalently via the
exact complex state z_i = ω_d q[k], z_r = (z_i cos(ω_d Δt) − r⁻¹ ω_d q[k−1] ...):
Wait — derived directly from homogeneous/forced step: at sample k,
q[k] − b₁ s[k] = r (cos θ · q[k−1] + (sin θ / ω_d) (q'[k−1] + ½ γ q[k−1])),
or even cleaner, stepping the complex one-pole state
z[k] = e^{pΔt} (z[k−1] + Δt · F[k]) with p = −γ/2 + iω_d gives
q[k] = Im(z[k]) / ω_d and q'[k] = Re(z[k]) − (γ/2) q[k] directly with zero
division by sin(θ) and exact resonance gain 1.0000 across 80–2,560 Hz.

Because the 2D damped wave equation is linear and time-invariant in t, the 1D
Hilbert transform commutes with the entire PDE. A 63-tap linear-phase odd
Hamming-windowed Hilbert FIR on the decimated 1D scalar audio stream (only 16
non-zero taps = 16 multiply-adds per decimated sample) produces the analytic
input pair (s_r, s_i) = (s[k − 31], H{s}[k − 31]), driving two matched real
2-pole modal banks (q^(r), q^(i)).

**Tuning.** The wave speed c is set by choosing the lowest mode's pitch,
f₁₁. Default f₁₁ = 80 Hz, near the bottom of a speaking voice.

**Which modes.** All modes with f_mn ≤ f_max, default f_max = 2,560 Hz
(32 × f₁₁). That is an ellipse in (m, n): m up to 51, n up to 40,
1,602 modes (counted). A `detail` switch (`'high'` = 1,602 modes up to 32 f₁₁,
`'low'` = ~400 modes up to 16 f₁₁) supports low-power phones.

**Audio rate and input hygiene (Layer 1).**
1. Downmix N input channels to mono.
2. First-order DC blocker at full audio rate (cutoff 8 Hz, R = e^{−2π·8/f_s}).
3. 6th-order Butterworth anti-alias low-pass filter (3 cascaded biquads at
   f_c = min(0.42 f_mode, 1.08 f_max), > 50 dB stopband rejection so audiobook
   `/s/` and `/sh/` sibilants at 4.5–9 kHz never fold into low modes).
4. Integer decimation by D = max(1, ⌊sampleRate / targetRate⌋) where
   targetRate = max(8000, ⌈3.125 · f_max⌉) (D = 6 → 8,000 Hz at 48 kHz;
   D = 5 → 8,820 Hz at 44.1 kHz), Δt = D / sampleRate, with a persistent
   decimator phase counter across 128-sample Web Audio blocks.
5. 63-tap 1D Hilbert quadrature pair producing (s_r, s_i).

## What the screen shows (display layer, Layer 3)

On a 5 : 4 rectangle, 185 degenerate frequency groups (383 of the 1,602 modes,
starting at 503.65 Hz and 558.74 Hz) share identical eigenfrequencies, and
under steady tonal or harmonic voice forcing all driven modes lock to the
driving harmonics. Dropping cross-mode terms (`Σ |q_mn|² φ_mn²`) would lose
49–70% L₂ accuracy on tones, erase curved Chladni nodal lines, and force an
artificial 4-quadrant mirror symmetry even when the actuator is off-centre.

Instead, we evaluate both coherent spatial fields U_r(x, y) = Σ q_mn^(r) φ_mn
and U_i(x, y) = Σ q_mn^(i) φ_mn via an exact Even/Odd parity butterfly
(`sin(mπ(1−u)) = (−1)^{m+1} sin(mπu)`), cutting arithmetic in half with zero
approximation (`5 × 10⁻¹⁵` match to brute force):

- **Default (`display: 'strength'`):** Coherent RMS displacement
  √⟨u²⟩(x, y), computed by smoothing ½ (U_r(x, y)² + U_i(x, y)²) with an
  exponential display shutter (τ ≈ 50 ms, with Golden-ratio sub-block sampling
  phase in the worklet so voice harmonics at 120 Hz never beat-lock to 60 Hz)
  and taking the square root. Preserves true curved Chladni nodal lines, exact
  off-centre actuator asymmetry, zero 2Ω strobing, and reduces identically to
  `|A| φ_mn` for a single mode.
- **Option (`display: 'energy'`):** Coherent RMS velocity √⟨(∂u/∂t)²⟩(x, y),
  evaluated identically from the modal velocities (v_mn^(r), v_mn^(i)). Because
  resonant velocity `|q'_mn| = |F_mn| / γ` has flat frequency response (no
  1/ω falloff), first and second vowel formants (300–2,500 Hz) appear at equal
  weight so different vowels (`/i, e, a, o, u/`) produce distinct topologies.
- **Option (`display: 'snapshot'`):** Instantaneous signed displacement
  u(x, y) = U_r(x, y). Physically true, will strobe at 60 Hz; kept for honesty
  and comparison.
- **Gain.** A noise-gated automatic display gain (tracking the 99.5th spatial
  percentile with smooth attack/release and freezing below a noise floor so
  sentence pauses decay cleanly to dark rest) maps active speech and music into
  [0, 1] (or [−1, 1] for `snapshot`) without touching the physics.

## The views

- **Full view (`220 × 176`):** one WebGL2 canvas, zero WebGL extensions
  required.
  - Endpoint grid x_i = (i / 219) a, y_j = (j / 175) b so the outer perimeter
    sits strictly at the fixed boundary u = 0 when tilted into 3D.
  - Uploaded as a `220 × 176` `R32F` texture with `NEAREST` filtering and
    sampled via `texelFetch` in the vertex shader (avoiding the
    `OES_texture_float_linear` trap on iOS/WebKit), with central-difference
    surface normals computed in the vertex shader.
  - Bufferless mesh via `gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 440, 175)`
    and an empty VAO (zero geometry buffers).
  - Gimbal-lock-free spherical camera basis `(azimuth, tilt)` starting at
    `tilt = 0°` (flat colour map, zero perspective parallax, exact 5 : 4
    aspect) and tilting smoothly up to `75°` with full azimuth rotation;
    dragging tilt back to `0°` returns cleanly to flat.
  - Dirty-flagged evaluation so high-refresh displays (100/120 Hz) never
    recompute `X W Yᵀ` unless a new worklet frame arrived, and camera drags
    while paused re-render the existing GPU texture at zero CPU matrix cost.
- **Thumbnail (`default 55 × 44`):** a plain 2D canvas, flat only.
  - When the full view is attached, computed by exact `4 × 4` pixel
    box-averaging of the `220 × 176` field (zero Moiré aliasing, ~0.03 ms,
    identical moment).
  - When only the thumbnail is attached, evaluated on an anti-aliased
    `110 × 88` grid (above spatial Nyquist 2M = 102, 2N = 80 for all 1,602
    modes) and `2 × 2` box-averaged into `55 × 44` (~1.5% of one core).
- **Input for the tilt:** touch with two pointers (cleaning up on
  `pointercancel` / `lostpointercapture`); trackpad two-finger scroll (`wheel`
  with `{ passive: false }`, `preventDefault()` + `stopPropagation()`) while
  over the full view; arrow keys (`stopPropagation()` while focused so host
  `ArrowLeft` shortcuts do not fire, leaving `Escape`/`Backspace` free).
- **Colour:** shared ramp / 256-entry LUT between WebGL2 and 2D thumbnail:
  - `'spectral'` (default): for unsigned `'strength'`/`'energy'`, midnight rest
    `#0a0e27` at 0 sweeping through deep blue → cyan → emerald → gold →
    magenta-white at 1 so nodal lines stay dark; for signed `'snapshot'`,
    rmix-BAE's signed spectral sweep centred on rest.
  - `'amber'`: spoken-ipod wireframe dark ground `#111315` → bronze →
    amber `#f59e0b` → warm highlight `#fef3c7`.

## Audio path

`createMembrane({ audioContext, source, ...options })` accepts `source` as
either an `AudioNode` or an `HTMLMediaElement`.
- When given an `HTMLMediaElement`, its `MediaElementAudioSourceNode` is cached
  in a module `WeakMap` (preventing `InvalidStateError` on remount) and
  connected once to `audioContext.destination` so narration plays bit-identical.
- `audioWorklet.addModule(new URL('./processor.js', import.meta.url))` is
  cached per `BaseAudioContext` in a `WeakMap` (preventing duplicate
  `registerProcessor` crashes under React StrictMode). Calls to `set`,
  `attachFull`, and `attachThumbnail` before `addModule` settles are queued
  safely.
- The `AudioWorkletNode` has `numberOfInputs: 1, numberOfOutputs: 1` and
  connects its silent zero output to `audioContext.destination` so Chromium and
  WebKit always pull `process()`.
- Frame handoff uses a 2-buffer transferable `ArrayBuffer` ping-pong recycled
  by the main thread: zero audio-thread GC allocations and automatic
  backpressure when the tab is backgrounded.
- `membrane.dispose()` disconnects **only** `sourceNode.disconnect(workletNode)`
  (never bare `sourceNode.disconnect()`, which would mute the audiobook!).

## Budget

- Memory owned by the component: under 1 MB (mode state & coefficients ~100 KB,
  parity basis tables ~45 KB, `220 × 176` field buffers ~310 KB, zero mesh
  buffers).
- CPU: target under 5% of one core per thread on lothal while playing (worklet
  ~2.0%, main thread ~4.4% full view / ~1.5% thumbnail-only), measured and
  recorded; `detail: 'low'` cuts both by ~4× on phones.
- Nothing runs while paused: once input is silent and all modal energies fall
  below a dimensionless ring-out floor (`1e-12`), the worklet idles its modal
  loop and stops posting frames, and `requestAnimationFrame` halts until audio
  or a camera drag wakes it.

## Interface

One ES module (`membrane-modes/index.js`), zero runtime dependencies, plain
JavaScript with JSDoc types checked strictly by `tsc --checkJs --strict --noEmit`:

- `createMembrane({ audioContext, source, ...initialSettings })`
- `membrane.attachFull(canvas | null)`
- `membrane.attachThumbnail(canvas | null)`
- `membrane.set({ fundamentalHz, maxHz, ringSeconds, damping, actuator: {x, y},
  display: 'strength' | 'energy' | 'snapshot', colour: 'spectral' | 'amber',
  detail: 'high' | 'low', tilt: { tiltDeg, azimuthDeg } })`
- `membrane.getState()` (read-only snapshot of current settings, mode count,
  tilt angles, and idle/active state)
- `membrane.dispose()`

A standalone page (`membrane-modes/demo.html`) plays built-in demo loops,
synthetic vowels (`/i, e, a, o, u/`), or a local audio file through both the
full `220 × 176` view and the `55 × 44` thumbnail side by side.

## Goals, Non-goals, Anti-goals

- **Goals:** real 2D wave-equation modal physics at `220 × 176`; thumbnail and
  full view from one engine at the same moment; flat-to-3D two-finger tilt;
  light enough for hours of audiobook listening.
- **Non-goals:** hearing the membrane (left open as a future switch); multiple
  or glued actuators; non-rectangular shapes; `−ku` stiffness; editing
  `spoken-ipod` directly.
- **Anti-goals:** any change to how narration sounds; decorative non-physical
  motion; strobing; noticeable battery drain.

## Verification

- Unit & physics tests (`node --test membrane-modes/tests/*.test.js`):
  1. Mode catalogue & frequencies match analytical formula (`1,602` modes at
     `80..2,560 Hz` on `5 : 4`, `max m = 51, max n = 40`).
  2. Single-mode impulse response decays at `e^{−γt/2}` and rings at `ω_d` with
     resonant steady-state gain matching continuous `1 / (γ ω_mn)`.
  3. Even/Odd parity butterfly matches brute-force 2D modal sum to `< 1e-6`
     (float32 precision) across arbitrary asymmetric weights, with zero boundary
     values on all four edges.
  4. Coherent `strength` map matches a long 8 kHz time average of `u(x, y, t)²`
     (relative L₂ error `< 3%` on single, off-resonance, and 558.74 Hz
     degenerate Chladni tones, `< 10%` on multi-harmonic vowels) and preserves
     off-centre actuator asymmetry; `energy` mode separates vowels `/i/` and
     `/u/` (cosine similarity `< 0.20`).
  5. Thumbnail downsample (`220 × 176 → 55 × 44` and `110 × 88 → 55 × 44`)
     eliminates high-mode Moiré aliasing (`m = 51` stripe artifact absent).
  6. Input hygiene: silence, step DC offset, and 6 kHz sibilant above cutoff
     settle cleanly without false low-mode excitation; overdamped settings
     clamp without `NaN`; idle threshold puts the engine to sleep after
     ring-out and wakes on new audio.
  7. Web Audio lifecycle & gesture controller: `WeakMap` `MediaElementSource`
     reuse, `dispose()` calls targeted `disconnect(workletNode)` without
     severing `source → destination`, canvas detach/reattach, two-pointer &
     wheel tilt math without 0° gimbal lock.
- Type check: `tsc -p membrane-modes/tsconfig.json` (`--checkJs --strict --noEmit`).
- Headless Chrome smoke check (`node membrane-modes/tools/smoke-check.mjs`):
  serves repo over HTTP, loads `membrane-modes/demo.html`, plays audio, verifies
  non-dark physical pattern on both full WebGL2 canvas and 2D thumbnail canvas,
  verifies two-finger/wheel tilt changes the rendered 3D projection and returns
  to flat at `0°`, and records measured CPU ms/s and JS heap memory (`< 1 MB`
  component footprint, `< 5%` core target).
- Lint and format: not set up in this repository yet; reported as such.
