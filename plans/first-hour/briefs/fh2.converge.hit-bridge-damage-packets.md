# fh2-converge-hit-bridge-damage-packets: Physics and sector hits are damage packets

- **Player gets:** Rock, ram and sector-transit hits report through the same packet the gun hits use, so damage numbers, kill credit and hit sounds agree.
- **Feel / skill / environment:** Feel: a thrown rock and a bolt register through one rule. Skill: credit for physics kills is consistent. Environment: collisions are first-class damage.
- **Design call:** Built-but-off #20, ledger "one hit chain", first half. Emitters at HEAD (re-Grep `'projectile:hit'`): `src/core/physics.js` (sites near 2250, 2283, 2698, 4030) and `src/systems/sectorSim.js` (near 750). Salvage actions and the sable scene do NOT emit it at HEAD (checked): nothing to move there. Each emitter attaches `damagePacket` (built with `scalarHitToDamagePacket` from the same damage, type, pos, impulse) and keeps the scalar fields on the payload, so every subscriber keeps reading what it reads today. Subscribers that must keep working, test by test: `audioSystem._onHit`, `tetherWebs`, `bombs._onProjectileHit`, `gamepad`, `missions._onCapitalBossGunHit`, `weapons`, `combat.onHit`. The bridge stays until `-b`. Judged "plays the same": deterministic run to run; the event digest and population digest close to the old path (kill count within 1% and every sound id unchanged); a replay that moved is recorded in a private dir and copied by the closeout job.
- **Build:**
  1. Grep emitters and subscribers; list them in the report.
  2. Add `damagePacket` to the physics and sector emitters with identical damage, source and target.
  3. Test: an asteroid ram and a transit hit reach `combat.onHit` with a packet and the same kill credit. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/physics.js`, `src/systems/sectorSim.js`, `test/hit-bridge-packets.test.mjs`. **Lane:** sim
- **Deletes:** The scalar-only emits in physics and sector code.
- **Done means on:** Rock and ram hits deal and credit damage on the ordinary route as before.
- **Check:** npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check; node --test test/hit-bridge-packets.test.mjs and combat tests.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-14b
- **Wave:** 3
