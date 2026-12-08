# fh2-content-first-hour-zone-plate-data: The round slam carries the zone it opens and Kiln's two chapter lines

- **Player gets:** Nothing new on screen yet; the slam payload names the chapter (THE PACK, THE WING, THE ANVIL) at rounds 1, 11 and 21 so the plate can draw it.
- **Feel / skill / environment:** Feel: a run is chapters, not a counter. Skill: the star you chase is named. Environment: none.
- **Design call:** Zones exist in data: ten rounds each, The Pack, The Wing, The Anvil, The Choir (`swarmZoneFor` in `swarmLadder.js`). Add `zone: { index, name, startWave, starsEarned }` to the `swarm:roundSlam` payload in `swarmJuice.js` when `wave === zone.startWave`. Kiln lines in `barks.js` (speaker Kiln, deadpan ledger voice, one line each, only at zone 2 and 3): "Zone two. The Wing flies in formation. Ruin it." / "Zone three. The Anvil does not move. Feed it." Stars are the per-zone record and checkpoint gate; this job reads them, it does not change what earns them.
- **Build:**
  1. Add `zone` to the slam payload at zone starts.
  2. Add the two Kiln lines to `barks.js`.
  3. Test: payload carries `zone` at rounds 1, 11, 21 and not at round 2; lines present.
- **Files:** `src/systems/swarmJuice.js`, `src/data/barks.js`, `test/swarm-zone-plate-data.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm rounds 1 and 11.
- **Check:** `node --test test/swarm-zone-plate-data.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-first-hand
- **Wave:** 2
