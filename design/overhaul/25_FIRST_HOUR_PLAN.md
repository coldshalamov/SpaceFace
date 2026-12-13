> **HISTORY ONLY (12-10).** This is not the plan and gives no orders. The plan is `plans/first-hour/README.md`.

# 25 — The first hour, made professional (historical reference, not a plan; the work list is plans/first-hour/fh2-jobs.json; written 2026-11-30 → 2026-12-01 evening)

Lead: Claude Opus (director seat). Owner, 2026-11-30: he plays the game in front of people tomorrow evening.
**The first hour must look and feel like a professional release.** Performance, hitches, loading and *nothing
invisible or late on screen* come first; then the first fifteen minutes of Swarm (the hook) and of Adventure; then
everything a player touches. Steady repo cleanup runs alongside so agents stop getting lost.

What makes this game worth it, and the test for every row: **mass decides everything.** A cannon turns a fighter
into a projectile; a light ship on the Line orbits a heavy like a hummingbird, a heavy one drags fighters through
rocks like a wrecking ball; a Shove sends twenty-five rocks into a carrier. A stranger watching ten seconds should
see *something they set in motion wreck something else* — and never a hitch, a pop-in, an invisible body or a
confusing screen while it happens.

Supersedes nothing: doc 23 (backend), doc 24 (finish program) and build_map.md keep their long-term rows. This page
is the order of work until the owner plays. Rows marked **(defer)** in the source docs stay deferred (see end).

## How work runs
- Seats: devin3 (Devin SWE-2.1 Max; two at once), deepseek (OpenCode Go acct 2, max), ember (muse; fast audits,
  cleanup, tests), wonder (muse), hungerg (3D only, measured), Claude subagents (Opus: batch review; Sonnet: simple
  review). One renderer-perf writer at a time; gate-judged lanes run alone; every game boot via game-lock.
- Every landing: focused tests, `check:sim` hash unchanged (or golden re-recorded on purpose),
  `check-game-playable` 18/18 for anything on the start/load path, the gate for perf claims, and a look at frames
  for anything visible. Lanes save a patch before any revert.
- Status: ☐ open · ◐ running · ☑ landed+verified · ✗ dropped (with reason).

## A. Nothing invisible, nothing late (owner's #1)
Evidence: gate censusMax solidUndrawn600 13–18 per fight; ~190 draws refused for "program not linked" and ~85
"submit pending" per fight; stowaway Wasp never drew in 90 s (VISIBLE-AUDIT-1 receipt). Ten separate "may this
draw" gates (residency, bloom compile guard, submit sweep, activity tiers, authored queue, pipeline lane, opening
gates, startup residency, instance pools, LOD) — four can hide the same object.
- A1 ◐ ONGLASS-1 — stowaway Wasps compile after the veil; prepare every body a round can field.
- A2 ☐ VISIBLE-1 — short-term: stowaway instance warm on its real root; widen the deadline lane to
  max(600 wu, closure speed × 2 s + radius); split `submit-pending` into its three causes; probe records a capped
  `solidUndrawn[]` list (id, type, def, distance, which gate) so every gate run says *what* was invisible.
- A3 ☐ VISIBLE-2 — the real fix: a **run content manifest** built at the loading shell (wave plan + arena geology +
  stowaways + drops + projectiles + wrecks) and every material variant those bodies draw pre-linked in presented
  pose before the veil lifts. Bloom `program-not-linked` and submit `submit-pending` become counted assertions.
  Gate target: refusedDraws 0, solidUndrawn600 0, programsOnGlass 0, standIns 0, bodiesLate 0.
- A4 ☐ Door route rounds 1–5 show 2–3 placeholder bodies (LOAD-TIME-1 receipt) — covered by A3; add a door-route
  capture (rounds 1–3) so the gate sees what a new player sees, not only round 6.
- A5 ☐ "Ghost" rocks: dark translucent asteroids beside solid grey ones in round-6 frames — identify (stand-in,
  material variant, fog/depth, LOD) and fix.
