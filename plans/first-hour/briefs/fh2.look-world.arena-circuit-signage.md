# fh2-look-world-arena-circuit-signage: The three rooms read as one circuit: Kiln's stencil on every gate and buoy

- **Player gets:** Lagrange and Cryo gates and buoys carry the same stencilled mark and room number as the Foundry gate, plus one crew tag, so Swarm reads as one blood-sport circuit run by Madame Kiln across three places.
- **Feel / skill / environment:** Feel: the colony's blood sport on one circuit (advisor call 2). Skill: the room numbers are the progression you can see. Environment: each room keeps its own law and landmark; the marks only say whose floor it is.
- **Design call:**
  - Advisor call 2 "Kiln hosts all three arenas as her circuit" and the house-voice rule: "graffiti as the accent", two or three tags per place, never on HUD chrome.
  - In `mountPerimeterGatesAndBuoys` (spaceArenaKit), each gate frame gets a stencilled room numeral (1 Foundry, 2 Lagrange, 3 Cryo) on its inner face and one X-eyed tag (magenta 0xd22f78) low on one gate pillar; buoys keep their lights, gain a bone-white band drawn as a vertex-coloured quad (no atlas cell needed; the 4x4 atlas has digits 0-9, a bay glyph in cell 10 and the smiley in cell 12, nothing for a band). Marks are decal quads from the existing stencil atlas `foundry-stencils-v1.png` (cells 0-9 digits, 12 smiley), one merged mesh per arena.
  - Maximum tags per arena is the shared constant `MAX_SMILEY_TAGS` (3) exported from `foundryStencils.js`, never a second literal. The Foundry has bay numbers but no room numeral today, so this job also adds the Foundry's room-1 numeral beside its gate (a small hunk in `foundrySet.js`) so all three rooms match. No tags on the landmark (core, shelter).
- **Build:**
  1. Add a `circuitSignageRows(level)` helper in `spaceArenaKit.js` deriving the rows from the gate descriptors.
  2. Add the Foundry gate numeral 1 through the same helper. Mount one merged mesh from `mountPerimeterGatesAndBuoys`; share the atlas texture with the Foundry set (one load).
  3. Add `test/arena-circuit-signage.test.mjs`: rows per gate, at most 3 tags, numerals match the room number, nothing on landmarks.
  4. Shoot the Lagrange and Cryo stills; open them.
- **Files:** `src/render/arenaSets/spaceArenaKit.js`, `src/render/arenaSets/foundryStencils.js` (export the atlas cell table and `MAX_SMILEY_TAGS` use only), `src/render/arenaSets/foundrySet.js` (the gate numeral hunk), `test/arena-circuit-signage.test.mjs` (new). Read only: `src/data/swarmSpaceLevels.js`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every Lagrange and Cryo round.
- **Check:** Own-tree `node --test test/arena-circuit-signage.test.mjs`; two stills opened by eye. Presentation only.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-lagrange-core-read, fh2-feel-environment-cryo-warmth-read, fh2-look-world-foundry-light-splat-sources, fh2-look-world-place-stills
- **Wave:** 3

Dependencies are file contention only (same files), not data. Chain `spaceArenaKit.js` after `fh2-feel-environment-lagrange-core-read` and `fh2-feel-environment-cryo-warmth-read` (same file).
