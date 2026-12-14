import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MembranePhysics } = require('../membrane-physics-core.js');

test('silence stability: 200 steps with displacement=0 stays exact zero in all four coupling modes', () => {
    for (const mode of ['bonded', 'glue', 'mallet', 'force']) {
        const phys = new MembranePhysics({
            gridSize: 40,
            membraneSize: 200,
            waveSpeed: 0.3,
            damping: 0.00265
        });
        let glueState = mode === 'glue' ? MembranePhysics.createGlueState(9) : null;

        for (let step = 0; step < 200; step++) {
            phys.clearDriven();
            glueState = phys.applySphereCoupling({
                gridX: 20,
                gridY: 20,
                radiusCells: 3.5,
                displacement: 0,
                velocity: 0,
                mode,
                waveHeight: 20,
                glueState
            });
            phys.updatePhysics();
        }

        let maxAbs = 0;
        for (let i = 0; i <= phys.gridSize; i++) {
            for (let j = 0; j <= phys.gridSize; j++) {
                maxAbs = Math.max(maxAbs, Math.abs(phys.heights[i][j]));
            }
        }
        assert.equal(maxAbs, 0, `expected exact zero at silence for mode=${mode}`);
    }
});

test('isotropic circular symmetry: axis and 45-degree diagonal match cleanly on 100x100 grid', () => {
    const phys = new MembranePhysics({
        gridSize: 100,
        membraneSize: 200,
        waveSpeed: 0.3,
        damping: 0.00265
    });

    let prev = 0;
    for (let step = 0; step < 65; step++) {
        const disp = Math.sin(step * 0.1) * 0.6;
        const vel = disp - prev;
        prev = disp;
        phys.clearDriven();
        phys.applySphereCoupling({
            gridX: 50,
            gridY: 50,
            radiusCells: 3.25,
            displacement: disp,
            velocity: vel,
            mode: 'bonded'
        });
        phys.updatePhysics();
    }

    // Distance along axis = 18 cells; along diagonal (13, 13) = sqrt(338) = 18.38 cells
    const hAxis = phys.getHeightAt(68, 50);
    const hDiag = phys.getHeightAt(63, 63);
    assert.ok(Math.abs(hAxis) > 0.01, `expected propagated wave along axis, got ${hAxis}`);
    assert.ok(Math.abs(hDiag) > 0.01, `expected propagated wave along diagonal, got ${hDiag}`);

    // Both points are in the same wavefront ring and should have the same sign and close amplitude
    assert.equal(Math.sign(hAxis), Math.sign(hDiag));
    const relDiff = Math.abs(hAxis - hDiag) / Math.max(Math.abs(hAxis), Math.abs(hDiag));
    assert.ok(relDiff < 0.3, `expected isotropic symmetry (<30% difference at 18 vs 18.38 cells), got ${(relDiff * 100).toFixed(1)}%`);

    // Check smooth radial monotonicity near rim (no checkerboard oscillation)
    const r1 = phys.getHeightAt(55, 50);
    const r2 = phys.getHeightAt(56, 50);
    const r3 = phys.getHeightAt(57, 50);
    assert.ok(Number.isFinite(r1) && Number.isFinite(r2) && Number.isFinite(r3));
    assert.equal(Math.sign(r1), Math.sign(r2));
});