- A6 ☐ Flat white diamond pickups read as stickers — give them a body/light that belongs in the world.
- A7 ☐ After A3: merge the overlapping draw gates toward one residency owner (doc 22 S4); delete what A3 makes dead.
- A8 ☐ Adventure: run the same census in Helios (stations, traffic, freight) and fix pop-in there.
- A9 ☐ Rocks that look broken (fresh-eyes): dark navy glassy see-through rocks, one black untextured blob, white
  untextured cubes floating (crop-012-rocks.png, crop-010-ghostrock.png, P/012, P/014). Likely the bloom compile
  guard's ~100 fallback draws per fight (last-proven material) and stand-in geometry — fixed by A3; verify on frames.

## B. Smooth: no hitches, one clock
- B1 ◐ HITCH-AUDIT-1 (ember) — what is in the long frames (11–14 % of frames > 50 ms; 0–2/min > 100 ms) → top fixes.
- B2 ◐ CLOCK-AUDIT-1 (ember) — anything moving on its own clock ("different time-speeds") → fixes.
- B3 ☐ BIND-3 matched A/B on the gate (landed 8a34455b9a; claimed ~2.5 ms, unmeasured pair).
- B4 ☐ HUD native cost (~6.5 ms/frame browser style/layout/paint): contact rows and instruments write only on
  change at fixed rates; move remaining per-frame movers to the marker canvas.
- B5 ◐ SIM-COST-1 (deepseek, queued): world pace tracks machine load, not a commit (same commit 0.967 and 0.92):
  worker step p50 13–15 ms of the 16.7 ms slot sheds steps under any load. Profile (swarm6): physics 37 %
  (worldStep, impacts fan-out, projectile sweep), tactical AI 31 % (think ~1.4 ms/hull already phased ×3,
  sensorBatch), fields 11 %. Target −30 % step p50, hash unchanged.
- B6 ☐ First 10 s after the veil: profile the 1–2 s early-fight freeze (doc 23 R3).
- B7 ☐ Memory 5.3 GB: drop detached texture records (packageCpuDetach.js:633–690 leak), release CPU copies after
  upload, census the biggest buckets (paging is the suspected 1–4 s frame cause).
- B8 ☐ Adventure capture: 351 ms sim step and 300–820 ms frames near minute 7; geometry cache rebuilt ~144×/30 s.
- B9 ☐ 60-minute soak of each mode with the hitch recorder; fix what it finds.
- B10 ☐ Kill conservation (emitted = counted = shown); death burst never before the killing bolt (CLOCK-KILL-1).

## C. Fast to play
Ruling R27 (owner 2026-11-30): smooth play is never traded for load time — he would wait two minutes to play
smooth. Loads get faster only by doing the same work better. LOAD-1 (deepseek, after SIM-COST-1) measures the real
cold/warm paths and uses title/Run Over idle time.
- C1 ☐ Measure and publish: boot → title, title → control (Swarm door, Adventure New Game), Again → control,
  cold vs warm launch (51 s vs 32 s seen).
- C2 ☐ Persist the GPU program cache across launches (Electron/Chromium shader disk cache) so the second launch is
  the fast one; warm the Swarm cast while the player sits on the title.
- C3 ☐ The loading movie never hitches (R25) — verify on the owner's preset.
- C4 ☐ Again → control ≤ 5 s, stable over five consecutive runs.
- C5 ☑ FIRST-PICTURE-1 (ember, 8354293287): one boot to the title (splash deleted), linear bar instead of the ring,
  counted work fills the band (no 88 % park), plain loading words, "Madame Kiln’s Foundry" everywhere but the Swarm
  setup screen (crucible.js, landing with the idle Swarm-door work). Playable 18/18. Ember can code.

## D. Swarm, first fifteen minutes (the hook)
- D1 ☐ Fresh-eyes findings from the first-hour footage review (folded in below when it reports).
- D2 ☐ Rounds 1–6 composition: something is thrown or knocked every ten seconds; round-5 boss does not stall a
  pilot (swarmMode.js:464).
