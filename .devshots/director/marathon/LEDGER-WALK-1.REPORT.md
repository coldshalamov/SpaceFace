# LEDGER-WALK-1 — walk every owner direction against what actually landed

Source state: ledger `design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md`, plan `design/overhaul/25_FIRST_HOUR_PLAN.md`, run sheet `design/overhaul/30_SHOW_RUN_SHEET.md`, receipts/reports in `.devshots/director/marathon/`, git log since 2026-11-29. Report only; no game code touched.

## TONIGHT'S GAPS

- Row 8/9 (gravity): build ships zero-g (`floorGravity:false`), 12:00 ON/OFF call still open; if ON, p95 tail 2x, sleep 10%, keel phantom hits and no proving frames remain. Next: lead makes call; if ON show proving frames first, if OFF strike the skid lines from Beat talk.
- Row 25/27 (Arc Coil): build ships OFF (`HAZARD_TOTEMS_DEFAULT_ON=false`), 12:00 ON/OFF call still open; storm reach 280, crowd strikes, hum still being proven (continue #3). Next: prove tow-through-pack capture ON, or cut Beat 7 from talk.
- Boss (rows 2, 6, 24, 37): round-5 boss wedges at a hall pillar 4.5+ min at 100% HP with no damage hint, and draws its real model 19.3 s late (reserve 51/52, 3 post-veil compiles). Next: fix seat logic + include boss in title reserve; re-run 5-round capture.
- Launch/door (rows 1, 4, 11, 13, 30): cold Swarm 27-39 s with 9.6 s title freeze; door ring empty while posters decode, Wasp/Mule tucked at 26%/50% behind Hitch; six bars still being tied to trio. Next: LOAD-3 warms stock without title burst; show each hull as its poster lands; finalise Electron + steady-30 pendings.
- Hitches (S1, rows 24, 31): rounds 4-5 fps 25.8, p95 66.7 ms, max 216.7 ms, worst-10 s pace 0.739; post-lift teardown frames 104/90/68/159 ms plus a 366-400 ms frame at +3 s still unattributed. Next: time teardown callbacks on quiet machine; re-score gate.
- Hall props (rows 6, 37, S2): flat red/yellow/blue cubes in neat rows, grey boxes with peach tops, player hull occluded inside the start box machine; `unmappedBodies 413`. Next: author/stamp bays, fix box collider, relook frames 011/080-115.
- Swarm words (rows 4, 10): Round 2 prints Kiln twice, Round 1 plate wiped on `waveStarted`, round-1 teaching card pinned into Round 2, compass says southwest while pack is east, shoot-first card vs latch callout on a distant Wasp. Next: land SWARM-15-LOOK safe fixes 7-10 (INCOMING clip, radio guard, slam dedupe, retire brief).
- Stragglers (row 2/3): last 1-3 Wasps drift 1.8-2.4 km across the 5,200 WU hall; 20-40 s lulls, `shipsMedian 2`. Next: extend straggler leash/commit rule for open floor; quiet-machine check.
- First haul (rows 10, 3): run sheet Beat 12 ambush never seen cleanly from seat (pending); ADV-FIRST-FIGHT-1 owed live look still open. Next: capture first-haul ambush on HEAD; keep show to harbour + first job.
- Harbour (rows 3, 38): green crosses float off station edge, docked ship hidden under berth roof, loading count vs bar fixed after QA-2 (6307379788) and ROUTINE twice fixed (63d4a4198b). Next: FRAME-QA-3 (Adventure opening); clear crosses + docked read.
- Ships claims (rows 29-31): pass-1 only; Wasp turn 0.53 s, Mule ram ~4x shove, Plow streaky/clips walls/stays on at 0 m/s; handling/weapons maturity review open. Next: finish widen/balance pass; keep Beat 2/5 wording to measured numbers.
- Boss death (row 18): round-5 flames/pieces never seen live from seat (run sheet pending). Next: watch one round-5 death live before promising Beat 8 line.

## Ledger rows vs landed work

| Row | Owner ask (<15 words) | Status | Evidence | Tonight risk | Next step |
|---|---|---|---|---|---|
| S1 | Performance and stability first: no hitches, nothing moving at different speeds | partly | .devshots/director/marathon/HITCH-HUNT-2.RECEIPT.md:119 (hitch 2 better, NOT closed) | yes — Beats 3-12 need steady frames | Quiet-machine gate; time lift teardown callbacks |
| S2 | No invisible objects; widen loading radius if nothing smarter works | partly | .devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md:27 (boss 19.3 s late, reserve 51/52) | yes — boss missing on stage | Warm boss in title reserve; door-route capture |
| S3 | No runtime adaptive quality; one preset, make it run correctly | done | 3313c9eb89 (CLEANUP-1 I4 one adaptive-pace story) | no — preset holds whole night | — |
| S4 | Never write the banned word on anything player-facing | done | .devshots/director/marathon/RESUME.md:6 (first-hour rule) | no — word absent from frames | — |
| S5 | Smooth play never traded for load time; do better on both | partly | 9d8becaffe (LOAD-1 stock waits behind first picture) | yes — 27 s cold launch tempts shortcut | LOAD-3 warms stock with no title burst |
| S6 | Bounded places have gravity; open space is space; places commit | partly | .devshots/director/marathon/FLOOR-GRAVITY-1.RECEIPT.md:3 (law OFF, Foundry ships zero-g) | yes — Beat 7 choice decides wrecks | 12:00 ON/OFF call; proving frames first if ON |
| S7 | Physics must never look janky; real rigid-body physics only | partly | .devshots/director/marathon/FLOOR-GRAVITY-1.RECEIPT.md:33 (no-jank bar table) | yes — tail and keel hits read wrong | Clear p95 tail; slow-throw frame |
| S8 | Hill-climb every place/moment to experience it reaches for | partly | .devshots/director/marathon/RESUME.md:105 (audit memory saved) | yes — props and pacing still half-built | Fix SWARM-15-LOOK ranks 1-5 first |
| S9 | Prefer one good system to five; steady repo cleanup | partly | c21d690e87 (CLEANUP-1 I2 status made true) | no — consolidation is after-show queue | Doc 27 queue after show |
| S10 | Act as equal creative partner; never ask him to judge risk | done | 6f7c526811 (fleet packets + run sheet, Settings left alone) | no — partner call noted | — |
| S11 | Seat roster: Devin, DeepSeek, Ember, Neon, Claude subagents | partly | .devshots/director/marathon/RESUME.md:14 (seats status) | no — seats settled for tonight | Update line for ZCode and retired seat |
| 1 | First hour professional; show is evening of 1 December | partly | dd8d934985 (owner on-stage run sheet added) | yes — whole route depends on it | Lead finalises sheet after freeze |
| 2 | Swarm first 15 minutes hook; newcomer must survive Easy | partly | 765e08551b (SWARM-SURVIVE-1 player wall law landed) | yes — boss stall ruins hook | Verify Easy bot survives 80 s quietly |
| 3 | Adventure opening in frame, caption only on lesson rock | partly | 9ce0b6d0cf (ADV-HARBOUR-2 seat lesson inside harbour picture) | yes — Beats 10-11 harbour opening visible | Clear floating crosses, docked read; FRAME-QA-3 |
| 4 | UX, controls, global polish; dev pill/hitch toast off for players | partly | ea51689a4f (dev pill and hitch toast hidden) | yes — INCOMING clip, radio toasts on stage | Land SWARM-15-LOOK fixes 7-10 |
| 5 | Repo cleanup; refresh ORIENTATION and MODULE_MAP | done | c21d690e87 (CLEANUP-1 I2 doc 23 status made true) | no — consolidation after show | — |
| 6 | The Foundry is an enclosed hall, not a deck into space | partly | .devshots/director/marathon/FOUNDRY-HALL-1.RECEIPT.md:3 (one enclosed machine level) | yes — Beat 3 hall is stage | Playable 18/18 on HEAD; machine-tone look |
| 7 | The Foundry is 5x the size of the first bounded hall | done | .devshots/director/marathon/FOUNDRY-HALL-1.RECEIPT.md:4 (5200 x 4000 WU level) | no — size reads on stage | — (props under row 6) |
| 8 | Bounded levels have downward gravity: blasted things fall to floor | partly | .devshots/director/marathon/FLOOR-GRAVITY-1.RECEIPT.md:3 (law OFF, behind switch) | yes — decision at noon decides show | 12:00 call; proving frames + quiet gate if ON |
| 9 | Gravity must not be janky (real physics) | partly | .devshots/director/marathon/FLOOR-GRAVITY-1.RECEIPT.md:43 (ON p95 about 2x) | yes — jank on stage breaks promise | Explain tail, sleep, keel frames |
| 10 | Find what else is obvious that we are not seeing (experience audit) | partly | 5fba976e3c (SWARM-FIRST-RUN partial: real rooms, one word Round) | yes — round words and Kiln hosting seen live | ADV-FIRST-FIGHT-1 live look before Beat 12 |
| 11 | Loading shorter without ever costing gameplay smoothness | partly | .devshots/director/marathon/LOAD-3.RECEIPT.md:10 (initial launch 27.41 s) | yes — cold 20-27 s, title freeze 9.6 s | Title warms stock; no 4.8 s title frame |
| 12 | Find the dumb things computed for nothing; deterministic-until-touched | partly | .devshots/director/marathon/RESUME.md:173 (waste hunt ranked top 6) | no — step cost cut under row 22 | Systems dormant work after show |
| 13 | A lean player build and launcher; pick fastest runtime | partly | de5903d2cd (launcher choice Electron, made on smoothness) | yes — wrong window or unsettled 30 fps | Fill run-sheet pendings; quiet 30 fps check |
| 14 | Hit flash goes flat white and wipes the texture | partly | 225c94f212 (hull flash 2.4 to 0.7, fades past 40 WU) | no — subtle brightness, not opener | One live kill frame check |
| 15 | Striped/ribbed surfaces; bodies sinking in and violently repelled | done | 5781e1408e (separate coplanar foundry pillar cap faces) | no — stripes gone on frames | — |
| 16 | Shots landing must feel visceral, calibrated, satisfying | partly | 8284c568c1 (Ledger: hit feel landed) | no — base feel reads; bruiser/rock unseen | Check bruiser/rock sequence frames |
| 17 | Knocked-off-line enemies TUMBLE end over end, bowling balls | done | .devshots/director/marathon/TUMBLE-ANIM-1.RECEIPT.md:35 (frames watched live) | no — Beat 6 reads loud | — |
| 18 | A satisfying vanquish (flames, pieces) when enemies die | partly | 293f3ab620 (VANQUISH-1 kill presentation) | yes — Beat 8 boss flames are payoff | Watch one round-5 death live |
| 19 | Debuffs like burning; a flamethrower / fire-AoE gun; weapon variety | not started | d376abe458 (WEAPONS-DESIGN-1 weapons verbs, doc 31, after show) | no — listed as coming soon tonight | Doc 31 after show |
| 20 | Every other Swarm arena commits to inside-with-gravity or open-space | not started | 1167aa6b57 (plan section K, recorded in resume) | no — after-show per-arena work | After show interiors and open rooms |
| 21 | Planet surfaces later reuse the gravity law | not started | d9759fc9f0 (FLOOR-GRAVITY-1 step 1 Foundry floor law) | no — later reuse | After-show planet work |
| 22 | Speed: the world must not slow down under load (sim headroom) | done | 5406f81d19 (quiet-machine gate scored, row 22) | no — gate scored 0.992 pace | — |
| 23 | Flight responsiveness (the one-clock change must not add lag) | done | f77d417637 (check backend re-pin for CLOCK-2) | no — 3 ms clean | — |
| 24 | No hitches from on-glass compiles: drain off presented frame | partly | .devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md:27 (3 post-veil compiles) | yes — veil to control stutters | Quiet gate; warm boss stock |
| 25 | Towable hazards: objects with power you latch and tow | partly | .devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md:3 (built, wired, flag OFF) | yes — Beat 7 stocked only if ON | Prove storm, crowd hits, reach 280; 12:00 call |
| 26 | Combine hazards to make a different effect (e.g. tow two together) | not started | a31dd2babc (sim owner, one generic hazard owner) | no — coming soon per run sheet | After Arc Coil reads well |
| 27 | Small towed object just comes along; towing must matter | partly | .devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md:48 (coil 62 t holds starter to 135 WU/s) | yes — Beat 7 weight story needs it | Tighten after crowd proof |
| 28 | Shield generator you tow close to get a bubble; gravity core; fire | not started | .devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md:60 (later kinds slot into owner) | no — after coil | After coil reads well |
| 29 | Swarm ships make sense as a set: balanced, light, juggernaut | partly | 86877f7594 (SHIP-TRIAD recast starter hull triad) | yes — Beat 2/5 fastest/heaviest claims | Finish widen, balance, live frames |
| 30 | A recognisable traits/stats system: bars, role, gear deltas | partly | 4101fa782b (one ship-trait kit from real numbers) | yes — six bars and level wording on stage | Finish trio-relative bars |
| 31 | Review and tune ship handling and weapons; likely immature | partly | 7a55ae44cf (doc 29 maturity map first pass) | yes — Wasp turn and Plow show it | Handling targets per maturity map |
| 32 | Find which parts of game are immature/weak vs rest, higher-ROI | partly | 7a55ae44cf (doc 29 maturity map first pass) | no — lead map exists; fixes next | Prioritise SWARM-15-LOOK ranks |
| 33 | agy accounts: Gemini out, Claude Sonnet in, Imagen for art (light use) | not started | dd9dc2e43e (ZCode runs wait out resets, POLISH-2/FRAME-QA-3) | no — optional art, not on route | Only if trait screens need art |
| 34 | Fold ZCode in and never drop a seat when it runs dry | partly | 325adc3a9d (FRAME-QA-1 ZCode vision pass over frames) | no — tooling, not stage | Keep reset wait running |
| 35 | OpenCode Go has huge unused allowance; use it much more | partly | 7ec538cafa (seats folded in, four deepseek lanes) | no — tooling headroom | Keep lanes on LOAD-3 and look fixes |
| 36 | HungerG is no longer free; stop using it | done | 6f24f39aca (ledger: HungerG retired) | no — retired | — |
| 37 | Objects show reflective gold, then textures blip in late | partly | 65ba658aa4 (TEXTURE-LATE-1 gate scores texturesLate zero) | yes — flat gold/white masses still on stage | FRAME-QA-3; fix flat cubes |
| 38 | See-through ship, garbled headline, toast pile-ups, magenta blob, stacked labels, white/gold masses, dock dim stuck, slack tether invisible | partly | f5a802d187 (line holds a tether at rest) | yes — Beats 10-11 boards and labels visible | FRAME-QA-3; crosses and docked read |
| 39 | Swarm launch broken: Startup could not finish, Retry/Back only | done | .devshots/director/marathon/SWARM-LAUNCH-1.RECEIPT.md:4 (commits hoist + admission + playable leg) | no — Beats 3-9 launch live again | — |
| 40 | agy quota back early: both accounts on Gemini Neon, best model | partly | .devshots/director/marathon/SWARM-LAUNCH-1.RECEIPT.md:3 (seat Gemini Neon) | no — tooling, Swarm launch proven | Let Neon finish look fixes |
| 41 | Ember has a free window; fold it in for non-3D work | partly | dd8d934985 (owner on-stage run sheet added) | yes — run-sheet pendings need lead sign-off | Lead fills noon plus Electron/30 fps |

## Contradictions

- Ledger row 8 vs floor-gravity receipt. Ledger says: "holds headless + playable 18/18 with it ON: no physics tail, debris sleeps, no launches, nothing leaves the world" (ledger line 37). Receipt says: "Sleep in a real fight: only 10 % of floor bodies are asleep on average" and "ON's physics p95 is about 2x (24.4/21.2 vs 12.2/11.0 ms)" with "No LOOK frame proves the law" (receipt lines 8-14, 43-44). Both cannot hold; receipt is the measured side.

- Ledger row 13 vs run sheet pendings. Ledger says: "Electron chosen on smoothness (R27): 94–114 vs 132–134 frames over 50 ms/min; Chrome loads 1.7–2.7 s sooner" (ledger line 42). Run sheet says: "pending: which window Play SpaceFace opens tonight, Electron or Chrome — the fair comparison is still running and the lead will fill this in after the freeze" (run sheet line 13) plus graphics-chip and steady-30 pendings (lines 14-15). Decided vs pending; lead fill still governs stage.

- Ledger row 3 vs landed harbour work and run sheet. Ledger says: "LANDED (seen live 16:20: station not in first frame, caption on freighter, hub ring → ADV-HARBOUR-2 QUEUED)" (ledger line 32). Git log shows ADV-HARBOUR-2 landed: "9ce0b6d0cf ADV-HARBOUR-2: seat the first lesson inside the harbour picture" and run sheet Beat 10 states: "New Game opens with Helios already in frame, lit station across the top of the picture, and the lesson rock forward of you" (run sheet line 62). Ledger queue line is stale; the queue became landings.

- Run sheet Beat 7 vs build flags and table. Run sheet Beat 7 states: "Three Arc Coils stand in the Foundry. One waits across the room from the first fight." (run sheet line 46) while table says: "The build as written now has both off, and the lead makes the call at 12:00. Do not promise either one on stage until the lead confirms" (run sheet lines 78-84) and code ships `floorGravity: false` (src/core/simCoreFlags.js:216) and `HAZARD_TOTEMS_DEFAULT_ON = false` (src/data/hazardTotems.js:19). Stage directions read as if ON; build and table say OFF until call.
