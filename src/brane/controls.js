/**
 * Declarative OSC control schema and spatial UI groupings for rmix-BAE.
 *
 * Matches Exoskeleton's OSCQuery-style dial contract (range, choice, toggle, trigger)
 * without importing any host framework, so standalone port 48001 and Exoskeleton
 * panels drive the exact same control surface.
 */

/**
 * Spatial groupings from Harold's 2026-12-22 layout arrangement:
 * - `touching`: tiles placed edge-to-edge as candidates for future unified UI group frames.
 * - `companions`: nearby tiles thought of alongside the group without belonging inside it.
 */
export const BRANE_TILE_GROUPS = [
    {
        id: 'map-and-balls',
        label: 'Map, Ball Appearance, and Ball Placement',
        anchor: 'top-left',
        touching: ['mini-membrane', 'ball-opacity', 'ball-color', 'place-corners', 'place-center', 'remove-balls'],
        companions: [],
    },
    {
        id: 'mesh-surface',
        label: 'Mesh Surface Appearance',
        anchor: 'top-left-center',
        touching: ['wireframe', 'grid-size', 'palette'],
        companions: ['coupling', 'boundary'],
    },
    {
        id: 'brane-physics',
        label: 'Brane Drive and Wave Physics',
        anchor: 'top-center',
        touching: ['gain', 'wave-speed', 'damping'],
        companions: [],
    },
    {
        id: 'instruments',
        label: 'Playable Note and Synth Instruments',
        anchor: 'top-right',
        touching: ['keyboard', 'synth-pad'],
        companions: [],
    },
    {
        id: 'sound-sources',
        label: 'External and Demo Sound Sources',
        anchor: 'left-column',
        touching: ['tab-capture', 'file-input', 'mic-input', 'demo-sine', 'demo-loops'],
        companions: ['clear-all'],
    },
    {
        id: 'motion-and-camera',
        label: 'Membrane Hold and Cinematic Camera Drift',
        anchor: 'bottom-left',
        touching: ['calm', 'freeze', 'camera-move'],
        companions: ['clear-all', 'camera-view'],
    },
    {
        id: 'take-recorder',
        label: 'Deterministic Math Take Recorder and Video Export',
        anchor: 'bottom-center',
        touching: ['take-save', 'take-load', 'take-record', 'take-replay', 'take-export'],
        companions: ['export-heightmap'],
    },
    {
        id: 'view-chrome',
        label: 'Tooltip Legend, Fullscreen, and Tool Visibility',
        anchor: 'bottom-right',
        touching: ['labels', 'fullscreen'],
        companions: ['hide-tools'],
    },
];