- D3 ☐ Teaching card (2b62b99b69) and berth autopilot (23b942db61): three clean live runs each.
- D4 ☐ Gun impacts: hit flash, sound and effect land on one frame; a kill reads differently from a hit; impact on
  the thing hit (no screen shake). Only with prewarmed programs and a fixed light count.
- D5 ☐ Room kills pay 2.5× already — make it readable on screen when it happens.
- D6 ☐ Shove / Bomb / Pin reworks accepted at real frame rate.
- D7 ☐ Camera framing and player-ship findability at 50 bodies (the density test) — Foundry reads as flat blocks.
- D8 ☐ Run over → Again → next run, five times: no leak, no stall, no stale state (wave-stock hold fix live).
- D9 ☑ SWARM-SURVIVE-1 (deepseek, 765e08551b): player wall law (bites above 150 WU/s, capped 20/30/40/50 % hull by
  stake, bounce); Easy rounds 1–3 incoming ×0.35/0.55/0.75; pilot harm held each round until the first act (room
  teeth exempt). Idle pilot dead 27 s → whole at 45 s; crude bot 30 s → 80 s. Hash unchanged, playable 18/18.
- D10 ☐ Teaching order: round 1 asks for the Line before a shot is fired; Wasps are 40 px slivers; F gave "NO BODY
  AIMED" with the cursor on a Wasp. Shoot first, then the Line on something big.

## E. Adventure, first fifteen minutes
- E1 ☐ ADV-ROUTE-1: "ALREADY HELD" label blocks "Latch the loose rock"; drive dock → first job → undock end to end.
- E2 ☐ New Game → control time measured and cut.
- E3 ☐ Dark wedge hides the stars at cruise boost (build_map M.7).
- E4 ☐ Helios first look: station, traffic and freight all drawn on arrival (A8).
- E5 ☑ ADV-PICTURE-1 (devin3, 9349485e5d + 4623655e11): control starts framed on ship + loose rock; latch caption
  only on the lesson rock; bystander kills off the feed in the opening; blue pyramid → authored dead hulk; planet a
  small corner backdrop (still reads a bit like a sticker — revisit); "E Fly to berth" quiet 8 s after undock;
  full hold → "Sell salvage and take the job (+N cr)" (lead fixed its 120 ms race). NOT yet seen live: full-hold
  path. Still open: Hitch hull shows noisy stripes in flight.

## F. Every screen and control
- F1 ☐ Every first-hour popup at 1920×1080, 1280×720 and phone: fix MASKS/2-picks overlap, cargo third row cut.
- F2 ☐ AUDIT-POPUPS-1's six defects accepted after 25c3eefef1.
- F3 ☐ Alt-Tab auto-pauses; no key stays held after focus returns.
- F4 ☐ Controller walk through the first hour (title → Swarm run → Again; Adventure first job).
- F5 ☐ Banned words and the ×10 distance-unit error out of the HUD.
- F6 ☐ Settings defaults sane on the owner's laptop preset; nothing adapts at runtime (owner rule).
- F7 ☑ Developer "Mark ]" pill and "Hitch recorded" toast hidden from players (ea51689a4f; opt-in flags).
- F8 ◐ COMBAT-READ-1 (devin3, 2ca9319f99..c2b09a5a71): hull hits = one plain red wedge; plain words in Line/stunt
  callouts and kill feed; round 1 teaches shooting first, then the Line on a rock/canister (D10); latch grace 36→64 wu;
  callouts clear at Run Over; shorter boost tail. NOT done/unseen: rings (shield bubble, Bruiser sphere, canister rims),
  FLYBY/INCOMING overlap, no live frame looked at (lock busy). Was: (shield bubble around the player, red sphere on the Bruiser, cyan rims on canisters);
  red "[■] Hull" hit-direction marks read as an enemy; text collisions (FLYBY card over labels, INCOMING over Bruiser,
  round brief through Run Over); jargon ("NO BODY AIMED", "ALREADY HELD", "You Wasp Collision", "CRUSHING HIT 134");
  boost trail 4–5× ship length hides your own ship.