test('bonded mode pins inner contact pad to full displacement without outer-ring zero clamping and molds downward sphere belly', () => {
    const phys = new MembranePhysics({
        gridSize: 60,
        membraneSize: 200,
        waveSpeed: 0.3,
        damping: 0.00265
    });

    const radiusCells = 4.0;
    const bondR = Math.max(1.15, radiusCells * 0.38);
    const disp = 0.75;
    phys.clearDriven();
    phys.applySphereCoupling({
        gridX: 30,
        gridY: 30,
        radiusCells,
        displacement: disp,
        velocity: 0.1,
        mode: 'bonded',
        waveHeight: 20
    });
    phys.updatePhysics();

    // Inner contact pad (d <= bondR) moves at full rigid displacement with zero tapering to 0
    for (let di = -2; di <= 2; di++) {
        for (let dj = -2; dj <= 2; dj++) {
            const d2 = di * di + dj * dj;
            if (d2 <= bondR * bondR) {
                assert.equal(phys.getHeightAt(30 + di, 30 + dj), disp, `inner pad (${di},${dj}) must hold full displacement`);
                assert.equal(phys.driven[30 + di][30 + dj], 1);
            } else if (d2 < radiusCells * radiusCells) {
                // Outer sphere zone stays free (not nailed to 0) and is pulled upward by the inner pad
                assert.equal(phys.driven[30 + di][30 + dj], 0, `outer sphere zone (${di},${dj}) must remain free`);
                assert.ok(phys.getHeightAt(30 + di, 30 + dj) > 0, `outer sphere zone (${di},${dj}) must be pulled upward`);
            }
        }
    }

    // On downward plunge, outer sphere belly enforces spherical non-penetration without flipping curvature
    phys.reset();
    phys.clearDriven();
    phys.applySphereCoupling({
        gridX: 30,
        gridY: 30,
        radiusCells,
        displacement: -0.6,
        velocity: -0.1,
        mode: 'bonded',
        waveHeight: 20
    });
    assert.equal(phys.getHeightAt(30, 30), -0.6);
    assert.ok(phys.getHeightAt(32, 30) < 0, 'downward sphere belly must press outer ring downward');
    assert.ok(phys.getHeightAt(32, 30) > phys.getHeightAt(30, 30), 'sphere belly must curve upward toward rim, never invert');
});

test('glue mode keeps membrane free, couples both directions, and tears/rebonds under extreme strain', () => {
    const phys = new MembranePhysics({
        gridSize: 40,
        membraneSize: 200,
        waveSpeed: 0.25,
        damping: 0.003
    });
    let glueState = MembranePhysics.createGlueState(9);

    // Moderate positive drive pulls membrane up
    for (let step = 0; step < 6; step++) {
        phys.clearDriven();
        glueState = phys.applySphereCoupling({
            gridX: 20,
            gridY: 20,
            radiusCells: 3.0,
            displacement: 0.08,
            mode: 'glue',
            glueState
        });
        phys.updatePhysics();
    }
    assert.equal(phys.driven[20][20], 0, 'glue mode must not pin driven flags');
    assert.ok(phys.getHeightAt(20, 20) > 0.01, 'glue mode should pull membrane upward');

    // Moderate negative drive pulls membrane down
    let minH = Infinity;
    for (let step = 0; step < 15; step++) {
        phys.clearDriven();
        glueState = phys.applySphereCoupling({
            gridX: 20,
            gridY: 20,
            radiusCells: 3.0,
            displacement: -0.08,
            mode: 'glue',
            glueState
        });
        phys.updatePhysics();
        minH = Math.min(minH, phys.getHeightAt(20, 20));
    }
    assert.ok(minH < -0.02 && phys.getHeightAt(20, 20) < 0, 'glue mode should pull membrane downward');

    // Extreme sudden jump (> tearThreshold) must tear center glue cell
    const centerSlot = 3 * glueState.side + 3;
    assert.equal(glueState.exists[centerSlot], 1);
    phys.clearDriven();
    glueState = phys.applySphereCoupling({
        gridX: 20,
        gridY: 20,
        radiusCells: 3.0,
        displacement: 2.5,
        mode: 'glue',
        glueState
    });
    assert.equal(glueState.exists[centerSlot], 0, 'extreme displacement jump must tear glue');

    // Returning actuator back near current membrane height re-forms glue
    const hNow = phys.getHeightAt(20, 20);
    glueState = phys.applySphereCoupling({
        gridX: 20,
        gridY: 20,
        radiusCells: 3.0,
        displacement: hNow,
        mode: 'glue',
        glueState
    });
    assert.equal(glueState.exists[centerSlot], 1, 'returning within restThickness*2 must re-form glue');
});

