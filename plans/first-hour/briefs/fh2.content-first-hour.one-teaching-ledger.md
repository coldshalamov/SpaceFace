# fh2-content-first-hour-one-teaching-ledger: Round 1 shows one instruction at a time and it leaves when you do it

- **Player gets:** One instruction on screen in round 1, never two surfaces saying the same thing, and a TOO FAR refusal only when you actually pressed Rope.
- **Feel / skill / environment:** Feel: quiet. Skill: you are never told what you already did. Environment: the rock in reach is the prompt.
- **Design call:** Most of this is landed (3090f334802 one sticky verb card that retires on use; e0670828d1a the TOO FAR refusal; 6b6aaec1971 Rope everywhere). The builder first takes `node scripts/ui-bench.mjs --shot=swarm-teach` and `--shot=crucibleHud` on HEAD and opens both. If round 1 already shows one instruction, the job shrinks to the test and the catalog id. Otherwise the surfaces to merge are `src/ui/swarmTeaching.js`, `src/ui/survivalHud.js` (CRLF: keep it), `src/systems/survivalAnnounce.js` and `src/ui/powerRail.js`. The TOO FAR refusal text is a map entry in `src/ui/line/model.js`; the gate "Rope pressed within 600 ms" lives where the label is drawn (`survivalHud.js`), not in that map.
- **Build:** 1. Two stills on HEAD; name the duplicates. 2. Remove the second surface for each. 3. Gate the refusal at the draw site on a Rope press in the last 600 ms. 4. Add catalog id `swarm-round1` to `scripts/lib/uiBenchCatalog.mjs` (`screen: 'crucibleHud', overlay: 'teach'`, round 1). 5. Test mounts the round-1 HUD sources and counts instruction strings per verb (at most one).
- **Files:** `src/ui/swarmTeaching.js`, `src/ui/survivalHud.js`, `src/systems/survivalAnnounce.js`, `src/ui/powerRail.js`, `src/ui/line/model.js`, `scripts/lib/uiBenchCatalog.mjs`, `test/swarm-one-instruction.test.mjs`. **Lane:** screens
- **Deletes:** the duplicate instruction surfaces the stills show.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** `node scripts/ui-bench.mjs --shot=swarm-round1` then `--walk`; `node --test test/swarm-one-instruction.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
