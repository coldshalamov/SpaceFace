# CX-004: Nothing pops in, nothing vanishes, and nothing moves at a different speed than the world

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: A · Wave 2 · Conflicts: CX-001/002 on `src/render/residencyManager.js` and the warm path. Sequence after
VANISH-1 lands (check `git log --grep VANISH-1`).

## The truth
The owner's three complaints, in his words:
- "the ship I'm attacking keeps disappearing, especially when it uses some kind of vfx", and "it will be loaded and
  then disappear and reappear" (2026-12-01);
- objects that arrive late;
- "different speeds / frame rates / pop-in". Memory `jarring-feel-one-world-clock`: several clocks drive motion.

The residency manager refuses draws for unready resources and can hold a whole root. VANISH-1 (DeepSeek, 2026-12-01)
targets the hold-the-whole-root case. Read its receipt `.devshots/director/marathon/VANISH-1.RECEIPT.md` and
`design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md`.

## Build
1. **One world clock.** Every animated thing advances from the presentation's interpolated sim time:
   - ships, debris, effects, UI tweens tied to world events, shaders' `uTime`, particles and thrusters;
   - not `performance.now()` per system, not per-system dt accumulators.

   Grep every `performance.now`, `Date.now`, `clock.getDelta` and `requestAnimationFrame` timestamp in `src/render`
   and `src/ui`. Route each world-tied one through one `WorldClock` read. Hitch-stop and slow-motion, if any, scale
   that one clock.
2. **Zero presented-hidden episodes.** A body that has been on screen is never hidden again because a child became
   unready. That is VANISH-1's rule; extend it to every root kind: ships, stations, props, effects, wrecks.
3. **Zero late arrivals on the show route.** Everything a spawn table can produce in Swarm rounds 1-30 and Adventure's
   first hour is resident before it can enter the camera's view plus a 2-second margin. Predict from the spawn tables
   and the route, not from the camera.
4. **Gates in `design/overhaul/backend-budgets.json`, with `scripts/check-backend.mjs` enforcing them, each budget
   exactly 0:**
   - `presentedHiddenAgain`;
   - `texturesLate` on the show route;
   - `worldClockSources` greater than 1. That last one is a static check: grep in a test.

## Targets
| Target | Measure |
|---|---|
| 0 presented-hidden episodes in Swarm rounds 1-10 and the Adventure first hour | the probe's residency counters (`--presented-hold=report`) |
| 0 late textures and 0 placeholder draws | the same |
| One world clock: the static test lists exactly one time source for world motion | `node --test test/world-clock.test.mjs` |
| A 6-frame filmstrip of a ship firing a heavy effect while hit shows the ship in every frame | the frames |

