# Make the loaded wing drop before the tail sweeps

With forward speed, weight roll by actual bend and the ship’s ability to hold it. An interceptor loads fast. The hauler’s cradle leans later and rights slowly. At idle a yaw puff should tip the hull lightly. A turning hull should never flash into an opposite bank because steering is braking its own yaw.

One pose per rendered hull. Reuse live heading and velocity, avoid a second simulated heading and avoid per-craft allocations. Respect external shoves, tether swing, tumble, recovery and reduced motion. Prove opposite turns mirror, a braking actuator cannot flip the bank prematurely, the pose returns to trim, the nose and sockets agree, and no new mesh is created.

- **Files:** `src/render/thruster/hullBanking.js`, `src/render/shipMicroMotion.js`, `test/helm-bank.test.mjs`

**Check** `node --test test/helm-bank.test.mjs` · tier 2 · render · 75 min
