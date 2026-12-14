/**
 * Membrane Physics Core Module
 *
 * Pure 2D damped wave equation simulation on a square grid with isotropic
 * 9-point Laplacian, freeze support, and 2D curved sphere-surface coupling.
 */

class MembranePhysics {
    constructor(options = {}) {
        // Membrane parameters
        this.gridSize = options.gridSize || 100;
        this.membraneSize = options.membraneSize || 200;
        this.waveSpeed = options.waveSpeed || 0.3;
        this.damping = options.damping || 0.00265;
        this.boundaryType = options.boundaryType || 'fixed'; // 'fixed', 'free', 'infinite'
        this.boundaryShape = options.boundaryShape || 'square'; // 'square', 'circle'
        this.boundaryStiffness = options.boundaryStiffness !== undefined ? options.boundaryStiffness : 0.0; // 0=free Neumann edge, 1=fixed
        this.boundaryAbsorption = options.boundaryAbsorption || 0.0; // 0=reflect, 1=absorb
        this.frozen = false;

        // Pre-allocated typed-array rows (never reallocated inside updatePhysics)
        this.heights = [];
        this._nextHeights = [];
        this.velocities = [];
        this.driven = [];

        this.initializeArrays();
    }

    initializeArrays() {
        const stride = this.gridSize + 1;
        this.heights = new Array(stride);
        this._nextHeights = new Array(stride);
        this.velocities = new Array(stride);
        this.driven = new Array(stride);
        for (let i = 0; i < stride; i++) {
            this.heights[i] = new Float64Array(stride);
            this._nextHeights[i] = new Float64Array(stride);
            this.velocities[i] = new Float64Array(stride);
            this.driven[i] = new Uint8Array(stride);
        }
    }

    setFrozen(frozen) {
        this.frozen = Boolean(frozen);
    }

    clearDriven() {
        for (let i = 0; i <= this.gridSize; i++) {
            this.driven[i].fill(0);
        }
    }

    /**
     * Allocate or return a reusable 2D viscoelastic glue layer buffer.
     * @param {number} maxFootprintSide - Odd side length (2 * ceil(r) + 1)
     */
    static createGlueState(maxFootprintSide) {
        const side = Math.max(3, maxFootprintSide | 0);
        const cells = side * side;
        return {
            side,
            exists: new Uint8Array(cells),
            topHeights: new Float64Array(cells),
            bottomHeights: new Float64Array(cells),
            bottomVelocities: new Float64Array(cells),
            restThickness: 0.10,
            stiffness: 0.28,
            damping: 0.45,
            tearThreshold: 0.6
        };
    }

    /**
     * Strike the membrane at a specific position
     * @param {number} x - X position (-membraneSize/2 to +membraneSize/2)
     * @param {number} y - Y position (-membraneSize/2 to +membraneSize/2)
     * @param {number} force - Strike force (amplitude)
     * @param {number} radius - Impact radius in grid cells
     */
    strikeMembrane(x, y, force = 2.0, radius = 6) {
        const gridX = Math.round((x / this.membraneSize + 0.5) * this.gridSize);
        const gridY = Math.round((y / this.membraneSize + 0.5) * this.gridSize);

        for (let i = -radius; i <= radius; i++) {
            for (let j = -radius; j <= radius; j++) {
                const gi = gridX + i;
                const gj = gridY + j;

                if (gi > 0 && gi < this.gridSize && gj > 0 && gj < this.gridSize) {
                    const dist2 = i * i + j * j;
                    const gaussian = Math.exp(-dist2 / (radius * radius * 0.5));
                    this.velocities[gi][gj] += force * gaussian * 0.1;
                }
            }
        }
    }

