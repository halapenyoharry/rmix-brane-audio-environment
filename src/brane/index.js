import * as THREE from 'three';
import { OrbitControls } from './orbit-controls.js';
import { MembranePhysics } from './physics.js';
import { MicrophoneInput } from './microphone-input.js';
import { createMappingCurveEngine } from './mapping-curves.js';
import { TILES_CONFIG } from './tiles-config.js';
import {
    renderIconSvg,
    renderBallPresetSvg,
    renderCouplingSvg,
    renderBoundarySvg,
} from './icons.js';
import {
    BRANE_CONTROLS,
    BRANE_TILE_GROUPS,
    resolveControlDescriptor,
    conformControlValue,
    buildOscAddressSpace,
} from './controls.js';

export { BRANE_CONTROLS, BRANE_TILE_GROUPS };

const BRANE_STYLES = `
.brane-root, .brane-root *, .brane-root *::before, .brane-root *::after {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        .brane-root {
            background: #0a0e27; /* midnight alaska */
            color: #00e5ff; /* intense cyan */
            font-family: 'JetBrains Mono', 'SF Mono', Menlo, Monaco, 'Courier New', monospace;
            overflow: hidden;
            width: 100%;
            height: 100%;
            position: relative;
        }

        .brane-root .brane-canvas-host {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
        }

        /* Tile Control System - Free Floating */
        .brane-root .brane-controls {
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            pointer-events: none;
            z-index: 100;
            transition: opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .brane-root .brane-controls.tools-hidden .control-tile:not(.brane-tile-hide-tools) {
            opacity: 0;
            pointer-events: none;
        }

        .brane-root .control-tile {
            position: absolute;
            background: rgba(10, 14, 39, 0.74);
            border: 1px solid rgba(var(--tile-rgb, 0, 229, 255), 0.38);
            border-radius: 8px;
            padding: 0;
            overflow: visible;
            transition: border-color 0.18s ease, background 0.18s ease, box-shadow 0.18s ease, opacity 0.22s ease;
            display: flex;
            align-items: center;
            justify-content: center;
            user-select: none;
            -webkit-user-select: none;
            pointer-events: auto;
            backdrop-filter: blur(14px);
            -webkit-backdrop-filter: blur(14px);
        }

        .brane-root .control-tile:hover {
            border-color: rgba(var(--tile-rgb, 0, 229, 255), 0.88);
            background: rgba(14, 20, 52, 0.9);
            box-shadow: 0 0 14px rgba(var(--tile-rgb, 0, 229, 255), 0.24);
            z-index: 40;
        }

        .brane-root .control-tile.tile-active {
            border-color: var(--tile-color, #00e5ff);
            background: rgba(var(--tile-rgb, 0, 229, 255), 0.22);
            box-shadow: 0 0 15px rgba(var(--tile-rgb, 0, 229, 255), 0.36);
        }

        .brane-root .control-tile.dragging {
            opacity: 0.78;
            border-color: rgba(0, 229, 255, 0.9) !important;
            cursor: move;
            z-index: 60;
        }

        .brane-root .brane-tile-hide-tools {
            z-index: 150;
        }

        .brane-root .brane-controls.tools-hidden .brane-tile-hide-tools {
            opacity: 0.18;
            background: rgba(10, 14, 39, 0.22);
            border-color: rgba(148, 163, 184, 0.3);
            box-shadow: none;
        }

        .brane-root .brane-controls.tools-hidden .brane-tile-hide-tools:hover,
        .brane-root .brane-controls.tools-hidden .brane-tile-hide-tools.dragging {
            opacity: 0.84;
            background: rgba(14, 20, 52, 0.88);
            border-color: rgba(0, 229, 255, 0.7);
        }

        /* Keyboard keys */
        .brane-root .white-key.key-active {
            background: linear-gradient(to bottom, #00e5ff, #008fa0) !important;
        }
        .brane-root .black-key.key-active {
            background: linear-gradient(to bottom, #00b8d4, #006070) !important;
        }
        .brane-root .synth-pad.pad-active {
            background: rgba(245, 158, 11, 0.55) !important;
            box-shadow: 0 0 18px rgba(245, 158, 11, 0.75);
        }

        .brane-root .param-visual {
            width: 100%;
            height: 100%;
            position: relative;
            display: flex;
            align-items: center;
            justify-content: center;
        }

        .brane-root .tile-label {
            position: absolute;
            top: calc(100% + 6px);
            left: 50%;
            transform: translateX(-50%);
            width: max-content;
            white-space: nowrap;
            text-align: center;
            font-family: 'Atkinson Hyperlegible', 'Lexend', -apple-system, BlinkMacSystemFont, sans-serif;
            font-size: 10.5px;
            font-weight: 500;
            line-height: 1.2;
            color: #f1f5f9;
            background: rgba(6, 10, 26, 0.94);
            border: 1px solid rgba(0, 229, 255, 0.36);
            border-radius: 4px;
            padding: 3px 7px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.55);
            opacity: 0;
            transition: opacity 0.14s ease;
            pointer-events: none;
            letter-spacing: 0.2px;
            z-index: 900;
        }

        .brane-root .tile-label.tip-above {
            top: auto;
            bottom: calc(100% + 6px);
        }

        .brane-root .tile-label.tip-align-left {
            left: 0;
            transform: none;
        }

        .brane-root .tile-label.tip-align-right {
            left: auto;
            right: 0;
            transform: none;
        }

        .brane-root .brane-controls.labels-visible .tile-label,
        .brane-root .control-tile:hover .tile-label,
        .brane-root .tile-label.visible {
            opacity: 1;
        }

        

        /* Slider Inspector Panel */
        .brane-root .brane-inspector {
            display: none;
            position: absolute;
            z-index: 500;
            background: rgba(8, 12, 32, 0.96);
            border: 1px solid rgba(0, 229, 255, 0.4);
            border-radius: 10px;
            padding: 0;
            width: 280px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), 0 0 20px rgba(0, 229, 255, 0.1);
            backdrop-filter: blur(20px);
            font-family: 'JetBrains Mono', 'SF Mono', Menlo, Monaco, 'Courier New', monospace;
            color: #00e5ff;
            user-select: none;
        }
        .brane-root .brane-inspector.visible { display: block; }

        .brane-root .inspector-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 10px 14px 8px;
            border-bottom: 1px solid rgba(0, 229, 255, 0.15);
            cursor: move;
        }
        .brane-root .inspector-title {
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 2px;
            color: #00e5ff;
            font-weight: 400;
        }
        .brane-root .inspector-close {
            background: none;
            border: none;
            color: rgba(0, 229, 255, 0.5);
            cursor: pointer;
            font-size: 16px;
            padding: 0;
            line-height: 1;
        }
        .brane-root .inspector-close:hover { color: #00e5ff; }

        .brane-root .inspector-body { padding: 14px; }

        .brane-root .inspector-row {
            display: flex;
            align-items: center;
            margin-bottom: 10px;
            gap: 8px;
        }
        .brane-root .inspector-label {
            font-size: 9px;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: rgba(0, 229, 255, 0.5);
            width: 32px;
            flex-shrink: 0;
        }
        .brane-root .inspector-value-input {
            background: rgba(0, 229, 255, 0.07);
            border: 1px solid rgba(0, 229, 255, 0.25);
            border-radius: 4px;
            color: #00e5ff;
            font-family: 'JetBrains Mono', 'SF Mono', Menlo, Monaco, 'Courier New', monospace;
            font-size: 12px;
            padding: 4px 8px;
            width: 100%;
            outline: none;
        }
        .brane-root .inspector-value-input:focus {
            border-color: rgba(0, 229, 255, 0.6);
            background: rgba(0, 229, 255, 0.12);
        }
        .brane-root .inspector-value-input.small { width: 80px; }

        .brane-root .inspector-big-slider-track {
            width: 100%;
            height: 8px;
            border-radius: 4px;
            background: rgba(0, 229, 255, 0.15);
            position: relative;
            cursor: pointer;
            margin: 4px 0 12px;
        }
        .brane-root .inspector-big-slider-fill {
            height: 100%;
            border-radius: 4px;
            position: absolute;
            left: 0; top: 0;
            pointer-events: none;
        }
        .brane-root .inspector-big-slider-thumb {
            position: absolute;
            width: 18px; height: 18px;
            border-radius: 50%;
            top: 50%;
            transform: translate(-50%, -50%);
            cursor: pointer;
            box-shadow: 0 0 12px currentColor;
        }
        .brane-root .inspector-reset {
            background: rgba(0, 229, 255, 0.08);
            border: 1px solid rgba(0, 229, 255, 0.2);
            border-radius: 4px;
            color: rgba(0, 229, 255, 0.6);
            font-family: 'JetBrains Mono', 'SF Mono', Menlo, Monaco, 'Courier New', monospace;
            font-size: 9px;
            text-transform: uppercase;
            letter-spacing: 1px;
            padding: 5px 10px;
            cursor: pointer;
            width: 100%;
        }
        .brane-root .inspector-reset:hover {
            background: rgba(0, 229, 255, 0.15);
            color: #00e5ff;
        }
`;

