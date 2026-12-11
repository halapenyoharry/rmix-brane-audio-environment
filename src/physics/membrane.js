/**
 * Membrane: the one physics module for rmix-BAE.
 *
 * A damped 2D wave equation on a square grid of (size + 1)^2 points:
 *
 *   ∂²u/∂t² = c²∇²u − γ ∂u/∂t + F
 *
 * stepped as   v += c²·∇²u + F ;  v *= (1 − γ) ;  u += v
 * (the same scheme and parameter meanings as the earlier code: c is cells per
 * step, γ is the fraction of velocity lost per step).
 *
 * ∇² uses all 8 neighbours (the isotropic 9-point stencil):
 *   ∇²u ≈ [4(N + S + E + W) + (NE + NW + SE + SW) − 20u] / 6
 * The 4-neighbour stencil makes waves travel faster along the axes than the
 * diagonals, which grows square shapes; this one is the same in every direction
 * to leading order.
 *
 * Shape: 'circle' (default) or 'square'. Points outside the shape are held at 0.
 * Boundary: 'fixed' (edge held at 0, waves reflect) or 'absorbing' (a ring of
 * extra damping just inside the edge, so waves leave).
 *
 * Actuators: drive() couples an actuator's position to the membrane through a
 * spring whose pull spreads outward from the contact point as exp(−d² / 2σ²),
 * kept within a disc of 3σ. addForce() is a plain push (used for strikes). No
 * point is pinned: the shape under an actuator is whatever the wave equation
 * makes of it.
 *
 * Display: amplitude() reports, per point, the RMS of u since the last call —
 * how far each point moved over the frame, which is what an eye sees of a
 * membrane vibrating faster than the frame rate. instant() reports u itself.
 *
 * Nothing is allocated inside step(), addForce() or the readers.
 */

export class Membrane {
    constructor({ size = 64, waveSpeed = 0.3, damping = 0.00265,
                  shape = 'circle', boundary = 'fixed', absorbWidth = 4 } = {}) {
        this.waveSpeed = waveSpeed;
        this.damping = damping;
        this.absorbWidth = absorbWidth;
        this.resize(size, shape, boundary);
    }

    /** Reallocate for a new grid size or shape. Not for the hot path. */
    resize(size, shape = this.shape, boundary = this.boundary) {
        this.size = size;
        this.stride = size + 1;
        this.cells = this.stride * this.stride;
        this.shape = shape;
        this.boundary = boundary;
        this.u = new Float64Array(this.cells);
        this.v = new Float64Array(this.cells);
        this.next = new Float64Array(this.cells);
        this.inside = new Uint8Array(this.cells);   // 1 = free to move
        this.edgeDamp = new Float64Array(this.cells); // extra damping (absorbing ring)
        this.sumSq = new Float64Array(this.cells);
        this.out = new Float32Array(this.cells); // sent to the main thread as Float32
        this.samples = 0;
        this._buildMask();
    }

    _buildMask() {
        const n = this.size, s = this.stride, c = n / 2, r = n / 2 - 1;
        for (let i = 0; i <= n; i++) {
            for (let j = 0; j <= n; j++) {
                const k = i * s + j;
                let dEdge; // distance inward from the edge, in cells
                if (this.shape === 'circle') {
                    dEdge = r - Math.hypot(i - c, j - c);
                } else {
                    dEdge = Math.min(i, j, n - i, n - j) - 1;
                }
                // Interior points need all 8 neighbours on the grid.
                const onGrid = i > 0 && j > 0 && i < n && j < n;
                this.inside[k] = onGrid && dEdge > 0 ? 1 : 0;
                this.edgeDamp[k] = 0;
                if (this.boundary === 'absorbing' && this.inside[k] && dEdge < this.absorbWidth) {
                    const t = 1 - dEdge / this.absorbWidth;
                    this.edgeDamp[k] = 0.25 * t * t;
                }
            }
        }
        // Row spans of inside points: [i, jFirst, jLast] per row. A circle's
        // inside points are contiguous in each row; so is a square's.
        const spans = [];
        for (let i = 1; i < n; i++) {
            let first = -1, last = -1;
            for (let j = 1; j < n; j++) {
                if (this.inside[i * s + j]) { if (first < 0) first = j; last = j; }
            }
            if (first >= 0) spans.push(i, first, last);
        }
        this.rowSpans = Int32Array.from(spans);
    }

    reset() {
        this.u.fill(0); this.v.fill(0); this.next.fill(0);
        this.sumSq.fill(0); this.samples = 0;
    }

    /** Is grid point (i, j) free to move? */
    isInside(i, j) {
        return i >= 0 && j >= 0 && i <= this.size && j <= this.size &&
               this.inside[i * this.stride + j] === 1;
    }

