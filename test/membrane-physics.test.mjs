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

test('bonded mode imposes gapless spherical-cap Dirichlet profile and pulls adjacent free cells immediately', () => {
    const phys = new MembranePhysics({
        gridSize: 60,
        membraneSize: 200,
        waveSpeed: 0.3,
        damping: 0.00265
    });

    const radiusCells = 4.0;
    const disp = 0.75;
    phys.clearDriven();
    phys.applySphereCoupling({
        gridX: 30,
        gridY: 30,
        radiusCells,
        displacement: disp,
        velocity: 0.1,
        mode: 'bonded'
    });
    phys.updatePhysics();

    // Check cells strictly inside r < 4 match spherical cap profile
    for (let di = -3; di <= 3; di++) {
        for (let dj = -3; dj <= 3; dj++) {
            const d2 = di * di + dj * dj;
            if (d2 >= radiusCells * radiusCells) continue;
            const expected = disp * Math.sqrt(radiusCells * radiusCells - d2) / radiusCells;
            assert.ok(
                Math.abs(phys.getHeightAt(30 + di, 30 + dj) - expected) < 1e-12,
                `bonded cell (${di},${dj}) diverged from spherical cap`
            );
            assert.equal(phys.driven[30 + di][30 + dj], 1);
        }
    }

    // Immediately adjacent free cell outside r=4 (e.g. (34, 30)) must be pulled positive on step 1
    assert.equal(phys.driven[34][30], 0);
    assert.ok(phys.getHeightAt(34, 30) > 0, 'adjacent free cell must be pulled upward by bonded rim');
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