export function mount(element, options = {}) {
    if (!element) throw new Error('mount(element): target element is required');
    const doc = element.ownerDocument;
    const abortController = new AbortController();
    const { signal } = abortController;

    const root = doc.createElement('div');
    root.className = 'brane-root';

    const styleEl = doc.createElement('style');
    styleEl.textContent = BRANE_STYLES;
    root.appendChild(styleEl);

    const canvasHost = doc.createElement('div');
    canvasHost.className = 'brane-canvas-host';
    root.appendChild(canvasHost);

    const inspectorEl = doc.createElement('div');
    inspectorEl.className = 'brane-inspector';
    inspectorEl.innerHTML = `
        <div class="inspector-header">
            <span class="inspector-title">Parameter</span>
            <button class="inspector-close">×</button>
        </div>
        <div class="inspector-body">
            <div class="inspector-big-slider-track">
                <div class="inspector-big-slider-fill"></div>
                <div class="inspector-big-slider-thumb"></div>
            </div>
            <div class="inspector-row">
                <span class="inspector-label">val</span>
                <input class="inspector-val-input inspector-value-input" type="number" step="any">
            </div>
            <div class="inspector-row">
                <span class="inspector-label">min</span>
                <input class="inspector-min-input inspector-value-input" type="number" step="any">
                <span class="inspector-label" style="width:24px;text-align:center">max</span>
                <input class="inspector-max-input inspector-value-input" type="number" step="any">
            </div>
            <button class="inspector-reset">reset to default</button>
        </div>
    `;
    root.appendChild(inspectorEl);

    const controlsEl = doc.createElement('div');
    controlsEl.className = 'brane-controls';
    root.appendChild(controlsEl);

    element.appendChild(root);

    const sched = options._scheduler || {
        requestAnimationFrame: (cb) => requestAnimationFrame(cb),
        cancelAnimationFrame: (id) => cancelAnimationFrame(id),
        now: () => performance.now(),
    };

    const oscPrefix = (options.oscPrefix || '/brane').replace(/\/+$/, '') || '/brane';
    let suppressControlEcho = 0;
    function emitControlChange(id, value) {
        if (suppressControlEcho > 0 || typeof options.onControlChange !== 'function') return;
        const desc = resolveControlDescriptor(id, oscPrefix);
        const suffix = desc ? desc.address.replace(/^\/brane\//, '') : id;
        options.onControlChange({
            id: desc ? desc.id : id,
            address: `${oscPrefix}/${suffix}`,
            value,
        });
    }

    const keyTarget = options.keyboardTarget || root;
    if (!options.keyboardTarget) {
        root.tabIndex = 0;
        root.addEventListener('pointerdown', () => {
            if (typeof root.focus === 'function') root.focus({ preventScroll: true });
        }, { signal });
    }

    const getWidth = () => root.clientWidth || 800;
    const getHeight = () => root.clientHeight || 600;

    let running = true;
    let disposed = false;
    let rafId = null;
    let ownsAudioContext = false;

    function ensureAudioContext(ctxOpts) {
        if (!audioContext) {
            if (options.audioContext) {
                audioContext = options.audioContext;
                ownsAudioContext = false;
            } else {
                const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
                audioContext = ctxOpts ? new AC(ctxOpts) : new AC();
                ownsAudioContext = true;
            }
        }
        return audioContext;
    }

        // Initialize Mapping Engine synchronously from bundled default curves
        const mapper = createMappingCurveEngine();

        // Scene setup with Harold's midnight alaska aesthetic
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x0a0e27);

        const camera = new THREE.PerspectiveCamera(
            75,
            getWidth() / getHeight(),
            0.01,
            5000
        );
        // Front-on view: centered so L=left R=right, low angle, near edge sits at screen bottom
        camera.position.set(0, 45, 155);
        camera.lookAt(0, 0, 0);

        const renderer = typeof options._createRenderer === 'function'
            ? options._createRenderer({ antialias: true, canvas: doc.createElement('canvas') })
            : new THREE.WebGLRenderer({
                antialias: true,
                canvas: doc.createElement('canvas')
            });
        // Preserve Midnight Alaska (#0a0e27) and shader sweep identically across Three r150 and r155+/0.184+
        if ('outputColorSpace' in renderer && THREE.LinearSRGBColorSpace) {
            renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        }
        renderer.setSize(getWidth(), getHeight());
        canvasHost.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.target.set(0, 0, 0);

        // ─── Camera views ───
        const CAMERA_VIEWS = [
            { id: 'front',   name: 'Front',       pos: [0, 45, 155],   target: [0, 0, 0] },
            { id: 'top',     name: "God's Eye",   pos: [0, 140, 0.01], target: [0, 0, 0] },
            { id: 'horizon', name: 'Low Horizon', pos: [0, 14, 150],   target: [0, 0, 0] },
            { id: 'corner',  name: 'Corner',      pos: [130, 90, 130], target: [0, 0, 0] },
            { id: 'side',    name: 'Side',        pos: [170, 35, 0],   target: [0, 0, 0] }
        ];
        let cameraViewIndex = 0;
        let cameraTween = null; // { fromPos, toPos, fromTarget, toTarget, start, dur }
        function setCameraView(index, instant = false) {
            cameraViewIndex = ((index % CAMERA_VIEWS.length) + CAMERA_VIEWS.length) % CAMERA_VIEWS.length;
            const v = CAMERA_VIEWS[cameraViewIndex];
            const toPos = new THREE.Vector3(...v.pos), toTarget = new THREE.Vector3(...v.target);
            if (instant) {
                cameraTween = null;
                camera.position.copy(toPos);
                controls.target.copy(toTarget);
                controls.update();
            } else {
                cameraTween = {
                    fromPos: camera.position.clone(),
                    toPos,
                    fromTarget: controls.target.clone(),
                    toTarget,
                    start: performance.now(),
                    dur: 700
                };
            }
            if (typeof setTileLabel === 'function') setTileLabel('camera-view', `View: ${v.name}`);
            if (typeof setCameraMove === 'function' && cameraMoveIndex !== 0) setCameraMove(0);
            return v;
        }
        function cycleCameraView() { return setCameraView(cameraViewIndex + 1); }
        function stepCameraTween(now) {
            if (!cameraTween) return;
            const t = Math.min(1, (now - cameraTween.start) / cameraTween.dur);
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
            camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, e);
            controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, e);
            if (t >= 1) cameraTween = null;
        }
        controls.addEventListener('start', () => {
            cameraTween = null;
            if (typeof setCameraMove === 'function' && cameraMoveIndex !== 0) setCameraMove(0);
        });

        // ─── Cinematic camera moves ───
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        const smoothEase = (u) => u * u * (3 - 2 * u);
        const CAMERA_MOVES = [
            { id: 'free', name: 'Free', apply: null },
            {
                id: 'orbit',
                name: 'Slow Orbit',
                apply: (t) => {
                    const a = (2 * Math.PI * t) / 60;
                    return { pos: [170 * Math.sin(a), 55, 170 * Math.cos(a)], target: [0, 0, 0] };
                }
            },
            {
                id: 'rise',
                name: "Rise to God's Eye",
                apply: (t, T) => {
                    const u = smoothEase(clamp01(t / Math.max(0.001, T)));
                    const r = 151 + (140 - 151) * u;
                    const theta = 1.477 + (0.0001 - 1.477) * u;
                    return { pos: [0, r * Math.cos(theta), r * Math.sin(theta)], target: [0, 0, 0] };
                }
            },
            {
                id: 'push',
                name: 'Push In',
                apply: (t, T) => {
                    const u = smoothEase(clamp01(t / Math.max(0.001, T)));
                    return { pos: [0, 80 + (22 - 80) * u, 240 + (70 - 240) * u], target: [0, 0, 0] };
                }
            },
            {
                id: 'drift',
                name: 'Drift Across',
                apply: (t, T) => {
                    const u = clamp01(t / Math.max(0.001, T));
                    return { pos: [-170 + 340 * u, 18, 110], target: [-40 + 80 * u, 0, 0] };
                }
            },
            {
                id: 'spiral',
                name: 'Spiral Down',
                apply: (t, T) => {
                    const u = smoothEase(clamp01(t / Math.max(0.001, T)));
                    const a = 1.5 * Math.PI * u;
                    const r = 40 + 125 * u;
                    const h = 150 - 134 * u;
                    return { pos: [r * Math.sin(a), h, r * Math.cos(a)], target: [0, 0, 0] };
                }
            }
        ];
        let cameraMoveIndex = 0;
        let cameraMoveStartMs = 0;
        function setCameraMove(index) {
            cameraMoveIndex = ((index % CAMERA_MOVES.length) + CAMERA_MOVES.length) % CAMERA_MOVES.length;
            cameraMoveStartMs = performance.now();
            if (cameraMoveIndex !== 0) cameraTween = null;
            const move = CAMERA_MOVES[cameraMoveIndex];
            if (typeof setTileLabel === 'function') setTileLabel('camera-move', `Move: ${move.name}`);
            return move;
        }
        function cycleCameraMove() { return setCameraMove(cameraMoveIndex + 1); }
        function applyCameraMove(nowMs) {
            const move = CAMERA_MOVES[cameraMoveIndex];
            if (!move || !move.apply) return;
            let t, T;
            if (replay && replay.active) {
                t = Math.max(0, (nowMs - replay.startMs) / 1000);
                T = Math.max(0.001, replay.take.duration || 1);
            } else {
                t = Math.max(0, (nowMs - cameraMoveStartMs) / 1000);
                T = 45;
            }
            const pose = move.apply(t, T);
            camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
            controls.target.set(pose.target[0], pose.target[1], pose.target[2]);
        }

        // Performance report (press Shift+P to log report)
        const perfLog = { frames: [], spikes: [], startTime: performance.now() };
        function logFrame(dt) {
            perfLog.frames.push(dt);
            if (perfLog.frames.length > 600) perfLog.frames.shift();
            if (dt > 33) perfLog.spikes.push({ time: (performance.now() - perfLog.startTime) / 1000, dt: dt.toFixed(1) });
            if (perfLog.spikes.length > 100) perfLog.spikes.shift();
        }
        let lastFrameTime = performance.now();

        keyTarget.addEventListener('keydown', (e) => {
            if (e.target && e.target.tagName === 'INPUT') return;
            if (e.key === 'P' && e.shiftKey) {
                const avg = perfLog.frames.reduce((a, b) => a + b, 0) / Math.max(1, perfLog.frames.length);
                const max = perfLog.frames.length ? Math.max(...perfLog.frames) : 0;
                const min = perfLog.frames.length ? Math.min(...perfLog.frames) : 0;
                console.log('=== PERF REPORT ===');
                console.log(`Frames sampled: ${perfLog.frames.length}`);
                console.log(`Avg frame: ${avg.toFixed(1)}ms (${avg > 0 ? (1000/avg).toFixed(0) : 0} FPS)`);
                console.log(`Min: ${min.toFixed(1)}ms  Max: ${max.toFixed(1)}ms`);
                console.log(`Spikes (>33ms): ${perfLog.spikes.length}`);
                console.log(`Grid: ${gridSize}x${gridSize}, Actuators: ${actuators.length}, Collectors: ${collectors.length}`);
                console.log('===================');
            }
        }, { signal });

        // Neutral lighting so chosen sphere colors stay true alongside midnight background
        // Three r155+ removed legacy light units (dividing Phong diffuse by PI), so scale cleanly on newer Three builds
        const lightUnitScale = (Number.parseInt(THREE.REVISION, 10) >= 155) ? Math.PI : 1;
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.48 * lightUnitScale);
        scene.add(ambientLight);

        const directionalLight = new THREE.DirectionalLight(0xe2f1ff, 0.68 * lightUnitScale);
        directionalLight.position.set(100, 100, 50);
        scene.add(directionalLight);

        // 3D Membrane
        let gridSize = 150;
        const membraneSize = 200;
        let geometry = new THREE.PlaneGeometry(membraneSize, membraneSize, gridSize, gridSize);

        // Colour palettes for the membrane: height maps to colour.
        // t = 0 is the lowest point, 0.5 is rest (flat), 1 the highest.
        // 'spectrum' is the original HSL sweep; the rest are 5 colour stops.
        const PALETTES = [
            { id: 'spectrum', name: 'Spectrum', spectrum: true },
            { id: 'bw',       name: 'Black & white', stops: ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'] },
            { id: 'updown',   name: 'Up / down',     stops: ['#1d4ed8', '#93c5fd', '#f5f5f5', '#fca5a5', '#b91c1c'] },
            { id: 'heat',     name: 'Heat',          stops: ['#000000', '#7f1d1d', '#ea580c', '#facc15', '#ffffff'] },
            { id: 'ice',      name: 'Ice',           stops: ['#020617', '#1e3a8a', '#0891b2', '#a5f3fc', '#ffffff'] },
            { id: 'viridis',  name: 'Viridis',       stops: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] },
        ];
        let paletteIndex = 0;
        function paletteStopsVec3(pal) {
            const stops = pal.stops || ['#000000', '#000000', '#000000', '#000000', '#000000'];
            return stops.map(h => new THREE.Color(h));
        }
        function paletteCss(pal) {
            if (pal.spectrum) {
                // same sweep as the shader: hue 0.125 → 0.875 through cyan at rest
                const hs = [0, 0.25, 0.5, 0.75, 1].map(t => (0.5 + (t - 0.5) * 0.75) * 360);
                return `linear-gradient(90deg, ${hs.map(h => `hsl(${h},100%,50%)`).join(',')})`;
            }
            return `linear-gradient(90deg, ${pal.stops.join(',')})`;
        }

        // Custom shader material for Harold's aesthetic
        const material = new THREE.ShaderMaterial({
            uniforms: {
                time: { value: 0 },
                waveHeight: { value: 20.0 },
                opacity: { value: 1.0 },
                useSpectrum: { value: 1.0 },
                stops: { value: paletteStopsVec3(PALETTES[0]) }
            },
            vertexShader: `
                varying vec3 vNormal;
                varying vec3 vPosition;
                varying float vHeight;

                void main() {
                    vPosition = position;
                    vHeight = position.z;
                    vNormal = normal;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform float opacity;
                uniform float time;
                uniform float useSpectrum;
                uniform vec3 stops[5];

                varying vec3 vNormal;
                varying vec3 vPosition;
                varying float vHeight;

                vec3 hsl2rgb(float h, float s, float l) {
                    vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
                    return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
                }

                void main() {
                    float t = (vHeight + 10.0) / 20.0;
                    t = clamp(t, 0.0, 1.0);

                    // Full spectrum sweep centered on cyan at rest (height=0, t=0.5)
                    vec3 color;
                    if (useSpectrum > 0.5) {
                        float hue = mod(0.5 + (t - 0.5) * 0.75, 1.0);
                        color = hsl2rgb(hue, 1.0, 0.5);
                    } else {
                        float x = t * 4.0;
                        if (x < 1.0)      color = mix(stops[0], stops[1], x);
                        else if (x < 2.0) color = mix(stops[1], stops[2], x - 1.0);
                        else if (x < 3.0) color = mix(stops[2], stops[3], x - 2.0);
                        else              color = mix(stops[3], stops[4], x - 3.0);
                    }

                    vec3 lightDir = normalize(vec3(1.0, 1.0, 1.0));
                    float diff = max(dot(vNormal, lightDir), 0.0);
                    color *= (0.7 + diff * 0.3);

                    gl_FragColor = vec4(color, opacity);
                }
            `,
            transparent: false,
            side: THREE.DoubleSide,
            wireframe: true,
            depthWrite: true,
            depthTest: true
        });

        let membrane = new THREE.Mesh(geometry, material);
        membrane.rotation.x = -Math.PI / 2;
        scene.add(membrane);

        // Zoom toward the pointer (capture phase intercepts wheel before r150 OrbitControls)
        const zoomRaycaster = new THREE.Raycaster();
        const zoomNdc = new THREE.Vector2();
        const zoomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        function zoomAtPointer(clientX, clientY, deltaY, deltaMode = 0, ctrlKey = false) {
            const rect = renderer.domElement.getBoundingClientRect();
            zoomNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            zoomNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
            zoomRaycaster.setFromCamera(zoomNdc, camera);
            let P = null;
            const hits = zoomRaycaster.intersectObject(membrane);
            if (hits.length) P = hits[0].point.clone();
            if (!P) {
                const q = new THREE.Vector3();
                if (zoomRaycaster.ray.intersectPlane(zoomPlane, q)) P = q;
            }
            if (!P) P = controls.target.clone();
            let dy = deltaY;
            if (deltaMode === 1) dy *= 33;
            else if (deltaMode === 2) dy *= 400;
            const s = Math.exp(dy * (ctrlKey ? 0.01 : 0.0015));
            const newPos = P.clone().add(camera.position.clone().sub(P).multiplyScalar(s));
            const newTarget = P.clone().add(controls.target.clone().sub(P).multiplyScalar(s));
            const dist = newPos.distanceTo(newTarget);
            if (dist < 5 || dist > 800) return false;
            cameraTween = null;
            if (typeof setCameraMove === 'function' && cameraMoveIndex !== 0) setCameraMove(0);
            camera.position.copy(newPos);
            controls.target.copy(newTarget);
            controls.update();
            return true;
        }
        canvasHost.addEventListener('wheel', (e) => {
            e.preventDefault();
            e.stopPropagation();
            zoomAtPointer(e.clientX, e.clientY, e.deltaY, e.deltaMode, e.ctrlKey);
        }, { capture: true, passive: false, signal });

        // Physics Engine Integration
        const physics = new MembranePhysics({
            gridSize: gridSize,
            membraneSize: membraneSize,
            waveSpeed: 0.193,
            damping: 0.02217,
            boundaryType: 'fixed'
        });
        const rawPhysicsReset = physics.reset.bind(physics);
        let physicsResetCount = 0;
        physics.reset = () => {
            physicsResetCount++;
            rawPhysicsReset();
        };

        // Scoped parameter state for this mounted instance
        const params = {
            waveSpeed: physics.waveSpeed,
            damping: physics.damping,
            actuatorGain: 15.0, // Midpoint of 0..30 slider range
            ballOpacity: 0.68,
            gridResolution: 150
        };

        function initializeArrays() {
            physics.initializeArrays();
        }

        // Actuator and Collector system
        // Note: we just use params.actuatorGain above instead of a duplicate local variable
        let actuators = [];
        let collectors = [];
        let nextActuatorId = 1;
        let audioEnabled = false;
        let demoMode = false;
        let audioContext = null;
        let audioAnalyser = null;
        let audioDataArray = null;
        let audioStream = null;

        // Stereo channel analysers
        let leftAnalyser = null;
        let rightAnalyser = null;
        let leftAudioData = null;
        let rightAudioData = null;

        // Audio file playback
        let audioElement = null;
        let audioFileMode = false;
        let audioElementSource = null; // Track if we've created source

        // Tab audio capture
        let tabAudioActive = false;
        
        // Microphone Input
        let micInput = null;
        let micActive = false;

        // Demo loops (kick first as the clearest transient probe for the membrane)
        // Static URL literals so Vite / Rollup web builds (e.g. Exoskeleton on Cloudflare Pages) bundle the WAV assets automatically
        let loopAudioElement = null;
        let loopAudioSource = null; // Track if we've created source
        let currentLoopIndex = 0;
        const demoLoops = ['kick.wav', 'drums.wav', 'snare.wav', 'bass.wav'];
        const DEMO_LOOP_URLS = {
            'kick.wav': new URL('../../demo-loops/kick.wav', import.meta.url).href,
            'drums.wav': new URL('../../demo-loops/drums.wav', import.meta.url).href,
            'snare.wav': new URL('../../demo-loops/snare.wav', import.meta.url).href,
            'bass.wav': new URL('../../demo-loops/bass.wav', import.meta.url).href,
        };

        // Actuator ball color palette
        const BALL_COLORS = [
            { id: 'ruby',     name: 'Ruby',     hex: '#ff3b5c' },
            { id: 'amber',    name: 'Amber',    hex: '#ffb020' },
            { id: 'cyan',     name: 'Cyan',     hex: '#00e5ff' },
            { id: 'violet',   name: 'Violet',   hex: '#c084fc' },
            { id: 'emerald',  name: 'Emerald',  hex: '#10b981' },
            { id: 'pearl',    name: 'Pearl',    hex: '#f8fafc' },
            { id: 'obsidian', name: 'Obsidian', hex: '#334155' },
            { id: 'auto',     name: 'By Size',  hex: null }
        ];
        let ballColorIndex = 0;

        // Audio output for collectors
        let outputContext = null;
        let outputProcessor = null;
        let audioOutputEnabled = false;

        // Waveform visualizer state
        let visualizerAnalyser = null;
        let visualizerAnimationId = null;

        // Coupling modes for 2D curved sphere-surface interaction
        const COUPLING_MODES = [
            { id: 'bonded', label: 'Bonded', badge: 'BND', desc: 'Bonded driver (contact pad bonded + rigid 3D sphere)' },
            { id: 'glue',   label: 'Glue',   badge: 'GLU', desc: 'Viscoelastic glue layer (compliant, tearable matter)' },
            { id: 'mallet', label: 'Mallet', badge: 'MLT', desc: 'One-way mallet (strikes down, lifts free into air)' },
            { id: 'force',  label: 'Force',  badge: 'FRC', desc: 'Soft Gaussian force field (contactless)' }
        ];
        let couplingModeIndex = 0;

        // Boundary / edge modes
        const BOUNDARY_MODES = [
            { id: 'fixed',    label: 'Edges: Fixed', badge: 'FIX', desc: 'Clamped edges (waves reflect off rigid frame)' },
            { id: 'free',     label: 'Edges: Free',  badge: 'FRE', desc: 'Unclamped free edges (zero frame tension)' },
            { id: 'infinite', label: 'Edges: Open',  badge: 'OPN', desc: 'Open absorbing edges (waves leave sheet)' }
        ];
        let boundaryModeIndex = 0;
        let labelsVisible = false;

        // Host AudioNode input (Exoskeleton / shared Web Audio graph)
        let externalInputNode = null;
        let externalInputAdapter = null;
        let externalInputSplitter = null;
        let externalInputActive = false;

        function ensureAnalysers() {
            const ctx = ensureAudioContext();
            if (!leftAnalyser || !rightAnalyser) {
                leftAnalyser = ctx.createAnalyser();
                leftAnalyser.fftSize = 256;
                leftAnalyser.smoothingTimeConstant = 0.3;
                rightAnalyser = ctx.createAnalyser();
                rightAnalyser.fftSize = 256;
                rightAnalyser.smoothingTimeConstant = 0.3;
                leftAudioData = new Float32Array(leftAnalyser.fftSize);
                rightAudioData = new Float32Array(rightAnalyser.fftSize);
            }
            return { leftAnalyser, rightAnalyser };
        }

        function setInput(nextInput) {
            if (externalInputNode && externalInputAdapter) {
                try { externalInputNode.disconnect(externalInputAdapter); } catch {}
            }
            if (externalInputAdapter) {
                try { externalInputAdapter.disconnect(); } catch {}
                externalInputAdapter = null;
            }
            if (externalInputSplitter) {
                try { externalInputSplitter.disconnect(); } catch {}
                externalInputSplitter = null;
            }
            externalInputNode = nextInput || null;
            externalInputActive = Boolean(externalInputNode);
            if (externalInputNode) {
                const ctx = ensureAudioContext();
                ensureAnalysers();
                externalInputAdapter = ctx.createGain();
                externalInputAdapter.gain.value = 1;
                externalInputAdapter.channelCount = 2;
                externalInputAdapter.channelCountMode = 'explicit';
                externalInputAdapter.channelInterpretation = 'speakers';
                externalInputSplitter = ctx.createChannelSplitter(2);
                externalInputNode.connect(externalInputAdapter);
                externalInputAdapter.connect(externalInputSplitter);
                externalInputSplitter.connect(leftAnalyser, 0);
                externalInputSplitter.connect(rightAnalyser, 1);
                audioEnabled = true;
                demoMode = false;
            } else if (!tabAudioActive && !micActive && !audioFileMode && (!loopAudioElement || loopAudioElement.paused)) {
                audioEnabled = false;
            }
            if (tilesConfig) updateToggleStates();
            return externalInputNode;
        }

        // 64-tap normalized Hann window for zero-DC sub-frame audio signal extraction
        const HANN64 = new Float64Array(64);
        {
            let hannSum = 0;
            for (let i = 0; i < 64; i++) {
                const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / 63));
                HANN64[i] = w;
                hannSum += w;
            }
            for (let i = 0; i < 64; i++) HANN64[i] /= hannSum;
        }

        // Actuator class — curved sphere surface coupled directly to full-resolution grid
        class Actuator {
            constructor(x, y, channel = 'mono') {
                this.id = nextActuatorId++;
                this.x = x;
                this.y = y;
                this.updateGridCoords();
                this.channel = channel;
                this.gain = 1.0;
                this.visual = null;
                this.demoPhase = Math.random() * Math.PI * 2;

                // Visual and physical properties
                this.currentAmplitude = 0;
                this.smoothedDisp = 0;
                this.prevDisp = 0;
                this.lastDisplacement = 0;
                this.glueState = null;
                this.baseSize = 2.0;
                this.autoColor = new THREE.Color();
                this.baseColor = new THREE.Color();

                // Deterministic sphere size from position (15-50mm -> 4.5-8.5 world units)
                const seed = Math.abs(x * y * 1000);
                const randomSize = 15 + (seed % 35);
                this.worldRadius = 4.5 + ((randomSize - 15) / 35) * 4.0;

                if (mapper) {
                    const freq = mapper.sizeToFrequency(randomSize);
                    const hue = mapper.frequencyToColor(freq);
                    this.autoColor.setHSL(hue / 360, 1.0, 0.5);
                } else {
                    if (channel === 'left') this.autoColor.setHex(0xff00ff);
                    else if (channel === 'right') this.autoColor.setHex(0x00ffff);
                    else this.autoColor.setHex(0xffff00);
                }
                this.baseColor.copy(this.resolveColor());
            }

            resolveColor() {
                const entry = BALL_COLORS[ballColorIndex];
                return entry && entry.hex ? new THREE.Color(entry.hex) : this.autoColor.clone();
            }

            applyBallStyle() {
                this.baseColor.copy(this.resolveColor());
                if (this.visual && this.visual.material) {
                    this.visual.material.color.copy(this.baseColor);
                    this.visual.material.emissive.copy(this.baseColor);
                }
            }

            updateGridCoords() {
                this.gridXf = ((this.y + membraneSize / 2) / membraneSize) * gridSize;
                this.gridYf = ((this.x + membraneSize / 2) / membraneSize) * gridSize;
                this.gridX = Math.max(0, Math.min(gridSize, Math.round(this.gridXf)));
                this.gridY = Math.max(0, Math.min(gridSize, Math.round(this.gridYf)));
                this.glueState = null;
            }

            apply(recordedDisp) {
                let targetDisp = 0;
                let isDemo = false;

                if (recordedDisp !== undefined) {
                    targetDisp = recordedDisp;
                } else if (demoMode) {
                    isDemo = true;
                    const t = performance.now() * 0.001;
                    targetDisp = Math.sin(t * 2.2 + this.demoPhase) * 0.42 * (params.actuatorGain / 15.0);
                } else if (audioEnabled && leftAudioData && rightAudioData) {
                    let sum = 0;
                    const lenL = leftAudioData.length;
                    const start = Math.max(0, lenL - 64);
                    const count = lenL - start;

                    if (this.channel === 'left') {
                        for (let i = 0; i < count; i++) sum += leftAudioData[start + i] * HANN64[i];
                    } else if (this.channel === 'right') {
                        const startR = Math.max(0, rightAudioData.length - 64);
                        const countR = rightAudioData.length - startR;
                        for (let i = 0; i < countR; i++) sum += rightAudioData[startR + i] * HANN64[i];
                    } else {
                        for (let i = 0; i < count; i++) {
                            sum += 0.5 * (leftAudioData[start + i] + rightAudioData[start + i]) * HANN64[i];
                        }
                    }

                    targetDisp = sum * 0.35 * params.actuatorGain;
                }

                const disp = Math.abs(targetDisp) < 1e-7 ? 0 : targetDisp;
                const dispVel = disp - this.prevDisp;
                this.prevDisp = disp;
                this.lastDisplacement = disp;

                const targetAmp = Math.min(1.0, Math.abs(disp) * 2.0);
                this.currentAmplitude += (targetAmp - this.currentAmplitude) * 0.2;

                if (this.gridX >= 0 && this.gridX <= gridSize &&
                    this.gridY >= 0 && this.gridY <= gridSize) {
                    const radiusCells = this.worldRadius / (membraneSize / gridSize);
                    const modeId = COUPLING_MODES[couplingModeIndex].id;
                    this.glueState = physics.applySphereCoupling({
                        gridX: this.gridXf,
                        gridY: this.gridYf,
                        radiusCells,
                        displacement: disp,
                        velocity: dispVel,
                        mode: modeId,
                        waveHeight: material.uniforms.waveHeight.value,
                        glueState: this.glueState
                    });
                }
            }

            updateVisual() {
                if (!this.visual) return;

                const waveH = material.uniforms.waveHeight.value;
                const modeId = COUPLING_MODES[couplingModeIndex].id;
                const memHeight = physics.getHeightAt(this.gridX, this.gridY);

                if (modeId === 'mallet' || modeId === 'bonded') {
                    this.visual.position.y = this.worldRadius + this.lastDisplacement * waveH;
                } else {
                    this.visual.position.y = this.worldRadius + memHeight * waveH;
                }

                const baseOp = Math.max(0, Math.min(1, Number(params.ballOpacity)));
                if (baseOp <= 0.005) {
                    this.visual.material.opacity = 0;
                    this.visual.material.visible = false;
                } else {
                    this.visual.material.visible = true;
                    this.visual.material.opacity = Math.min(1.0, baseOp * (0.85 + this.currentAmplitude * 0.15));
                    this.visual.material.depthWrite = baseOp >= 0.99;
                }
            }
        }

        // Collector class - samples membrane to produce audio
        class Collector {
            constructor(x, y, config = {}) {
                this.x = x;
                this.y = y;
                this.gridX = Math.round(((y + membraneSize/2) / membraneSize) * gridSize);
                this.gridY = Math.round(((x + membraneSize/2) / membraneSize) * gridSize);

                // Universal settings
                this.mode = config.mode || 'velocity';  // 'displacement', 'velocity', 'acceleration'
                this.gain = config.gain || 50.0;  // Increased from 5.0
                this.name = config.name || 'collector';
                this.channel = config.channel || 'mono'; // 'left', 'right', 'mono'
                this.visual = null;

                // For debugging
                this.lastSample = 0;
                this.peakLevel = 0;
            }

            sample() {
                let signal = 0;

                // Read membrane state based on mode
                if (this.gridX >= 0 && this.gridX <= gridSize &&
                    this.gridY >= 0 && this.gridY <= gridSize) {

                    switch(this.mode) {
                        case 'displacement':
                            signal = physics.heights[this.gridX][this.gridY];
                            break;
                        case 'velocity':
                            signal = physics.velocities[this.gridX][this.gridY];
                            break;
                        case 'acceleration':
                            // TODO: compute from velocity derivative
                            signal = physics.velocities[this.gridX][this.gridY];
                            break;
                    }
                }

                // Apply gain
                signal *= this.gain;

                // Clamp to audio range
                signal = Math.max(-1.0, Math.min(1.0, signal));

                // Track for visualization
                this.lastSample = signal;
                this.peakLevel = Math.max(this.peakLevel * 0.99, Math.abs(signal));

                return signal;
            }
        }

        function setTileLabel(id, text) {
            const el = controlsEl.querySelector(`.brane-tile-${id} .tile-label`);
            if (el) el.textContent = text;
        }

        function updateMeshFromPhysics() {
            const heights = physics.heights;
            const positions = membrane.geometry.attributes.position.array;
            const waveH = material.uniforms.waveHeight.value;
            for (let i = 0; i <= gridSize; i++) {
                for (let j = 0; j <= gridSize; j++) {
                    const index = (i * (gridSize + 1) + j) * 3 + 2;
                    positions[index] = heights[i][j] * waveH;
                }
            }
            membrane.geometry.attributes.position.needsUpdate = true;
            membrane.geometry.computeVertexNormals();
        }

        // Helper functions for membrane operations
        function calmMembrane() {
            physics.reset();
            updateMeshFromPhysics();
        }

        function resetMembrane() {
            calmMembrane();
        }

        function stopAndClearAll() {
            if (typeof stopReplay === 'function') stopReplay();
            if (typeof isRecording !== 'undefined' && isRecording && typeof stopRecording === 'function') stopRecording();
            demoMode = false;
            if (loopAudioElement) {
                loopAudioElement.pause();
                loopAudioElement.currentTime = 0;
            }
            currentLoopIndex = 0;
            if (audioElement) {
                audioElement.pause();
                audioElement.currentTime = 0;
            }
            audioFileMode = false;
            if (tabAudioActive) {
                stopTabAudio();
            }
            if (micActive && micInput) {
                micInput.stop();
                micActive = false;
            }
            Object.keys(activeNotes).forEach(p => keyboardNoteOff(Number(p)));
            synthAllOff();
            audioEnabled = externalInputActive;
            if (leftAudioData) leftAudioData.fill(0);
            if (rightAudioData) rightAudioData.fill(0);
            physics.setFrozen(false);
            clearActuators();
            clearCollectors();
            physics.reset();
            updateMeshFromPhysics();
            setTileLabel('demo-loops', 'Demo: Kick');
            updateToggleStates();
        }

        function toggleDemo() {
            demoMode = !demoMode;
            if (demoMode) {
                audioEnabled = false;
                audioFileMode = false;
                if (audioElement) audioElement.pause();
                if (loopAudioElement && !loopAudioElement.paused) {
                    loopAudioElement.pause();
                    loopAudioElement.currentTime = 0;
                    currentLoopIndex = 0;
                    setTileLabel('demo-loops', 'Demo: Kick');
                }
            }
            updateToggleStates();
            emitControlChange('demoMode', demoMode);
        }

        function setLabelsVisible(next) {
            labelsVisible = Boolean(next);
            controlsEl.classList.toggle('labels-visible', labelsVisible);
            updateToggleStates();
            emitControlChange('labelsVisible', labelsVisible);
            return labelsVisible;
        }

        function toggleLabels() {
            return setLabelsVisible(!labelsVisible);
        }

        function setToolsHidden(hidden) {
            controlsHidden = Boolean(hidden);
            controlsEl.classList.toggle('tools-hidden', controlsHidden);
            if (controlsHidden && inspectorEl) {
                inspectorEl.classList.remove('visible');
            }
            const hideTile = controlsEl.querySelector('.brane-tile-hide-tools');
            if (hideTile) {
                const visual = hideTile.querySelector('.param-visual');
                if (visual && visual.button && visual.button.iconEl) {
                    visual.button.iconEl.innerHTML = renderIconSvg(controlsHidden ? 'eye-off' : 'eye', 20);
                }
            }
            setTileLabel('hide-tools', controlsHidden ? 'Show Tools' : 'Hide Tools');
            updateToggleStates();
            emitControlChange('controlsVisible', !controlsHidden);
            return controlsHidden;
        }

        function toggleToolsHidden() {
            return setToolsHidden(!controlsHidden);
        }

        function toggleFreeze() {
            physics.setFrozen(!physics.frozen);
            updateToggleStates();
            emitControlChange('frozen', physics.frozen);
        }

        function setCouplingIndex(index) {
            couplingModeIndex = ((index % COUPLING_MODES.length) + COUPLING_MODES.length) % COUPLING_MODES.length;
            actuators.forEach(a => { a.glueState = null; });
            const mode = COUPLING_MODES[couplingModeIndex];
            const btn = controlsEl.querySelector('.brane-tile-coupling .coupling-btn');
            if (btn && btn.iconEl) {
                btn.iconEl.innerHTML = renderCouplingSvg(mode.id, BALL_COLORS[ballColorIndex]);
            }
            setTileLabel('coupling', `Ball Edge: ${mode.label}`);
            emitControlChange('coupling', mode.id);
            return mode;
        }

        function cycleCoupling() {
            return setCouplingIndex(couplingModeIndex + 1);
        }

        function setBoundaryIndex(index) {
            boundaryModeIndex = ((index % BOUNDARY_MODES.length) + BOUNDARY_MODES.length) % BOUNDARY_MODES.length;
            const mode = BOUNDARY_MODES[boundaryModeIndex];
            physics.setBoundaryType(mode.id);
            const btn = controlsEl.querySelector('.brane-tile-boundary .boundary-btn');
            if (btn && btn.iconEl) {
                btn.iconEl.innerHTML = renderBoundarySvg(mode.id);
            }
            setTileLabel('boundary', mode.label);
            emitControlChange('boundary', mode.id);
            return mode;
        }

        function cycleBoundary() {
            return setBoundaryIndex(boundaryModeIndex + 1);
        }

        function setPaletteIndex(index) {
            paletteIndex = ((index % PALETTES.length) + PALETTES.length) % PALETTES.length;
            const pal = PALETTES[paletteIndex];
            material.uniforms.useSpectrum.value = pal.spectrum ? 1.0 : 0.0;
            material.uniforms.stops.value = paletteStopsVec3(pal);
            const btn = controlsEl.querySelector('.brane-tile-palette .palette-btn');
            if (btn && btn.paletteSwatch) {
                btn.paletteSwatch.style.background = paletteCss(pal);
            }
            setTileLabel('palette', `Color: ${pal.name}`);
            emitControlChange('palette', pal.id);
            return pal;
        }

        function cyclePalette() {
            return setPaletteIndex(paletteIndex + 1);
        }

        function ballColorTileHex(entry) {
            return entry.hex || '#38bdf8';
        }

        function ballColorSwatchCss(entry) {
            if (!entry.hex) {
                return 'conic-gradient(#ff3b5c, #ffb020, #10b981, #00e5ff, #c084fc, #ff3b5c)';
            }
            return `radial-gradient(circle at 32% 30%, #ffffff 0%, ${entry.hex} 48%, #090d16 100%)`;
        }

        const sliderRegistry = new Map();
        const synthSliderUpdaters = new Map();
        let syncSynthWaveUI = null;

        function applyTileAccent(tileEl, hex) {
            if (!tileEl) return;
            tileEl.style.setProperty('--tile-color', hex);
            tileEl.style.setProperty('--tile-rgb', hexToRgb(hex));
        }

        function refreshBallVisuals() {
            const entry = BALL_COLORS[ballColorIndex];
            const tileHex = ballColorTileHex(entry);
            actuators.forEach(a => a.applyBallStyle());
            updateMiniMembrane();

            const colorTile = controlsEl.querySelector('.brane-tile-ball-color');
            applyTileAccent(colorTile, tileHex);
            const btn = colorTile ? colorTile.querySelector('.ball-color-btn') : null;
            if (btn && btn.ballSwatch) {
                btn.ballSwatch.style.background = ballColorSwatchCss(entry);
                const visual = btn.parentElement;
                if (visual && visual.tileData) visual.tileData.color = tileHex;
            }
            setTileLabel('ball-color', `Ball: ${entry.name}`);

            // Update ball-opacity slider preview and thumb color
            const opSlider = sliderRegistry.get('ballOpacity');
            if (opSlider) opSlider.refreshColor(tileHex);

            // Update all ball placement & removal tiles
            const presetMap = [
                ['place-corners', 'corners'],
                ['place-center', 'center'],
                ['remove-balls', 'remove'],
            ];
            for (const [tid, kind] of presetMap) {
                const tEl = controlsEl.querySelector(`.brane-tile-${tid}`);
                if (!tEl) continue;
                applyTileAccent(tEl, tileHex);
                const v = tEl.querySelector('.param-visual');
                if (v && v.button && v.button.iconEl) {
                    v.button.iconEl.innerHTML = renderBallPresetSvg(kind, entry);
                    v.button.style.color = tileHex;
                    if (v.tileData) v.tileData.color = tileHex;
                }
            }

            // Update ball inside coupling diagram
            const cplBtn = controlsEl.querySelector('.brane-tile-coupling .coupling-btn');
            if (cplBtn && cplBtn.iconEl) {
                cplBtn.iconEl.innerHTML = renderCouplingSvg(COUPLING_MODES[couplingModeIndex].id, entry);
            }
        }

        function setBallColorIndex(index) {
            ballColorIndex = ((index % BALL_COLORS.length) + BALL_COLORS.length) % BALL_COLORS.length;
            const entry = BALL_COLORS[ballColorIndex];
            refreshBallVisuals();
            emitControlChange('ballColor', entry.id);
            return entry;
        }

        function cycleBallColor() {
            return setBallColorIndex(ballColorIndex + 1);
        }

        function exportHeightmap(download = true) {
            const size = gridSize + 1;
            const heights = physics.heights;
            let maxAbs = 0;
            for (let i = 0; i < size; i++) {
                for (let j = 0; j < size; j++) {
                    const a = Math.abs(heights[i][j]);
                    if (a > maxAbs) maxAbs = a;
                }
            }
            const range = maxAbs || 1;

            const canvas = doc.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx2d = canvas.getContext('2d');
            const imageData = ctx2d.createImageData(size, size);
            const data = imageData.data;

            for (let i = 0; i < size; i++) {
                for (let j = 0; j < size; j++) {
                    const h = heights[i][j];
                    const byte = Math.max(0, Math.min(255, Math.round(128 + (h / range) * 127)));
                    const px = (i * size + j) * 4;
                    data[px] = byte;
                    data[px + 1] = byte;
                    data[px + 2] = byte;
                    data[px + 3] = 255;
                }
            }
            ctx2d.putImageData(imageData, 0, 0);

            if (download) {
                const link = doc.createElement('a');
                link.download = `brane-heightmap-${Date.now()}.png`;
                link.href = canvas.toDataURL('image/png');
                link.click();
            }

            return canvas;
        }

        // Toggle wireframe — one job
        function toggleWireframe() {
            material.wireframe = !material.wireframe;
            updateToggleStates();
            emitControlChange('wireframe', material.wireframe);
        }

        // Rebuild mesh + physics at new grid resolution while preserving actors
        params.gridResolution = 150;
        let rebuildThrottle = null;
        function rebuildMesh(newSize) {
            newSize = Math.round(newSize);
            if (newSize === gridSize) return;
            gridSize = newSize;

            membrane.geometry.dispose();
            membrane.geometry = new THREE.PlaneGeometry(membraneSize, membraneSize, gridSize, gridSize);

            physics.setGridSize(gridSize);

            actuators.forEach(act => act.updateGridCoords());
            collectors.forEach(col => {
                col.gridX = Math.max(0, Math.min(gridSize, Math.round(((col.y + membraneSize / 2) / membraneSize) * gridSize)));
                col.gridY = Math.max(0, Math.min(gridSize, Math.round(((col.x + membraneSize / 2) / membraneSize) * gridSize)));
            });
            updateMiniMembrane();
        }

        function clearActuators() {
            actuators.forEach(act => {
                if (act.visual) scene.remove(act.visual);
            });
            actuators = [];
            updateMiniMembrane();
        }

        function clearCollectors() {
            collectors.forEach(col => {
                if (col.visual) scene.remove(col.visual);
            });
            collectors = [];
            updateMiniMembrane();
        }

        function placeCenterBall() {
            clearActuators();
            return addActuator(0, 0, 'mono');
        }

        function placeCornerBalls() {
            clearActuators();
            const e = membraneSize / 2;
            return [[-e, -e, 'left'], [e, -e, 'right'], [-e, e, 'left'], [e, e, 'right']]
                .map(([x, y, ch]) => addActuator(x, y, ch));
        }

        // Audio control wrappers for tiles
        function loadAudioFile() {
            initAudioFile();
            // Update will happen in initAudioFile callback
        }

        // Add actuator
        function addActuator(x, y, channel = 'mono', forcedId) {
            const actuator = new Actuator(x, y, channel);
            if (forcedId !== undefined) {
                actuator.id = forcedId;
                nextActuatorId = Math.max(nextActuatorId, forcedId + 1);
            }
            actuators.push(actuator);

            const sphereMat = new THREE.MeshPhongMaterial({
                color: actuator.baseColor.clone(),
                emissive: actuator.baseColor.clone(),
                emissiveIntensity: 0.35,
                shininess: 65,
                transparent: true,
                depthWrite: params.ballOpacity >= 0.99,
                opacity: params.ballOpacity
            });

            const indicator = new THREE.Mesh(
                new THREE.SphereGeometry(actuator.worldRadius, 24, 24),
                sphereMat
            );
            indicator.position.set(x, actuator.worldRadius, y);
            scene.add(indicator);
            actuator.visual = indicator;

            updateMiniMembrane();
            return actuator;
        }

        // Add collector
        function addCollector(x, y, config = {}) {
            const collector = new Collector(x, y, config);
            collectors.push(collector);

            // Green wireframe sphere to distinguish from actuators
            const color = config.channel === 'left' ? 0x00ff00 : (config.channel === 'right' ? 0x00ff88 : 0x00ff44);
            const indicator = new THREE.Mesh(
                new THREE.SphereGeometry(1.5, 16, 16),
                new THREE.MeshBasicMaterial({
                    color: color,
                    wireframe: true,
                    transparent: true,
                    opacity: 0.8
                })
            );
            indicator.position.set(x, 4, y); // Higher than actuators
            scene.add(indicator);
            collector.visual = indicator;

            updateMiniMembrane();
            console.log(`Added collector at (${x.toFixed(1)}, ${y.toFixed(1)}) - ${config.channel || 'mono'} - ${config.mode || 'velocity'}`);
            return collector;
        }

        // Initialize audio file playback
        function initAudioFile() {
            // Create hidden file input
            const input = doc.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*';

            input.onchange = (e) => {
                const file = e.target.files[0];
                if (!file) return;

                console.log('Loading audio file:', file.name);

                // Create audio element if needed
                if (!audioElement) {
                    audioElement = new Audio();
                    audioElement.loop = true;
                    audioElement.controls = false;
                }

                // Create or reuse audio context
                ensureAudioContext();

                // Create stereo analysers if needed
                if (!leftAnalyser) {
                    leftAnalyser = audioContext.createAnalyser();
                    leftAnalyser.fftSize = 256;
                    leftAnalyser.smoothingTimeConstant = 0.3;

                    rightAnalyser = audioContext.createAnalyser();
                    rightAnalyser.fftSize = 256;
                    rightAnalyser.smoothingTimeConstant = 0.3;

                    leftAudioData = new Float32Array(leftAnalyser.fftSize);
                    rightAudioData = new Float32Array(rightAnalyser.fftSize);
                }

                // Only create source once per element
                if (!audioElementSource) {
                    audioElementSource = audioContext.createMediaElementSource(audioElement);

                    // Create stereo splitter
                    const splitter = audioContext.createChannelSplitter(2);
                    audioElementSource.connect(splitter);
                    audioElementSource.connect(audioContext.destination);

                    splitter.connect(leftAnalyser, 0);
                    splitter.connect(rightAnalyser, 1);
                }

                // Load new file
                const url = URL.createObjectURL(file);
                audioElement.src = url;
                audioElement.play();

                audioFileMode = true;
                audioEnabled = true;
                demoMode = false;

                console.log('Audio file loaded and playing:', file.name);
            };

            input.click();
        }

        // Tab audio capture
        async function toggleMic() {
            ensureAudioContext({ sampleRate: 48000 });

            if (audioContext.state === 'suspended') {
                await audioContext.resume();
            }
            
            // Initialize mic helper if needed
            if (!micInput) {
                micInput = new MicrophoneInput(audioContext);
                
                // If we already have analysers, use them
                if (leftAnalyser && rightAnalyser) {
                    micInput.analyserL = leftAnalyser;
                    micInput.analyserR = rightAnalyser;
                }
            }

            if (!micActive) {
                try {
                    await micInput.start();
                    micActive = true;
                    audioEnabled = true;
                    
                    // If we didn't have analysers before, grab them from micInput
                    // Note: MicrophoneInput.js will create them if we passed null
                    if (!leftAnalyser || !rightAnalyser) {
                        leftAnalyser = micInput.analyserL;
                        rightAnalyser = micInput.analyserR;
                        
                        // Alloc buffers
                        leftAudioData = new Float32Array(leftAnalyser.fftSize);
                        rightAudioData = new Float32Array(rightAnalyser.fftSize);
                    }
                    
                    console.log('Microphone input started');
                } catch (e) {
                    console.error('Failed to start mic', e);
                    alert('Could not access microphone: ' + e.message);
                }
            } else {
                micInput.stop();
                micActive = false;
                
                // If no other audio sources, disable processing
                if (!tabAudioActive && !audioFileMode && !demoMode) {
                    // audioEnabled = false; // Keep enabled to avoid glitching
                }
                console.log('Microphone input stopped');
            }
            
            updateToggleStates();
        }

        async function captureTabAudio() {
            // If already active, stop it
            if (tabAudioActive) {
                stopTabAudio();
                return;
            }

            try {
                console.log('Requesting tab audio capture...');

                // Check browser support
                if (!navigator.mediaDevices) {
                    throw new Error('MediaDevices API not available. Try:\n- Accessing via localhost (not remote host)\n- Using HTTPS instead of HTTP');
                }
                if (!navigator.mediaDevices.getDisplayMedia) {
                    throw new Error('getDisplayMedia not available. This usually means:\n- You need to access via localhost (Chrome blocks this on remote HTTP)\n- OR set up HTTPS for remote access');
                }

                // Chrome requires video:true in getDisplayMedia - we discard video tracks immediately after
                const stream = await navigator.mediaDevices.getDisplayMedia({
                    audio: {
                        echoCancellation: false,
                        noiseSuppression: false,
                        autoGainControl: false,
                        channelCount: 2
                    },
                    video: true
                });

                // Drop video tracks - we only want audio
                stream.getVideoTracks().forEach(track => track.stop());

                if (stream.getAudioTracks().length === 0) {
                    throw new Error('No audio track in capture stream. Make sure to select a tab (not a window/screen) and check "Share tab audio".');
                }

                ensureAudioContext();

                const source = audioContext.createMediaStreamSource(stream);

                // Create channel splitter for stereo
                const splitter = audioContext.createChannelSplitter(2);
                source.connect(splitter);

                // Create separate analysers for left and right
                leftAnalyser = audioContext.createAnalyser();
                leftAnalyser.fftSize = 256;
                leftAnalyser.smoothingTimeConstant = 0.3;

                rightAnalyser = audioContext.createAnalyser();
                rightAnalyser.fftSize = 256;
                rightAnalyser.smoothingTimeConstant = 0.3;

                splitter.connect(leftAnalyser, 0);
                splitter.connect(rightAnalyser, 1);

                leftAudioData = new Float32Array(leftAnalyser.fftSize);
                rightAudioData = new Float32Array(rightAnalyser.fftSize);

                audioStream = stream;
                tabAudioActive = true;
                audioEnabled = true;
                demoMode = false;
                audioFileMode = false;

                console.log('Tab audio captured! Use any browser tab audio.');

            } catch (error) {
                console.error('Tab capture failed:', error);
                alert('Tab audio capture failed: ' + error.message + '\n\nTips:\n- Select a tab (not "Entire Screen" or a window)\n- Check the "Share tab audio" checkbox in the dialog\n- Works in Chrome/Edge, not Safari.');
            }
        }

        function stopTabAudio() {
            if (audioStream) {
                audioStream.getTracks().forEach(track => track.stop());
                audioStream = null;
            }
            tabAudioActive = false;
            audioEnabled = false;
            console.log('Tab audio stopped');
        }

        // Play demo loops — cycles bass -> drums -> kick -> snare -> off
        function playLoop() {
            const loopLabel = (file) => {
                const stem = file.replace(/\.wav$/i, '');
                return 'Loop: ' + stem.charAt(0).toUpperCase() + stem.slice(1);
            };

            if (loopAudioElement && !loopAudioElement.paused) {
                if (currentLoopIndex >= demoLoops.length) {
                    loopAudioElement.pause();
                    loopAudioElement.currentTime = 0;
                    currentLoopIndex = 0;
                    audioEnabled = false;
                    audioFileMode = false;
                    setTileLabel('demo-loops', 'Demo: Kick');
                    return;
                }
            }

            const loopFile = demoLoops[currentLoopIndex];
            currentLoopIndex += 1;

            if (!loopAudioElement) {
                loopAudioElement = new Audio();
                loopAudioElement.loop = true;
            }

            ensureAudioContext();
            if (audioContext.state === 'suspended') {
                audioContext.resume();
            }

            if (!leftAnalyser) {
                leftAnalyser = audioContext.createAnalyser();
                leftAnalyser.fftSize = 256;
                leftAnalyser.smoothingTimeConstant = 0.3;

                rightAnalyser = audioContext.createAnalyser();
                rightAnalyser.fftSize = 256;
                rightAnalyser.smoothingTimeConstant = 0.3;

                leftAudioData = new Float32Array(leftAnalyser.fftSize);
                rightAudioData = new Float32Array(rightAnalyser.fftSize);
            }

            if (!loopAudioSource) {
                loopAudioSource = audioContext.createMediaElementSource(loopAudioElement);
                const splitter = audioContext.createChannelSplitter(2);
                loopAudioSource.connect(splitter);
                loopAudioSource.connect(audioContext.destination);

                splitter.connect(leftAnalyser, 0);
                splitter.connect(rightAnalyser, 1);
            }

            loopAudioElement.src = DEMO_LOOP_URLS[loopFile] || new URL('../../demo-loops/' + loopFile, import.meta.url).href;
            loopAudioElement.play();

            audioEnabled = true;
            demoMode = false;
            audioFileMode = true;
            setTileLabel('demo-loops', loopLabel(loopFile));
            updateToggleStates();
        }

        // ─── Keyboard Instrument (Raw Oscillators) ──────────────────────
        let keyboardGainNode = null;
        let keyboardActive = false;
        let keyboardOctave = 4; // Middle C octave
        let activeNotes = {}; // pitch -> { osc, gain }
        const waveforms = ['sine', 'triangle', 'sawtooth', 'square'];
        let currentWaveformIndex = 0;
        let keyboardDisplayElement = null;

        function initKeyboard() {
            ensureAudioContext();
            if (audioContext.state === 'suspended') {
                audioContext.resume();
            }
            if (keyboardGainNode) return;

            keyboardGainNode = audioContext.createGain();
            keyboardGainNode.gain.value = 0.3;
            keyboardGainNode.connect(audioContext.destination);

            if (!leftAnalyser || !rightAnalyser) {
                leftAnalyser = audioContext.createAnalyser();
                leftAnalyser.fftSize = 256;
                leftAnalyser.smoothingTimeConstant = 0.3;
                rightAnalyser = audioContext.createAnalyser();
                rightAnalyser.fftSize = 256;
                rightAnalyser.smoothingTimeConstant = 0.3;
                leftAudioData = new Float32Array(leftAnalyser.fftSize);
                rightAudioData = new Float32Array(rightAnalyser.fftSize);
            }

            keyboardGainNode.connect(leftAnalyser);
            keyboardGainNode.connect(rightAnalyser);
        }

        function midiToFreq(pitch) {
            return 440 * Math.pow(2, (pitch - 69) / 12);
        }

        function keyboardNoteOn(pitch) {
            initKeyboard();
            if (activeNotes[pitch]) {
                activeNotes[pitch].gain.gain.cancelScheduledValues(audioContext.currentTime);
                activeNotes[pitch].gain.gain.setValueAtTime(0, audioContext.currentTime);
                activeNotes[pitch].osc.stop();
                delete activeNotes[pitch];
            }

            const osc = audioContext.createOscillator();
            osc.type = waveforms[currentWaveformIndex];
            osc.frequency.setValueAtTime(midiToFreq(pitch), audioContext.currentTime);

            const noteGain = audioContext.createGain();
            noteGain.gain.setValueAtTime(0, audioContext.currentTime);
            noteGain.gain.linearRampToValueAtTime(1.0, audioContext.currentTime + 0.01);

            osc.connect(noteGain);
            noteGain.connect(keyboardGainNode);
            osc.start();

            activeNotes[pitch] = { osc, gain: noteGain };
            audioEnabled = true;
            demoMode = false;
        }

        function keyboardNoteOff(pitch) {
            if (!activeNotes[pitch]) return;
            const note = activeNotes[pitch];
            const now = audioContext.currentTime;
            note.gain.gain.cancelScheduledValues(now);
            note.gain.gain.setValueAtTime(note.gain.gain.value, now);
            note.gain.gain.linearRampToValueAtTime(0, now + 0.05);
            note.osc.stop(now + 0.06);
            delete activeNotes[pitch];
        }

        function switchInstrument(direction) {
            currentWaveformIndex = (currentWaveformIndex + direction + waveforms.length) % waveforms.length;
            return waveforms[currentWaveformIndex];
        }

        function toggleKeyboard() {
            keyboardActive = !keyboardActive;
            if (keyboardActive) initKeyboard();
            const kbBadge = controlsEl.querySelector('.brane-tile-keyboard .kb-toggle');
            if (kbBadge) {
                kbBadge.style.opacity = keyboardActive ? '1' : '0.45';
                kbBadge.style.borderColor = keyboardActive ? '#00e5ff' : 'rgba(0, 229, 255, 0.25)';
            }
        }

        const keyMap = {
            'a': 0,  // C
            'w': 1,  // C#
            's': 2,  // D
            'e': 3,  // D#
            'd': 4,  // E
            'f': 5,  // F
            't': 6,  // F#
            'g': 7,  // G
            'y': 8,  // G#
            'h': 9,  // A
            'u': 10, // A#
            'j': 11, // B
            'k': 12  // C (next octave)
        };

        keyTarget.addEventListener('keydown', (e) => {
            if (e.target && e.target.tagName === 'INPUT') return;
            if (!keyboardActive || e.repeat) return;
            const note = keyMap[e.key.toLowerCase()];
            if (note !== undefined) {
                const pitch = keyboardOctave * 12 + note;
                keyboardNoteOn(pitch);
                const keyEl = keyboardDisplayElement?.querySelector(`[data-pitch="${pitch}"]`);
                if (keyEl) keyEl.classList.add('key-active');
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                keyboardOctave = Math.min(7, keyboardOctave + 1);
                updateKeyboardDisplay();
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                keyboardOctave = Math.max(1, keyboardOctave - 1);
                updateKeyboardDisplay();
            }
        }, { signal });

        keyTarget.addEventListener('keyup', (e) => {
            if (e.target && e.target.tagName === 'INPUT') return;
            if (!keyboardActive) return;
            const note = keyMap[e.key.toLowerCase()];
            if (note !== undefined) {
                const pitch = keyboardOctave * 12 + note;
                keyboardNoteOff(pitch);
                const keyEl = keyboardDisplayElement?.querySelector(`[data-pitch="${pitch}"]`);
                if (keyEl) keyEl.classList.remove('key-active');
            }
        }, { signal });

        function updateKeyboardDisplay() {
            if (!keyboardDisplayElement) return;
            const keys = keyboardDisplayElement.querySelectorAll('.piano-key');
            keys.forEach((key) => {
                const noteInOctave = parseInt(key.dataset.note);
                key.dataset.pitch = keyboardOctave * 12 + noteInOctave;
            });
            const octaveLabel = keyboardDisplayElement.querySelector('.octave-label');
            if (octaveLabel) octaveLabel.textContent = `C${keyboardOctave}`;
        }

        // ─── End Keyboard Instrument ──────────────────────────────────────

        // ─── Synth Pad: one oscillator → low-pass filter → ADSR, mono, one note per press ───
        const SYNTH_WAVES = ['sawtooth', 'square', 'triangle', 'sine'];
        const SYNTH_WAVE_LABELS = { sawtooth: 'Saw', square: 'Square', triangle: 'Tri', sine: 'Sine' };
        const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
        const synthPatch = { wave: 'sawtooth', note: 48, cutoff: 1800, resonance: 6, attack: 0.005, decay: 0.25, sustain: 0, release: 0.2 };
        const fmtSec = v => v < 0.1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;
        const SYNTH_CONTROLS = [
            { key: 'note',      label: 'Note',    min: 24,    max: 84,    step: 1, scale: 'lin', fmt: v => NOTE_NAMES[v % 12] + (Math.floor(v / 12) - 1) },
            { key: 'cutoff',    label: 'Cutoff',  min: 60,    max: 12000, scale: 'log', fmt: v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}` },
            { key: 'resonance', label: 'Reso',    min: 0.5,   max: 20,    scale: 'lin', fmt: v => v.toFixed(1) },
            { key: 'attack',    label: 'Attack',  min: 0.001, max: 2,     scale: 'log', fmt: fmtSec },
            { key: 'decay',     label: 'Decay',   min: 0.01,  max: 2,     scale: 'log', fmt: fmtSec },
            { key: 'sustain',   label: 'Sustain', min: 0,     max: 1,     scale: 'lin', fmt: v => `${Math.round(v * 100)}%` },
            { key: 'release',   label: 'Release', min: 0.01,  max: 3,     scale: 'log', fmt: fmtSec }
        ];
        function synthCtrlToPct(c, v) { return c.scale === 'log' ? Math.log(v / c.min) / Math.log(c.max / c.min) : (v - c.min) / (c.max - c.min); }
        function synthPctToCtrl(c, p) {
            p = Math.max(0, Math.min(1, p));
            let v = c.scale === 'log' ? c.min * Math.pow(c.max / c.min, p) : c.min + p * (c.max - c.min);
            if (c.step) v = Math.round(v / c.step) * c.step;
            return Math.max(c.min, Math.min(c.max, v));
        }
        let synthBus = null, synthBusAnalyserL = null, synthBusAnalyserR = null, synthVoice = null;
        function ensureSynthBus() {
            ensureAudioContext();
            if (audioContext.state === 'suspended') audioContext.resume();
            if (!leftAnalyser || !rightAnalyser) {
                leftAnalyser = audioContext.createAnalyser(); leftAnalyser.fftSize = 256; leftAnalyser.smoothingTimeConstant = 0.3;
                rightAnalyser = audioContext.createAnalyser(); rightAnalyser.fftSize = 256; rightAnalyser.smoothingTimeConstant = 0.3;
                leftAudioData = new Float32Array(leftAnalyser.fftSize);
                rightAudioData = new Float32Array(rightAnalyser.fftSize);
            }
            if (!synthBus) { synthBus = audioContext.createGain(); synthBus.gain.value = 0.35; synthBus.connect(audioContext.destination); }
            // Tab capture replaces the analysers, so reconnect whenever they change
            if (synthBusAnalyserL !== leftAnalyser) { synthBus.connect(leftAnalyser); synthBusAnalyserL = leftAnalyser; }
            if (synthBusAnalyserR !== rightAnalyser) { synthBus.connect(rightAnalyser); synthBusAnalyserR = rightAnalyser; }
        }
        function synthKillVoice(v, when) {
            try {
                v.amp.gain.cancelScheduledValues(when);
                v.amp.gain.setValueAtTime(v.amp.gain.value, when);
                v.amp.gain.linearRampToValueAtTime(0, when + 0.005);
                v.osc.stop(when + 0.01);
            } catch (e) {}
        }
        function synthNoteOn() {
            ensureSynthBus();
            const now = audioContext.currentTime;
            if (synthVoice) synthKillVoice(synthVoice, now);
            const p = synthPatch;
            const freq = midiToFreq(p.note);
            const osc = audioContext.createOscillator();
            osc.type = p.wave;
            osc.frequency.setValueAtTime(freq, now);
            const filter = audioContext.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(p.cutoff, now);
            filter.Q.setValueAtTime(p.resonance, now);
            const amp = audioContext.createGain();
            const a = Math.max(0.001, p.attack), d = Math.max(0.005, p.decay);
            amp.gain.setValueAtTime(0, now);
            amp.gain.linearRampToValueAtTime(1, now + a);
            amp.gain.linearRampToValueAtTime(p.sustain, now + a + d);
            osc.connect(filter); filter.connect(amp); amp.connect(synthBus);
            osc.start(now);
            const voice = { osc, filter, amp, adEnd: now + a + d, sustain: p.sustain, releaseScheduled: false, frequency: freq };
            osc.onended = () => { try { amp.disconnect(); } catch (e) {} if (synthVoice === voice) synthVoice = null; };
            synthVoice = voice;
            audioEnabled = true;
            demoMode = false;
            updateToggleStates();
            return voice;
        }
        function synthNoteOff() {
            const v = synthVoice;
            if (!v || v.releaseScheduled || !audioContext) return;
            const now = audioContext.currentTime;
            const relStart = Math.max(now, v.adEnd);   // a quick tap still plays full attack + decay
            const r = Math.max(0.01, synthPatch.release);
            if (relStart > now) {
                v.amp.gain.setValueAtTime(v.sustain, relStart);
            } else {
                v.amp.gain.cancelScheduledValues(now);
                v.amp.gain.setValueAtTime(v.sustain, now);
            }
            v.amp.gain.linearRampToValueAtTime(0, relStart + r);
            v.osc.stop(relStart + r + 0.05);
            v.releaseScheduled = true;
        }
        function synthAllOff() {
            if (synthVoice && audioContext) synthKillVoice(synthVoice, audioContext.currentTime);
            synthVoice = null;
        }
        // ─── End Synth Pad ────────────────────────────────────────────────

        // ─── Takes: deterministic physics-input record, replay, save/load, video export ───
        const TAKE_MAGIC = 'BRANETAKE1';
        const CHANNEL_TO_CODE = { mono: 0, left: 1, right: 2 };
        const CODE_TO_CHANNEL = ['mono', 'left', 'right'];

        let isRecording = false;
        let recState = null;
        let currentTake = null;
        let replay = null;
        let isExportingVideo = false;
        let exportStartMs = 0;
        let lastTakeLabelMs = 0;
        const labelFlashTimers = {};
        const lastTileLabelText = {};

        function fmtTakeTime(sec) {
            const s = Math.max(0, Math.floor(sec));
            return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        }

        function setTileLabelIfChanged(id, text) {
            if (lastTileLabelText[id] === text) return;
            lastTileLabelText[id] = text;
            setTileLabel(id, text);
        }

        function flashTileLabel(id, text, revertText, ms = 1500) {
            clearTimeout(labelFlashTimers[id]);
            lastTileLabelText[id] = text;
            setTileLabel(id, text);
            labelFlashTimers[id] = setTimeout(() => {
                lastTileLabelText[id] = revertText;
                setTileLabel(id, revertText);
            }, ms);
        }

        function packGridRows(rows, n) {
            const stride = n + 1;
            const out = new Float64Array(stride * stride);
            for (let i = 0; i < stride; i++) {
                out.set(rows[i], i * stride);
            }
            return out;
        }

        function unpackGridRows(flat, rows, n) {
            const stride = n + 1;
            for (let i = 0; i < stride; i++) {
                rows[i].set(flat.subarray(i * stride, (i + 1) * stride));
            }
        }

        function pickSupportedMime(list) {
            if (typeof MediaRecorder === 'undefined') return '';
            for (const m of list) {
                try {
                    if (MediaRecorder.isTypeSupported(m)) return m;
                } catch (e) {}
            }
            return '';
        }

        function makeTakeStamp() {
            const d = new Date();
            const p = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
        }

        function startRecording() {
            if (replay && replay.active) stopReplay();
            if (isRecording) return false;

            // Reset glue layer so live and replay start identically
            actuators.forEach(a => { a.glueState = null; });

            const n = physics.gridSize;
            const snapshotHeights = packGridRows(physics.heights, n);
            const snapshotVelocities = packGridRows(physics.velocities, n);
            const snapshotBalls = actuators.map(a => ({
                id: a.id,
                x: a.x,
                y: a.y,
                channel: a.channel,
                prevDisp: a.prevDisp
            }));

            const t0Ms = performance.now();
            const t0Sec = t0Ms / 1000;
            recState = {
                t0Ms,
                t0Sec,
                startResetCount: physicsResetCount,
                snapshot: {
                    gridSize: n,
                    boundaryIndex: boundaryModeIndex,
                    couplingIndex: couplingModeIndex,
                    frozen: physics.frozen,
                    balls: snapshotBalls
                },
                snapshotHeights,
                snapshotVelocities,
                frames: [],
                frameCount: 0,
                lastT: 0,
                recorder: null,
                audioChunks: [],
                audioMime: '',
                audioOffset: 0,
                audioDone: Promise.resolve(null),
                merger: null,
                dest: null,
                connectedL: null,
                connectedR: null
            };

            // Optional compressed audio recording via analysers
            try {
                if (typeof MediaRecorder !== 'undefined') {
                    ensureAudioContext();
                    if (audioContext.state === 'suspended') audioContext.resume();
                    if (!leftAnalyser || !rightAnalyser) {
                        leftAnalyser = audioContext.createAnalyser();
                        leftAnalyser.fftSize = 256;
                        leftAnalyser.smoothingTimeConstant = 0.3;
                        rightAnalyser = audioContext.createAnalyser();
                        rightAnalyser.fftSize = 256;
                        rightAnalyser.smoothingTimeConstant = 0.3;
                        leftAudioData = new Float32Array(leftAnalyser.fftSize);
                        rightAudioData = new Float32Array(rightAnalyser.fftSize);
                    }
                    const merger = audioContext.createChannelMerger(2);
                    const dest = audioContext.createMediaStreamDestination();
                    leftAnalyser.connect(merger, 0, 0);
                    rightAnalyser.connect(merger, 0, 1);
                    merger.connect(dest);
                    recState.merger = merger;
                    recState.dest = dest;
                    recState.connectedL = leftAnalyser;
                    recState.connectedR = rightAnalyser;

                    const mime = pickSupportedMime(['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']);
                    const recorder = mime ? new MediaRecorder(dest.stream, { mimeType: mime }) : new MediaRecorder(dest.stream);
                    recState.audioMime = recorder.mimeType || mime || 'audio/webm';
                    recState.recorder = recorder;
                    recorder.addEventListener('dataavailable', (e) => {
                        if (e.data && e.data.size > 0 && recState) {
                            recState.audioChunks.push(e.data);
                        }
                    });
                    recorder.addEventListener('start', () => {
                        if (recState) {
                            recState.audioOffset = (performance.now() / 1000) - recState.t0Sec;
                        }
                    });
                    const chunksRef = recState.audioChunks;
                    const mimeRef = recState.audioMime;
                    recState.audioDone = new Promise((resolve) => {
                        recorder.addEventListener('stop', () => {
                            try { merger.disconnect(); } catch (e) {}
                            if (chunksRef.length > 0) {
                                resolve(new Blob(chunksRef, { type: mimeRef }));
                            } else {
                                resolve(null);
                            }
                        }, { once: true });
                    });
                    recorder.start();
                }
            } catch (e) {
                console.warn('Take audio recorder unavailable; recording math only:', e);
                recState.recorder = null;
                recState.audioDone = Promise.resolve(null);
            }

            isRecording = true;
            setTileLabelIfChanged('take-record', 'Recording 0:00');
            updateToggleStates();
            return true;
        }

        function recordFrame() {
            if (!isRecording || !recState) return;
            // Reconnect if tab capture replaced analysers
            if (recState.merger && leftAnalyser && rightAnalyser) {
                if (recState.connectedL !== leftAnalyser) {
                    try { leftAnalyser.connect(recState.merger, 0, 0); } catch (e) {}
                    recState.connectedL = leftAnalyser;
                }
                if (recState.connectedR !== rightAnalyser) {
                    try { rightAnalyser.connect(recState.merger, 0, 1); } catch (e) {}
                    recState.connectedR = rightAnalyser;
                }
            }

            const t = (performance.now() - recState.t0Ms) / 1000;
            const buf = recState.frames;
            const resetCount = physicsResetCount - recState.startResetCount;
            buf.push(
                t,
                Number(params.waveSpeed),
                Number(params.damping),
                couplingModeIndex,
                boundaryModeIndex,
                physics.frozen ? 1 : 0,
                physics.gridSize,
                resetCount,
                actuators.length
            );
            for (let i = 0; i < actuators.length; i++) {
                const a = actuators[i];
                buf.push(a.id, a.x, a.y, CHANNEL_TO_CODE[a.channel] ?? 0, a.lastDisplacement);
            }
            recState.frameCount++;
            recState.lastT = t;
        }

        function stopRecording() {
            if (!isRecording || !recState) return null;
            isRecording = false;
            const r = recState;
            recState = null;

            const n = physics.gridSize;
            const take = {
                version: 1,
                created: new Date().toISOString(),
                duration: r.lastT,
                frameCount: r.frameCount,
                snapshot: r.snapshot,
                snapshotHeights: r.snapshotHeights,
                snapshotVelocities: r.snapshotVelocities,
                frames: new Float64Array(r.frames),
                audioOffset: r.audioOffset,
                audioMime: r.audioMime,
                audioBlob: null,
                _endHeights: packGridRows(physics.heights, n),
                _endVelocities: packGridRows(physics.velocities, n),
                _audioReady: Promise.resolve(null)
            };

            if (r.recorder && r.recorder.state !== 'inactive') {
                take._audioReady = r.audioDone.then((blob) => {
                    take.audioBlob = blob;
                    take.audioOffset = r.audioOffset;
                    if (blob && blob.type) take.audioMime = blob.type;
                    return blob;
                });
                try {
                    r.recorder.stop();
                } catch (e) {
                    take._audioReady = Promise.resolve(null);
                }
            }

            currentTake = take;
            setTileLabelIfChanged('take-record', 'Record');
            updateToggleStates();
            return take;
        }

        function toggleRecord() {
            if (isRecording) return stopRecording();
            return startRecording();
        }

        function startReplay(take = currentTake, opts = {}) {
            if (!take || !take.frames || take.frameCount <= 0) {
                flashTileLabel('take-replay', 'No take yet', 'Replay');
                return false;
            }
            if (isRecording) stopRecording();
            if (replay && replay.active) stopReplay();

            const snap = take.snapshot;
            clearActuators();
            if (snap.gridSize !== gridSize) {
                rebuildMesh(snap.gridSize);
            }
            setBoundaryIndex(snap.boundaryIndex);
            setCouplingIndex(snap.couplingIndex);
            physics.setFrozen(Boolean(snap.frozen));
            unpackGridRows(take.snapshotHeights, physics.heights, snap.gridSize);
            unpackGridRows(take.snapshotVelocities, physics.velocities, snap.gridSize);
            physics.clearDriven();

            for (const b of snap.balls) {
                const a = addActuator(b.x, b.y, b.channel, b.id);
                a.prevDisp = b.prevDisp || 0;
                a.glueState = null;
            }
            updateMeshFromPhysics();
            actuators.forEach(a => a.updateVisual());

            // Optional take audio playback (never routed into analysers)
            let audioEl = null;
            let audioUrl = null;
            let audioSrc = null;
            let audioTimer = null;
            if (take.audioBlob && take.audioBlob.size > 0) {
                try {
                    ensureAudioContext();
                    if (audioContext.state === 'suspended') audioContext.resume();
                    audioUrl = URL.createObjectURL(take.audioBlob);
                    audioEl = new Audio(audioUrl);
                    audioSrc = audioContext.createMediaElementSource(audioEl);
                    audioSrc.connect(audioContext.destination);
                    if (opts.audioDest) {
                        audioSrc.connect(opts.audioDest);
                    }
                    const offset = Number(take.audioOffset || 0);
                    if (offset < 0) {
                        audioEl.currentTime = -offset;
                        audioEl.play().catch(() => {});
                    } else {
                        audioTimer = setTimeout(() => {
                            if (replay && replay.active && replay.audioEl === audioEl) {
                                audioEl.play().catch(() => {});
                            }
                        }, Math.round(offset * 1000));
                    }
                } catch (e) {
                    console.warn('Take audio playback failed:', e);
                }
            }

            const startMs = performance.now();
            replay = {
                active: true,
                take,
                cursor: 0,
                framesDone: 0,
                lastResetCount: 0,
                startMs,
                audioEl,
                audioUrl,
                audioSrc,
                audioTimer,
                onEnd: typeof opts.onEnd === 'function' ? opts.onEnd : null
            };
            cameraMoveStartMs = startMs;
            setTileLabelIfChanged('take-replay', 'Replaying 0:00');
            updateToggleStates();
            return true;
        }

        function finishReplay() {
            if (!replay) return;
            const r = replay;
            replay = null;
            if (r.audioTimer) clearTimeout(r.audioTimer);
            if (r.audioEl) {
                try { r.audioEl.pause(); } catch (e) {}
            }
            if (r.audioSrc) {
                try { r.audioSrc.disconnect(); } catch (e) {}
            }
            if (r.audioUrl) {
                try { URL.revokeObjectURL(r.audioUrl); } catch (e) {}
            }
            setTileLabelIfChanged('take-replay', 'Replay');
            updateToggleStates();
            if (r.onEnd) r.onEnd();
        }

        function stopReplay() {
            if (!replay || !replay.active) return;
            finishReplay();
        }

        function toggleReplay() {
            if (replay && replay.active) {
                stopReplay();
                return false;
            }
            return startReplay(currentTake);
        }

        function stepReplay(nowMs) {
            if (!replay || !replay.active) return;
            const r = replay;
            const data = r.take.frames;
            const total = r.take.frameCount;
            const elapsed = (nowMs - r.startMs) / 1000;
            let stepped = false;

            while (r.framesDone < total && r.cursor < data.length) {
                const ft = data[r.cursor];
                if (ft > elapsed) break;

                const fWaveSpeed = data[r.cursor + 1];
                const fDamping = data[r.cursor + 2];
                const fCoupling = Math.round(data[r.cursor + 3]);
                const fBoundary = Math.round(data[r.cursor + 4]);
                const fFrozen = data[r.cursor + 5] >= 0.5;
                const fGridSize = Math.round(data[r.cursor + 6]);
                const fResetCount = Math.round(data[r.cursor + 7]);
                const nBalls = Math.round(data[r.cursor + 8]);
                r.cursor += 9;

                if (fGridSize !== gridSize) rebuildMesh(fGridSize);
                if (fBoundary !== boundaryModeIndex) setBoundaryIndex(fBoundary);
                if (fCoupling !== couplingModeIndex) setCouplingIndex(fCoupling);
                physics.setFrozen(fFrozen);
                if (fResetCount > r.lastResetCount) {
                    rawPhysicsReset();
                    r.lastResetCount = fResetCount;
                }
                physics.waveSpeed = fWaveSpeed;
                physics.damping = fDamping;

                // Sync balls and preserve exact ordering
                const byId = new Map(actuators.map(a => [a.id, a]));
                const ordered = [];
                const disps = [];
                const keepIds = new Set();
                for (let k = 0; k < nBalls; k++) {
                    const id = Math.round(data[r.cursor]);
                    const x = data[r.cursor + 1];
                    const y = data[r.cursor + 2];
                    const ch = CODE_TO_CHANNEL[Math.round(data[r.cursor + 3])] || 'mono';
                    const disp = data[r.cursor + 4];
                    r.cursor += 5;

                    keepIds.add(id);
                    let act = byId.get(id);
                    if (!act) {
                        act = addActuator(x, y, ch, id);
                    }
                    ordered.push(act);
                    disps.push(disp);
                }
                let removed = false;
                for (const a of actuators) {
                    if (!keepIds.has(a.id)) {
                        if (a.visual) scene.remove(a.visual);
                        removed = true;
                    }
                }
                actuators = ordered;
                if (removed) updateMiniMembrane();

                physics.clearDriven();
                if (!physics.frozen) {
                    for (let k = 0; k < actuators.length; k++) {
                        actuators[k].apply(disps[k]);
                    }
                }
                physics.updatePhysics();
                r.framesDone++;
                stepped = true;
            }

            if (stepped) {
                updateMeshFromPhysics();
                for (let k = 0; k < actuators.length; k++) {
                    actuators[k].updateVisual();
                }
            }

            if (r.framesDone >= total) {
                finishReplay();
            }
        }

        async function gzipBytes(bytes) {
            if (typeof CompressionStream === 'undefined') return { data: bytes, gzipped: false };
            const cs = new CompressionStream('gzip');
            const writer = cs.writable.getWriter();
            writer.write(bytes);
            writer.close();
            const buf = await new Response(cs.readable).arrayBuffer();
            return { data: new Uint8Array(buf), gzipped: true };
        }

        async function gunzipBytes(bytes) {
            const ds = new DecompressionStream('gzip');
            const writer = ds.writable.getWriter();
            writer.write(bytes);
            writer.close();
            const buf = await new Response(ds.readable).arrayBuffer();
            return new Uint8Array(buf);
        }

        async function encodeTake(take = currentTake) {
            if (!take) throw new Error('No take to encode');
            if (take._audioReady) {
                try { await take._audioReady; } catch (e) {}
            }

            const snapCombined = new Float64Array(take.snapshotHeights.length + take.snapshotVelocities.length);
            snapCombined.set(take.snapshotHeights, 0);
            snapCombined.set(take.snapshotVelocities, take.snapshotHeights.length);
            const snapRaw = new Uint8Array(snapCombined.buffer, snapCombined.byteOffset, snapCombined.byteLength);
            const framesRaw = new Uint8Array(take.frames.buffer, take.frames.byteOffset, take.frames.byteLength);

            const snapComp = await gzipBytes(snapRaw);
            const framesComp = await gzipBytes(framesRaw);
            const useGzip = snapComp.gzipped && framesComp.gzipped;
            const snapOut = useGzip ? snapComp.data : snapRaw;
            const framesOut = useGzip ? framesComp.data : framesRaw;
            const audioOut = take.audioBlob ? new Uint8Array(await take.audioBlob.arrayBuffer()) : new Uint8Array(0);

            const headerObj = {
                version: 1,
                created: take.created,
                duration: take.duration,
                frameCount: take.frameCount,
                snapshot: take.snapshot,
                audioOffset: take.audioOffset || 0,
                audioMime: take.audioMime || '',
                gzip: useGzip,
                snapshotBytes: snapOut.byteLength,
                framesBytes: framesOut.byteLength,
                audioBytes: audioOut.byteLength
            };
            const headerBytes = new TextEncoder().encode(JSON.stringify(headerObj));
            const magicBytes = new TextEncoder().encode(TAKE_MAGIC);
            const lenBytes = new Uint8Array(4);
            new DataView(lenBytes.buffer).setUint32(0, headerBytes.byteLength, true);

            return new Blob([magicBytes, lenBytes, headerBytes, snapOut, framesOut, audioOut], {
                type: 'application/octet-stream'
            });
        }

        async function decodeTake(arrayBuffer) {
            const bytes = new Uint8Array(arrayBuffer);
            const magic = new TextDecoder().decode(bytes.subarray(0, TAKE_MAGIC.length));
            if (magic !== TAKE_MAGIC) throw new Error('Invalid .brane-take file magic');
            let off = TAKE_MAGIC.length;
            const headerLen = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0, true);
            off += 4;
            const header = JSON.parse(new TextDecoder().decode(bytes.subarray(off, off + headerLen)));
            off += headerLen;

            let snapBytes = bytes.subarray(off, off + header.snapshotBytes);
            off += header.snapshotBytes;
            let frameBytes = bytes.subarray(off, off + header.framesBytes);
            off += header.framesBytes;
            const audioBytes = bytes.subarray(off, off + header.audioBytes);

            if (header.gzip) {
                snapBytes = await gunzipBytes(snapBytes);
                frameBytes = await gunzipBytes(frameBytes);
            }
            const snapAligned = new Uint8Array(snapBytes.byteLength);
            snapAligned.set(snapBytes);
            const framesAligned = new Uint8Array(frameBytes.byteLength);
            framesAligned.set(frameBytes);

            const snapF64 = new Float64Array(snapAligned.buffer);
            const half = (header.snapshot.gridSize + 1) * (header.snapshot.gridSize + 1);
            const snapshotHeights = snapF64.slice(0, half);
            const snapshotVelocities = snapF64.slice(half, half * 2);
            const frames = new Float64Array(framesAligned.buffer);
            const audioBlob = audioBytes.byteLength > 0
                ? new Blob([audioBytes], { type: header.audioMime || 'audio/webm' })
                : null;

            return {
                version: header.version,
                created: header.created,
                duration: header.duration,
                frameCount: header.frameCount,
                snapshot: header.snapshot,
                snapshotHeights,
                snapshotVelocities,
                frames,
                audioOffset: header.audioOffset || 0,
                audioMime: header.audioMime || '',
                audioBlob
            };
        }

        async function saveTake() {
            if (!currentTake) {
                flashTileLabel('take-save', 'No take yet', 'Save Take');
                return;
            }
            const blob = await encodeTake(currentTake);
            const link = doc.createElement('a');
            link.download = `brane-take-${makeTakeStamp()}.brane-take`;
            link.href = URL.createObjectURL(blob);
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        }

        function loadTake() {
            const input = doc.createElement('input');
            input.type = 'file';
            input.accept = '.brane-take';
            input.onchange = async (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                try {
                    const take = await decodeTake(await file.arrayBuffer());
                    currentTake = take;
                    flashTileLabel('take-load', `Loaded ${fmtTakeTime(take.duration)}`, 'Load Take', 2200);
                } catch (err) {
                    console.error('Failed to load take:', err);
                    flashTileLabel('take-load', 'Load failed', 'Load Take', 2200);
                }
            };
            input.click();
        }

        function exportTakeVideo(take = currentTake, opts = {}) {
            const download = opts.download !== false;
            return new Promise((resolve, reject) => {
                if (!take || !take.frames || take.frameCount <= 0) {
                    reject(new Error('No take to export'));
                    return;
                }
                if (typeof MediaRecorder === 'undefined' || !renderer.domElement.captureStream) {
                    reject(new Error('Video capture not supported in this browser'));
                    return;
                }

                const videoStream = renderer.domElement.captureStream(60);
                const tracks = [...videoStream.getVideoTracks()];
                let audioDest = null;
                if (take.audioBlob && take.audioBlob.size > 0) {
                    try {
                        ensureAudioContext();
                        if (audioContext.state === 'suspended') audioContext.resume();
                        audioDest = audioContext.createMediaStreamDestination();
                        tracks.push(...audioDest.stream.getAudioTracks());
                    } catch (e) {}
                }

                const combined = new MediaStream(tracks);
                const mime = pickSupportedMime([
                    'video/webm;codecs=vp9,opus',
                    'video/webm;codecs=vp8,opus',
                    'video/webm',
                    'video/mp4'
                ]);
                const recorder = mime ? new MediaRecorder(combined, { mimeType: mime }) : new MediaRecorder(combined);
                const outMime = recorder.mimeType || mime || 'video/webm';
                const chunks = [];
                recorder.addEventListener('dataavailable', (e) => {
                    if (e.data && e.data.size > 0) chunks.push(e.data);
                });
                recorder.addEventListener('stop', () => {
                    isExportingVideo = false;
                    setTileLabelIfChanged('take-export', 'Export Video');
                    const blob = new Blob(chunks, { type: outMime });
                    if (download) {
                        const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
                        const link = doc.createElement('a');
                        link.download = `brane-take-${makeTakeStamp()}.${ext}`;
                        link.href = URL.createObjectURL(blob);
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
                    }
                    resolve(blob);
                }, { once: true });

                isExportingVideo = true;
                exportStartMs = performance.now();
                setTileLabelIfChanged('take-export', 'Exporting 0:00');
                recorder.start();
                startReplay(take, {
                    audioDest,
                    onEnd: () => {
                        setTimeout(() => {
                            try {
                                if (recorder.state !== 'inactive') recorder.stop();
                            } catch (e) {
                                isExportingVideo = false;
                                setTileLabelIfChanged('take-export', 'Export Video');
                                reject(e);
                            }
                        }, 250);
                    }
                });
            });
        }

        function exportVideo() {
            if (!currentTake) {
                flashTileLabel('take-export', 'No take yet', 'Export Video');
                return;
            }
            if (isExportingVideo) return;
            exportTakeVideo(currentTake, { download: true }).catch((err) => {
                console.error('Export video failed:', err);
                isExportingVideo = false;
                flashTileLabel('take-export', 'Export failed', 'Export Video', 2200);
            });
        }
        // ─── End Takes ────────────────────────────────────────────────────

        // Update audio data from stereo channels
        function updateAudioData() {
            if (audioEnabled && leftAnalyser && rightAnalyser && leftAudioData && rightAudioData) {
                leftAnalyser.getFloatTimeDomainData(leftAudioData);
                rightAnalyser.getFloatTimeDomainData(rightAudioData);
            }
        }

        // Compact spectrum visualizer for audio tiles
        function drawTileSpectrum(canvas, analyser, color) {
            if (!canvas || !analyser) return;

            const ctx = canvas.getContext('2d');
            const bufferLength = analyser.frequencyBinCount;
            const dataArray = new Uint8Array(bufferLength);
            analyser.getByteFrequencyData(dataArray);

            // Clear canvas
            ctx.fillStyle = '#0a0e27';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Draw compact spectrum bars
            const barWidth = canvas.width / bufferLength * 2.5;
            let x = 0;

            for (let i = 0; i < bufferLength; i++) {
                const barHeight = (dataArray[i] / 255) * canvas.height * 0.9;
                const intensity = dataArray[i] / 255;
                const alpha = Math.max(0.4, intensity);

                // Parse hex color
                const r = parseInt(color.slice(1, 3), 16);
                const g = parseInt(color.slice(3, 5), 16);
                const b = parseInt(color.slice(5, 7), 16);

                ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
                ctx.fillRect(x, canvas.height - barHeight, barWidth - 0.5, barHeight);
                x += barWidth;
            }
        }

        // Start visualizer for active audio tile
        function startTileVisualizer(canvas, analyser, color) {
            if (!canvas || !analyser) return;

            function animate() {
                drawTileSpectrum(canvas, analyser, color);
                visualizerAnimationId = requestAnimationFrame(animate);
            }
            animate();
        }

        // Stop visualizer
        function stopTileVisualizer() {
            if (visualizerAnimationId) {
                cancelAnimationFrame(visualizerAnimationId);
                visualizerAnimationId = null;
            }
        }

        // Initialize audio output for collectors
        function initAudioOutput() {
            if (audioOutputEnabled) {
                console.log('Audio output already enabled');
                return;
            }

            if (!outputContext) {
                const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
                outputContext = new AC();
            }

            // Create ScriptProcessorNode (4096 buffer size for smooth playback)
            outputProcessor = outputContext.createScriptProcessor(4096, 0, 2);

            let lastLeft = 0;
            let lastRight = 0;

            outputProcessor.onaudioprocess = (e) => {
                const outputL = e.outputBuffer.getChannelData(0);
                const outputR = e.outputBuffer.getChannelData(1);

                // Sample collectors once per buffer (not per sample)
                let targetLeft = 0;
                let targetRight = 0;

                collectors.forEach(collector => {
                    const sample = collector.sample();

                    if (collector.channel === 'left') {
                        targetLeft += sample;
                    } else if (collector.channel === 'right') {
                        targetRight += sample;
                    } else {
                        // Mono - send to both
                        targetLeft += sample;
                        targetRight += sample;
                    }
                });

                // Interpolate from last to target
                for (let i = 0; i < outputL.length; i++) {
                    const t = i / outputL.length;
                    outputL[i] = lastLeft + (targetLeft - lastLeft) * t;
                    outputR[i] = lastRight + (targetRight - lastRight) * t;
                }

                lastLeft = targetLeft;
                lastRight = targetRight;
            };

            // Connect to speakers
            outputProcessor.connect(outputContext.destination);

            audioOutputEnabled = true;
            console.log('Audio output enabled - routing to system audio');
        }

        function stopAudioOutput() {
            if (outputProcessor) {
                outputProcessor.disconnect();
                outputProcessor = null;
            }
            if (outputContext) {
                outputContext.close();
                outputContext = null;
            }
            audioOutputEnabled = false;
            console.log('Audio output stopped');
        }

        // Physics update
        function updatePhysics() {
            physics.waveSpeed = Number(params.waveSpeed);
            physics.damping = Number(params.damping);
            params.actuatorGain = Number(params.actuatorGain);

            physics.updatePhysics();
            updateMeshFromPhysics();
        }

        // Mouse interaction
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2();

        renderer.domElement.addEventListener('click', (event) => {
            const rect = renderer.domElement.getBoundingClientRect();
            mouse.x = ((event.clientX - rect.left) / (rect.width || 1)) * 2 - 1;
            mouse.y = -((event.clientY - rect.top) / (rect.height || 1)) * 2 + 1;

            raycaster.setFromCamera(mouse, camera);

            // First check if clicking on actuator or collector to remove
            let clickedSphere = false;

            // Check actuators
            for (let i = actuators.length - 1; i >= 0; i--) {
                if (actuators[i].visual) {
                    const intersects = raycaster.intersectObject(actuators[i].visual);
                    if (intersects.length > 0) {
                        scene.remove(actuators[i].visual);
                        actuators.splice(i, 1);
                        updateMiniMembrane();
                        clickedSphere = true;
                        break;
                    }
                }
            }

            // Check collectors if no actuator was clicked
            if (!clickedSphere) {
                for (let i = collectors.length - 1; i >= 0; i--) {
                    if (collectors[i].visual) {
                        const intersects = raycaster.intersectObject(collectors[i].visual);
                        if (intersects.length > 0) {
                            scene.remove(collectors[i].visual);
                            collectors.splice(i, 1);
                            updateMiniMembrane();
                            clickedSphere = true;
                            break;
                        }
                    }
                }
            }

            // If no sphere clicked, add new one on membrane
            if (!clickedSphere) {
                const intersects = raycaster.intersectObject(membrane);

                if (intersects.length > 0) {
                    const point = intersects[0].point;
                    let channel = 'mono';
                    if (point.x < -20) channel = 'left';
                    else if (point.x > 20) channel = 'right';

                    // Shift+Click adds collector, regular click adds actuator
                    if (event.shiftKey) {
                        addCollector(point.x, point.z, { channel: channel });
                    } else {
                        addActuator(point.x, point.z, channel);
                    }
                }
            }
        }, { signal });

        // Keyboard controls
        keyTarget.addEventListener('keydown', async (e) => {
            if (e.target && e.target.tagName === 'INPUT') return;
            if (keyboardActive && keyMap[e.key.toLowerCase()] !== undefined) return;

            // Shift+H to toggle controls (leaves ghostly show button)
            if (e.shiftKey && (e.key === 'h' || e.key === 'H')) {
                toggleToolsHidden();
                return;
            }

            if (/^[1-5]$/.test(e.key)) { setCameraView(Number(e.key) - 1); return; }

            if (e.key === 'f' || e.key === 'F') {
                // Toggle fullscreen
                if (!doc.fullscreenElement) {
                    root.requestFullscreen();
                } else {
                    doc.exitFullscreen();
                }
            } else if (e.key === 'l' || e.key === 'L') {
                // Load audio file
                initAudioFile();
            } else if (e.key === 'd' || e.key === 'D') {
                toggleDemo();
            } else if (e.key === 'b' || e.key === 'B') {
                cycleCoupling();
            } else if (e.key === '?') {
                toggleLabels();
            } else if (e.key === 'r' || e.key === 'R') {
                calmMembrane();
            } else if (e.key === 'c' || e.key === 'C') {
                clearActuators();
            } else if (e.key === 'm' || e.key === 'M') {
                clearCollectors();
            }
        }, { signal });

        // Update all audio visualizers
        function updateAudioVisualizers() {
            controlsEl.querySelectorAll('.control-tile').forEach(tile => {
                const visual = tile.querySelector('.param-visual');
                if (!visual || !visual.button || !visual.button.waveformCanvas) return;

                const canvas = visual.button.waveformCanvas;
                const tileData = visual.tileData;
                if (!tileData) return;

                // Check if this tile should show waveform
                let shouldShow = false;
                let analyser = null;

                if (tileData.action === 'captureTab' && tabAudioActive && leftAnalyser) {
                    shouldShow = true;
                    analyser = leftAnalyser;
                } else if (tileData.action === 'playLoop' && loopAudioElement && !loopAudioElement.paused && leftAnalyser) {
                    shouldShow = true;
                    analyser = leftAnalyser;
                } else if (tileData.action === 'loadFile' && audioFileMode && audioElement && !audioElement.paused && leftAnalyser) {
                    shouldShow = true;
                    analyser = leftAnalyser;
                }

                // Show/hide and update canvas
                if (shouldShow && analyser) {
                    canvas.style.display = 'block';
                    drawTileSpectrum(canvas, analyser, tileData.color);
                } else {
                    canvas.style.display = 'none';
                }
            });
        }

        // Animation loop
        function animate() {
            if (!running || disposed) return;
            rafId = sched.requestAnimationFrame(animate);

            const now = sched.now();
            logFrame(now - lastFrameTime);
            lastFrameTime = now;

            if (replay && replay.active) {
                stepReplay(now);
            } else {
                physics.clearDriven();

                // Update audio data
                updateAudioData();

                // Update audio visualizers on tiles
                updateAudioVisualizers();

                // Couple actuators to membrane (paused while frozen so balls do not dent a held sheet)
                if (!physics.frozen) {
                    actuators.forEach(actuator => {
                        actuator.apply();
                    });
                }

                if (isRecording) recordFrame();

                updatePhysics();

                // Update actuator sphere visuals using post-step membrane heights
                actuators.forEach(actuator => {
                    actuator.updateVisual();
                });
            }

            if (now - lastTakeLabelMs >= 250) {
                lastTakeLabelMs = now;
                if (isRecording && recState) {
                    setTileLabelIfChanged('take-record', `Recording ${fmtTakeTime((now - recState.t0Ms) / 1000)}`);
                }
                if (replay && replay.active) {
                    setTileLabelIfChanged('take-replay', `Replaying ${fmtTakeTime((now - replay.startMs) / 1000)}`);
                }
                if (isExportingVideo) {
                    setTileLabelIfChanged('take-export', `Exporting ${fmtTakeTime((now - exportStartMs) / 1000)}`);
                }
            }

            material.uniforms.time.value = now * 0.001;

            if (cameraMoveIndex !== 0) {
                applyCameraMove(now);
            } else {
                stepCameraTween(now);
            }
            controls.update();
            renderer.render(scene, camera);
        }

        // ============================================
        // TILE CONTROL SYSTEM
        // ============================================

        let controlsHidden = options.showControls === false;
        if (controlsHidden) controlsEl.classList.add('tools-hidden');

        // Tile configuration & drag state
        let tilesConfig = null;
        let tilePositions = {};
        const userMovedTiles = new Set();

        function getDefaultTileLabel(tileData) {
            const labels = {
                'mini-membrane':    'Map',
                'tab-capture':      'Tab Audio',
                'mic-input':        'Mic',
                'demo-loops':       'Demo: Kick',
                'demo-sine':        'Demo Sine',
                'file-input':       'Audio File',
                'palette':          `Color: ${PALETTES[paletteIndex].name}`,
                'coupling':         `Ball Edge: ${COUPLING_MODES[couplingModeIndex].label}`,
                'boundary':         BOUNDARY_MODES[boundaryModeIndex].label,
                'ball-color':       `Ball: ${BALL_COLORS[ballColorIndex].name}`,
                'ball-opacity':     'Ball Opacity',
                'freeze':           'Freeze',
                'export-heightmap': 'Save PNG',
                'wave-speed':       'Tension / Speed',
                'gain':             'Actuator Gain',
                'damping':          'Damping',
                'grid-size':        'Mesh Grid',
                'calm':             'Calm Waves',
                'clear-all':        'Stop & Clear',
                'wireframe':        'Wireframe',
                'labels':           'All Tooltips',
                'fullscreen':       'Fullscreen',
                'hide-tools':       controlsHidden ? 'Show Tools' : 'Hide Tools',
                'place-center':     'Ball: Center',
                'place-corners':    'Balls: 4 Corners',
                'remove-balls':     'Remove Balls',
                'camera-view':      `View: ${CAMERA_VIEWS[cameraViewIndex].name}`,
                'take-record':      'Record',
                'take-replay':      'Replay',
                'camera-move':      `Move: ${CAMERA_MOVES[cameraMoveIndex].name}`,
                'take-save':        'Save Take',
                'take-load':        'Load Take',
                'take-export':      'Export Video',
                'synth-pad':        'Synth Pad',
                'keyboard':         'Synth Keys'
            };
            return labels[tileData.id] || tileData.id;
        }

        function computeDefaultPositions(W, H) {
            const bY = Math.max(300, H - 54);
            // When viewport height is shorter than 570px (e.g. Chrome tab-sharing banner open),
            // tuck the last 2 sound-source tiles into a touching second column at x=55 so nothing overlaps clear-all
            const compactLeft = H < 570;
            const sY = compactLeft
                ? Math.max(264, bY - 12 - 140)
                : Math.max(264, bY - 14 - 234);
            // Top-right instruments: inline on y=8 when wide (>=1635), stepped cleanly to y=100 on narrower panes
            const instInline = W >= 1635;
            const instY = instInline ? 8 : 100;
            const synthX = Math.max(370, W - 8 - 292);
            const kbX = Math.max(68, synthX - 1 - 300);
            // Bottom-center take group (export-heightmap companion + 12px + 5 touching 46px tiles = 292px)
            const takeX = Math.max(288, Math.min(W - 380, Math.round(W * 0.39)));

            return {
                // Group 1: Map, Ball Appearance, and Ball Placement (top-left L-cluster, touching)
                'mini-membrane':    { x: 8,   y: 8 },
                'ball-opacity':     { x: 113, y: 8 },
                'ball-color':       { x: 218, y: 8 },
                'place-corners':    { x: 8,   y: 113 },
                'place-center':     { x: 8,   y: 160 },
                'remove-balls':     { x: 8,   y: 207 },

                // Group 2: Mesh Surface Appearance (touching) + coupling & boundary companions
                'wireframe':        { x: 276, y: 8 },
                'grid-size':        { x: 323, y: 8 },
                'palette':          { x: 406, y: 8 },
                'coupling':         { x: 462, y: 8 },
                'boundary':         { x: 518, y: 8 },

                // Group 3: Brane Physics Sliders (142x84 as-is, touching in signal-flow order)
                'gain':             { x: 588, y: 8 },
                'wave-speed':       { x: 731, y: 8 },
                'damping':          { x: 874, y: 8 },

                // Group 4: Playable Instruments (top-right, touching)
                'keyboard':         { x: kbX,    y: instY },
                'synth-pad':        { x: synthX, y: instY },

                // Group 5: Sound Sources (left column, touching; 2-column L-fold on short <570px viewports)
                'tab-capture':      { x: 8,                       y: sY },
                'file-input':       { x: 8,                       y: sY + 47 },
                'mic-input':        { x: 8,                       y: sY + 94 },
                'demo-sine':        { x: compactLeft ? 55 : 8,    y: compactLeft ? sY + 47 : sY + 141 },
                'demo-loops':       { x: compactLeft ? 55 : 8,    y: compactLeft ? sY + 94 : sY + 188 },

                // Bottom-left companions + Group 6: Motion & Camera Drift (touching)
                'clear-all':        { x: 8,   y: bY },
                'camera-view':      { x: 68,  y: bY },
                'calm':             { x: 128, y: bY },
                'freeze':           { x: 175, y: bY },
                'camera-move':      { x: 222, y: bY },

                // Snapshot companion + Group 7: Take Recorder & Video Export (touching)
                'export-heightmap': { x: takeX,       y: bY },
                'take-save':        { x: takeX + 58,  y: bY },
                'take-load':        { x: takeX + 105, y: bY },
                'take-record':      { x: takeX + 152, y: bY },
                'take-replay':      { x: takeX + 199, y: bY },
                'take-export':      { x: takeX + 246, y: bY },

                // Group 8: View Chrome (bottom-right, touching) + ghostly Hide Tools in lower-right corner
                'labels':           { x: Math.max(60, W - 54), y: Math.max(274, H - 143) },
                'fullscreen':       { x: Math.max(60, W - 54), y: Math.max(321, H - 96) },
                'hide-tools':       { x: Math.max(60, W - 42), y: Math.max(368, H - 42) },
            };
        }

        function syncTooltipPlacement(tileEl, x, y, width) {
            const lbl = tileEl.querySelector('.tile-label');
            if (!lbl) return;
            const W = getWidth();
            const H = getHeight();
            lbl.classList.toggle('tip-above', y > H * 0.62);
            lbl.classList.toggle('tip-align-left', x < 84);
            lbl.classList.toggle('tip-align-right', x + width > W - 84);
        }

        function relayoutTilesForSize(W, H) {
            if (!tilesConfig) return;
            const defaults = computeDefaultPositions(W, H);
            tilesConfig.tiles.forEach((d) => {
                const width = d.width || 46;
                const height = d.height || 46;
                let pos = tilePositions[d.id];
                if (!userMovedTiles.has(d.id) || !pos) {
                    pos = defaults[d.id] || { x: 8, y: 8 };
                } else {
                    pos = {
                        x: Math.max(0, Math.min(Math.max(0, W - width), pos.x)),
                        y: Math.max(0, Math.min(Math.max(0, H - height), pos.y)),
                    };
                }
                tilePositions[d.id] = pos;
                const tileEl = controlsEl.querySelector(`.brane-tile-${d.id}`);
                if (tileEl) {
                    tileEl.style.left = `${pos.x}px`;
                    tileEl.style.top = `${pos.y}px`;
                    syncTooltipPlacement(tileEl, pos.x, pos.y, width);
                }
            });
        }

        // Load bundled config and create tiles
        function createTiles() {
            tilesConfig = TILES_CONFIG;
            const defaults = computeDefaultPositions(getWidth(), getHeight());
            tilesConfig.tiles.forEach(tile => {
                tilePositions[tile.id] = defaults[tile.id] || { x: 8, y: 8 };
            });

            controlsEl.classList.toggle('labels-visible', labelsVisible);
            controlsEl.classList.toggle('tools-hidden', controlsHidden);
            controlsEl.textContent = '';

            tilesConfig.tiles.forEach((d) => {
                const tile = doc.createElement('div');
                const width = d.width || 46;
                const height = d.height || 46;
                tile.className = width > 100
                    ? `control-tile wide-tile brane-tile-${d.id}`
                    : `control-tile brane-tile-${d.id}`;
                tile.dataset.tile = d.id;
                tile.style.width = `${width}px`;
                tile.style.height = `${height}px`;
                tile.style.left = `${tilePositions[d.id].x}px`;
                tile.style.top = `${tilePositions[d.id].y}px`;
                applyTileAccent(tile, d.color || '#00e5ff');

                attachTileDrag(tile, d);

                const visual = doc.createElement('div');
                visual.className = 'param-visual';
                tile.appendChild(visual);

                const label = doc.createElement('div');
                label.className = 'tile-label';
                label.textContent = getDefaultTileLabel(d);
                tile.appendChild(label);

                controlsEl.appendChild(tile);
                createTileContent(d, visual, label);
                syncTooltipPlacement(tile, tilePositions[d.id].x, tilePositions[d.id].y, width);
            });

            refreshBallVisuals();
            updateToggleStates();
        }

        // Plain DOM drag handler with root boundaries (uses mouse/touch so inner stopPropagation works)
        function attachTileDrag(tile, d) {
            function startDrag(originX, originY, moveEvent, endEvents) {
                const startLeft = parseFloat(tile.style.left) || 0;
                const startTop = parseFloat(tile.style.top) || 0;
                let moved = false;

                const onMove = (e) => {
                    const pt = e.touches ? e.touches[0] : e;
                    if (!pt) return;
                    const dx = pt.clientX - originX;
                    const dy = pt.clientY - originY;
                    if (!moved && Math.hypot(dx, dy) < 2) return;
                    if (!moved) {
                        moved = true;
                        tile.classList.add('dragging');
                    }
                    const width = parseFloat(tile.style.width) || d.width || 60;
                    const height = parseFloat(tile.style.height) || d.height || 60;
                    const x = Math.max(0, Math.min(getWidth() - width, startLeft + dx));
                    const y = Math.max(0, Math.min(getHeight() - height, startTop + dy));
                    tile.style.left = `${x}px`;
                    tile.style.top = `${y}px`;
                    tilePositions[d.id] = { x, y };
                    userMovedTiles.add(d.id);
                    syncTooltipPlacement(tile, x, y, width);
                };

                const onUp = () => {
                    if (moved) {
                        tile._justDraggedUntil = sched.now() + 90;
                    }
                    tile.classList.remove('dragging');
                    doc.removeEventListener(moveEvent, onMove);
                    endEvents.forEach(ev => doc.removeEventListener(ev, onUp));
                };

                doc.addEventListener(moveEvent, onMove, { signal });
                endEvents.forEach(ev => doc.addEventListener(ev, onUp, { signal }));
            }

            tile.addEventListener('mousedown', (event) => {
                if (event.button !== 0) return;
                startDrag(event.clientX, event.clientY, 'mousemove', ['mouseup']);
            }, { signal });

            tile.addEventListener('touchstart', (event) => {
                if (event.touches.length !== 1) return;
                const t = event.touches[0];
                startDrag(t.clientX, t.clientY, 'touchmove', ['touchend', 'touchcancel']);
            }, { passive: true, signal });
        }

        // Route to appropriate tile creator based on type
        function createTileContent(tileData, visual, label) {
            if (tileData.type === 'toggle') {
                createToggleTile(visual, tileData);
            } else if (tileData.type === 'button') {
                createButtonTile(visual, tileData);
            } else if (tileData.type === 'slider') {
                createSliderTile(visual, tileData);
            } else if (tileData.type === 'keyboard') {
                createKeyboardTile(visual, tileData);
            } else if (tileData.type === 'synth-pad') {
                createSynthPadTile(visual, tileData);
            } else if (tileData.type === 'mini-membrane') {
                createMiniMembraneTile(visual, tileData);
            }
        }

        // ATOMIC TILE CREATORS - One control per tile, no labels

        // Toggle tile: outer .control-tile owns the single border; SVG icon sits cleanly inside
        function createToggleTile(visual, tileData) {
            const tileEl = visual.parentElement;
            const button = doc.createElement('div');
            button.style.cssText = `
                width: 100%; height: 100%;
                background: transparent;
                border: none;
                border-radius: 7px;
                cursor: pointer;
                transition: transform 0.12s ease, color 0.15s ease;
                display: flex;
                align-items: center;
                justify-content: center;
                color: ${tileData.color};
                position: relative;
            `;

            const iconEl = doc.createElement('span');
            iconEl.style.cssText = 'display:flex;align-items:center;justify-content:center;pointer-events:none;';
            const iconSize = tileData.id === 'hide-tools' ? 20 : 25;
            const initIcon = (tileData.id === 'hide-tools' && controlsHidden) ? 'eye-off' : tileData.icon;
            iconEl.innerHTML = renderIconSvg(initIcon, iconSize);
            button.appendChild(iconEl);
            button.iconEl = iconEl;

            // Compact waveform canvas for live audio source tiles (hidden by default)
            const canvas = doc.createElement('canvas');
            canvas.width = 38;
            canvas.height = 12;
            canvas.style.cssText = `
                position: absolute;
                bottom: 2px;
                left: 50%;
                transform: translateX(-50%);
                width: 38px;
                height: 12px;
                border-radius: 2px;
                display: none;
                pointer-events: none;
            `;
            button.appendChild(canvas);
            button.waveformCanvas = canvas;

            button.addEventListener('click', () => {
                if (tileEl && tileEl._justDraggedUntil > sched.now()) return;
                if (tileData.action === 'toggleToolsHidden') {
                    toggleToolsHidden();
                } else if (typeof actions[tileData.action] === 'function') {
                    actions[tileData.action]();
                } else if (tileData.action === 'captureTab') {
                    if (!tabAudioActive) captureTabAudio();
                    else stopTabAudio();
                } else if (tileData.action === 'toggleDemo') {
                    toggleDemo();
                } else if (tileData.action === 'toggleWireframe') {
                    toggleWireframe();
                }
                updateToggleStates();
            });

            visual.appendChild(button);
            visual.button = button;
            visual.tileData = tileData;
        }

        // Button tile: momentary action, single outer tile border, SVG icon or visual diagram
        function createButtonTile(visual, tileData) {
            const tileEl = visual.parentElement;
            const button = doc.createElement('div');
            button.style.cssText = `
                width: 100%; height: 100%;
                background: transparent;
                border: none;
                border-radius: 7px;
                cursor: pointer;
                transition: transform 0.12s ease, color 0.15s ease;
                display: flex;
                align-items: center;
                justify-content: center;
                color: ${tileData.color};
                position: relative;
            `;

            const iconEl = doc.createElement('span');
            iconEl.style.cssText = 'display:flex;align-items:center;justify-content:center;pointer-events:none;width:100%;height:100%;';
            button.appendChild(iconEl);
            button.iconEl = iconEl;

            if (tileData.action === 'playLoop' || tileData.action === 'loadFile') {
                const canvas = doc.createElement('canvas');
                canvas.width = 38;
                canvas.height = 12;
                canvas.style.cssText = `
                    position: absolute;
                    bottom: 2px;
                    left: 50%;
                    transform: translateX(-50%);
                    width: 38px;
                    height: 12px;
                    border-radius: 2px;
                    display: none;
                    pointer-events: none;
                `;
                button.appendChild(canvas);
                button.waveformCanvas = canvas;
            }

            if (tileData.action === 'cyclePalette') {
                button.classList.add('palette-btn');
                const sw = doc.createElement('div');
                sw.style.cssText = 'width: 78%; height: 56%; border-radius: 4px; pointer-events: none;';
                sw.style.background = paletteCss(PALETTES[paletteIndex]);
                iconEl.appendChild(sw);
                button.paletteSwatch = sw;
            } else if (tileData.action === 'cycleCoupling') {
                button.classList.add('coupling-btn');
                iconEl.innerHTML = renderCouplingSvg(COUPLING_MODES[couplingModeIndex].id, BALL_COLORS[ballColorIndex]);
            } else if (tileData.action === 'cycleBoundary') {
                button.classList.add('boundary-btn');
                iconEl.innerHTML = renderBoundarySvg(BOUNDARY_MODES[boundaryModeIndex].id);
            } else if (tileData.action === 'cycleBallColor') {
                button.classList.add('ball-color-btn');
                const entry = BALL_COLORS[ballColorIndex];
                const sw = doc.createElement('div');
                sw.style.cssText = 'width: 26px; height: 26px; border-radius: 50%; pointer-events: none; box-shadow: 0 0 8px rgba(0, 0, 0, 0.5);';
                sw.style.background = ballColorSwatchCss(entry);
                iconEl.appendChild(sw);
                button.ballSwatch = sw;
            } else if (tileData.action === 'placeCornerBalls') {
                iconEl.innerHTML = renderBallPresetSvg('corners', BALL_COLORS[ballColorIndex]);
            } else if (tileData.action === 'placeCenterBall') {
                iconEl.innerHTML = renderBallPresetSvg('center', BALL_COLORS[ballColorIndex]);
            } else if (tileData.action === 'clearActuators') {
                iconEl.innerHTML = renderBallPresetSvg('remove', BALL_COLORS[ballColorIndex]);
            } else {
                iconEl.innerHTML = renderIconSvg(tileData.icon, 25);
            }

            button.addEventListener('click', () => {
                if (tileEl && tileEl._justDraggedUntil > sched.now()) return;
                if (tileData.action === 'loadFile') {
                    loadAudioFile();
                } else if (tileData.action === 'playLoop') {
                    playLoop();
                } else if (tileData.action === 'calmMembrane') {
                    calmMembrane();
                    emitControlChange('calmMembrane', true);
                } else if (tileData.action === 'clearAll') {
                    stopAndClearAll();
                    emitControlChange('stopAndClearAll', true);
                } else if (tileData.action === 'clearActuators') {
                    clearActuators();
                    emitControlChange('removeBalls', true);
                } else if (tileData.action === 'cyclePalette') {
                    cyclePalette();
                } else if (tileData.action === 'cycleCoupling') {
                    cycleCoupling();
                } else if (tileData.action === 'cycleBoundary') {
                    cycleBoundary();
                } else if (tileData.action === 'cycleBallColor') {
                    cycleBallColor();
                } else if (tileData.action === 'placeCenterBall') {
                    placeCenterBall();
                    emitControlChange('placeCenterBall', true);
                } else if (tileData.action === 'placeCornerBalls') {
                    placeCornerBalls();
                    emitControlChange('placeCornerBalls', true);
                } else if (tileData.action === 'cycleCameraView') {
                    cycleCameraView();
                    emitControlChange('cameraView', CAMERA_VIEWS[cameraViewIndex].id);
                } else if (tileData.action === 'cycleCameraMove') {
                    cycleCameraMove();
                    emitControlChange('cameraMove', CAMERA_MOVES[cameraMoveIndex].id);
                } else if (tileData.action === 'saveTake') {
                    saveTake();
                } else if (tileData.action === 'loadTake') {
                    loadTake();
                } else if (tileData.action === 'exportVideo') {
                    exportVideo();
                } else if (tileData.action === 'exportHeightmap') {
                    exportHeightmap(true);
                } else if (tileData.action === 'toggleFullscreen') {
                    if (!doc.fullscreenElement) {
                        root.requestFullscreen();
                    } else {
                        doc.exitFullscreen();
                    }
                }
            });

            button.addEventListener('mousedown', () => {
                button.style.transform = 'scale(0.92)';
            });

            button.addEventListener('mouseup', () => {
                button.style.transform = 'scale(1)';
            });

            button.addEventListener('mouseleave', () => {
                button.style.transform = 'scale(1)';
            });

            visual.appendChild(button);
            visual.button = button;
            visual.tileData = tileData;
        }

        function valueToPct(value, tileData) {
            const span = tileData.max - tileData.min;
            if (span <= 0) return 0;
            const norm = Math.max(0, Math.min(1, (value - tileData.min) / span));
            const curve = tileData.curve || 1;
            return curve !== 1 ? Math.pow(norm, 1 / curve) : norm;
        }

        function pctToValue(pct, tileData) {
            const p = Math.max(0, Math.min(1, pct));
            const curve = tileData.curve || 1;
            const shaped = curve !== 1 ? Math.pow(p, curve) : p;
            return tileData.min + shaped * (tileData.max - tileData.min);
        }

        // Draw parameter-specific waveform into canvas
        function drawParamWaveform(canvas, tileData, value) {
            const ctx = canvas.getContext('2d');
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);

            const t = valueToPct(value, tileData); // 0–1 slider position

            // Baseline
            ctx.strokeStyle = `rgba(${hexToRgb(tileData.color)}, 0.12)`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            ctx.stroke();

            // Waveform
            ctx.strokeStyle = tileData.color;
            ctx.lineWidth = 1.5;
            ctx.shadowColor = tileData.color;
            ctx.shadowBlur = 4;
            ctx.beginPath();

            if (tileData.variable === 'waveSpeed') {
                // Wave density shows speed — more cycles = faster
                const cycles = 1 + t * 7;
                const amp = h * 0.35;
                for (let x = 0; x <= w; x++) {
                    const y = h / 2 + amp * Math.sin((x / w) * cycles * Math.PI * 2);
                    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
                }
            } else if (tileData.variable === 'damping') {
                // Decaying envelope — faster decay = more damping
                const decayRate = 1 + t * 18;
                const amp = h * 0.38;
                for (let x = 0; x <= w; x++) {
                    const tx = x / w;
                    const env = Math.exp(-decayRate * tx);
                    const y = h / 2 + amp * env * Math.sin(tx * 5 * Math.PI * 2);
                    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
                }
            } else if (tileData.variable === 'actuatorGain') {
                // Amplitude shows drive level
                const amp = h * (0.08 + t * 0.38);
                for (let x = 0; x <= w; x++) {
                    const y = h / 2 + amp * Math.sin((x / w) * 3 * Math.PI * 2);
                    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
                }
            } else if (tileData.variable === 'ballOpacity') {
                // Concentric faded sphere preview showing current transparency
                ctx.stroke();
                const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.34;
                const rgb = hexToRgb(tileData.color);
                ctx.fillStyle = `rgba(${rgb}, ${(t * 0.72).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = `rgba(${rgb}, ${(0.25 + t * 0.75).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
            } else if (tileData.variable === 'gridResolution') {
                // Grid density — shows the mesh you're setting
                ctx.stroke(); // close any open path
                ctx.beginPath();
                const cells = Math.round(3 + t * 9); // 3–12 visible cells
                const pad = 4;
                const gw = w - pad * 2, gh = h - pad * 2;
                for (let i = 0; i <= cells; i++) {
                    const x = pad + (i / cells) * gw;
                    ctx.moveTo(x, pad); ctx.lineTo(x, pad + gh);
                }
                for (let j = 0; j <= cells; j++) {
                    const y = pad + (j / cells) * gh;
                    ctx.moveTo(pad, y); ctx.lineTo(pad + gw, y);
                }
            }
            ctx.stroke();
            ctx.shadowBlur = 0;

            // Value readout bottom-right
            ctx.fillStyle = `rgba(${hexToRgb(tileData.color)}, 0.7)`;
            ctx.font = '8px JetBrains Mono, monospace';
            ctx.textAlign = 'right';
            const label = tileData.variable === 'gridResolution'
                ? `${Math.round(value)}×${Math.round(value)}`
                : (tileData.variable === 'ballOpacity'
                    ? `${Math.round(value * 100)}%`
                    : value.toPrecision(4));
            ctx.fillText(label, w - 2, h - 2);
        }

        // Slider tile: waveform/preview canvas + scrubber, ComfyUI mousewheel anywhere on tile
        function createSliderTile(visual, tileData) {
            const tileEl = visual.parentElement;
            const compact = (tileData.height || 84) <= 54;

            visual.style.cssText += compact
                ? 'flex-direction: column; justify-content: flex-end; padding: 4px 6px; gap: 3px;'
                : 'flex-direction: column; justify-content: flex-end; padding: 6px; gap: 5px;';

            const canvas = doc.createElement('canvas');
            canvas.width = Math.max(32, (tileData.width || 142) - 12);
            canvas.height = Math.max(18, (tileData.height || 84) - (compact ? 16 : 28));
            canvas.style.cssText = 'width: 100%; flex: 1; display: block; cursor: pointer;';
            visual.appendChild(canvas);

            const track = doc.createElement('div');
            track.style.cssText = `
                width: 100%; height: 4px;
                background: rgba(${hexToRgb(tileData.color)}, 0.22);
                border-radius: 2px; position: relative; cursor: pointer; flex-shrink: 0;
            `;

            const initialPercent = valueToPct(tileData.default, tileData);
            const thumbPx = compact ? 9 : 12;
            const thumb = doc.createElement('div');
            thumb.style.cssText = `
                position: absolute;
                width: ${thumbPx}px; height: ${thumbPx}px;
                background: ${tileData.color};
                border-radius: 50%;
                left: ${initialPercent * 100}%;
                top: 50%;
                transform: translate(-50%, -50%);
                cursor: pointer;
                box-shadow: 0 0 8px ${tileData.color};
            `;
            track.appendChild(thumb);
            visual.appendChild(track);

            params[tileData.variable] = tileData.default;
            drawParamWaveform(canvas, tileData, tileData.default);

            function updateSlider(value, immediateMesh = false) {
                value = Math.max(tileData.min, Math.min(tileData.max, value));
                if (tileData.variable === 'gridResolution') value = Math.round(value);
                params[tileData.variable] = value;
                const pct = valueToPct(value, tileData);
                thumb.style.left = `${pct * 100}%`;
                drawParamWaveform(canvas, tileData, value);
                if (tileData.variable === 'gridResolution') {
                    clearTimeout(rebuildThrottle);
                    if (immediateMesh) rebuildMesh(value);
                    else rebuildThrottle = setTimeout(() => rebuildMesh(value), 320);
                }
                emitControlChange(tileData.variable, value);
            }

            function refreshColor(newHex) {
                tileData.color = newHex;
                applyTileAccent(tileEl, newHex);
                track.style.background = `rgba(${hexToRgb(newHex)}, 0.22)`;
                thumb.style.background = newHex;
                thumb.style.boxShadow = `0 0 8px ${newHex}`;
                drawParamWaveform(canvas, tileData, params[tileData.variable]);
            }

            sliderRegistry.set(tileData.variable, {
                tileEl,
                tileData,
                canvas,
                track,
                thumb,
                updateSlider,
                refreshColor,
            });

            function beginScrub(e) {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                thumb.style.transform = 'translate(-50%, -50%) scale(1.28)';
                const rect = track.getBoundingClientRect();
                function onMove(ev) {
                    const pct = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
                    updateSlider(pctToValue(pct, tileData));
                }
                function onUp() {
                    thumb.style.transform = 'translate(-50%, -50%)';
                    doc.removeEventListener('mousemove', onMove);
                    doc.removeEventListener('mouseup', onUp);
                }
                onMove(e);
                doc.addEventListener('mousemove', onMove, { signal });
                doc.addEventListener('mouseup', onUp, { signal });
            }

            thumb.addEventListener('mousedown', beginScrub, { signal });
            track.addEventListener('mousedown', beginScrub, { signal });

            if (tileEl) {
                tileEl.addEventListener('wheel', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const step = e.shiftKey ? 0.005 : 0.025;
                    const curPct = valueToPct(params[tileData.variable], tileData);
                    updateSlider(pctToValue(curPct + (e.deltaY < 0 ? step : -step), tileData));
                }, { passive: false, signal });

                tileEl.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openSliderInspector(tileData, thumb, track, canvas);
                }, { signal });
            }

            track._tileData = tileData;
            track._thumb = thumb;
            track._canvas = canvas;
        }

        // ─── Slider Inspector ─────────────────────────────────────────────


        let inspectorTarget = null; // { tileData, thumb, track, canvas }
        let inspectorAnimFrame = null;

        function openSliderInspector(tileData, thumb, track, canvas) {
            inspectorTarget = { tileData: Object.assign({}, tileData), thumb, track, canvas, origMin: tileData.min, origMax: tileData.max };

            const panel = inspectorEl;
            const names = { waveSpeed: 'Tension / Speed', damping: 'Damping', actuatorGain: 'Actuator Gain', gridResolution: 'Mesh Grid', ballOpacity: 'Ball Opacity' };
            inspectorEl.querySelector('.inspector-title').textContent = names[tileData.variable] || tileData.variable;

            // Color the slider elements
            const color = tileData.color;
            inspectorEl.querySelector('.inspector-big-slider-fill').style.background = color;
            inspectorEl.querySelector('.inspector-big-slider-thumb').style.background = color;
            inspectorEl.querySelector('.inspector-big-slider-thumb').style.color = color;

            // Position panel near tile relative to root
            const rootRect = root.getBoundingClientRect();
            const tileEl = track.closest('.control-tile');
            const rect = tileEl ? tileEl.getBoundingClientRect() : { left: rootRect.left + 100, top: rootRect.top + 20, bottom: rootRect.top + 80 };
            let px = rect.left - rootRect.left;
            let py = rect.bottom - rootRect.top + 8;
            if (px + 280 > getWidth()) px = Math.max(0, getWidth() - 290);
            if (py + 220 > getHeight()) py = Math.max(0, rect.top - rootRect.top - 228);
            panel.style.left = px + 'px';
            panel.style.top = py + 'px';

            syncInspectorUI();
            panel.classList.add('visible');

            // Live update loop
            sched.cancelAnimationFrame(inspectorAnimFrame);
            function updateLoop() {
                if (!panel.classList.contains('visible')) return;
                syncInspectorUI();
                inspectorAnimFrame = sched.requestAnimationFrame(updateLoop);
            }
            inspectorAnimFrame = sched.requestAnimationFrame(updateLoop);
        }

        function syncInspectorUI() {
            if (!inspectorTarget) return;
            const { tileData } = inspectorTarget;
            const val = params[tileData.variable];
            const pct = valueToPct(val, tileData);

            inspectorEl.querySelector('.inspector-big-slider-thumb').style.left = (pct * 100) + '%';
            inspectorEl.querySelector('.inspector-big-slider-fill').style.width = (pct * 100) + '%';

            const valInput = inspectorEl.querySelector('.inspector-val-input');
            if (doc.activeElement !== valInput) valInput.value = val.toPrecision(6);
            inspectorEl.querySelector('.inspector-min-input').value = tileData.min;
            inspectorEl.querySelector('.inspector-max-input').value = tileData.max;
        }

        function setInspectorValue(val) {
            if (!inspectorTarget) return;
            const { tileData, thumb, canvas } = inspectorTarget;
            val = Math.max(tileData.min, Math.min(tileData.max, val));
            if (tileData.variable === 'gridResolution') val = Math.round(val);
            params[tileData.variable] = val;
            const pct = valueToPct(val, tileData);
            thumb.style.left = (pct * 100) + '%';
            if (canvas) drawParamWaveform(canvas, tileData, val);
            if (tileData.variable === 'gridResolution') {
                clearTimeout(rebuildThrottle);
                rebuildThrottle = setTimeout(() => rebuildMesh(val), 320);
            }
            emitControlChange(tileData.variable, val);
        }

        // Inspector big slider drag
        (function() {
            const bigTrack = inspectorEl.querySelector('.inspector-big-slider-track');
            const bigThumb = inspectorEl.querySelector('.inspector-big-slider-thumb');
            let dragging = false;

            function dragTo(clientX) {
                if (!inspectorTarget) return;
                const rect = bigTrack.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                const { tileData } = inspectorTarget;
                setInspectorValue(pctToValue(pct, tileData));
            }

            bigThumb.addEventListener('mousedown', e => { e.preventDefault(); dragging = true; }, { signal });
            bigTrack.addEventListener('mousedown', e => { e.preventDefault(); dragging = true; dragTo(e.clientX); }, { signal });
            doc.addEventListener('mousemove', e => { if (dragging) dragTo(e.clientX); }, { signal });
            doc.addEventListener('mouseup', () => { dragging = false; }, { signal });

            bigTrack.addEventListener('wheel', e => {
                e.preventDefault();
                if (!inspectorTarget) return;
                const { tileData } = inspectorTarget;
                const curPct = valueToPct(params[tileData.variable], tileData);
                setInspectorValue(pctToValue(curPct + (e.deltaY < 0 ? 0.01 : -0.01), tileData));
            }, { passive: false, signal });
        })();

        // ComfyUI-style hover wheel on inspector panel and number boxes
        inspectorEl.addEventListener('wheel', e => { e.stopPropagation(); }, { signal });

        const inspValInput = inspectorEl.querySelector('.inspector-val-input');
        const inspMinInput = inspectorEl.querySelector('.inspector-min-input');
        const inspMaxInput = inspectorEl.querySelector('.inspector-max-input');

        inspValInput.addEventListener('change', e => {
            const v = parseFloat(e.target.value);
            if (!isNaN(v)) setInspectorValue(v);
        }, { signal });
        inspValInput.addEventListener('wheel', e => {
            e.preventDefault();
            e.stopPropagation();
            if (!inspectorTarget) return;
            const { tileData } = inspectorTarget;
            const step = e.shiftKey ? 0.004 : 0.02;
            const curPct = valueToPct(params[tileData.variable], tileData);
            const next = pctToValue(curPct + (e.deltaY < 0 ? step : -step), tileData);
            setInspectorValue(next);
            inspValInput.value = params[tileData.variable].toPrecision(6);
        }, { passive: false, signal });

        inspMinInput.addEventListener('change', e => {
            if (!inspectorTarget) return;
            const v = parseFloat(e.target.value);
            if (!isNaN(v) && v < inspectorTarget.tileData.max) {
                inspectorTarget.tileData.min = v;
            }
        }, { signal });
        inspMinInput.addEventListener('wheel', e => {
            e.preventDefault();
            e.stopPropagation();
            if (!inspectorTarget) return;
            const span = Math.max(1e-4, Math.abs(inspectorTarget.tileData.max - inspectorTarget.tileData.min));
            const delta = (e.deltaY < 0 ? 1 : -1) * span * (e.shiftKey ? 0.01 : 0.05);
            const next = inspectorTarget.tileData.min + delta;
            if (next < inspectorTarget.tileData.max) {
                inspectorTarget.tileData.min = Number(next.toPrecision(6));
                inspMinInput.value = inspectorTarget.tileData.min;
            }
        }, { passive: false, signal });

        inspMaxInput.addEventListener('change', e => {
            if (!inspectorTarget) return;
            const v = parseFloat(e.target.value);
            if (!isNaN(v) && v > inspectorTarget.tileData.min) {
                inspectorTarget.tileData.max = v;
            }
        }, { signal });
        inspMaxInput.addEventListener('wheel', e => {
            e.preventDefault();
            e.stopPropagation();
            if (!inspectorTarget) return;
            const span = Math.max(1e-4, Math.abs(inspectorTarget.tileData.max - inspectorTarget.tileData.min));
            const delta = (e.deltaY < 0 ? 1 : -1) * span * (e.shiftKey ? 0.01 : 0.05);
            const next = inspectorTarget.tileData.max + delta;
            if (next > inspectorTarget.tileData.min) {
                inspectorTarget.tileData.max = Number(next.toPrecision(6));
                inspMaxInput.value = inspectorTarget.tileData.max;
            }
        }, { passive: false, signal });

        // Inspector reset button
        inspectorEl.querySelector('.inspector-reset').addEventListener('click', () => {
            if (!inspectorTarget) return;
            const { tileData, origMin, origMax } = inspectorTarget;
            tileData.min = origMin;
            tileData.max = origMax;
            const orig = tilesConfig.tiles.find(t => t.variable === tileData.variable);
            if (orig) setInspectorValue(orig.default);
        }, { signal });

        // Inspector close button
        inspectorEl.querySelector('.inspector-close').addEventListener('click', () => {
            inspectorEl.classList.remove('visible');
            sched.cancelAnimationFrame(inspectorAnimFrame);
            inspectorTarget = null;
        }, { signal });

        // Inspector drag (header)
        (function() {
            const panel = inspectorEl;
            const header = inspectorEl.querySelector('.inspector-header');
            let ox, oy, dragging = false;
            header.addEventListener('mousedown', e => {
                if (e.target.classList.contains('inspector-close')) return;
                dragging = true;
                ox = e.clientX - panel.offsetLeft;
                oy = e.clientY - panel.offsetTop;
                e.preventDefault();
            }, { signal });
            doc.addEventListener('mousemove', e => {
                if (!dragging) return;
                panel.style.left = Math.max(0, Math.min(getWidth() - panel.offsetWidth, e.clientX - ox)) + 'px';
                panel.style.top = Math.max(0, Math.min(getHeight() - panel.offsetHeight, e.clientY - oy)) + 'px';
            }, { signal });
            doc.addEventListener('mouseup', () => { dragging = false; }, { signal });
        })();

        // ─── End Slider Inspector ─────────────────────────────────────────

        // Helper: convert hex to RGB for rgba()
        function hexToRgb(hex) {
            const r = parseInt(hex.substring(1, 3), 16);
            const g = parseInt(hex.substring(3, 5), 16);
            const b = parseInt(hex.substring(5, 7), 16);
            return `${r}, ${g}, ${b}`;
        }

        // Helper: get current state of toggle
        function getToggleState(action) {
            if (action === 'toggleDemo') return demoMode;
            if (action === 'captureTab') return tabAudioActive;
            if (action === 'toggleMic') return micActive;
            if (action === 'toggleWireframe') return material.wireframe;
            if (action === 'toggleFreeze') return physics.frozen;
            if (action === 'toggleLabels') return labelsVisible;
            if (action === 'toggleToolsHidden') return controlsHidden;
            if (action === 'toggleRecord') return isRecording;
            if (action === 'toggleReplay') return !!(replay && replay.active);
            return false;
        }

        // Update all toggle button states on the outer single-border .control-tile
        function updateToggleStates() {
            controlsEl.querySelectorAll('.control-tile').forEach(tile => {
                const visual = tile.querySelector('.param-visual');
                if (visual && visual.tileData && visual.tileData.type === 'toggle') {
                    if (visual.tileData.id === 'hide-tools') {
                        tile.classList.remove('tile-active');
                        return;
                    }
                    const isActive = getToggleState(visual.tileData.action);
                    tile.classList.toggle('tile-active', isActive);
                }
            });
        }

        // Keep old update function for backwards compat
        function updateAudioToggles() {
            updateToggleStates();
        }

        // Keyboard tile — one octave piano, octave arrows, instrument switcher
        function createKeyboardTile(visual, tileData) {
            const container = doc.createElement('div');
            container.style.cssText = `
                width: 100%; height: 100%;
                display: flex; flex-direction: column;
                background: rgba(10, 14, 39, 0.8);
                border-radius: 6px; overflow: hidden;
                user-select: none;
            `;

            const topBar = doc.createElement('div');
            topBar.style.cssText = `
                display: flex; align-items: center; justify-content: space-between;
                padding: 2px 6px; height: 22px; flex-shrink: 0;
                background: rgba(0, 229, 255, 0.08);
                border-bottom: 1px solid rgba(0, 229, 255, 0.15);
                font-size: 10px; color: #00e5ff;
            `;

            const octaveGroup = doc.createElement('div');
            octaveGroup.style.cssText = 'display: flex; align-items: center; gap: 4px;';

            const octDown = doc.createElement('span');
            octDown.textContent = '◀';
            octDown.style.cssText = 'cursor: pointer; opacity: 0.6; font-size: 9px;';
            octDown.addEventListener('click', (e) => {
                e.stopPropagation();
                keyboardOctave = Math.max(1, keyboardOctave - 1);
                updateKeyboardDisplay();
            });

            const octLabel = doc.createElement('span');
            octLabel.className = 'octave-label';
            octLabel.textContent = `C${keyboardOctave}`;
            octLabel.style.cssText = 'min-width: 20px; text-align: center; font-size: 10px;';

            const octUp = doc.createElement('span');
            octUp.textContent = '▶';
            octUp.style.cssText = 'cursor: pointer; opacity: 0.6; font-size: 9px;';
            octUp.addEventListener('click', (e) => {
                e.stopPropagation();
                keyboardOctave = Math.min(7, keyboardOctave + 1);
                updateKeyboardDisplay();
            });

            octaveGroup.appendChild(octDown);
            octaveGroup.appendChild(octLabel);
            octaveGroup.appendChild(octUp);

            const kbToggle = doc.createElement('span');
            kbToggle.className = 'kb-toggle';
            kbToggle.textContent = 'KB';
            kbToggle.title = 'Toggle computer-keyboard playing (A-K)';
            kbToggle.style.cssText = 'cursor: pointer; opacity: 0.45; font-size: 9px; padding: 1px 4px; border: 1px solid rgba(0, 229, 255, 0.25); border-radius: 3px;';
            kbToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleKeyboard();
            });

            const instGroup = doc.createElement('div');
            instGroup.style.cssText = 'display: flex; align-items: center; gap: 4px;';

            const instDown = doc.createElement('span');
            instDown.textContent = '◀';
            instDown.style.cssText = 'cursor: pointer; opacity: 0.6; font-size: 9px;';

            const instLabel = doc.createElement('span');
            instLabel.textContent = waveforms[0];
            instLabel.style.cssText = 'min-width: 48px; text-align: center; font-size: 10px;';

            const instUp = doc.createElement('span');
            instUp.textContent = '▶';
            instUp.style.cssText = 'cursor: pointer; opacity: 0.6; font-size: 9px;';

            instDown.addEventListener('click', (e) => {
                e.stopPropagation();
                instLabel.textContent = switchInstrument(-1);
            });
            instUp.addEventListener('click', (e) => {
                e.stopPropagation();
                instLabel.textContent = switchInstrument(1);
            });

            instGroup.appendChild(instDown);
            instGroup.appendChild(instLabel);
            instGroup.appendChild(instUp);

            container.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false, signal });
            octaveGroup.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                keyboardOctave = Math.max(1, Math.min(7, keyboardOctave + (e.deltaY < 0 ? 1 : -1)));
                updateKeyboardDisplay();
            }, { passive: false, signal });
            instGroup.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                instLabel.textContent = switchInstrument(e.deltaY < 0 ? 1 : -1);
            }, { passive: false, signal });

            topBar.appendChild(octaveGroup);
            topBar.appendChild(kbToggle);
            topBar.appendChild(instGroup);
            container.appendChild(topBar);

            const keysContainer = doc.createElement('div');
            keysContainer.style.cssText = `
                flex: 1; position: relative; display: flex;
                padding: 2px 2px 4px 2px;
            `;

            const whiteNotes = [0, 2, 4, 5, 7, 9, 11, 12];
            const blackNotes = [1, 3, null, 6, 8, 10, null];
            const whiteKeyNames = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'];

            whiteNotes.forEach((note, i) => {
                const key = doc.createElement('div');
                key.className = 'piano-key white-key';
                key.dataset.note = note;
                key.dataset.pitch = keyboardOctave * 12 + note;
                key.style.cssText = `
                    flex: 1; margin: 0 1px;
                    background: linear-gradient(to bottom, #e8e8e8, #ffffff);
                    border: 1px solid rgba(0, 0, 0, 0.3);
                    border-radius: 0 0 3px 3px;
                    cursor: pointer;
                    position: relative; z-index: 1;
                    transition: background 0.05s;
                    display: flex; align-items: flex-end; justify-content: center;
                    padding-bottom: 2px;
                    font-size: 7px; color: rgba(0, 0, 0, 0.3);
                `;
                key.textContent = whiteKeyNames[i];

                key.addEventListener('mousedown', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    initKeyboard();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOn(pitch);
                    key.classList.add('key-active');
                });
                key.addEventListener('mouseup', () => {
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });
                key.addEventListener('mouseleave', () => {
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });
                key.addEventListener('touchstart', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    initKeyboard();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOn(pitch);
                    key.classList.add('key-active');
                });
                key.addEventListener('touchend', (e) => {
                    e.preventDefault();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });

                keysContainer.appendChild(key);
            });

            blackNotes.forEach((note, i) => {
                if (note === null) return;
                const key = doc.createElement('div');
                key.className = 'piano-key black-key';
                key.dataset.note = note;
                key.dataset.pitch = keyboardOctave * 12 + note;
                const leftPct = ((i + 0.7) / whiteNotes.length) * 100;
                key.style.cssText = `
                    position: absolute;
                    left: ${leftPct}%;
                    width: ${(100 / whiteNotes.length) * 0.6}%;
                    height: 58%;
                    top: 2px;
                    background: linear-gradient(to bottom, #222, #000);
                    border: 1px solid rgba(0, 229, 255, 0.1);
                    border-radius: 0 0 2px 2px;
                    cursor: pointer;
                    z-index: 2;
                    transition: background 0.05s;
                `;

                key.addEventListener('mousedown', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    initKeyboard();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOn(pitch);
                    key.classList.add('key-active');
                });
                key.addEventListener('mouseup', () => {
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });
                key.addEventListener('mouseleave', () => {
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });
                key.addEventListener('touchstart', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    initKeyboard();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOn(pitch);
                    key.classList.add('key-active');
                });
                key.addEventListener('touchend', (e) => {
                    e.preventDefault();
                    const pitch = parseInt(key.dataset.pitch);
                    keyboardNoteOff(pitch);
                    key.classList.remove('key-active');
                });

                keysContainer.appendChild(key);
            });

            container.appendChild(keysContainer);
            visual.appendChild(container);
            keyboardDisplayElement = container;
        }

        // Synth Pad tile — one oscillator, low-pass filter, ADSR, mono one-note pad
        function createSynthPadTile(visual, tileData) {
            const accent = tileData.color || '#f59e0b';
            const container = doc.createElement('div');
            container.style.cssText = `
                width: 100%; height: 100%;
                display: flex; gap: 6px; padding: 6px;
                background: rgba(10, 14, 39, 0.8);
                border-radius: 6px; overflow: hidden;
                user-select: none; color: ${accent};
            `;

            const controlsCol = doc.createElement('div');
            controlsCol.style.cssText = `
                width: 172px; flex-shrink: 0;
                display: flex; flex-direction: column;
                justify-content: space-between;
            `;

            const pad = doc.createElement('div');
            pad.className = 'synth-pad';
            pad.style.cssText = `
                flex: 1; display: flex; flex-direction: column;
                align-items: center; justify-content: center; gap: 4px;
                border-radius: 8px; border: 2px solid ${accent};
                background: rgba(245, 158, 11, 0.15);
                cursor: pointer; transition: background 0.08s, box-shadow 0.08s;
                touch-action: none;
            `;
            const padMain = doc.createElement('div');
            padMain.textContent = 'TAP';
            padMain.style.cssText = 'font-size: 16px; font-weight: bold; letter-spacing: 2px; pointer-events: none;';
            const padSub = doc.createElement('div');
            padSub.className = 'synth-pad-sub';
            padSub.style.cssText = 'font-size: 9px; opacity: 0.85; pointer-events: none; text-align: center;';
            pad.appendChild(padMain);
            pad.appendChild(padSub);

            const noteCtrl = SYNTH_CONTROLS[0];
            function updatePadSub() {
                padSub.textContent = `${noteCtrl.fmt(synthPatch.note)} · ${SYNTH_WAVE_LABELS[synthPatch.wave]}`;
            }

            // Wave selector row
            const waveRow = doc.createElement('div');
            waveRow.className = 'synth-wave';
            waveRow.style.cssText = `
                display: flex; align-items: center; justify-content: space-between;
                height: 18px; padding: 0 2px; font-size: 9px;
                border-bottom: 1px solid rgba(245, 158, 11, 0.2);
                margin-bottom: 2px;
            `;
            const waveTitle = doc.createElement('span');
            waveTitle.textContent = 'Wave';
            waveTitle.style.cssText = 'opacity: 0.75; width: 40px;';
            const waveCtrl = doc.createElement('div');
            waveCtrl.style.cssText = 'display: flex; align-items: center; gap: 6px; flex: 1; justify-content: center;';
            const wavePrev = doc.createElement('span');
            wavePrev.textContent = '◀';
            wavePrev.style.cssText = 'cursor: pointer; opacity: 0.75; padding: 0 3px;';
            const waveLabel = doc.createElement('span');
            waveLabel.textContent = SYNTH_WAVE_LABELS[synthPatch.wave];
            waveLabel.style.cssText = 'cursor: pointer; min-width: 40px; text-align: center; font-weight: 600;';
            const waveNext = doc.createElement('span');
            waveNext.textContent = '▶';
            waveNext.style.cssText = 'cursor: pointer; opacity: 0.75; padding: 0 3px;';

            container.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false, signal });

            syncSynthWaveUI = () => {
                waveLabel.textContent = SYNTH_WAVE_LABELS[synthPatch.wave];
                updatePadSub();
            };

            function stepWave(dir) {
                const idx = SYNTH_WAVES.indexOf(synthPatch.wave);
                synthPatch.wave = SYNTH_WAVES[(idx + dir + SYNTH_WAVES.length) % SYNTH_WAVES.length];
                syncSynthWaveUI();
                emitControlChange('synth.wave', synthPatch.wave);
            }

            waveRow.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                stepWave(e.deltaY < 0 ? 1 : -1);
            }, { passive: false, signal });
            const stopOnly = (e) => { e.stopPropagation(); };
            wavePrev.addEventListener('mousedown', stopOnly);
            wavePrev.addEventListener('touchstart', stopOnly, { passive: true });
            wavePrev.addEventListener('click', (e) => { e.stopPropagation(); stepWave(-1); });
            waveLabel.addEventListener('mousedown', stopOnly);
            waveLabel.addEventListener('touchstart', stopOnly, { passive: true });
            waveLabel.addEventListener('click', (e) => { e.stopPropagation(); stepWave(1); });
            waveNext.addEventListener('mousedown', stopOnly);
            waveNext.addEventListener('touchstart', stopOnly, { passive: true });
            waveNext.addEventListener('click', (e) => { e.stopPropagation(); stepWave(1); });

            waveCtrl.appendChild(wavePrev);
            waveCtrl.appendChild(waveLabel);
            waveCtrl.appendChild(waveNext);
            waveRow.appendChild(waveTitle);
            waveRow.appendChild(waveCtrl);
            controlsCol.appendChild(waveRow);

            // Parameter rows
            SYNTH_CONTROLS.forEach((c) => {
                const row = doc.createElement('div');
                row.style.cssText = 'display: flex; align-items: center; gap: 6px; height: 16px;';

                const lbl = doc.createElement('span');
                lbl.textContent = c.label;
                lbl.style.cssText = 'font-size: 9px; width: 40px; flex-shrink: 0; opacity: 0.8;';

                const track = doc.createElement('div');
                track.className = 'synth-track';
                track.dataset.key = c.key;
                track.style.cssText = `
                    flex: 1; height: 4px; border-radius: 2px;
                    background: rgba(245, 158, 11, 0.25);
                    position: relative; cursor: pointer; touch-action: none;
                `;

                const thumb = doc.createElement('div');
                thumb.style.cssText = `
                    position: absolute; width: 10px; height: 10px;
                    border-radius: 50%; background: ${accent};
                    top: 50%; transform: translate(-50%, -50%);
                    box-shadow: 0 0 6px ${accent}; pointer-events: none;
                `;
                track.appendChild(thumb);

                const readout = doc.createElement('span');
                readout.style.cssText = 'font-size: 9px; width: 34px; flex-shrink: 0; text-align: right; opacity: 0.9;';

                function applyValue(v, emit = false) {
                    synthPatch[c.key] = v;
                    thumb.style.left = `${synthCtrlToPct(c, v) * 100}%`;
                    readout.textContent = c.fmt(v);
                    if (c.key === 'note') updatePadSub();
                    if (emit) emitControlChange(`synth.${c.key}`, v);
                }
                synthSliderUpdaters.set(c.key, applyValue);
                applyValue(synthPatch[c.key], false);

                function setFromClientX(clientX) {
                    const rect = track.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const pct = (clientX - rect.left) / rect.width;
                    applyValue(synthPctToCtrl(c, pct), true);
                }

                track.addEventListener('mousedown', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setFromClientX(e.clientX);
                    const onMove = (ev) => { setFromClientX(ev.clientX); };
                    const onUp = () => {
                        doc.removeEventListener('mousemove', onMove);
                        doc.removeEventListener('mouseup', onUp);
                    };
                    doc.addEventListener('mousemove', onMove, { signal });
                    doc.addEventListener('mouseup', onUp, { signal });
                });

                track.addEventListener('touchstart', (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    if (e.touches[0]) setFromClientX(e.touches[0].clientX);
                    const onMove = (ev) => {
                        if (ev.touches[0]) setFromClientX(ev.touches[0].clientX);
                    };
                    const onEnd = () => {
                        doc.removeEventListener('touchmove', onMove);
                        doc.removeEventListener('touchend', onEnd);
                        doc.removeEventListener('touchcancel', onEnd);
                    };
                    doc.addEventListener('touchmove', onMove, { passive: true, signal });
                    doc.addEventListener('touchend', onEnd, { signal });
                    doc.addEventListener('touchcancel', onEnd, { signal });
                }, { passive: false });

                row.addEventListener('wheel', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (c.key === 'note') {
                        const nextNote = Math.max(c.min, Math.min(c.max, Math.round(synthPatch.note + (e.deltaY < 0 ? 1 : -1))));
                        applyValue(nextNote, true);
                        return;
                    }
                    const step = e.shiftKey ? 0.005 : 0.025;
                    const curPct = synthCtrlToPct(c, synthPatch[c.key]);
                    applyValue(synthPctToCtrl(c, curPct + (e.deltaY < 0 ? step : -step)), true);
                }, { passive: false, signal });

                row.appendChild(lbl);
                row.appendChild(track);
                row.appendChild(readout);
                controlsCol.appendChild(row);
            });

            updatePadSub();

            let padHeld = false;
            function pressPad(e) {
                e.stopPropagation();
                e.preventDefault();
                padHeld = true;
                pad.classList.add('pad-active');
                synthNoteOn();
            }
            function releasePad() {
                if (!padHeld) return;
                padHeld = false;
                pad.classList.remove('pad-active');
                synthNoteOff();
            }
            pad.addEventListener('mousedown', pressPad);
            pad.addEventListener('touchstart', pressPad, { passive: false });
            pad.addEventListener('mouseup', releasePad);
            pad.addEventListener('mouseleave', () => { if (padHeld) releasePad(); });
            pad.addEventListener('touchend', releasePad);
            pad.addEventListener('touchcancel', releasePad);

            container.appendChild(controlsCol);
            container.appendChild(pad);
            visual.appendChild(container);
            visual.tileData = tileData;
        }

        // Mini-membrane - shows actuator/collector positions as SVG dots
        function createMiniMembraneTile(visual, tileData) {
            const container = doc.createElement('div');
            container.style.cssText = 'width: 100%; height: 100%; position: relative; background: rgba(0, 0, 0, 0.2); border-radius: 4px;';

            const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.style.cssText = 'width: 100%; height: 100%;';
            svg.setAttribute('viewBox', '0 0 100 100');

            container.appendChild(svg);
            visual.appendChild(container);
            visual.miniSvg = svg;
        }

        function updateMiniMembrane() {
            const tile = controlsEl.querySelector('.brane-tile-mini-membrane');
            if (!tile) return;

            const visual = tile.querySelector('.param-visual');
            if (!visual || !visual.miniSvg) return;

            const svg = visual.miniSvg;
            svg.innerHTML = '';

            // Map actuators to SVG coordinates
            const scale = 100 / membraneSize;

            actuators.forEach(act => {
                const cx = (act.x + membraneSize/2) * scale;
                const cy = (act.y + membraneSize/2) * scale;
                const color = '#' + act.baseColor.getHexString();

                const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
                circle.setAttribute('cx', cx);
                circle.setAttribute('cy', cy);
                circle.setAttribute('r', 2);
                circle.setAttribute('fill', color);
                svg.appendChild(circle);
            });

            collectors.forEach(col => {
                const cx = (col.x + membraneSize/2) * scale;
                const cy = (col.y + membraneSize/2) * scale;

                const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
                circle.setAttribute('cx', cx);
                circle.setAttribute('cy', cy);
                circle.setAttribute('r', 1.5);
                circle.setAttribute('fill', '#00ff00');
                svg.appendChild(circle);
            });
        }


        // Handle resize for container or explicit handle.resize(w, h)
        function handleResize(explicitW, explicitH) {
            if (disposed) return;
            const hasW = typeof explicitW === 'number' && explicitW > 0;
            const hasH = typeof explicitH === 'number' && explicitH > 0;
            if (hasW) { try { root.clientWidth = explicitW; } catch {} }
            if (hasH) { try { root.clientHeight = explicitH; } catch {} }
            const w = hasW ? explicitW : getWidth();
            const h = hasH ? explicitH : getHeight();
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
            relayoutTilesForSize(w, h);
        }

        let resizeObserver = null;
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver((entries) => {
                const entry = entries[entries.length - 1];
                if (!entry) return;
                const { width, height } = entry.contentRect;
                if (width > 0 && height > 0) handleResize(width, height);
            });
            resizeObserver.observe(root);
        }

        const actions = {
            toggleFreeze,
            toggleWireframe,
            toggleMic,
            toggleDemo,
            toggleLabels,
            cycleCoupling,
            cycleBoundary,
            cyclePalette,
            cycleBallColor,
            calmMembrane,
            stopAndClearAll,
            exportHeightmap,
            addActuator,
            addCollector,
            clearActuators,
            clearCollectors,
            placeCenterBall,
            placeCornerBalls,
            setCameraView,
            cycleCameraView,
            zoomAtPointer,
            toggleRecord,
            toggleReplay,
            startRecording,
            stopRecording,
            startReplay,
            stopReplay,
            encodeTake,
            decodeTake,
            exportTakeVideo,
            setCameraMove,
            resetMembrane,
            keyboardNoteOn,
            keyboardNoteOff,
            synthNoteOn,
            synthNoteOff,
            toggleToolsHidden,
            setToolsHidden,
        };

        function getControlValue(idOrAddr) {
            const desc = resolveControlDescriptor(idOrAddr, oscPrefix);
            const id = desc ? desc.id : idOrAddr;
            switch (id) {
                case 'waveSpeed': return params.waveSpeed;
                case 'damping': return params.damping;
                case 'actuatorGain': return params.actuatorGain;
                case 'ballOpacity': return params.ballOpacity;
                case 'gridResolution': return gridSize;
                case 'wireframe': return material.wireframe;
                case 'frozen': return physics.frozen;
                case 'demoMode': return demoMode;
                case 'labelsVisible': return labelsVisible;
                case 'controlsVisible': return !controlsHidden;
                case 'recording': return isRecording;
                case 'replaying': return !!(replay && replay.active);
                case 'palette': return PALETTES[paletteIndex].id;
                case 'coupling': return COUPLING_MODES[couplingModeIndex].id;
                case 'boundary': return BOUNDARY_MODES[boundaryModeIndex].id;
                case 'ballColor': return BALL_COLORS[ballColorIndex].id;
                case 'cameraView': return CAMERA_VIEWS[cameraViewIndex].id;
                case 'cameraMove': return CAMERA_MOVES[cameraMoveIndex].id;
                case 'synth.wave': return synthPatch.wave;
                case 'synth.note': return synthPatch.note;
                case 'synth.cutoff': return synthPatch.cutoff;
                case 'synth.resonance': return synthPatch.resonance;
                case 'synth.attack': return synthPatch.attack;
                case 'synth.decay': return synthPatch.decay;
                case 'synth.sustain': return synthPatch.sustain;
                case 'synth.release': return synthPatch.release;
                default: return undefined;
            }
        }

        function getValues() {
            const out = {};
            for (const c of BRANE_CONTROLS) {
                if (c.type !== 'trigger') {
                    out[c.id] = getControlValue(c.id);
                }
            }
            out.actuators = actuators.map(a => ({ id: a.id, x: a.x, y: a.y, channel: a.channel }));
            return out;
        }

        function triggerControl(idOrAddr, ...args) {
            const desc = resolveControlDescriptor(idOrAddr, oscPrefix);
            const id = desc ? desc.id : idOrAddr;
            suppressControlEcho++;
            try {
                switch (id) {
                    case 'placeCenterBall': return placeCenterBall();
                    case 'placeCornerBalls': return placeCornerBalls();
                    case 'removeBalls': return clearActuators();
                    case 'calmMembrane': return calmMembrane();
                    case 'stopAndClearAll': return stopAndClearAll();
                    case 'synthNoteOn': return synthNoteOn();
                    case 'synthNoteOff': return synthNoteOff();
                    case 'addActuator': return addActuator(...args);
                    case 'keyboardNoteOn': return keyboardNoteOn(...args);
                    case 'keyboardNoteOff': return keyboardNoteOff(...args);
                    default: return undefined;
                }
            } finally {
                suppressControlEcho--;
            }
        }

        function setControl(idOrObj, rawValue) {
            if (idOrObj && typeof idOrObj === 'object') {
                for (const [k, v] of Object.entries(idOrObj)) {
                    if (k === 'actuators' && Array.isArray(v)) {
                        clearActuators();
                        for (const a of v) {
                            if (a && typeof a.x === 'number' && typeof a.y === 'number') {
                                addActuator(a.x, a.y, a.channel || 'mono');
                            }
                        }
                    } else {
                        setControl(k, v);
                    }
                }
                return;
            }
            if (idOrObj === 'actuators' && Array.isArray(rawValue)) {
                clearActuators();
                for (const a of rawValue) {
                    if (a && typeof a.x === 'number' && typeof a.y === 'number') {
                        addActuator(a.x, a.y, a.channel || 'mono');
                    }
                }
                return;
            }

            const desc = resolveControlDescriptor(idOrObj, oscPrefix);
            if (!desc) return;
            if (desc.type === 'trigger') {
                triggerControl(desc.id);
                return;
            }
            const val = conformControlValue(desc, rawValue);
            if (val === undefined) return;

            suppressControlEcho++;
            try {
                switch (desc.id) {
                    case 'waveSpeed':
                    case 'damping':
                    case 'actuatorGain':
                    case 'ballOpacity':
                    case 'gridResolution': {
                        const s = sliderRegistry.get(desc.id);
                        if (s) {
                            s.updateSlider(val, desc.id === 'gridResolution');
                        } else {
                            params[desc.id] = val;
                            if (desc.id === 'waveSpeed') physics.waveSpeed = val;
                            if (desc.id === 'damping') physics.damping = val;
                            if (desc.id === 'gridResolution') rebuildMesh(val);
                        }
                        break;
                    }
                    case 'wireframe':
                        material.wireframe = val;
                        updateToggleStates();
                        break;
                    case 'frozen':
                        physics.setFrozen(val);
                        updateToggleStates();
                        break;
                    case 'demoMode':
                        if (demoMode !== val) toggleDemo();
                        break;
                    case 'labelsVisible':
                        setLabelsVisible(val);
                        break;
                    case 'controlsVisible':
                        setToolsHidden(!val);
                        break;
                    case 'recording':
                        if (val && !isRecording) startRecording();
                        else if (!val && isRecording) stopRecording();
                        updateToggleStates();
                        break;
                    case 'replaying':
                        if (val && !(replay && replay.active) && currentTake) startReplay(currentTake);
                        else if (!val && replay && replay.active) stopReplay();
                        updateToggleStates();
                        break;
                    case 'palette': {
                        const idx = PALETTES.findIndex(p => p.id === val || p.name.toLowerCase() === val);
                        if (idx >= 0) setPaletteIndex(idx);
                        break;
                    }
                    case 'coupling': {
                        const idx = COUPLING_MODES.findIndex(m => m.id === val);
                        if (idx >= 0) setCouplingIndex(idx);
                        break;
                    }
                    case 'boundary': {
                        const idx = BOUNDARY_MODES.findIndex(m => m.id === val);
                        if (idx >= 0) setBoundaryIndex(idx);
                        break;
                    }
                    case 'ballColor': {
                        const idx = BALL_COLORS.findIndex(b => b.id === val);
                        if (idx >= 0) setBallColorIndex(idx);
                        break;
                    }
                    case 'cameraView': {
                        const idx = CAMERA_VIEWS.findIndex(v => v.id === val);
                        if (idx >= 0) setCameraView(idx, true);
                        break;
                    }
                    case 'cameraMove': {
                        const idx = CAMERA_MOVES.findIndex(m => m.id === val);
                        if (idx >= 0) setCameraMove(idx);
                        break;
                    }
                    case 'synth.wave':
                        synthPatch.wave = val;
                        if (syncSynthWaveUI) syncSynthWaveUI();
                        break;
                    case 'synth.note':
                    case 'synth.cutoff':
                    case 'synth.resonance':
                    case 'synth.attack':
                    case 'synth.decay':
                    case 'synth.sustain':
                    case 'synth.release': {
                        const subKey = desc.id.slice('synth.'.length);
                        const fn = synthSliderUpdaters.get(subKey);
                        if (fn) fn(val, false);
                        else synthPatch[subKey] = val;
                        break;
                    }
                }
            } finally {
                suppressControlEcho--;
            }
        }

        const debug = {
            THREE,
            params,
            actions,
            scene,
            camera,
            controls,
            renderer,
            physics,
            material,
            getActuators: () => actuators,
            getCollectors: () => collectors,
            getCouplingMode: () => COUPLING_MODES[couplingModeIndex],
            getBoundaryMode: () => BOUNDARY_MODES[boundaryModeIndex],
            getPalette: () => PALETTES[paletteIndex],
            getBallColor: () => BALL_COLORS[ballColorIndex],
            getCameraView: () => CAMERA_VIEWS[cameraViewIndex],
            getCameraMove: () => CAMERA_MOVES[cameraMoveIndex],
            getTake: () => currentTake,
            isRecording: () => isRecording,
            isReplaying: () => !!(replay && replay.active),
            isCameraGliding: () => !!cameraTween,
            getLabelsVisible: () => labelsVisible,
            setDemoMode: (v) => { demoMode = Boolean(v); updateToggleStates(); },
            getSynthPatch: () => ({ ...synthPatch }),
            setSynthParam: (k, v) => { synthPatch[k] = v; },
            getSynthState: () => ({
                voiceActive: !!synthVoice,
                releaseScheduled: synthVoice ? synthVoice.releaseScheduled : false,
                frequency: synthVoice ? synthVoice.frequency : null,
                wave: synthVoice ? synthVoice.osc.type : null
            })
        };

        function setRunning(on) {
            if (disposed) return;
            const next = Boolean(on);
            if (next === running) return;
            running = next;
            if (!running) {
                if (rafId !== null) {
                    sched.cancelAnimationFrame(rafId);
                    rafId = null;
                }
            } else {
                lastFrameTime = sched.now();
                animate();
            }
        }

        function isRunning() {
            return running && !disposed;
        }

        function dispose() {
            if (disposed) return;
            disposed = true;
            running = false;
            abortController.abort();
            if (rafId !== null) {
                sched.cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (inspectorAnimFrame !== null) {
                sched.cancelAnimationFrame(inspectorAnimFrame);
                inspectorAnimFrame = null;
            }
            if (rebuildThrottle !== null) {
                clearTimeout(rebuildThrottle);
                rebuildThrottle = null;
            }
            Object.values(labelFlashTimers).forEach(t => clearTimeout(t));
            try { setInput(null); } catch {}
            try { stopReplay(); } catch {}
            try { if (isRecording) stopRecording(); } catch {}
            try { synthAllOff(); } catch {}
            try { Object.keys(activeNotes).forEach(p => keyboardNoteOff(Number(p))); } catch {}
            try { stopTabAudio(); } catch {}
            try {
                if (micActive && micInput) {
                    micInput.stop();
                    micActive = false;
                }
            } catch {}
            try {
                if (loopAudioElement) {
                    loopAudioElement.pause();
                    loopAudioElement.removeAttribute('src');
                    loopAudioElement.load();
                }
            } catch {}
            try {
                if (audioElement) {
                    audioElement.pause();
                    audioElement.removeAttribute('src');
                    audioElement.load();
                }
            } catch {}
            try { stopAudioOutput(); } catch {}
            if (resizeObserver) {
                resizeObserver.disconnect();
                resizeObserver = null;
            }
            try {
                scene.traverse((obj) => {
                    if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
                    if (obj.material) {
                        if (Array.isArray(obj.material)) obj.material.forEach(m => m && m.dispose && m.dispose());
                        else if (typeof obj.material.dispose === 'function') obj.material.dispose();
                    }
                });
            } catch {}
            try { controls.dispose(); } catch {}
            try { renderer.dispose(); } catch {}
            try { if (typeof renderer.forceContextLoss === 'function') renderer.forceContextLoss(); } catch {}
            try { root.remove(); } catch {}
            if (ownsAudioContext && audioContext && typeof audioContext.close === 'function') {
                audioContext.close().catch(() => {});
                audioContext = null;
            }
        }

        // Initialize and start
        initializeArrays();

        // Create control tiles
        createTiles();

        // Apply optional initial host audio input and initial parameter values
        if (options.input) {
            setInput(options.input);
        }
        if (options.params && typeof options.params === 'object') {
            setControl(options.params);
        }

        animate();

        return {
            controls: BRANE_CONTROLS,
            groups: BRANE_TILE_GROUPS,
            oscAddressSpace: (prefix = oscPrefix) => buildOscAddressSpace(prefix),
            set: setControl,
            get: getControlValue,
            getParams: getValues,
            getValues,
            trigger: triggerControl,
            setInput,
            setRunning,
            isRunning,
            resize: handleResize,
            dispose,
            debug,
        };
}