    /**
     * Apply continuous force at a position (for legacy callers)
     */
    applyForce(x, y, force) {
        const gridX = Math.round((x / this.membraneSize + 0.5) * this.gridSize);
        const gridY = Math.round((y / this.membraneSize + 0.5) * this.gridSize);

        if (gridX > 0 && gridX < this.gridSize &&
            gridY > 0 && gridY < this.gridSize) {
            this.velocities[gridX][gridY] += force * 0.1;
        }
    }

    /**
     * Couple a 3D sphere actuator's rigid curved bottom surface to the 2D grid.
     * Uses exact 3D sphere geometry (no rim-pinning profile multiplication):
     *   surfaceH(d) = displacement + (R - sqrt(R^2 - d^2)) / waveHeight
     * Supports four modes:
     *   - 'bonded': inner tangent pad bonded at full displacement + non-penetration across sphere belly
     *   - 'glue': physical viscoelastic matter layer between 3D sphere surface and free sheet
     *   - 'mallet': one-way rigid sphere collision (strikes down, separates on lift)
     *   - 'force': soft contactless Gaussian velocity field
     */
    applySphereCoupling({
        gridX,
        gridY,
        radiusCells,
        displacement,
        velocity = 0,
        mode = 'bonded',
        waveHeight = 20.0,
        glueState = null
    }) {
        const r = Math.max(1.5, radiusCells);
        const r2 = r * r;
        const rCeil = Math.ceil(r);
        const iBase = Math.round(gridX);
        const jBase = Math.round(gridY);
        const n = this.gridSize;
        const h = this.heights;
        const v = this.velocities;
        const driven = this.driven;
        const cellWorld = (this.membraneSize || 200) / n;
        const worldR = r * cellWorld;
        const worldR2 = worldR * worldR;

        if (mode === 'glue') {
            const side = 2 * rCeil + 1;
            let gs = glueState;
            if (!gs || gs.side !== side) {
                const fresh = MembranePhysics.createGlueState(side);
                if (gs && typeof gs === 'object') {
                    Object.assign(gs, fresh);
                } else {
                    gs = fresh;
                }
            }

            for (let di = -rCeil; di <= rCeil; di++) {
                const gi = iBase + di;
                const li = di + rCeil;
                for (let dj = -rCeil; dj <= rCeil; dj++) {
                    const gj = jBase + dj;
                    const lj = dj + rCeil;
                    const k = li * side + lj;

                    if (gi <= 0 || gi >= n || gj <= 0 || gj >= n) {
                        gs.exists[k] = 0;
                        gs.bottomVelocities[k] = 0;
                        continue;
                    }

                    const dx = gi - gridX;
                    const dy = gj - gridY;
                    const d2 = dx * dx + dy * dy;
                    if (d2 >= r2) {
                        gs.exists[k] = 0;
                        gs.bottomVelocities[k] = 0;
                        continue;
                    }

                    const dWorld2 = d2 * cellWorld * cellWorld;
                    const curvatureRise = (worldR - Math.sqrt(Math.max(0, worldR2 - dWorld2))) / waveHeight;
                    const ballBottom = displacement + curvatureRise;
                    const memH = h[gi][gj];

                    if (!gs.exists[k] && (ballBottom - memH) <= gs.restThickness) {
                        gs.exists[k] = 1;
                        gs.topHeights[k] = ballBottom;
                        gs.bottomHeights[k] = memH;
                        gs.bottomVelocities[k] = 0;
                    }

                    if (!gs.exists[k]) continue;

                    gs.topHeights[k] = ballBottom;
                    const strain = (gs.topHeights[k] - gs.bottomHeights[k]) - curvatureRise;

                    if (Math.abs(strain) > gs.tearThreshold) {
                        gs.exists[k] = 0;
                        gs.bottomVelocities[k] = 0;
                        continue;
                    }

                    const internalForce = gs.stiffness * strain - gs.damping * gs.bottomVelocities[k];
                    gs.bottomVelocities[k] += internalForce;
                    gs.bottomHeights[k] += gs.bottomVelocities[k];

                    v[gi][gj] += (gs.bottomHeights[k] - memH) * gs.stiffness;
                }
            }
            return gs;
        }

        if (mode === 'force') {
            const cutR = Math.ceil(r * 1.5);
            const cutR2 = r2 * 2.25;
            const invDenom = 1.0 / (0.5 * r2);
            for (let di = -cutR; di <= cutR; di++) {
                const gi = iBase + di;
                if (gi <= 0 || gi >= n) continue;
                for (let dj = -cutR; dj <= cutR; dj++) {
                    const gj = jBase + dj;
                    if (gj <= 0 || gj >= n) continue;
                    const dx = gi - gridX;
                    const dy = gj - gridY;
                    const d2 = dx * dx + dy * dy;
                    if (d2 > cutR2) continue;
                    const g = Math.exp(-d2 * invDenom);
                    v[gi][gj] += displacement * g * 0.12;
                }
            }
            return glueState;
        }

        if (mode === 'mallet') {
            for (let di = -rCeil; di <= rCeil; di++) {
                const gi = iBase + di;
                if (gi <= 0 || gi >= n) continue;
                for (let dj = -rCeil; dj <= rCeil; dj++) {
                    const gj = jBase + dj;
                    if (gj <= 0 || gj >= n) continue;
                    const dx = gi - gridX;
                    const dy = gj - gridY;
                    const d2 = dx * dx + dy * dy;
                    if (d2 >= r2) continue;

                    const dWorld2 = d2 * cellWorld * cellWorld;
                    const surfaceH = displacement + (worldR - Math.sqrt(Math.max(0, worldR2 - dWorld2))) / waveHeight;

                    if (h[gi][gj] > surfaceH) {
                        h[gi][gj] = surfaceH;
                        if (v[gi][gj] > velocity) {
                            v[gi][gj] = velocity;
                        }
                    }
                }
            }
            return glueState;
        }

        // Default: 'bonded' — rigid tangent contact pad + non-penetration across curved 3D sphere belly
        const bondR = Math.max(1.15, r * 0.38);
        const bondR2 = bondR * bondR;

        for (let di = -rCeil; di <= rCeil; di++) {
            const gi = iBase + di;
            if (gi <= 0 || gi >= n) continue;
            for (let dj = -rCeil; dj <= rCeil; dj++) {
                const gj = jBase + dj;
                if (gj <= 0 || gj >= n) continue;
                const dx = gi - gridX;
                const dy = gj - gridY;
                const d2 = dx * dx + dy * dy;
                if (d2 >= r2) continue;

                if (d2 <= bondR2) {
                    if (driven[gi][gj]) {
                        h[gi][gj] = 0.5 * (h[gi][gj] + displacement);
                        v[gi][gj] = 0.5 * (v[gi][gj] + velocity);
                    } else {
                        driven[gi][gj] = 1;
                        h[gi][gj] = displacement;
                        v[gi][gj] = velocity;
                    }
                } else {
                    const dWorld2 = d2 * cellWorld * cellWorld;
                    const surfaceH = displacement + (worldR - Math.sqrt(Math.max(0, worldR2 - dWorld2))) / waveHeight;
                    if (h[gi][gj] > surfaceH) {
                        h[gi][gj] = surfaceH;
                        if (v[gi][gj] > velocity) {
                            v[gi][gj] = velocity;
                        }
                    }
                }
            }
        }
        return glueState;
    }