export const BRANE_CONTROLS = [
    // Brane physics & drive
    { id: 'actuatorGain', address: '/brane/actuatorGain', label: 'Actuator Gain', group: 'brane-physics', type: 'range', min: 0, max: 30, step: 0.05, default: 15.0 },
    { id: 'waveSpeed', address: '/brane/waveSpeed', label: 'Tension / Speed', group: 'brane-physics', type: 'range', min: 0.001, max: 0.45, step: 0.0005, default: 0.193 },
    { id: 'damping', address: '/brane/damping', label: 'Damping', group: 'brane-physics', type: 'range', min: 0, max: 0.05, step: 0.0001, default: 0.02217 },

    // Mesh surface & edge physics
    { id: 'wireframe', address: '/brane/wireframe', label: 'Wireframe', group: 'mesh-surface', type: 'toggle', default: true },
    { id: 'gridResolution', address: '/brane/gridResolution', label: 'Mesh Grid', group: 'mesh-surface', type: 'range', min: 20, max: 150, step: 1, default: 150 },
    {
        id: 'palette',
        address: '/brane/palette',
        label: 'Membrane Color',
        group: 'mesh-surface',
        type: 'choice',
        default: 'spectrum',
        options: [
            { value: 'spectrum', label: 'Spectrum' },
            { value: 'bw', label: 'Black & white' },
            { value: 'updown', label: 'Up / down' },
            { value: 'heat', label: 'Heat' },
            { value: 'ice', label: 'Ice' },
            { value: 'viridis', label: 'Viridis' },
        ],
    },
    {
        id: 'coupling',
        address: '/brane/coupling',
        label: 'Ball-to-Brane Edge',
        group: 'mesh-surface',
        type: 'choice',
        default: 'bonded',
        options: [
            { value: 'bonded', label: 'Bonded' },
            { value: 'glue', label: 'Glue' },
            { value: 'mallet', label: 'Mallet' },
            { value: 'force', label: 'Force' },
        ],
    },
    {
        id: 'boundary',
        address: '/brane/boundary',
        label: 'Brane Outer Edges',
        group: 'mesh-surface',
        type: 'choice',
        default: 'fixed',
        options: [
            { value: 'fixed', label: 'Fixed' },
            { value: 'free', label: 'Free' },
            { value: 'infinite', label: 'Open' },
        ],
    },

    // Ball appearance & placement
    { id: 'ballOpacity', address: '/brane/ballOpacity', label: 'Ball Opacity', group: 'map-and-balls', type: 'range', min: 0, max: 1, step: 0.01, default: 0.68 },
    {
        id: 'ballColor',
        address: '/brane/ballColor',
        label: 'Ball Color',
        group: 'map-and-balls',
        type: 'choice',
        default: 'ruby',
        options: [
            { value: 'ruby', label: 'Ruby' },
            { value: 'amber', label: 'Amber' },
            { value: 'cyan', label: 'Cyan' },
            { value: 'violet', label: 'Violet' },
            { value: 'emerald', label: 'Emerald' },
            { value: 'pearl', label: 'Pearl' },
            { value: 'obsidian', label: 'Obsidian' },
            { value: 'auto', label: 'By Size' },
        ],
    },
    { id: 'placeCornerBalls', address: '/brane/placeCornerBalls', label: '4 Corner Balls', group: 'map-and-balls', type: 'trigger' },
    { id: 'placeCenterBall', address: '/brane/placeCenterBall', label: 'Center Ball', group: 'map-and-balls', type: 'trigger' },
    { id: 'removeBalls', address: '/brane/removeBalls', label: 'Remove Balls', group: 'map-and-balls', type: 'trigger' },

    // Motion, camera, and reset
    { id: 'frozen', address: '/brane/frozen', label: 'Freeze', group: 'motion-and-camera', type: 'toggle', default: false },
    { id: 'calmMembrane', address: '/brane/calmMembrane', label: 'Calm Waves', group: 'motion-and-camera', type: 'trigger' },
    { id: 'stopAndClearAll', address: '/brane/stopAndClearAll', label: 'Stop & Clear', group: 'motion-and-camera', type: 'trigger' },
    {
        id: 'cameraView',
        address: '/brane/cameraView',
        label: 'Camera View',
        group: 'motion-and-camera',
        type: 'choice',
        default: 'front',
        options: [
            { value: 'front', label: 'Front' },
            { value: 'top', label: "God's Eye" },
            { value: 'horizon', label: 'Low Horizon' },
            { value: 'corner', label: 'Corner' },
            { value: 'side', label: 'Side' },
        ],
    },
    {
        id: 'cameraMove',
        address: '/brane/cameraMove',
        label: 'Camera Move',
        group: 'motion-and-camera',
        type: 'choice',
        default: 'free',
        options: [
            { value: 'free', label: 'Free' },
            { value: 'orbit', label: 'Slow Orbit' },
            { value: 'rise', label: "Rise to God's Eye" },
            { value: 'push', label: 'Push In' },
            { value: 'drift', label: 'Drift Across' },
            { value: 'spiral', label: 'Spiral Down' },
        ],
    },

    // Sound sources & synth patch
    { id: 'demoMode', address: '/brane/demoMode', label: 'Demo Sine', group: 'sound-sources', type: 'toggle', default: false },
    {
        id: 'synth.wave',
        address: '/brane/synth/wave',
        label: 'Synth Wave',
        group: 'instruments',
        type: 'choice',
        default: 'sawtooth',
        options: [
            { value: 'sawtooth', label: 'Saw' },
            { value: 'square', label: 'Square' },
            { value: 'triangle', label: 'Tri' },
            { value: 'sine', label: 'Sine' },
        ],
    },
    { id: 'synth.note', address: '/brane/synth/note', label: 'Synth Note', group: 'instruments', type: 'range', min: 24, max: 84, step: 1, default: 48 },
    { id: 'synth.cutoff', address: '/brane/synth/cutoff', label: 'Synth Cutoff', group: 'instruments', type: 'range', min: 60, max: 12000, step: 1, default: 1800, unit: 'Hz' },
    { id: 'synth.resonance', address: '/brane/synth/resonance', label: 'Synth Resonance', group: 'instruments', type: 'range', min: 0.5, max: 20, step: 0.1, default: 6 },
    { id: 'synth.attack', address: '/brane/synth/attack', label: 'Synth Attack', group: 'instruments', type: 'range', min: 0.001, max: 2, step: 0.001, default: 0.005, unit: 's' },
    { id: 'synth.decay', address: '/brane/synth/decay', label: 'Synth Decay', group: 'instruments', type: 'range', min: 0.01, max: 2, step: 0.005, default: 0.25, unit: 's' },
    { id: 'synth.sustain', address: '/brane/synth/sustain', label: 'Synth Sustain', group: 'instruments', type: 'range', min: 0, max: 1, step: 0.01, default: 0 },
    { id: 'synth.release', address: '/brane/synth/release', label: 'Synth Release', group: 'instruments', type: 'range', min: 0.01, max: 3, step: 0.01, default: 0.2, unit: 's' },
    { id: 'synthNoteOn', address: '/brane/synth/noteOn', label: 'Synth Note On', group: 'instruments', type: 'trigger' },
    { id: 'synthNoteOff', address: '/brane/synth/noteOff', label: 'Synth Note Off', group: 'instruments', type: 'trigger' },

    // Takes & UI chrome
    { id: 'recording', address: '/brane/recording', label: 'Record Take', group: 'take-recorder', type: 'toggle', default: false },
    { id: 'replaying', address: '/brane/replaying', label: 'Replay Take', group: 'take-recorder', type: 'toggle', default: false },
    { id: 'labelsVisible', address: '/brane/labelsVisible', label: 'Show All Tooltips', group: 'view-chrome', type: 'toggle', default: false },
    { id: 'controlsVisible', address: '/brane/controlsVisible', label: 'Show Floating Tools', group: 'view-chrome', type: 'toggle', default: true },
];

