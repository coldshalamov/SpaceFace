# 20 — Polish pass handoff (director, 2026-11-28 21:10 → 2026-11-29 03:30 EST)

The owner's brief for this pass: be the director of a long agentic pass on the first one to two hours
of play (Swarm is the demo; the Adventure start), half on general quality and half on "everything loads
on time, never hitches, smooth frame", using the seats he named, with the advisor as producer. This page
is the retrospective and the handoff: what landed, what is measured, what is still weak, what worked,
and what agents should do next. Live working notes: `.devshots/director/polish/RESUME.md`.

## 1. Where it stands, plainly

**Landed and verified by tests + the replay check (`npm run check:sim` unchanged all session):**
- The week of uncommitted Codex/ZCode/other work the owner was playing is now committed (7 "Snapshot
  (unreviewed)" commits, 7f1e544f38..1c3310fe34) and pushed. Reviewed so far: the vendored three.js
  patch (sound; patch index added) and a sim determinism scan. NOT reviewed: the engine/render/runtime
  snapshot (0ac86b41a7, 171 files), the interface snapshot (655c37f331), scripts and tests.
- **Swarm truth:** nothing dies, explodes or pays unless the player started it. Before: cruising with
  zero shots cleared round 1 in 7.6 s and levelled 1 → 10. After: 0 XP, 0 Scrap, no self-clearing; Brood
  cut from 100-175 per round to 12-26 composed packs outside the arrival ring; player-started chains
  still detonate and pay; thrown rocks always count as the player's. Gate: `scripts/check-swarm-causality.mjs`
  + `test/swarm-causality.test.mjs`.
- **The Line latches what the pilot means** (aim-ray intent model, hard cone, nearer-of-two unless
  dead-centre on the farther, fly-by grab at the wing, no flicker), and **the Line is on right mouse and F**
  per R17 (tap latch, tap throw, hold reel; labels say RMB / F).
- **Combat presentation on one clock:** bolts, muzzles, ships and hit flashes share the snapshot fence's
  clocks. Harness (real fence, jittered 60 Hz commits): bolts frozen 1-3.6 % → 0 % at 60/90/144 Hz,
  spacing variation ~8x smaller, hit flash on its bolt's frame 0/120 off (was ~115/120 off); hit cues are
  never dropped under load. This is the measured fix for the owner's "inchworm" VFX.
- **Hulls fly like their weight** (a systemic bug cloned drive feel across hulls); enemy movement
  outliers fixed; every gun has a real heat budget; one weapon lockout law; travel ceilings restored.
- **Physics fail-safe:** one failed physics body no longer freezes the whole run; the player's ship is
  never silently removed.
- **Popups and level-up cards** rebuilt (branch colour, schematic art, pressed state, focus fixes).
- **Powers:** Pull and Plow rebuilt as force made visible (frames seen). Shove reworked away from rings
  (05759ff114: committed, NOT yet seen in a frame); Bomb and Pin rework in progress.
- **Pre-loading:** Swarm visual reserves extended beyond the Foundry; exact shader specimens warmed
  behind the loading veil.
- **Adaptive "adrenaline" pace** built (floor 0.88, engaged trigger, subtle audio, unnamed accessibility
  toggle) but **OFF** behind `ADAPTIVE_PACE_DEFAULT` in `src/core/gameState.js`.

**Measured (owner configuration: Electron, window renderer, Low preset, 30 fps cap, Intel iGPU, ~1/3 of
the machine busy with other agents) — `.devshots/director/polish/baseline/README.md`:**

| | Baseline (before the pass) | Smoke after (Swarm r1-2, cold) |
|---|---|---|
| Frame rate in a fight | 21-25 fps | 23.8 fps |
| Frame callback p50 (main thread) | 28-35 ms | 29 ms |
| PLAY → control | 51 s cold / 32 s warm | 54 s cold |
| New Game → control | 38 s | not yet re-measured |
| Shader links after the veil | 14 cold (r1-4), 59 warm (r1-10) | 3 (r1-2) |
| Worst stand-in (body drawn as a placeholder) | 30 s (Hornet, r9) | 1.9 s (r1-2 only) |
| Multi-second world holds | none seen | none seen |

**Not verified yet:** nothing from this pass has been seen at real frame rate except the r1-2 smoke.
The referee capture (warm Swarm r1-8 + Adventure 8 min) was launched at 03:20 and writes to
`.devshots/director/polish/referee-1/` — read it first, but it is NOT a clean "before": it runs beside
three other agents' captures on a tree with uncommitted edits. Its `summary.txt` records the commit,
the dirty-file count and the machine load; compare later runs only at similar load. A clean referee
(nothing else running, committed tree, warm Swarm r1-10 + Adventure 30 min) is still owed.

### 1a. Against the advisor's pass bar — NOT passed, not launch-ready
The producer's bar for "launch-ready" (stated 2026-11-28): frames the director opened from a 30-minute
capture of each door in the owner's configuration; zero post-veil links and zero late-ready bodies in
Foundry rounds 1-10; no multi-second holds under dense input; nothing dies or pays without a player
cause; the owner's latch scenarios green on the real pick path; every first-hour popup looked at.
- Met on tests only: causality (nothing dies or pays without a cause) and the latch scenarios.
- Not met: post-fix frames of both doors (only a 2-round smoke), zero links and late bodies through
  round 10 (3 links and 1.9 s stand-ins in r1-2), the two freeze-like readings (section 3.5), popups with
  no bench shot (section 3.10). The owner must confirm anything only he can feel (freeze, latch feel).

### 1b. Landed but NOT reviewed by an Opus batch review
READY-RESERVE-1 (Devin, ~20 commits in the renderer and warm path, 3746b997c8..91ff0039a2; self-measured
on round 1 only), POWERS-LOOK-1 (47e90972bc) and POWERS-LOOK-2 (05759ff114 onward), and everything that
lands after 03:30: ARENA-LOOK-1, INVEST-REPLY-GAP-1, TUNE-3, SWARM-RAMP-1, DEAD-PATHS-1. Review these first
(W1) before building on them.

### 1c. Uncommitted work sitting in the tree the owner plays
- The Cursor asset agent's pile: ~1,600 entries under assets/, design/program/fleet/graphics-asset-review/,
  tools/blender/ and the material-pass scripts — local only, never pushed. Cursor's to land; nobody else
  should commit it.
- Ownerless source edits (agents stopped or cut mid-work): ZCode's popup fixes from 11-28
  (src/ui/commsRadial.js, src/ui/orrery/commsLayouts.js, src/ui/orrery/typeGovernor.js,
  src/ui/screens/codex.js, missionLog.js, sandbox.js, src/ui/uiRoot.js) and a stopped run's leftovers
  (src/systems/emergentPrimitives.js, src/systems/alienEcology.js and their tests). Each needs a read,
  then commit or drop. The Brood cap (src/data/swarmBrood*.js, swarmMachine.js) and the motion-ask /
  hangar-flag cleanup are being finished by DeepSeek (section 2).

## 2. Still running and queued (stopped from starting anything new at 03:30)

Each seat has a `.stop` file in `.devshots/fleet/queues/`, so its queue runner exits after the packet in
flight. In flight at handoff: neon1 POWERS-LOOK-2 (Bomb/Pin), neon2 ARENA-LOOK-1, devin3
INVEST-REPLY-GAP-1, dsx TUNE-3, zcode DEAD-PATHS-1 (cut by its usage limit mid-edit; its uncommitted edits
leave 3 tests pinning old code — `pkg3`, `ws3`, `pkg5`; the game itself parses and resolves).
Queued, not started (packets in `design/program/fleet/packets/`):
- neon1: FOUNDRY-READ-1 · neon2: IMPACT-LOOK-1 · devin3: ADV-ROUTE-1
- dsx (its queue is still live so it can finish the two stranded edits): SWARM-RAMP-1 (keep the good
  uncommitted 40-body cap in src/data/swarmBrood.js), then DEAD-PATHS-1 (finish ZCode's motion-ask /
  hangar-flag cleanup so test:fast is 79/79 again). Held for the next session (commented out in its
  queue): SNAPSHOT-REDS-3, PACE-PREP-1, CLOCK-KILL-1 · zcode: SNAPSHOT-REDS-1, SNAPSHOT-REDS-2

To resume: review what landed (section 6, workflow W1), then delete the `.stop` files and start one
runner per seat: `node scripts/fleet/seat-queue.mjs <seat>` (in the background). Use ONLY the seats the
owner names in the current brief (memory: owner-rule-seats-2026-11-28).

## 3. The weakest parts, ranked by what a player feels

1. **The ordinary frame is too expensive.** The game's own frame callback runs 28-35 ms against a 33 ms
   budget at the 30 fps cap (render 20-25 ms, UI 3-4 ms), so a quarter to a third of frames miss.
   Owners: `presentationRunner` frame, `compilePresentSlice` background slices (235-450 ms blocks),
   `hudAvoidRects` ResizeObserver (67-94 ms), `partsLibrary` frame callback. No packet has attacked the
   steady-state frame yet. This is the biggest single performance item.
2. **Loading is 5-10x the bar.** PLAY → control 32-54 s, New Game 38 s, launch → title 27-61 s, against a
   5-10 s bar (01_THE_GAME §8.5). The "lighting the scene" stall and the veil hold dominate.
3. **Late bodies.** Ships stood in as placeholders up to 30 s in the baseline; `SF_Shared_hull_textured_hull`
   relinked dozens of times (variants per object, not one program); the serial hull-upgrade queue
   (concurrency 1 in steady flight) is the suspect if links fall but stand-in seconds do not; "blink
   class" (313 bodies held again after already shown; the code says it must be 0).
4. **The Foundry look and readability.** The demo arena reads as flat-shaded blocks on a dark floor, not
   industrial machinery lit like a real place, and the player's ship is not findable within a second in
   a crowded frame (FOUNDRY-READ-1 queued).
5. **Two unexplained baseline readings that resemble the owner's freeze:** the lane's
   "time since last applied reply" reached 21-33 s while poses stayed fresh (p99 1.3 s), and the ship sat
   at 0 m/s with thrust held. INVEST-REPLY-GAP-1 is running; the owner's freeze stays "not ruled out" until
   it reports.
6. **Adventure's first beat.** The probe pilot held a payload and met "ALREADY HELD" on "Latch the loose
   rock" and never advanced (ADV-ROUTE-1 queued). Adventure also showed a 351 ms worker step and a run of
   300-820 ms frames around minute 7.
7. **Foundation duplicates (one system per idea):** seven overlapping asset-readiness systems
   (`assetResidency`, `residencyManager`, `startupGpuResidency`, `latePipelineAdmission`,
   `pipelineAutoFlushPolicy`, `openingGpuAdmission`, the upgrade queue); the opt-in picture-worker route
   (~25 files in `src/render/worker/`) beside the window renderer; three harness-only per-draw experiments
   in the vendored three.js (`renderCompiledWorld`, `admitProgram`, rigid-normal retention; index at the top
   of `vendor/three.module.js`); `canonicalMaterials.js` vs the precompile warm; `textureBank` /
   `sectorArchetypeBank` vs `assetResidency`; npu lab code in `src/render`.
8. **Effects still owed:** Bomb and Pin (in flight), gun impacts (IMPACT-LOOK-1), the eight non-Foundry
   arena stages (ARENA-LOOK-1, plus their runtime PointLights that likely relink every lit material on
   entry).
9. **Design calls left open:** collision consequences now differ between Swarm and Adventure (vs "one
   feel in both doors"); mites the player cruises through without boosting die but pay nothing; Swarm
   rounds 1-6 may now feel thin after the Brood cut (look at the referee frames); the round-5/10 bosses
   (the probe pilot got stuck on both; "real bosses at rounds 10 and 25" is unbuilt, build_map C.6).
10. **Popups and small overlays nobody has looked at** (no UI-bench shot exists, so no agent has ever
    photographed them — this was the owner's original complaint): the Swarm teaching card, chain /
    round-clear / boss words, stunt callout column, kill feed, alert pill (shields, taking fire, dock),
    jettison confirm, sector postcard, tutorial flight card, verb chip / aim tag, prompt-deck adapters
    (lawful inspection, stuck tow), stunt names, trade-cleared strip, berth arrival card, focus-loss plate,
    and the other copies of the confirm shell. Add bench shots for each, then judge them (D5).
    Also small: the cargo bag's third slot row is half cut at 1280x720; the 720p/phone pass of every
    first-hour screen has not been redone since the popup rebuild.

## 4. What to do next, in order

1. Read `referee-1/` (numbers + open the contact sheets yourself). It is the new "before".
2. Review the in-flight packets when they land (W1), especially INVEST-REPLY-GAP-1's verdicts.
3. **Frame cost (one strong engineer, Fable/Opus, nothing else measuring):** `npm run check:smooth --
   --profile --routes=swarm-r6` (rounds 6-8), rank by owner, fix the top owners with architecture
   (budgets, batching, time-slicing, no per-frame DOM reads, fewer draws), re-measure with the same probe.
4. **Loading (same engineer after):** PLAY → control and New Game → control to ≤ 10 s warm: find what the
   veil waits on, parallel shader compile (KHR_parallel_shader_compile + compileAsync), the persisted
   program-binary cache, decode/parse off main, and stop the veil from holding for work that can stream.
5. Finish the queued packets (section 2), then FOUNDRY-READ-1 and IMPACT-LOOK-1 on Neon.
6. **SUPERSEDED (owner rule S3, ledger [26](26_OWNER_DIRECTIONS_LEDGER.md)):** never flip `ADAPTIVE_PACE_DEFAULT` to true — no runtime adaptive quality. The pace code stays dormant/off. (Formerly: flip only after PACE-PREP-1 + CLOCK-KILL-1 land and a frame strip at
   real rate shows bolts still smooth while the pace ramps.
7. Decide the picture route (one matched window-vs-packet comparison on the round-6 tape), delete the loser;
   then consolidate the readiness systems (one residency owner with an encounter-driven manifest:
   nothing spawns until its visual is resident).
8. Refill the INFERENCE board (section 7) from the post-fix frames.
9. Adventure first 30 minutes: ADV-ROUTE-1, then the dock → first job → undock loop live three times,
   and the economy curve check (an old note says hunter-cohort income fell 223 → 31 cr/min).

## 5. Wisdom from this pass

- **The owner plays the working tree.** Uncommitted work is invisible risk and makes every commit sweep
  foreign hunks. Snapshot early, commit every working step, push once the tree is green.
- **Cheap seats overclaim; reviews pay for themselves.** Every Opus batch review found real defects the
  builders' receipts and tests missed: a bolt-clock change that made bolts freeze MORE (its tests injected
  a convenient clock), a hit lookup that read a field that does not exist, a throw-ownership hole, an
  unrequested Adventure behaviour change, a level-up focus bug, per-tick garbage. Devin's receipts in
  particular claim checks that were partial. Run the packet's tests and `check:sim` yourself, then batch
  2-5 packets into one Opus review.
- **Tests must drive the real component.** A harness that feeds the real snapshot fence with jittered
  commits caught what unit tests with injected clocks could not. Prefer "real owner + realistic input"
  harnesses that are committed as gates.
- **Reproduce the owner's complaint numerically before fixing it.** Neon's read-only audit with a headless
  production runtime turned "infinitely chaotic, XP for nothing" into "0 shots → level 10", which made the
  fix precise and the result checkable.
- **On a shared 15 W laptop, measure counts, not milliseconds:** links after the veil, stand-ins, long
  tasks by owner, worst-10 s world pace, with machine load recorded. One measuring agent at a time.
- **Taste needs eyes.** Even Neon, told "no rings", shipped segmented golden rings. The director must open
  the frames. Write the owner's look law into every taste packet.
- **Proxies bend games.** "Action in the first N seconds" and head counts produced a 100-400 body Brood
  flood and self-clearing rounds. State the intent ("the player chooses the first fight", "dozens, not
  hundreds") instead of a number.
- **Harness hygiene:** agy `--print` ends the session when the model stops calling tools ("never end your
  turn until the receipt is written"); stop runs by PID, never by matching command-line fragments; launch
  packet runs detached; never restart a queue runner that owns a run; write JS with the Write/Edit tools
  (Python and heredocs mangle backslashes); give cheap seats ≥ 90 minutes.
- **Usage:** on the Pro plan, two concurrent Claude agents at most; start nothing new past ~70 % of the
  5-hour window; before the limit, stock every outside queue to run through the reset.

## 6. Workflows that worked (repeat these)

- **W1 Build → verify → batch review.** A packet with: the owner's words, exact files owned and files
  forbidden, the law it must respect, verification steps, raw output, commit-each-step. Director runs the
  tests + `check:sim`; every 2-5 packets an Opus reviewer verifies, fixes small things, and lists decisions.
- **W2 Numeric audit.** A read-only investigation on a strong seat (Neon/Fable) with a headless
  production harness, ending in ranked fixes with file:line. Then split the fixes by file ownership.
- **W3 Owner-configuration capture.** `scripts/probe-owner-baseline.mjs` (Electron, window route,
  invulnerable dense-input pilot via `debug:invulnerable {probe:true}`; `--capture=swarm|adventure`,
  `--profile=base` for warm, `--rounds`, `--boss-cap-s`); always through
  `node scripts/fleet/game-lock.mjs run --`. Read `summary.txt`, open the contact sheets.
- **W4 Seat queues.** `scripts/fleet/seat-queue.mjs <seat>` + `.devshots/fleet/queues/<seat>.txt`: rides
  out usage windows (ZCode states its reset; others are probed every 15 min) and resumes with a
  continuation note.
- **W5 Advisor at every wave.** Before each wave and before declaring done; it caught the sweep risk, the
  missing referee, the push risk and the concurrency budget.

## 7. Discovery workflows for finding the next improvements

- **D1 Stranger first hour:** W3 capture of Swarm rounds 1-10 and Adventure's first 30 minutes; a taste
  reviewer who has not read the plan (Neon or Opus) marks every frame that looks cheap, confusing or
  broken; each mark becomes a packet with the frame path.
- **D2 Owner-complaint reproduction:** for each sentence the owner has said about the game (memory and
  01_THE_GAME §9), build a headless or capture harness that shows it in numbers; fix; keep the harness.
- **D3 Perf owner trace:** `check:smooth --profile` on rounds 6-8 and the Adventure minute-7 spike; one
  packet per owner over 2 ms; re-measure with the same command.
- **D4 Duplicate-system sweep:** find two implementations of one idea (section 3.7), measure, keep the
  better, move callers, delete the other.
- **D5 Screen photo sweep:** `node scripts/ui-bench.mjs --shot=<id>` for every first-hour screen and popup
  at 1920x1080 and 1280x720 (and a phone width), open each, then `--walk` the controls.
- **D6 Tuning table audit:** dump every hull, enemy and gun stat and judge against the owner's laws
  (mass decides who moves; damage trades against kick); fix outliers with tests.
- **D7 INFERENCE refill:** after D1, a strong agent writes 30-50 exact first-hour polish cards (one
  frame, one file set, one done-criterion each) into the INFERENCE board so the owner can throw spare
  usage at it; never refill from documents alone.

## 8. Ideas worth building (beyond the queued packets)

- **SUPERSEDED (owner rule S3):** do NOT turn the adaptive pace on — ~~pair the ramp with thruster stretch~~ (cancelled 2026-11-30: no runtime adaptive quality; F2.11 cancelled, see [24](24_FINISH_PROGRAM.md)). The ramp stays dormant/off.
  and a slight music low-pass so a heavy fight feels like an adrenaline rush without text.
- Make the player's ship the best-lit object on screen (warm rim key, readable engine glow, contact
  shadow on the deck) instead of any marker.
- Room kills visibly pay more than gun kills (law 3) — verify in code and make the payout readable.
- A real boss at round 5 and round 10 with one telegraphed attack each (force on surfaces, no rings).
- Encounter-driven residency: a round's roster is known in advance, so its visuals can be resident before
  the first arrival; nothing spawns until it can be drawn.
- A loading screen that shows the live arena warming behind it rather than a bar.

## 9. How the work system is set up, in plain words (the owner asked)

- **"Director"** is just the lead agent session the owner appoints (AGENTS.md, since 2026-11-20). It
  reads the plans, writes work orders for other agents, checks what they hand back, and commits/pushes.
  It is not a separate program; it is a role.
- **The build map** (`build_map.md`) is what the owner intended: big chunks for strong agents (A engine
  … O). It is long and was stale against the 11-27/28 landings; this pass marked 13 landed rows
  (810def24ec). Strike rows as they land; a strong agent should check the code before rebuilding a row.
- **The INFERENCE board** (`design/program/INFERENCE_LANES.md` + `design/inference-workflows/`) was meant
  to be reusable polish workflows the owner can throw spare usage at, refilled now and then with good
  ideas by a strong agent. In truth it is a long rulebook with an EMPTY shelf (0 open plants, 1 open idea,
  all defect classes closed; no refill since 10-22). It needs refilling with exact first-hour cards from
  real frames (D7), and its contract should shrink to "pick a card, do it, verify by looking, commit".
- **Fleet packets** (`design/program/fleet/packets/<ID>.md`) are work orders for outside agents, run by
  `scripts/fleet/run.mjs <ID> <seat>` or queued per seat with `scripts/fleet/seat-queue.mjs <seat>`
  (`.devshots/fleet/queues/<seat>.txt`). Receipts land in `.devshots/fleet/runs/`.

## 10. Seats (owner's rule, 2026-11-28 — for every agent, not only Claude)

Use ONLY the outside agents the owner names in the current brief. For this pass: Gemini Neon via agy
(two accounts: `neon1`, `neon2`) for taste, look and hard audits; Devin SWE-2.1 Max (`devin3`, the only
working account; one Devin session at a time) for sequential engineering; cursor-agent DeepSeek V4.1
Flash (`dsx`) for tightly scoped jobs with clear done-criteria; ZCode GLM 5.3 Flash (`zcode`) for scoped
jobs when its 5-hour window allows; Claude subagents (Opus for batch reviews, Fable for scouts and the
hardest engineering, at most two at once on the Pro plan). Do NOT use the retired cursor seat (it spends the Cursor
usage the owner's own Cursor agent needs) or any seat named only in older notes. agy and ZCode have
5-hour windows; plan work across several windows. Open-ended taste or 3D work goes only to Neon or
Claude; cheaper seats get exact jobs or they return shoddy work.

## 11. Closing gate

**Stopped at the owner's request (03:59): the dsx queue was stopped mid SWARM-RAMP-1; that packet and
DEAD-PATHS-1 are NOT done and their edits sit uncommitted (src/data/swarmBrood*.js, swarmMachine.js,
src/ui/accessibility.js, src/main.js, src/data/swarmHangar.js, src/ui/screens/motionAsk.js deleted). The
closing gate below was NOT run. Both are the next session's first jobs.**

Pending at writing: the in-flight packets (neon1 POWERS-LOOK-2, neon2 ARENA-LOOK-1, devin3
INVEST-REPLY-GAP-1, dsx TUNE-3 → SWARM-RAMP-1 → DEAD-PATHS-1). When all have ended: `npm run
check:src-syntax`, `npm run check:src-imports`, `npm run test:fast`, `npm run check:sim`,
`node --test test/swarm-causality.test.mjs`, push, and record the results here.
