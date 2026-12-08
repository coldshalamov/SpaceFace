# fh2-content-first-hour-zone-chapter-plates: Rounds 1, 11 and 21 open a chapter with its own name

- **Player gets:** The round slam at the start of a zone carries the chapter name in stencil lettering: THE PACK, THE WING, THE ANVIL. The star you banked for the last zone shows beside it, and the one new thing that debuts this chapter is named in one line.
- **Feel / skill / environment:** Feel: a run is chapters, not a counter. Skill: the stars are the marks of the hard clears; the plate tells you which star you are chasing. Environment: the plate lands over the room without covering the ship.
- **Design call:** Screens half only: draw the `zone` field that `zone-plate-data` puts on the slam payload. A stencil title row in the existing slam plate in `swarmJuiceHud.js` (the stencil display face the title already uses; no new font), stars row from `ladder.arenas[arenaId].zones`. Shows 2.2 s, never over a teaching card: it waits for the card to retire (rule from `one-teaching-ledger`: one instruction at a time; the plate is a title, not an instruction). Kiln line under the plate at zones 2 and 3 comes from `barks.js` as `zone-plate-data` wrote it. The plate sound is `plate_slam` from `first-minute-sounds`.
- **Build:**
  1. Draw the plate row and stars row from the payload in `swarmJuiceHud.js`.
  2. Hold the plate while a teaching card is on screen.
  3. Add a round-11 fixture to the bench catalog; walk at 1536x864, 1280x720 and phone.
- **Files:** `src/ui/swarmJuiceHud.js`, `scripts/lib/uiBenchCatalog.mjs`, `test/swarm-zone-plate.test.mjs`. **Lane:** screens
- **Deletes:** none.
- **Done means on:** Swarm rounds 1 and 11 on the ordinary route.
- **Check:** `node scripts/ui-bench.mjs --shot=crucibleHud` with a round 11 fixture, open the PNG, then `--walk`; `node --test test/swarm-zone-plate.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-teaching-ledger, fh2-content-first-hour-zone-plate-data
- **Wave:** 2