const BY_ID = new Map();
const BY_SUFFIX = new Map();
for (const c of BRANE_CONTROLS) {
    BY_ID.set(c.id, c);
    const suffix = c.address.replace(/^\/brane\//, '');
    BY_SUFFIX.set(suffix, c);
}

// Backwards-compatible aliases
const ALIASES = {
    demoSine: 'demoMode',
    clearActuators: 'removeBalls',
    clearAll: 'stopAndClearAll',
    resetMembrane: 'calmMembrane',
};

export function resolveControlDescriptor(idOrAddress, customPrefix = '/brane') {
    if (typeof idOrAddress !== 'string' || !idOrAddress) return null;
    const aliased = ALIASES[idOrAddress] || idOrAddress;
    if (BY_ID.has(aliased)) return BY_ID.get(aliased);

    let trimmed = aliased.trim();
    if (customPrefix && trimmed.startsWith(customPrefix + '/')) {
        trimmed = trimmed.slice(customPrefix.length + 1);
    } else if (trimmed.startsWith('/brane/')) {
        trimmed = trimmed.slice('/brane/'.length);
    } else if (trimmed.startsWith('/')) {
        // Strip leading `/<ns>/<panelId>/` or `/<ns>/` by matching trailing 1 or 2 segments
        const parts = trimmed.split('/').filter(Boolean);
        if (parts.length >= 2) {
            const two = `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
            if (BY_SUFFIX.has(two)) return BY_SUFFIX.get(two);
        }
        if (parts.length >= 1) {
            const one = parts[parts.length - 1];
            const oneAliased = ALIASES[one] || one;
            if (BY_ID.has(oneAliased)) return BY_ID.get(oneAliased);
            if (BY_SUFFIX.has(oneAliased)) return BY_SUFFIX.get(oneAliased);
        }
    }
    if (BY_SUFFIX.has(trimmed)) return BY_SUFFIX.get(trimmed);
    const dotForm = trimmed.replace(/\//g, '.');
    if (BY_ID.has(dotForm)) return BY_ID.get(dotForm);
    return null;
}

export function conformControlValue(desc, raw) {
    if (!desc) return undefined;
    if (desc.type === 'range') {
        const n = Number(raw);
        if (!Number.isFinite(n)) return undefined;
        let clamped = Math.max(desc.min, Math.min(desc.max, n));
        if (desc.step === 1) clamped = Math.round(clamped);
        return clamped;
    }
    if (desc.type === 'toggle') {
        if (typeof raw === 'boolean') return raw;
        if (raw === 1 || raw === '1' || raw === 'true') return true;
        if (raw === 0 || raw === '0' || raw === 'false') return false;
        return undefined;
    }
    if (desc.type === 'choice') {
        const s = String(raw).trim().toLowerCase();
        const hit = desc.options.find(
            (o) => o.value.toLowerCase() === s || o.label.toLowerCase() === s
        );
        return hit ? hit.value : undefined;
    }
    return undefined;
}

export function buildOscAddressSpace(prefix = '/brane') {
    const clean = (prefix || '/brane').replace(/\/+$/, '') || '/brane';
    return BRANE_CONTROLS.map((c) => ({
        ...c,
        address: c.address.replace(/^\/brane/, clean),
        options: c.options ? c.options.map((o) => ({ ...o })) : undefined,
    }));
}
