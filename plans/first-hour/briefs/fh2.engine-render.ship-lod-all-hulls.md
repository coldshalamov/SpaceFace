# fh2-engine-render-ship-lod-all-hulls: Every hull that is not you or a boss drops detail when it is small

- **Player gets:** Crowded fights hold frame rate because ships that are specks on glass stop paying for their full model; named aces, allies and traffic shrink down the same way anonymous raiders already do, and you cannot tell the swap happened.
- **Feel / skill / environment:** Feel: dense fights stay smooth. Skill: more mass on screen, more to throw. Environment: none.
- **Lane:** render. **Risk tier:** 2.
- **Design call:**
  - Today `isOrdinaryLodShip` (`src/render/wholeShipLodPolicy.js`) lets only anonymous hostile (team 1) ships step down; named, champion, ace, mission, interactive, traffic and every friendly keep LOD0 forever. The assets are ready: `src/render/assetIndex.json` carries lod1 and lod2 for 35 whole-ship families (the 28 whole-ship runtime ids), LOD0 up to 74,516 triangles (`ceres-breaker`), lod1 about 9,800 (`ashline-dart-lod1`), lod2 about 4,000.
  - New rule, one function: a ship may step down unless it is the player hull, a boss or encounter boss, a ship the camera is currently framed on (lock target or hail target, read from the one framing owner once it lands; until then `entity.flags.hero`), or mission-critical/interactive (docking, talking, towing). Named aces, champions, promoted pilots, allies, traffic and haulers all step down by projected size. The old long deny-list (`d.name`, `d.callsign`, `trafficRole`...) is deleted; the new rule is the three-line allow-by-default shape above.
  - Thresholds stay (`SHIP_LOD_THRESHOLDS` 240/110 px with the 0.5 s dwell and promote-at-once). The look gate is the lit trim and tint: lod1 and lod2 packages keep sockets and the shared archetype carries trim and tint as instance channels, so a champion's affix hardware and a friend's cool light must survive the swap.
  - The instance layer (`fh2-engine-render-instance-table-feed`) chooses LOD per member from the same policy module; this job must not add a second selector. It exports `shipMayStepDown(entityLike)` from `wholeShipLodPolicy.js` and both the per-entity controller (`partsLibrary.js` lines about 2670-2709 and 11093-11355) and the feed call it.
  - Ratchet so no hull ships without tiers: `test/wholeship-lod-quality-all.test.mjs` gains a check using `scripts/engine/asset-cost.mjs`'s per-tier triangle report: every whole-ship family above 20,000 LOD0 triangles has lod1 at 12-30% and lod2 at 5-15% of LOD0 (the cook's own flagged band), and any new family that violates it fails the test with its name.
  - Shadow proxy: a stepped-down ship's shadow-casting mesh is its lod2 body even while lod0 is displayed (hulls on High cast from the cheap proxy); that part lives in `fh2-engine-render-shadow-caster-cap`, not here.
- **Build:**
  1. Replace `isOrdinaryLodShip` with `shipMayStepDown` in `wholeShipLodPolicy.js`; move every caller (`partsLibrary.js`, `renderer.js` line about 8816) and delete the old name.
  2. Update `test/ordinary-ship-lod.test.mjs` and `test/whole-ship-lod-policy.test.mjs` to the new rule, with the failing case named in the message (a champion ace at 60 px steps down; the player never does; a boss never does).
  3. Add the family-tier ratchet.
  4. One still: `node scripts/engine/world-stills.mjs` at a seed with one named ace, one ally and three raiders at play zoom; open the PNG and confirm trims and tints read the same at 100 px and 200 px.
- **Files:** src/render/wholeShipLodPolicy.js, src/render/partsLibrary.js, src/render/renderer.js, test/ordinary-ship-lod.test.mjs, test/whole-ship-lod-policy.test.mjs, test/wholeship-lod-quality-all.test.mjs.
- **Deletes:** `isOrdinaryLodShip` and its deny-list.
- **Done means on:** Every flight load, default launch.
- **Check:** see Risk tier and checks.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-perf-frame-bench
- **Wave:** 3

## Risk tier and checks
Tier 2 (render behaviour in one policy module with several callers; no sim state). Checks: `node --test test/ordinary-ship-lod.test.mjs test/whole-ship-lod-policy.test.mjs test/wholeship-lod-quality-all.test.mjs test/presented-ship-lod.test.mjs test/swarm-overhaul-lod-selector.test.mjs test/lod-selector-guards.test.mjs test/ranger-wholeship-lod-quality.test.mjs`. `check:sim` does not run (the policy reads entities, writes nothing back). One still from `scripts/engine/world-stills.mjs` opened by eye.

## Done when
- A named ace, a friendly wing and a trader at 100 px on screen draw their lod1 body (confirmed by the debug census in the test), and at 400 px or more they draw full detail with no visible pop.
- The player hull and every boss stay full detail at every size.
- Lit trim colour, affix hardware and faction tint read the same before and after the swap in the still.
- Number: triangles submitted at the swarm12 scene (`scripts/engine/asset-cost.mjs --fleet` style census, hull triangles only); before: all named and friendly hulls at LOD0; target: at least 30% fewer hull triangles at 12 mixed ships on a wide camera.

## Stop rules
- Budget 80 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Not a GPU job: the High census is about 39,000 triangles and 42 colour draws. Value is fewer vertices through the instance layer. Behind instance-table-feed; keep the family-tier ratchet test. The owner 11-07 ruling says whole-ship LOD is not a lever for this game.
- **Depends on:** fh2-engine-render-instance-table-feed, fh2-perf-frame-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300`
- Before number (source): Actor group ms, once.
- Target: Only lands if the actor group exceeds 2 ms at Balanced; else drop.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
