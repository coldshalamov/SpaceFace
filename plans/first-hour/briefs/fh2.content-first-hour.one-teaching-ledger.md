# fh2-content-first-hour-one-teaching-ledger: Round 1 shows one instruction at a time and it leaves when you do it

- **Player gets:** One instruction on screen in round 1, never two surfaces saying the same thing, and a TOO FAR refusal only when you actually pressed Rope.
- **Feel / skill / environment:** Feel: quiet. Skill: you are never told what you already did. Environment: the rock in reach is the prompt.
- **Design call:** Most is landed (3090f334802 one sticky verb card that retires on use; e0670828d1a the TOO FAR refusal; 6b6aaec1971 Rope everywhere). The call: the sticky verb card in `swarmTeaching.js` is the ONE instruction surface in round 1. Any other surface naming the same verb (the announce line, the power-rail hint, the Line-model refusal) is suppressed at its draw site while that card is up, and the TOO FAR text draws only when Rope was pressed in the last 600 ms (gate at the draw site in `survivalHud.js`, not in the map in `src/ui/line/model.js`). `src/systems/survivalAnnounce.js` is not edited: the HUD drops announce lines whose verb equals the live card's verb. `survivalHud.js` is CRLF: keep it.
- **Build:**
  1. In `survivalHud.js` and `powerRail.js` skip any hint whose verb equals the live card verb.
  2. Gate the TOO FAR refusal on a Rope press within 600 ms.
  3. Add catalog id `swarm-round1` to `scripts/lib/uiBenchCatalog.mjs` (`screen: 'crucibleHud', overlay: 'teach'`, round 1).
  4. Test mounts the round-1 HUD sources and counts instruction strings per verb (at most one).
- **Files:** `src/ui/swarmTeaching.js`, `src/ui/survivalHud.js`, `src/ui/powerRail.js`, `src/ui/line/model.js`, `scripts/lib/uiBenchCatalog.mjs`, `test/swarm-one-instruction.test.mjs`. **Lane:** screens
- **Deletes:** the duplicate instruction surfaces for a verb whose card is up.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** `node scripts/ui-bench.mjs --shot=swarm-round1` then `--walk`; `node --test test/swarm-one-instruction.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