## G. Look
- G1 ☐ Arena stage lights must not force lit-shader recompiles on arena entry (verify; fix with A3).
- G2 ☐ Fresh-eyes look defects (rings, stickers, cheap glows, empty frames) — folded in when the review reports.
- G3 ☐ Arena reads unfinished: flat blocks, overexposed beige slabs near the camera, floor ends in a hard edge over
  space; loading art (lit foundry, painted Helios) promises more than play shows. Pull power = purple spiral sticker;
  flat yellow chevron bolts and full-screen purple streaks read as 2D.

## H. Stability
- H1 ☐ Save/restore stall (test/worker-paused-save-completion); crash-safe autosave.
- H2 ☐ Pre-commit check: generated ship manifests never land without their asset bytes (REVIEW-NIGHT-1 F1).
- H3 ☑ Abandoned crest system (2026-11-29) reviewed and landed (83219f6e4c).
- H4 ☐ Review the large unreviewed landings (READY-RESERVE-1, POWERS-LOOK-1/2, ARENA-LOOK-1, TUNE-3, SWARM-RAMP).

## I. A repo agents can understand
- I1 ☐ One open-work list: doc 24 + build_map.md + this page. Docs 12/13/15/16, NOW.md, HANDOFF_PERF_SESSION.md,
  *_GOAL.txt, FINISH_THE_GAME.md retired to git history with a pointer; stale "landed/open" claims corrected.
- I2 ☐ Doc 23 status column made true (R5, R6, R10, R11, R20, R8-UI landed; BIND-3 landed).
- I3 ☐ One performance-target table of record (today: fixed 30 fps preset, pinned gate budgets; later: 60 fps).
- I4 ☐ Adaptive pace: REOPENED BY THE OWNER 2026-12-02 (00_RULINGS owner directions): on in the tree, and it stays on unless a measurement in the real game shows it hurts (CX-018 gap 6). Earlier: one story — the flag is off and the owner rule forbids runtime adaptation; CLEANUP-1 verified the code is wired (bulletTime) but dormant, kept it, cancelled F2.11 (see [24](24_FINISH_PROGRAM.md)); delete the dormant
  code (combatPace.js pace path, audio pace mix) and the docs that say otherwise.
- I5 ☐ Dead code: worker-picture leftovers (wholeSimBrowserWorker.js:2627, partsLibrary.js:9607/9612/9704,
  assetLoader.js:550), npuLiveLab.js; Grok removed from packets.
- I6 ☐ Duplicate-system map with one owner per idea: asset readiness (~8 modules), ship stock warm-up (3), shader
  warm-up (3), batching (4), sim→picture feeds (6), effects (vfx.js 17.7k lines + 44 files) — the queue for
  consolidation after the show.
- I7 ☐ docs/ORIENTATION.md + docs/MODULE_MAP.md refreshed so a new agent finds the owner of any system in one read.

## K. Every place commits to what it is (ruling R26, owner 2026-11-30)
Owner: bounded places have gravity, open space is space; hill-climb each place to the experience it reaches for.
Experience audit (Opus, 2026-11-30) ranked the gaps; Swarm design of record is
design/program/experience-commissions/12_SWARM_THE_PIT.md.
- K1 ◐ FOUNDRY-HALL-1 (Opus builder): one fixed enclosed hall, blast doors ("Doors Open" made literal), arrivals
  through doors, floor to the walls, no sky, obstacle course, foundry mass bodies, freight lane through wall tunnels,
  surface finish; look target = the Swarm loading art. Also per-arena throwable families (Cryo ice, Sluice slag,
  Mill ore, Storm reef metal) — the roll ignored the arena.
- K2 ☐ FLOOR-GRAVITY-1 (after K1): real Rapier 3D gravity for loose bodies in the Foundry; no-jank bar or it ships off.
- K3 ◐ OPTIC-LOOK-1 (ember, queued): the optic lattice ("helios fuse") — white octahedra + crushed-albedo navy rocks —
  gets an authored crystal, fake refraction, a spent look and a real absorber stone.
