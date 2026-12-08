# fh2-look-world-between-rounds-lit-surfaces: The tally board, wager card and Run Over frame are lit by the hall

- **Player gets:** Between rounds and at death, the tally board glows in the hall's own light, the wager card sits on a lit plate, and the Run Over frame carries the hall's warm tint and stencils instead of a flat grey overlay.
- **Feel / skill / environment:** Feel: still in Kiln's house between fights. Skill: the board shows the room you have climbed. Environment: the pause surfaces are part of the hall, not a menu over it.
- **Design call:**
  - These are the most-seen pause surfaces. The tally board is already a hall object (`foundryTallyBoard.js`, `MeshBasicMaterial` by emissive design). Change only: (1) its text and bars get a slow 0.15 flicker-free warm pulse tied to the furnace source (read from the same source row as the sustained light, no new timer); (2) the wager card (`fh2-content-first-hour-kiln-wager-and-run-over-line`) and Run Over frame take the hall's tint through the DOM layer variables `--hall-warm` and `--hall-shadow`, set once from `FOUNDRY_LIGHT` colours when the Foundry mounts; (3) the Run Over frame carries the punk smiley emblem as a stencil, one tag, never over the text.
  - Screens judged with the UI bench, not a boot.
- **Build:**
  1. Export the two CSS variables from the Foundry mount through the existing screen theme path (`src/ui` theme variable setter).
  2. Apply them to the wager card and Run Over styles; add the emblem stencil to Run Over.
  3. Tally board pulse in `foundryTallyBoard.js`.
  4. `node scripts/ui-bench.mjs --shot=run-over` and `--walk` every control on the two screens; open the PNGs. `test/foundry-tally-board.test.mjs` extended for the pulse bounds.
- **Files:** `src/render/arenaSets/foundryTallyBoard.js`, `src/ui/runOverScreen.js` (the file that owns Run Over; the builder names it), `src/ui/styles/runOver.css`, `test/foundry-tally-board.test.mjs`. **Lane:** screens
- **Deletes:** The flat grey Run Over backing it replaces.
- **Done means on:** Every Swarm round end and death.
- **Check:** `node scripts/ui-bench.mjs --shot=run-over` and `--walk`; own-tree `node --test test/foundry-tally-board.test.mjs`.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-run-over-build-and-again, fh2-content-first-hour-kiln-wager-and-run-over-line, fh2-look-world-foundry-light-splat-hdr-lit-deck
- **Wave:** 3
