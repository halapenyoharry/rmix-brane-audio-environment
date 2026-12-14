// Glue coupling — a physical material between actuator and membrane.
//
// The glue is matter. It has its own grid of points with heights and velocities,
// just like the membrane does. It occupies space between ball and membrane.
// No matter, no coupling — if the glue points don't exist at a location,
// there's nothing there to transmit force.
//
// Structure (top to bottom):
//   ball bottom surface  ← moves with actuator signal
//   glue top point       ← attached to ball, moves with it
//   glue bottom point    ← attached to membrane, pushes/pulls it
//   membrane surface     ← free body, responds to glue bottom + wave equation

export function createGlue(N) {
    return {
        N,
        exists: new Uint8Array(N),          // 1 = glue matter is present here
        topHeights: new Float64Array(N),     // where the glue top surface is
        bottomHeights: new Float64Array(N),  // where the glue bottom surface is
        bottomVelocities: new Float64Array(N), // how fast glue bottom is moving
        restThickness: 2,
        stiffness: 0.8,                      // internal stiffness of the glue material
        damping: 0.3,
        tearThreshold: 12,
    };
}

export function applyGlue(mem, footprint, glue) {
    const thickness = glue.restThickness;

    // Form new glue — material appears when ball contacts membrane
    for (let j = 0; j < footprint.indices.length; j++) {
        const i = footprint.indices[j];
        const ballBottom = footprint.heights[j];

        if (!glue.exists[i] && ballBottom <= mem.heights[i] + thickness) {
            // Material forms: top attaches to ball, bottom sits on membrane
            glue.exists[i] = 1;
            glue.topHeights[i] = ballBottom;
            glue.bottomHeights[i] = ballBottom - thickness;
            glue.bottomVelocities[i] = 0;
        }
    }

    // No driven flags — membrane is always free
    mem.driven.fill(0);

    // Build footprint lookup
    const inFootprint = new Uint8Array(mem.N);
    for (let j = 0; j < footprint.indices.length; j++) {
        inFootprint[footprint.indices[j]] = 1;
    }

    // Update glue physics where material exists
    for (let j = 0; j < footprint.indices.length; j++) {
        const i = footprint.indices[j];
        if (!glue.exists[i]) continue;

        const ballBottom = footprint.heights[j];

        // Top surface moves with the ball — it's bonded to the actuator
        glue.topHeights[i] = ballBottom;

        // Current thickness = distance between top and bottom
        const currentThickness = glue.topHeights[i] - glue.bottomHeights[i];

        // Internal stress: glue material wants to maintain rest thickness
        const strain = currentThickness - thickness;

        // Tear — material fails if deformed too far
        if (Math.abs(strain) > glue.tearThreshold) {
            glue.exists[i] = 0;
            continue;
        }

        // Internal force pushes/pulls glue bottom to restore rest thickness
        // Positive strain (stretched) → bottom moves up toward top
        // Negative strain (compressed) → bottom moves down away from top
        const internalForce = glue.stiffness * strain - glue.damping * glue.bottomVelocities[i];
        glue.bottomVelocities[i] += internalForce;
        glue.bottomHeights[i] += glue.bottomVelocities[i];

        // Glue bottom pushes/pulls the membrane — this is the coupling
        // The membrane feels force from the glue bottom surface
        const contact = glue.bottomHeights[i] - mem.heights[i];
        mem.velocities[i] += contact * glue.stiffness;
    }

    // Glue outside the footprint gets destroyed — ball moved away, no top surface
    for (let i = 0; i < mem.N; i++) {
        if (glue.exists[i] && !inFootprint[i]) {
            glue.exists[i] = 0;
            glue.bottomVelocities[i] = 0;
        }
    }
}