- K4 ☐ SWARM-FIRST-RUN-1 (ember, queued): door offers only real rooms (Ceres/Tethys off until real — lead decision,
  reversible); level-up picks wait for the breath (rulings decision #1; today it freezes the fight 17 s in); one word
  "Round"; round 1–5 words true to the room; Kiln hosts round start/clear/boss/Run Over.
- K5 ☐ ADV-HARBOUR-1 (devin3, queued): the harbour in frame at first control (station, lights, traffic); a lit station
  approach (no ring arc); berth prompt clears on dock; Helios painting behind the station screen; no Continue on a
  fresh save; one gate-jump wording; recommend a Line job first if it works end to end.
- K6 ☐ Title promises "everything has mass" but shows a parked ship: an attract loop with the engine fighting behind
  the menu (M — after the queue clears).
- K7 ☐ Speed reads only from the dial in open space: verify parallax dust is visible at cruise (S).
- K8 ☐ Sound is all generated synth; music on by default at 0.32 — set the level for the show (J checklist).
- K9 ◐ TUMBLE-READ-1 (owner 2026-11-30; neon, else deepseek): an enemy knocked far enough off its line tumbles END
  OVER END on its inertia, stunned, a bowling ball, until it slows and fights back to level. The sim already has
  status_tumbling (massline/collision/weapon/well) + recovery; tune triggers and make it READ (3D spin, entry snap,
  exit thrust bursts, bowling chains).
- K10 ☐ HIT-FEEL-1 (devin3 after HITCH-RENDER-1): impact-point heat, material sparks/sound/decals, kill beat, and the
  vanquish (fire, pieces that keep momentum, smoke) — calibrated on frames; stripes / interpenetration cause.
- After the show: weapon variety as a rich vein (owner) — fire as a readable debuff (status_burning exists, the
  Incinerator exists), a flamethrower / fire-AoE gun, other debuffs; each weapon class reads and plays differently.
- After the show: Foundry freight at 5x takes ~38 s per string vs a 40 s period, so round 19 "The Law" holds
  almost the whole round — make the law hold only near the corridor, or run level freight faster.
- After the show (L): every other Swarm arena commits to inside or outside (interiors Sluice/Storm/Mill/Hive reuse
  the hall + gravity; open rooms Ceres/Lagrange/Cryo/Tethys lose the floor and gain a physical edge); per-arena
  round-5 bosses; Kiln portrait + voice; first travel commits to flying through the gate with a sector vista on
  arrival; a real pirate on the first haul lane.

## J. Final stretch (tomorrow afternoon)
- J1 ☐ Freeze a commit: playable 18/18 ×3, check:sim, gate ×3, door-route capture, Adventure capture.
- J2 ☐ Final fresh-eyes playthrough of both modes; fix only blockers after this point.
- J3 ☐ Owner checklist: quiet machine (no agents/Cursor), AC power, one warm-up launch, preset; launch with the
  PLAYER launcher (lean build, measured-best runtime), never the dev path.
- J4 ☐ PLAYER-BUILD-1 (owner 2026-11-30): one dev flag strips recorders/census/journals/probe hooks from a bundled
  player build. The launcher set is exactly four: `Play SpaceFace.bat` and `Play SpaceFace in Browser.bat` run the
  lean player build in the desktop app and the default browser; `SpaceFace Dev.bat` and `SpaceFace Dev in Browser.bat`
  run the source tree with every tool. Seat: the waste-hunt Opus agent continues into it.

## Deferred until after the show
Doc 23 R12–R19 big structure (contracts, world feed, render world, effects system, post merge), WebGPU, 60 fps
preset, rounds 11–30 and new bosses, the rest of ASSET-COOK-2, economy screens, cargo bag, story books, audio
shrink, giant-file splits, dependency upgrades, Pilot Tree remainder, Steam/release engineering.

## Log
- 2026-11-30 09:10 fresh-eyes review folded in (A9, C5, D9, D10, E5, F7, F8, G3). Show-off list: title, Run Over
  ("You made my room do the killing."), level-up cards, New Game screen, combat callouts ("That was his friend.").
- 2026-11-30 08:40 plan written. Running: ONGLASS-1 (devin3), HITCH-AUDIT-1 + CLOCK-AUDIT-1 (ember), crest review,
  fresh-eyes footage review.
