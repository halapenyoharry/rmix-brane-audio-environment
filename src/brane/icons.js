/**
 * Monochrome SVG line icons sourced from /Volumes/Media/design-libraries/icons
 * (Lucide / Feather 24x24 stroke geometry) plus dynamic physical diagrams for
 * ball placement, ball-to-brane coupling, and brane edge boundary modes.
 * Zero emojis, zero inner icon borders.
 */

const LUCIDE_BODIES = {
    cast: '<path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M2 12a9 9 0 0 1 8 8m-8-4a5 5 0 0 1 4 4m-4 0h.01"/>',
    'folder-open': '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
    mic: '<path d="M12 19v3m7-12v2a7 7 0 0 1-14 0v-2"/><rect width="6" height="13" x="9" y="2" rx="3"/>',
    sine: '<path d="M2 12c2.4-7.2 5.2-7.2 7.6 0s5.2 7.2 7.6 0c1.4-4.2 3.1-4.2 4.8 0"/>',
    play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
    hexagon: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    'scan-eye': '<path d="M3 7V5a2 2 0 0 1 2-2h2m10 0h2a2 2 0 0 1 2 2v2m0 10v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="1.4"/><path d="M18.944 12.33a1 1 0 0 0 0-.66 7.5 7.5 0 0 0-13.888 0 1 1 0 0 0 0 .66 7.5 7.5 0 0 0 13.888 0"/>',
    minus: '<path d="M5 12h14"/>',
    pause: '<rect width="5" height="16" x="14" y="4" rx="1"/><rect width="5" height="16" x="5" y="4" rx="1"/>',
    video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect width="14" height="12" x="2" y="6" rx="2"/>',
    camera: '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
    save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7M7 3v4a1 1 0 0 0 1 1h7"/>',
    'folder-up': '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Zm-8-10v6"/><path d="m9 13 3-3 3 3"/>',
    'record-dot': '<circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="9" stroke-opacity="0.45"/>',
    'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    clapperboard: '<path d="m12.296 3.464 3.02 3.956M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3zM3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm3.18-5.724 3.1 3.899"/>',
    tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49m-6.41-.679a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143M2 2l20 20"/>',
};

export function renderIconSvg(name, size = 25) {
    const body = LUCIDE_BODIES[name] || LUCIDE_BODIES.hexagon;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="display:block;pointer-events:none">${body}</svg>`;
}

function ballPaint(ballEntry, uid = 'g') {
    if (!ballEntry || !ballEntry.hex) {
        return {
            defs: `<defs><linearGradient id="brane-ball-${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff3b5c"/><stop offset="50%" stop-color="#10b981"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs>`,
            fill: `url(#brane-ball-${uid})`,
            stroke: '#e2e8f0',
        };
    }
    const isDark = ballEntry.id === 'obsidian';
    return {
        defs: '',
        fill: ballEntry.hex,
        stroke: isDark ? '#94a3b8' : 'rgba(255,255,255,0.65)',
    };
}

/**
 * Ball placement & removal icons that follow the active ball color live:
 * - 'corners': 4 balls centered right over the 4 corners of the sheet
 * - 'center': 1 ball directly in the center of the sheet
 * - 'remove': ball lifted/cleared with a small cross (removes balls without resetting waves)
 */
export function renderBallPresetSvg(kind, ballEntry, size = 28) {
    const { defs, fill, stroke } = ballPaint(ballEntry, kind);
    const sheet = '<rect x="5" y="5" width="14" height="14" rx="1" fill="none" stroke="rgba(0,229,255,0.32)" stroke-width="1.2"/>';
    if (kind === 'corners') {
        const pts = [[5, 5], [19, 5], [5, 19], [19, 19]]
            .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.1" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/>`)
            .join('');
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block;pointer-events:none">${defs}${sheet}${pts}</svg>`;
    }
    if (kind === 'center') {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block;pointer-events:none">${defs}${sheet}<circle cx="12" cy="12" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="1"/></svg>`;
    }
    // 'remove': dashed ball + small x badge
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" style="display:block;pointer-events:none">${defs}<circle cx="10.5" cy="13" r="5.5" fill="${fill}" fill-opacity="0.24" stroke="${fill === `url(#brane-ball-${kind})` ? '#38bdf8' : fill}" stroke-width="1.5" stroke-dasharray="2.4 2"/><path d="M16 5l4.5 4.5M20.5 5L16 9.5" stroke="#f87171" stroke-width="1.9" stroke-linecap="round"/></svg>`;
}

