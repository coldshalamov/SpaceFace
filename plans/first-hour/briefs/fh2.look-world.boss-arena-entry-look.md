# fh2-look-world-boss-arena-entry-look: A boss turns the room into a different room

- **Player gets:** When a boss enters, the hall's lamps shift from white to furnace amber and the room darkens around the fight; when the boss falls the light snaps back with a bright beat. The climax feels like a different place.
- **Feel / skill / environment:** Feel: dread, then release. Skill: the light state tells a master whether the boss is still alive off screen. Environment: the room reacts to its biggest occupant.
- **Design call:**
  - The god-mode curve ends on bosses, and boss fights shoot as ordinary frames today. Use what exists: the look mood easing (`beginLookMood(moodId, seconds)` in `look.js`) and the hall lamp materials in `foundrySet.js`.
  - One new mood row `boss_hall` in `lookMoods.js`, derived from `foundry`: ambient 0.6 of foundry, key tint toward 0xff7a30, vignette 1.3 times, saturation plus 0.08. Entered over 1.2 s when a boss row appears in the presented bodies (the same presented boss row `fh2-feel-frame-34-boss-framing` reads for boss framing), restored over 0.5 s with a 0.15 s white lamp flash when `boss:defeated` fires through the presentation event path.
  - The hall lamp set takes one uniform `lampTint` (white to amber) set from the same presentation signal; no per-lamp objects change.
  - Space arenas and Adventure do not get it in this job (Foundry bosses only: Iron Maw, Yardmaster, Anvil, Forge Regent and the other Foundry bosses in the replays).
- **Build:**
  1. Add `boss_hall` to `lookMoods.js`; add `lampTint` to the hall lamp materials in `foundrySet.js`.
  2. Add `src/render/arenaSets/foundryBossLook.js` (small pure state: enter, exit, flash) driven by the presented boss row and `boss:defeated`; mounted from `foundrySet.js`.
  3. `test/foundry-boss-look.test.mjs` (new): enters on boss present, exits on defeat, flash 0.15 s, eases monotone, no effect without a boss.
  4. Shoot `boss-iron-maw-t800` and the `boss-arena-iron-maw-entry` stage; open both.
- **Files:** `src/data/lookMoods.js`, `src/render/arenaSets/foundryBossLook.js` (new), `src/render/arenaSets/foundrySet.js` (lamp uniform and mount hunks), `test/foundry-boss-look.test.mjs` (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every Foundry boss round.
- **Check:** Own-tree `node --test test/foundry-boss-look.test.mjs`; two stills. Presentation only: `npm run -s check:sim` must not move.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-frame-34-boss-framing, fh2-look-world-place-stills, fh2-look-world-foundry-light-splat-sources
- **Wave:** 3