    /** One time step. */
    step() {
        const s = this.stride, rows = this.rowSpans;
        const u = this.u, v = this.v, nx = this.next, ed = this.edgeDamp, sq = this.sumSq;
        const c2 = this.waveSpeed * this.waveSpeed / 6;
        const keep = 1 - this.damping;
        const absorbing = this.boundary === 'absorbing';
        // Only points inside the shape are visited; their row spans are precomputed.
        // Points outside stay 0 in every buffer, so they need no writes.
        for (let r = 0; r < rows.length; r += 3) {
            const row = rows[r] * s, j0 = rows[r + 1], j1 = rows[r + 2];
            for (let j = j0; j <= j1; j++) {
                const k = row + j;
                const lap = 4 * (u[k - s] + u[k + s] + u[k - 1] + u[k + 1]) +
                            (u[k - s - 1] + u[k - s + 1] + u[k + s - 1] + u[k + s + 1]) -
                            20 * u[k];
                let vk = (v[k] + c2 * lap) * keep;
                if (absorbing) vk *= 1 - ed[k];
                v[k] = vk;
                const x = u[k] + vk;
                nx[k] = x;
                sq[k] += x * x;
            }
        }
        this.next = u;
        this.u = nx;
        this.samples++;
    }

    /**
     * Gaussian footprint for a force of spread sigma (cells), within 3 sigma.
     * Build once per actuator; pass to addForce every step.
     */
    static footprint(sigma) {
        sigma = Math.max(0.5, sigma);
        const cut = 3 * sigma, cut2 = cut * cut, r = Math.ceil(cut);
        const di = [], dj = [], w = [];
        for (let a = -r; a <= r; a++) {
            for (let b = -r; b <= r; b++) {
                const d2 = a * a + b * b;
                if (d2 > cut2) continue;
                di.push(a); dj.push(b); w.push(Math.exp(-d2 / (2 * sigma * sigma)));
            }
        }
        return { di: Int32Array.from(di), dj: Int32Array.from(dj),
                 w: Float32Array.from(w), count: w.length, sigma };
    }

    /** Push with force f at grid point (gi, gj), spread by footprint fp. */
    addForce(gi, gj, fp, f) {
        if (f === 0) return;
        const s = this.stride, n = this.size, v = this.v, inside = this.inside;
        for (let k = 0; k < fp.count; k++) {
            const i = gi + fp.di[k], j = gj + fp.dj[k];
            if (i <= 0 || j <= 0 || i >= n || j >= n) continue;
            const idx = i * s + j;
            if (inside[idx]) v[idx] += f * fp.w[k];
        }
    }

    /**
     * Drive like a loudspeaker: the actuator moves to position x, and its
     * contact pulls the membrane toward x through a spring of stiffness k,
     * spread by footprint fp:  v += k · w · (x − u).
     * Nothing is pinned; the membrane's displacement stays bounded by x.
     * k is per step (0 < k < 1); 0.05 to 0.3 is a stiff contact.
     */
    drive(gi, gj, fp, x, k) {
        const s = this.stride, n = this.size, u = this.u, v = this.v, inside = this.inside;
        for (let q = 0; q < fp.count; q++) {
            const i = gi + fp.di[q], j = gj + fp.dj[q];
            if (i <= 0 || j <= 0 || i >= n || j >= n) continue;
            const idx = i * s + j;
            if (inside[idx]) v[idx] += k * fp.w[q] * (x - u[idx]);
        }
    }

    /** Displacement and velocity at a point (for collectors). */
    displacementAt(i, j) { return this.u[i * this.stride + j]; }
    velocityAt(i, j) { return this.v[i * this.stride + j]; }

    /** RMS displacement per point since the last call; resets the window. */
    amplitude() {
        const out = this.out, sq = this.sumSq, m = this.samples || 1;
        for (let k = 0; k < this.cells; k++) { out[k] = Math.sqrt(sq[k] / m); sq[k] = 0; }
        this.samples = 0;
        return out;
    }

    /** Current displacement per point. */
    instant() {
        this.out.set(this.u);
        return this.out;
    }

    /** Total energy: kinetic Σv²/2 plus potential c²/2 Σ|∇u|² (axis neighbours). */
    energy() {
        const n = this.size, s = this.stride, u = this.u, v = this.v;
        const c2 = this.waveSpeed * this.waveSpeed;
        let ek = 0, ep = 0;
        for (let i = 0; i <= n; i++) {
            for (let j = 0; j <= n; j++) {
                const k = i * s + j;
                ek += v[k] * v[k];
                if (i < n) { const d = u[k + s] - u[k]; ep += d * d; }
                if (j < n) { const d = u[k + 1] - u[k]; ep += d * d; }
            }
        }
        return 0.5 * ek + 0.5 * c2 * ep;
    }
}