    /**
     * Update physics simulation by one timestep.
     * Implements the 2D damped wave equation with an isotropic 9-point Laplacian:
     *   ∂²u/∂t² = c²∇²u - γ∂u/∂t
     */
    updatePhysics() {
        if (this.frozen) {
            return;
        }

        const n = this.gridSize;
        const h = this.heights;
        const nextH = this._nextHeights;
        const v = this.velocities;
        const driven = this.driven;
        const c2 = this.waveSpeed * this.waveSpeed;
        const keep = 1 - this.damping;

        for (let i = 1; i < n; i++) {
            const hPrev = h[i - 1];
            const hCurr = h[i];
            const hNext = h[i + 1];
            const vCurr = v[i];
            const dCurr = driven[i];
            const outCurr = nextH[i];

            for (let j = 1; j < n; j++) {
                if (dCurr[j]) {
                    outCurr[j] = hCurr[j];
                    continue;
                }

                const laplacian = (
                    4 * (hPrev[j] + hNext[j] + hCurr[j - 1] + hCurr[j + 1]) +
                    (hPrev[j - 1] + hPrev[j + 1] + hNext[j - 1] + hNext[j + 1]) -
                    20 * hCurr[j]
                ) / 6;

                const vij = (vCurr[j] + c2 * laplacian) * keep;
                vCurr[j] = vij;
                outCurr[j] = hCurr[j] + vij;
            }
        }

        this.applyBoundaryConditions(nextH);

        this._nextHeights = h;
        this.heights = nextH;
    }

