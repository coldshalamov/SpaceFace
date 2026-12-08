# fh2-look-world-cryo-own-light: Cryo Graveyard is cold and blue-white, with warmth only where the heat core is

- **Player gets:** The graveyard is lit by a pale distant star and ice shine: cold white key, deep blue shadow, frosted hulls, and the only orange in the room is the heat core you tow. Warmth reads as a safe place to be.
- **Feel / skill / environment:** Feel: a hushed, frozen wreck field. Skill: the colour temperature of the light tells you how close you are to warmth, which is the room's law. Environment: the heat core is a lamp the player moves, so the player relights the room.
- **Design call:**
  - Advisor call 2: each open-space arena keeps its own law and look. Cryo law: cold takes your helm, heat saves it (see `fh2-feel-environment-cryo-warmth-read` and `heat-core-cryo`).
  - Add a `cryo_graveyard` mood (derive from `pale_ice`): key cold white (0xdfeaff) from a fixed low angle toward the screen top-left, ambient deep blue 0.16, strong specular on ice rocks (rock family roughness 0.25), rim cool cyan. A hull within the heat core radius blends its key toward warm amber (0xffb060) over 0.5 s, driven by the presented heat-core position, so the towed core visibly warms nearby bodies.
  - Frost on hulls is owned by the warmth-read brief; this job owns only the light.
- **Build:**
  1. Add the `cryo_graveyard` mood and extend `arenaLookProfile` (added by the Lagrange job) with the `cryo_drift` case; the key direction is the fixed angle in the mood, so no per-frame setter.
  2. Add the heat-core proximity warm-key blend in `look.js`: one uniform pair (core position, radius) set by `cryoSet.js` each frame from the heat totem's presented row, whose field is named in `fh2-feel-environment-heat-core-cryo` (the `hazardTotem` row with kind `heat`; read that brief for the exact field and depend on it). `look.js` only holds the two uniforms.
  3. Add `test/look-cryo.test.mjs`: mood resolves for the Cryo arena; the blend is 0 outside the radius, 1 at the centre, continuous between.
  4. Shoot the single `cryo-start` still (stage from `fh2-look-world-place-stills`); open it.
- **Files:** `src/data/lookMoods.js`, `src/render/look.js`, `src/render/arenaSets/cryoSet.js`, `test/look-cryo.test.mjs` (new). Read only: `src/data/cryoLevel.js`, `src/data/hazardTotems.js`. **Lane:** render
- **Deletes:** The generic mood Cryo falls back to today.
- **Done means on:** Every Cryo Swarm round.
- **Check:** Own-tree `node --test test/look-cryo.test.mjs`; one still opened by eye. Presentation only.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-cryo-warmth-read, fh2-feel-environment-heat-core-cryo, fh2-look-world-lagrange-own-light, fh2-look-world-place-stills
- **Wave:** 2

Chain `lookMoods.js` and `look.js` after `fh2-look-world-lagrange-own-light` (same files).