/**
 * Visual cross-section showing how the ball's edge connects with the brane:
 * - 'bonded': inner pad welded into the sheet; sheet molds smoothly onto sphere belly
 * - 'glue': viscoelastic adhesive threads stretched between sphere belly and lifted sheet
 * - 'mallet': sphere strikes downward across an air gap into a dented sheet (lifts free)
 * - 'force': floating sphere radiating contactless pressure arcs onto a wave below
 */
export function renderCouplingSvg(modeId, ballEntry, size = 32) {
    const { defs, fill, stroke } = ballPaint(ballEntry, `cpl-${modeId}`);
    const sheetColor = '#00e5ff';
    let body = '';
    if (modeId === 'bonded') {
        body = `
            <circle cx="14" cy="12.5" r="5.5" fill="${fill}" fill-opacity="0.88" stroke="${stroke}" stroke-width="1"/>
            <path d="M2 16.5 C6.5 16.5 8.5 18 14 18 C19.5 18 21.5 16.5 26 16.5" stroke="${sheetColor}" stroke-width="1.9" stroke-linecap="round"/>
            <path d="M10.2 16.8 L17.8 16.8" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
        `;
    } else if (modeId === 'glue') {
        body = `
            <circle cx="14" cy="8.5" r="4.8" fill="${fill}" fill-opacity="0.88" stroke="${stroke}" stroke-width="1"/>
            <path d="M10.8 12.8 L10.2 17.6 M14 13.3 L14 16.6 M17.2 12.8 L17.8 17.6" stroke="${sheetColor}" stroke-opacity="0.85" stroke-width="1.35" stroke-linecap="round"/>
            <path d="M2 21 C7 21 10 16.4 14 16.4 C18 16.4 21 21 26 21" stroke="${sheetColor}" stroke-width="1.85" stroke-linecap="round"/>
        `;
    } else if (modeId === 'mallet') {
        body = `
            <circle cx="14" cy="7.5" r="4.6" fill="${fill}" fill-opacity="0.88" stroke="${stroke}" stroke-width="1"/>
            <path d="M14 13.2v4.3m-2.2-1.8L14 18l2.2-2.3" stroke="#fbbf24" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M2 19 C7.5 19 10.5 23.2 14 23.2 C17.5 23.2 20.5 19 26 19" stroke="${sheetColor}" stroke-width="1.85" stroke-linecap="round"/>
        `;
    } else {
        // 'force'
        body = `
            <circle cx="14" cy="7.2" r="4.3" fill="${fill}" fill-opacity="0.88" stroke="${stroke}" stroke-width="1"/>
            <path d="M9.5 13.4 A6.5 6.5 0 0 0 18.5 13.4" stroke="${sheetColor}" stroke-opacity="0.7" stroke-width="1.3" stroke-linecap="round"/>
            <path d="M7.2 16.2 A9.5 9.5 0 0 0 20.8 16.2" stroke="${sheetColor}" stroke-opacity="0.45" stroke-width="1.3" stroke-linecap="round"/>
            <path d="M2 21.5 Q8 18.8 14 21.5 T26 21.5" stroke="${sheetColor}" stroke-width="1.85" stroke-linecap="round"/>
        `;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" style="display:block;pointer-events:none">${defs}${body}</svg>`;
}

/**
 * Visual diagram for membrane outer edge conditions:
 * - 'fixed': clamped frame posts pinning both wave ends
 * - 'free': open ends heaving freely up and down without clamping
 * - 'infinite': waves travelling outward past open absorbing edges
 */
export function renderBoundarySvg(modeId, size = 29) {
    let body = '';
    if (modeId === 'fixed') {
        body = `
            <path d="M3.5 7v10M20.5 7v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            <path d="M3.5 12 Q7.8 6.5 12 12 T20.5 12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <circle cx="3.5" cy="12" r="1.6" fill="currentColor"/>
            <circle cx="20.5" cy="12" r="1.6" fill="currentColor"/>
        `;
    } else if (modeId === 'free') {
        body = `
            <path d="M3.5 5v14M20.5 5v14" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.3" stroke-dasharray="2 2"/>
            <path d="M3.5 8.2 Q8.5 15.5 13 11 T20.5 15.8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
            <circle cx="3.5" cy="8.2" r="1.8" fill="#0a0e27" stroke="currentColor" stroke-width="1.5"/>
            <circle cx="20.5" cy="15.8" r="1.8" fill="#0a0e27" stroke="currentColor" stroke-width="1.5"/>
        `;
    } else {
        body = `
            <path d="M6 12 Q9 8 12 12 T18 12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
            <path d="M5 12H1.8m2-2.2L1.5 12l2.3 2.2M19 12h3.2m-2-2.2L22.5 12l-2.3 2.2" stroke="currentColor" stroke-opacity="0.75" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        `;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" style="display:block;pointer-events:none">${body}</svg>`;
}
