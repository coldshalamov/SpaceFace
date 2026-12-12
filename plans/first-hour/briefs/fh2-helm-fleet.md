# One helm check for Adventure and Swarm

Turn, thrust, reverse and let go through the public controls and native physics. Exercise every listed hull in both modes. The same stock ship should handle the same before perks. Keep world-axis controls and the Saucer’s stop. Field propulsion needs trim in dead space. A movement test must reject a craft that cannot leave its berth.

The old motion bench covered a subset. Use the catalog as the loop bound. Check launch, yaw sign, momentum and arrest against actual body motion. Do not time this on a busy host or make the brake distances into design quotas.

- **Files:** `src/core/flight/propulsionKernel.js`, `test/flight-fleet-response.test.mjs`

**Check** `node --test test/flight-fleet-response.test.mjs` · tier 3 · sim · 75 min
