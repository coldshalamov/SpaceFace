# fh2-engine-render-micro-motion-offsets-projectiles: missile motion uses a pose record

- **Player gets:** Guided missiles retain their attitude, launch stretch, fizzle and arming light on the ordinary projectile draw.
- **Build:** Use the shared pose-offset record for the projectile root. The tracker samples motion; the renderer composes the record after the snapshot pose, and releases ownership when the boundary is unbound. Preserve heading, authored pitch/roll, stretch, warhead pulse and reduced-motion behavior. Do not introduce a second draw path.
- **Files:** src/render/projectileMotionPresentation.js, src/render/instanceLayer/poseOffsets.js, src/render/renderer.js, test/advanced-micro-motion.test.mjs, test/weapon-source-identity.test.mjs, test/pose-offsets.test.mjs.
- **Done means on:** Ordinary guided missiles and torpedoes use the record through the renderer; spent or recycled meshes do not retain stale pose ownership.
- **Check:** Focused motion and live snapshot tests, matrix parity and release coverage, and a world still opened. Tier 3. Budget 90 minutes.
- **Depends on:** fh2-engine-render-micro-motion-offsets-rocks.
