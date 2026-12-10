# fh2-engine-sim-14c: Hit sounds and impact flashes read the bolt table by handle

- **Player gets:** Bolt hits sound and flash exactly as before from the one bolt system; a wall of 400 shots does not hitch the audio or the impact effects.
- **Feel / skill / environment:** Feel: dense fire stays crisp. Skill: you hear and see each ricochet and pierce land. Environment: ricochets off hall plates read like any hit.
- **Design call:**
  - Split out of job 14b (critic: 14b crossed into the render lane). After 14b deletes the bolt entity path, `projectile:hit` payloads name a `slot:generation` handle. The audio `_onHit` (src/audio/audioSystem.js) and the weapon impact presenter (src/render/vfx/weaponImpactVfx.js) read row columns (weaponIndex, team, damage, pierceLeft, bounceLeft) through projectileStore's `rowFor(handle)` instead of an entity lookup; a hit whose slot generation has moved on plays from the payload alone. Pitch and loudness rules do not change.
  - Same one branch and one PR as the chain; the PR merges after this job.
- **Build:**
1. audioSystem `_onHit` and weaponImpactVfx read rows by handle; delete their bolt-entity lookups.
2. Test: a hit on a recycled slot plays from its payload; a live slot plays from the row; no entity lookup for bolts remains (git grep attached).
- **Files:** src/audio/audioSystem.js, src/render/vfx/weaponImpactVfx.js, test/projectile-hit-readers.test.mjs (new). **Lane:** render
- **Deletes:** The bolt-entity lookups in the hit audio and impact paths.
- **Done means on:** Unmerged until the chain PR merges here; then every bolt hit uses it on the default route. No flag, no default-off switch.
- **Check:** node --test test/projectile-hit-readers.test.mjs and the existing audio-hit and weapon-impact tests; npm run -s check:sim (sim untouched, exact).
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-14b
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6b in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --profile (through game-lock); the number is the projectile rows and allocation per tick.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
