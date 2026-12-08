# fh2-look-world-foundry-light-splat-sources: Muzzle flashes, slag spits and the furnace pour light onto the deck

- **Player gets:** Every shot, slag spit and furnace throws a brief pool of coloured light on the plate around it, not only big blasts.
- **Feel / skill / environment:** Feel: the fight lights the room. Skill: a master reads the tempo of a fight from the deck light. Environment: furnaces and braziers are permanent sources that show where the heat is.
- **Design call:**
  - Already built, do not redo: the ground-event hook in `src/render/vfx.js` (about line 15925, `foundryGroundEventSpec(kind, severity, ...)` from `foundryEventLight.js`) for blast kinds; hull tint reading `foundryEventAt` in the body shader (`foundryStoredLightMaterial.js` about lines 269 and 310). The builder first reads that hook and lists the kinds already registered.
  - Missing, decided: register these kinds at their real call sites: `muzzle` (ttl 0.12 s, intensity 0.35, warm white, fired from the weapon presenter's muzzle event that `vfx.js` already receives), `slagSpit` (ttl 0.5 s, orange, from the slag-spit ember spawn on the sustained furnace source), `furnace` and `brazier` (sustained, intensity 0.8 and 0.4, registered once at hall mount from the set's source rows in `foundrySet.js`).
  - No "remove unlit materials" step: a test pins an `EMISSIVE_ALLOW` table (lamp, hot, heat, pressLamp, tally board, each with a reason) and fails on any other `MeshBasicMaterial` in the hall.
  - Chained: the particle-pool callers job runs after this one, because both edit the explosion VFX files.
- **Build:**
  1. Read `vfx.js` around the hook; add the four kinds to `foundryGroundEventSpec`'s table.
  2. Register muzzle in the existing muzzle event path in `vfx.js` (one hunk), sustained sources in `foundrySet.js`.
  3. `test/foundry-lit-hall.test.mjs`: T8 each new kind returns a spec with its ttl; T9 `EMISSIVE_ALLOW` covers every `MeshBasicMaterial`.
  4. Shoot `foundry-r1-t900`; open it.
  5. Hall geometry is untouched, so no rebake.
- **Files:** `src/render/arenaSets/foundryEventLight.js`, `src/render/vfx.js` (the one hook hunk), `src/render/arenaSets/foundrySet.js` (source registration hunk), `test/foundry-lit-hall.test.mjs`, `test/foundry-event-light.test.mjs`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every Foundry round.
- **Check:** Own-tree `node --test test/foundry-lit-hall.test.mjs test/foundry-event-light.test.mjs`; one still.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-foundry-light-splat-masking
- **Wave:** 2