    /**
     * Apply boundary conditions based on type and shape, leaving driven cells untouched.
     */
    applyBoundaryConditions(newHeights) {
        const n = this.gridSize;
        const driven = this.driven;
        const v = this.velocities;

        if (this.boundaryType === 'infinite') {
            const absorbWidth = Math.max(4, Math.round(n * 0.12));
            for (let i = 1; i < n; i++) {
                for (let j = 1; j < n; j++) {
                    if (driven[i][j]) continue;
                    const minDist = Math.min(i, n - i, j, n - j);
                    if (minDist < absorbWidth) {
                        const t = 1 - minDist / absorbWidth;
                        v[i][j] *= 1 - 0.22 * t * t;
                    }
                }
            }
            for (let i = 1; i < n; i++) {
                if (!driven[0][i]) { newHeights[0][i] = newHeights[1][i]; v[0][i] = v[1][i]; }
                if (!driven[n][i]) { newHeights[n][i] = newHeights[n - 1][i]; v[n][i] = v[n - 1][i]; }
                if (!driven[i][0]) { newHeights[i][0] = newHeights[i][1]; v[i][0] = v[i][1]; }
                if (!driven[i][n]) { newHeights[i][n] = newHeights[i][n - 1]; v[i][n] = v[i][n - 1]; }
            }
            if (!driven[0][0]) newHeights[0][0] = newHeights[1][1];
            if (!driven[0][n]) newHeights[0][n] = newHeights[1][n - 1];
            if (!driven[n][0]) newHeights[n][0] = newHeights[n - 1][1];
            if (!driven[n][n]) newHeights[n][n] = newHeights[n - 1][n - 1];
        } else if (this.boundaryShape === 'circle') {
            const centerX = n / 2;
            const centerY = n / 2;
            const radius = n / 2;

            for (let i = 0; i <= n; i++) {
                for (let j = 0; j <= n; j++) {
                    if (driven[i][j]) continue;
                    const dist = Math.hypot(i - centerX, j - centerY);
                    if (dist > radius - 10) {
                        const fade = Math.max(0, (radius - dist) / 10);
                        if (this.boundaryType === 'fixed') {
                            newHeights[i][j] *= fade;
                            v[i][j] *= fade;
                        } else if (this.boundaryType === 'free') {
                            newHeights[i][j] *= fade;
                        }
                    }
                }
            }
        } else {
            if (this.boundaryType === 'fixed') {
                for (let i = 0; i <= n; i++) {
                    if (!driven[0][i]) { newHeights[0][i] = 0; v[0][i] = 0; }
                    if (!driven[n][i]) { newHeights[n][i] = 0; v[n][i] = 0; }
                    if (!driven[i][0]) { newHeights[i][0] = 0; v[i][0] = 0; }
                    if (!driven[i][n]) { newHeights[i][n] = 0; v[i][n] = 0; }
                }
            } else if (this.boundaryType === 'free') {
                const scale = 1 - this.boundaryStiffness;
                for (let i = 1; i < n; i++) {
                    if (!driven[0][i]) { newHeights[0][i] = newHeights[1][i] * scale; v[0][i] = v[1][i] * scale; }
                    if (!driven[n][i]) { newHeights[n][i] = newHeights[n - 1][i] * scale; v[n][i] = v[n - 1][i] * scale; }
                    if (!driven[i][0]) { newHeights[i][0] = newHeights[i][1] * scale; v[i][0] = v[i][1] * scale; }
                    if (!driven[i][n]) { newHeights[i][n] = newHeights[i][n - 1] * scale; v[i][n] = v[i][n - 1] * scale; }
                }
                if (!driven[0][0]) newHeights[0][0] = newHeights[1][1] * scale;
                if (!driven[0][n]) newHeights[0][n] = newHeights[1][n - 1] * scale;
                if (!driven[n][0]) newHeights[n][0] = newHeights[n - 1][1] * scale;
                if (!driven[n][n]) newHeights[n][n] = newHeights[n - 1][n - 1] * scale;
            }
        }
    }

