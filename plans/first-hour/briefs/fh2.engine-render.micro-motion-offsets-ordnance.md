# fh2-engine-render-micro-motion-offsets-ordnance: carried ordnance motion uses pose records

- **Player gets:** Mines, bombs, charges, pods and beacons keep their tumble, arming and retirement motion, while Ward hardware and the Ruckus core retain their native planar pose.
- **Build:** The existing ordnance tracker samples rotation and scale into the shared pose record. The ordinary renderer applies it once after snapshot pose to the per-entity root. Preserve lamp material effects, reduced motion, native-pose exceptions and mesh reuse. Remove tracker writes to the root transform; no second draw path.
- **Files:** src/render/ordnanceMotionPresentation.js, src/render/instanceLayer/poseOffsets.js, src/render/renderer.js, test/ordnance-motion-presentation.test.mjs, test/pose-offsets.test.mjs and tests of the live tracker.
- **Done means on:** Every ordinary ordnance entity uses the record, including the transition to a native-pose exception.
- **Check:** Focused ordnance, Ward and reuse tests; pose parity; one opened world still. Tier 3. Budget 90 minutes.
- **Depends on:** fh2-engine-render-micro-motion-offsets-projectiles.