## Don'ts
- Never show a half-built body. A never-presented body may still wait (today's rule).
- Never make loading slower to hide pop-in (R27). Warm earlier instead.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The one world clock already exists: `src/render/worldFrame.js` (`beginWorldFrame` :58, `getWorldFrame` :115, `worldTime`/`worldDt`/`worldPhase` :116-118, `noteWorldLayer` :148, the spread proof instrument :155-200, `resetWorldFrame` :203). The renderer builds it once per frame in `src/render/renderer.js:35373` (`_beginWorldFrame`) and calls it at :35896 and :35913; ship pitch and camera take it at :35917 and :35937-35938.
- The static gate the plan asks for already exists, under another name: `scripts/check-one-world-clock.mjs` (counts `wall`/`sim`/`scale`/`rawdt` reads in `src/render`, with `ALLOW`/`DEBT`/inline `one-clock:` excuses) and its inventory `scripts/one-world-clock-inventory.mjs`. Its test is `test/one-world-clock-check.test.mjs`; the frame's own tests are `test/world-frame.test.mjs`, `test/one-world-clock-fence-pace.test.mjs`. There is no `test/world-clock.test.mjs`.
- Presented-hidden protection is in `src/render/residencyManager.js`: `presentedHoldReport` switch :267, counters :298-330, `notePresentedEpisode` :440, `admitGeometry` :559 (the `__sfPresentedOnce` admit-instead-of-hold branches :600-640 and :678-690), `markPresented` :646, `noteDrawn` :654.
- The probe switch the plan cites is real: `scripts/probe-owner-baseline.mjs:72-74` (`--presented-hold=report`), reported as `presentedRefusals` :738-747.
- Budget mesh: `scripts/check-backend.mjs` LINES :20-58; budget values `design/overhaul/backend-budgets.json`; unit test `test/check-backend.test.mjs`.

**What already exists**
- VANISH-1 landed as `e5f8964bc7` (and `7f84904d45`); `.devshots/director/marathon/VANISH-1.RECEIPT.md` does not exist — the only receipt is `.devshots/fleet/runs/VANISH-1.deepseek.2026-12-01T12-18-47/RECEIPT.md` and it is an empty PARTIAL template. Treat the commit, not the receipt, as the evidence.
- `design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md` is marked implemented 2026-11-26 (canonical texture bank, closed-cast sector bank, shader warmup, raised budgets); it already contains the "no streaming in flight" principle and an audit tool `scripts/audit-sector-cast.mjs` / `scripts/promote-zero-popin-packages.mjs`.
- The backend budget already carries `texturesLate` (exact 0), `presentedBodiesHidden` (exact 0), `worldClockSpreadMaxMs` (exact 0), `bodiesLate` (2), `standIns` (0), `dynResMin` (1), `programsOnGlass` (0). The plan's names `presentedHiddenAgain` and `worldClockSources` do not exist.
- Per-root presented protection is generic: the `__sfPresentedOnce` flag is stamped by walking the object's ancestors (`markPresented`), so ships, stations, props and effects that draw through `admitGeometry` are already covered. What is not proven is coverage of roots that never call `admitGeometry`.

**Current numbers**
- `node scripts/check-one-world-clock.mjs` → `scanned 508 render modules; not yet on the world clock: 30 reads in 14 files {"sim":30}`; exit 0. So the static gate is green debt-pinned, not "one source": 30 main-thread `state.simTime` reads remain, all in `DEBT`.
- 542 `performance.now`-class reads remain in `src/render` + `src/ui`, but the gate classifies most as telemetry/budgets (`ALLOW`), not motion.
- `presentedBodiesHidden` budget 0 vs measured last pinned captures in `backend-budgets.json` `setFrom` (`.devshots/perf/gatepin-quiet-3/4/5`, commit `0db5461353`); `bodiesLate` was pinned at 2 with ±25%/3 tolerance, so the plan's "zero late arrivals" is stricter than the current budget.
- Budget reference scene: Swarm round 6, Helios Core, sim seconds 10-120, 16-26 ships in window.

**Contradictions**
- LEAD-QUESTION: the plan names `test/world-clock.test.mjs` and budgets `presentedHiddenAgain` / `worldClockSources`; none exist. The live names are `test/one-world-clock-check.test.mjs`, `presentedBodiesHidden`, and `worldClockSpreadMaxMs` (a measured spread, not a source count). Should the plan adopt the living names, or does it want a new source-count gate beside the measured spread?
- LEAD-QUESTION: target "0 late textures" is already the budget `texturesLate: 0`; target "0 presented-hidden" is already `presentedBodiesHidden: 0`. But the plan's phrase "0 late arrivals" is broader than the existing `bodiesLate: 2` budget. Which line is the gate for arrivals?
- The plan says "predict from the spawn tables and the route, not from the camera", while `18_ZERO_POPIN...` says the closed-cast sector bank already pre-residents each sector. The route-prediction layer is the only genuinely missing piece; the asset machinery is not.
- The plan says "not `performance.now()` per system, not per-system dt accumulators"; the one-clock gate excludes residency/loading/shader plumbing from the scan (`EXCLUDED` in `scripts/one-world-clock-inventory.mjs:11`), and 102 render/UI files still call `performance.now` for telemetry and budgets. Appending a test that bans all reads would fail on legitimate telemetry.

**Risks and order**
- Do not build a second clock beside `src/render/worldFrame.js`; extend its proof instrument and the existing gate. Any new test must reuse `scripts/check-one-world-clock.mjs` rather than duplicate its scan.
- `src/render/residencyManager.js` and the warm path are the highest-collision files (CX-001/002). VANISH-1 already changed the presented rule; CX-004 must diff the working tree before editing because other agents are in this file.
- The route-prediction and spawn-table work touches `src/systems/spawnBudget.js`, `src/systems/spawnClearance.js`, `src/systems/survivalWavePlanner.js` and `src/data/encounters*`; those also collide with CX-020/CX-028/CX-089.
- Order: (1) confirm per-root coverage of the `__sfPresentedOnce` guard; (2) add the route-cast warm; (3) only then tighten `bodiesLate` toward 0, with a pinned capture. Tightening before the warm path exists will produce a red gate that cannot be fixed without R27-violating lazy loads.