    /**
     * Get height map for rendering
     * @returns {Float32Array} Flattened array of heights
     */
    getHeightMap() {
        const stride = this.gridSize + 1;
        const heightMap = new Float32Array(stride * stride);
        let index = 0;
        for (let i = 0; i <= this.gridSize; i++) {
            for (let j = 0; j <= this.gridSize; j++) {
                heightMap[index++] = this.heights[i][j];
            }
        }
        return heightMap;
    }

    /**
     * Get height at specific grid position
     */
    getHeightAt(gridX, gridY) {
        if (gridX >= 0 && gridX <= this.gridSize &&
            gridY >= 0 && gridY <= this.gridSize) {
            return this.heights[gridX][gridY];
        }
        return 0;
    }

    /**
     * Reset membrane to flat state
     */
    reset() {
        for (let i = 0; i <= this.gridSize; i++) {
            this.heights[i].fill(0);
            this._nextHeights[i].fill(0);
            this.velocities[i].fill(0);
            this.driven[i].fill(0);
        }
    }

    /**
     * Set wave speed (c = √(T/ρ))
     */
    setWaveSpeed(speed) {
        this.waveSpeed = Math.max(0.0, Math.min(0.85, speed));
    }

    /**
     * Set damping coefficient
     */
    setDamping(damping) {
        this.damping = Math.max(0, Math.min(0.05, damping));
    }

    /**
     * Set boundary type
     */
    setBoundaryType(type) {
        if (['fixed', 'free', 'infinite'].includes(type)) {
            this.boundaryType = type;
        }
    }

    /**
     * Set boundary shape
     */
    setBoundaryShape(shape) {
        if (['square', 'circle'].includes(shape)) {
            this.boundaryShape = shape;
        }
    }

    /**
     * Update grid resolution (requires reinit)
     */
    setGridSize(size) {
        this.gridSize = Math.max(10, Math.min(200, size));
        this.initializeArrays();
    }
}

/**
 * Actuator class for audio-driven membrane control
 */
class MembraneActuator {
    constructor(x, y, membrane) {
        this.x = x;
        this.y = y;
        this.membrane = membrane;
        this.amplitude = 0;
        this.frequency = 440; // Hz
        this.phase = 0;
        this.gain = 1.0;
        this.active = true;
    }

    apply(deltaTime) {
        if (!this.active) return;
        this.phase += 2 * Math.PI * this.frequency * deltaTime;
        const force = this.amplitude * Math.sin(this.phase) * this.gain;
        this.membrane.applyForce(this.x, this.y, force);
    }

    setFromAudio(audioLevel) {
        this.amplitude = audioLevel * 10;
    }
}

// Export for use as module
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MembranePhysics, MembraneActuator };
}
