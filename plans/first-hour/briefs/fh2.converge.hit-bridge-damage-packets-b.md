# fh2-converge-hit-bridge-damage-packets-b: The scalar hit bridge is deleted

- **Player gets:** Nothing new on screen; hit credit has one door.
- **Feel / skill / environment:** Feel: one rule for every hit. n/a otherwise.
- **Design call:** Second half. Move `src/data/encounters/705-the-nest.js` (near 399, the last scalar emitter) to a packet the same way, then delete the bridge: the `legacyHitToDamagePacket` branch and the `origin: { kind: 'legacy', id: 'projectile:hit' }` fallback in `combat.onHit` (Grep `Transitional adapter` in `src/systems/combat.js`), and `legacyHitToDamagePacket` in `src/combat/damage.js`. `onHit` now requires a packet; the working-battlefield demolition cast builds its packet with `scalarHitToDamagePacket` inline. Same "plays the same" judgment as the first half.
- **Build:**
  1. Move the nest emitter.
  2. Delete the bridge and the fallback; fix callers Grep finds (`legacyHitToDamagePacket`).
  3. Test: `onHit` without a packet is a loud error in tests; nest hits still deal damage. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/data/encounters/705-the-nest.js`, `src/systems/combat.js`, `src/combat/damage.js`, `test/hit-bridge-packets.test.mjs`. **Lane:** sim
- **Deletes:** The scalar hit bridge (~60 lines).
- **Done means on:** Every hit routes as a packet; no legacy origin remains.
- **Check:** npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check; node --test on combat tests.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-converge-hit-bridge-damage-packets
- **Wave:** 3