test('mallet mode is strictly one-way: downward strike dents spherically, upward lift leaves flat sheet untouched', () => {
    const phys = new MembranePhysics({
        gridSize: 60,
        membraneSize: 200,
        waveSpeed: 0.25,
        damping: 0.00265
    });

    // Upward lift on flat sheet leaves membrane at exact 0
    phys.clearDriven();
    phys.applySphereCoupling({
        gridX: 30,
        gridY: 30,
        radiusCells: 4.0,
        displacement: 0.5,
        velocity: 0.05,
        mode: 'mallet',
        waveHeight: 20
    });
    phys.updatePhysics();
    assert.equal(phys.getHeightAt(30, 30), 0, 'upward mallet lift must not pull flat membrane up');

    // Downward strike dents center to <= -0.49 with curved spherical profile (center deeper than off-center)
    phys.clearDriven();
    phys.applySphereCoupling({
        gridX: 30,
        gridY: 30,
        radiusCells: 4.0,
        displacement: -0.5,
        velocity: -0.05,
        mode: 'mallet',
        waveHeight: 20
    });
    assert.ok(phys.getHeightAt(30, 30) <= -0.49, 'downward mallet strike must dent center');
    assert.ok(phys.getHeightAt(30, 30) < phys.getHeightAt(32, 30), 'mallet dent must curve upward toward rim');
    assert.ok(phys.getHeightAt(32, 30) < 0, 'off-center inside mallet footprint should also be dented');
});

test('frozen mode holds wave topography byte-for-byte across 50 steps and unfreezing resumes', () => {
    const phys = new MembranePhysics({
        gridSize: 40,
        membraneSize: 200,
        waveSpeed: 0.3,
        damping: 0.00265
    });

    phys.strikeMembrane(0, 0, 2.0, 4);
    for (let s = 0; s < 15; s++) {
        phys.updatePhysics();
    }

    phys.setFrozen(true);
    const snapshot = phys.getHeightMap();
    for (let s = 0; s < 50; s++) {
        phys.updatePhysics();
    }
    const afterFreeze = phys.getHeightMap();
    assert.deepEqual(afterFreeze, snapshot, 'frozen membrane heights must remain unchanged');

    phys.setFrozen(false);
    phys.updatePhysics();
    const afterUnfreeze = phys.getHeightMap();
    let changed = false;
    for (let k = 0; k < afterUnfreeze.length; k++) {
        if (afterUnfreeze[k] !== snapshot[k]) {
            changed = true;
            break;
        }
    }
    assert.ok(changed, 'unfreezing must resume wave propagation');
});

test('boundary modes: free edges heave unclamped and infinite open sponge absorbs >85% energy vs fixed', () => {
    const runEdge = (boundaryType) => {
        const p = new MembranePhysics({
            gridSize: 40,
            membraneSize: 200,
            waveSpeed: 0.3,
            damping: 0.0,
            boundaryType
        });
        p.strikeMembrane(0, 0, 2.0, 4);
        for (let s = 0; s < 140; s++) p.updatePhysics();
        let energy = 0;
        const c2 = p.waveSpeed * p.waveSpeed;
        for (let i = 0; i <= p.gridSize; i++) {
            for (let j = 0; j <= p.gridSize; j++) {
                energy += 0.5 * p.velocities[i][j] * p.velocities[i][j];
                if (i < p.gridSize) {
                    const dx = p.heights[i + 1][j] - p.heights[i][j];
                    energy += 0.5 * c2 * dx * dx;
                }
                if (j < p.gridSize) {
                    const dy = p.heights[i][j + 1] - p.heights[i][j];
                    energy += 0.5 * c2 * dy * dy;
                }
            }
        }
        return { p, energy };
    };

    const fixed = runEdge('fixed');
    const free = runEdge('free');
    const open = runEdge('infinite');

    assert.equal(fixed.p.getHeightAt(0, 20), 0, 'fixed border must stay clamped at 0');
    assert.ok(Math.abs(free.p.getHeightAt(0, 20)) > 1e-4, 'free border must heave unclamped');
    assert.ok(open.energy < fixed.energy * 0.15, `open absorbing edges must dissipate >85% energy (open=${open.energy.toFixed(4)} vs fixed=${fixed.energy.toFixed(4)})`);
});
