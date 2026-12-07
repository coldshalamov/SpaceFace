# The first-hour plan of record

This folder is the one live plan for SpaceFace's first hour (Swarm and Adventure from the title to the
end of the first boss). It replaces every older queue and board as a source of orders; older planning
files are history, read for facts about the code only.

## Owner ledger: the 24-hour push (12-07 morning → the 12-08 evening show)

Every owner statement becomes a row the moment he says it: his words, what it became, who holds it,
status. Every heartbeat starts here, and a row with no holder is the first work. The lead calls the
advisor at each beat, at every change of scope and before dispatching any architecture step.

The game in one line (owner + advisor): **F ropes it, right mouse stops time and throws the room at it,
Tab picks who, the guns just follow** — a superpower physics playground. Pillars: F-tether, RMB
telekinesis UX, Tab/Shift-Tab selection with power invocation, UI/UX, performance, intentionally
designed enemies, cool Swarm levels, ships, powers and guns.

| # | Owner said (12-07) | Became | Held by | Status |
|---|---|---|---|---|
| 1 | "wipe" draw-to-fly, "never really worked" | `briefs/sel.targeting.md` S6: commit A (bindings, settings, HUD, help, onboarding), commit B (kernel, flight files) | input lane; screens did the Help/Settings rows | A partly in (screens); B open |
| 2 | Tab selects enemies, Shift-Tab objects; guns track "where the enemy will be" | S2/S3: one selection, one aim point with lead; every picker moved, private pickers deleted | targeting lane → input lane (selection edges) | 82e3e703418, a0350df6c79, Line latch 6c27527fe63, powers aim e0d54a4a1bc, whole-route test 48f0c3e2bd8 in. VM 09:00: no lock on the boot (Swarm Tab was still the scoreboard there; selection also gated on window focus) → input lane; Tab locks during the freeze (S-2, lead yes); dead `ui:cycleTarget` route → screens |
| 3 | red 3D "cyberpunk transmutation/summoning circle" under enemies, smaller gray under objects | S4: the pointer becomes the selection sigil (owner exception to no-rings, `00_RULINGS.md`) | render lane | pointer fc8ce86d146 in; sigil look to be judged on lab stills (agy + lead) |
| 4 | pointer = "dynamic energy particle pointer", sweeps to the unit, red/gray/"sometimes blue" (game focus) | S4 free reticle, sweep, colour states; blue = lesson/objective focus | render lane | in; blue = the training focus body (flybyFocus), Tab lock wins |
| 5 | "can't unselect enemies too easily ... drag a bit ... not break loose unless moved off its base a lot" | S1 elastic leash (one exported table), render lean | input + render | select edges + pointer leash cf071e6689c in (pad LB+R3 / LB+L3); render lean open |
| 6 | "the camera has to expand to encompass the pointer" | S5 framing; telekinesis aim-entry push moved to render | render lane | lock framing 9e544183794, telekinesis aim ease-out in (12-07 10:00) |
| 7 | telekinesis "almost like a freeze", snaps back fast | `briefs/tk.telekinesis.md` §3 | telekinesis sim | cast ff88d6bb573, tap pull 1577faff6e4, leftovers deleted 3f823880223. VM 09:00: Backspace mid-cast left the world frozen (stuck freeze) → tk-sim first; box not drawn → render lane |
| 8 | the main screen's "2 little underwhelming cards" → a designer's use of the space | big door panels with art, promise, verbs, best/save state | screens lane | done: panels e59aed6aeef; VM 09:00: no flight HUD over title/setup |
| 9 | "advisor makes the plans ... pass them down to deepseeks or sonnets or devins ... pipeline all the development" | seat roles (below); advisor at each beat | lead | running |
| 10 | DeepSeek on HIS OpenCode Go account, "maxing it out", "subagent swarms on each thread" | fleet `deepseek` = his account, ≤6 in-process subagents per run | fleet | 1165174ae00 in; feed from packet-writer |
| 11 | savant free on his account, 4M context, ~2000 tok/s, "not great at reasoning" | savant = batch linker check at each beat (diff + importers → stale callers, dead listeners), Sonnet confirms | lead | moved to his account; first batch check at the next beat |
| 12 | "keep everything busy especially the cloud lanes", and agy-fleet | lane queues `queue-lane1/2.txt` (≥3 items each), lane-keeper lands PRs the same hour; agy = vision judge of stills | lane-keeper; neon1 (agy) on Swarm rounds; zcode on phone rows | lanes fed 08:50; SWARM-VERB-ROUNDS-1 + FH1-PHONE-B-ROWS queued 09:05 |
| 13 | "intentionally bringing together workstreams ... minimizing drift and unmerged leftovers" | thin playable slices committed within 60 min; shared files by own hunks; orphan sweep each heartbeat; packets archived | every lane; sweeper | 69 packets archived (10257f0f94c, 0ee5c5560f9); orphan test files listed, not yet resolved |
| 14 | the draw/camera/pointer/selection/powers system is "close-knit" → build it as unified systems, "2x or 3x", later "5x" | `briefs/uf.unified-frame.md` (5fae4e74ea0): one frame record (clock, presented reader, subject, lead, camera, cursor); pre-show R1-1, R2-1, R1-2, S-1, R2-2, R1-3, DS-1, S-2; batched bodies after the show | R1 render lane, R2 bodies lane (new 09:30), tk-sim (S-1) | dispatched 09:30; frame estimate 1.6-2.6x, 3x only with the hull cook merge (after the show); R2-1 needs a VM clip before the 14:00 push. In: R1-1 d17c3d3e91b, S-2 c256ac2a92e/c493a866a82, S-1 72e6f4711a4, DS-1 de30f63b440, R2-1 afe0ad2a7e0, R2-2 82bbbf66063, R1-2 6b8f9682616 (circle on the drawn hull, targetContour.js deleted). R1-3 cut to after the show (lead 10:20): camera.js resolveChaseComposition also feeds the gyre snare release, the flyby focus lease and group-fit, so no camera feel change without a play |
| 15 | "should never be hitching and freezing with my GPU at 25%" | requirement on #14: per hitch class (compile, upload, GC, sim catch-up, worker stall), what removes it and which VM number proves it | lead + cloud lanes | open |
| 16 | "writing down and making plans out of everything I say ... consulting the advisor" | this ledger | lead | in |
| 17 | "3 tabs open ... 2 servers of the game live, managing resources ... is key" | no local game boots; boots only on the cloud VMs; heavy checks (check:sim, benches) one at a time under the machine lock, a 2-repeat hash instead of 20; a shed DeepSeek job now really stops (oc-reap, aa8c25aeb7e) | lead | done (09:00 four sims at once and an orphaned DeepSeek job starved the machine; fixed) |
| 18 | the game said "BOOT SIM WORKER UNAVAILABLE" | a cloud lane boots committed HEAD to tell a broken HEAD from a starved machine | lane-keeper → lane 1 | done: not on the committed build (T4 boot clean, round 1 in flight in 46-64 s); it was this machine out of memory. Master pushed 48f0c3e2bd8 |
| 19 | "this game shouldn't be nearly as heavy as it is, I bet you could get a 5x speedup" | folded into #14/#15 as the target | lead | open |
| 20 | (morning real-camera review, 9 B rows) the fight doesn't read: labels wash out on the bright floor, rope a 1 px hairline, both sides' bolts look alike; phone panels cut | Swarm HUD backing rule; FH1-FIGHT-READ-1 (rope 2.5 px floor, warm enemy fire / cool player fire, one hue rule); phone rows after the show | screens lane; DeepSeek | 10:15: screens lane building the Swarm HUD backing rule (score/contacts/target label/markers on the tan floor, death-panel words, Help/Settings fold); FIGHT-READ-1 resumed after the reaper fault; phone rows on zcode |
| 21 | "intentionally designed and configured" enemies, "cool swarm levels" | SWARM-VERB-ROUNDS-1: rounds 1-5 a one-verb ladder (telekinesis pack, Tab-lock strafer, rope, heavy only thrown mass hurts, ace in the chaff) | neon1 | queued 09:05 |
| 22 | (VM boot 09:00, issue #1355) the three verbs don't work end to end on the real route: no Tab lock, TK box not drawn, Backspace leaves the freeze, F release doesn't throw, "LOADING..." stays in combat | five fixes, one per lane; lane 1 replays a 5-check verb play on every push until 5/5 | input, render, tk-sim, rope, screens; lane 1 | routed 09:25 |
| 23 | (12-07 10:14) "the advisor should be instructing you on the taste of how to balance all these things and identify the highest ROI workflows" | the advisor ranks the work at every beat and on every lane report that changes the picture; the lead runs what it ranks first, not what is merely next in a queue | lead | in from 10:15 |
| 24 | (12-07 10:18) "how best to use the next 24 hours for building the game experience we are envisioning, globally across the game ... cover this entire game and upgrade everything to a consistent level of high quality from a game design principles perspective" | a whole-game review by design principle (every place and system, graded from existing frames, rows and code), ranked by the advisor into one 24-hour plan across every lane and seat; the verbs at 0/5 stay first | lead + advisor | in progress 10:18 |
| 25 | (12-07 10:20) "which definitely includes how to actually utilize the hardware in playing the game so it is not bottlenecked, which large architectural changes would probably unlock stuff like that" | the 24-hour plan carries a hardware section: where a frame waits today (main thread, worker sim, GPU, compile, upload), the large architectural changes that put the idle cores and GPU to work, each with what it unlocks, its cost and whether it lands before or after the show | lead + advisor; VM lane 2 measures | in progress 10:20 |
| 26 | (12-07 10:21) "performance is still a huge problem but needs to be considered among game-wide coverage and consideration" | performance is ranked in the same list as every other quality gap (by what the player feels), not run as a separate program | lead + advisor | in progress 10:21 |
| 27 | (12-07 10:23) "some of these things might require multi step workflows that will prepare the code so you can make a difference at all and then implement the optimizations, so get creative how to get the performance gains we want" | performance is planned as staged programs: the enabling restructure first (the step that makes the gain possible), then the optimization, each step landing wired in; a judge panel of independent approaches picks the program from the whole-game hardware findings | lead + advisor; render, bodies, sim lanes; VM lane 2 measures | in progress 10:23 |
| 28 | (12-07 10:34) "you shouldn't really be changing your running workflows much ... your overall task has always been to prepare the game for the [show] and find the highest ROI tasks to actually make real progress in the next 24 hours ... all I've been saying is only feedback and notes about that ... by no means exhaustive ... whole-game reviews and whole-game coverage ... have all agents paying attention for a checklist of wonkyness and weirdness and feeding that into the advisor for a global solution set so nothing is stepping on anything's toes, the most efficient way" | owner notes are feedback into one plan, not new programs; running work is not re-steered per note. ONE wonkiness checklist: every builder, seat and VM lane appends anything weird it sees outside its own job (sweep-0107/rows/wonky.jsonl; VM lanes on #1355) and does not fix it itself; at each beat the advisor turns the whole-game review plus that checklist into one global solution set, one owner per file | every agent; lead + advisor | in from 10:35 |
| 29 | (12-07 ~10:40) "devin has full usage on devin local again and the account dies completely tomorrow so we have to use that / The best model ... is the \"fusion\" model with Gemini Neon as the parent model and SWE-2.1 at the highest reasoning ... as the child model ... when you get the plans back from the advisor blast a whole agentic pipeline" | local Devin seats run Fusion (Gemini 4 Neon XHigh + SWE-2.1 sidekick; Medium is the highest sidekick Devin offers) on the one account that has it (acct3); fleet seats fusion1..fusion6 through the safe queue; the advisor's order is the packet list | lead | fusion1 canary started 10:51 (SWARM-VERB-ROUNDS-1); five more packets written |
| 30 | (12-07 ~10:45) "DO NOT dispatch any cloud VM lanes in devin with any model besides just plain SWE-2.1 ... only dispatch local", corrected (~10:50) "just use the same current 2 VM lanes, don't dispatch NEW ones I meant" | exactly the two existing cloud lanes, plain SWE-2.1 only; never a third cloud session or VM | lane keeper | in force; keeper switched sends to plain swe-2-1 |
| 31 | (12-07 ~10:55) "there are 2 cloud sessions currently, that wont hit rate limits, more might, so just use 2, but those 2 are important to constantly redline / local agents run fusion" | both lanes busy every minute: the next order is ready before the current one ends; lanes carry the live checks (Tab circle, telekinesis in the owner's grammar, F rope) on named commits | lane keeper; lead | in force from 10:56 |

**Seat roles.** Sonnet lanes: judgment and design-bearing builds (targeting, input, render, screens,
telekinesis). DeepSeek (his account): ≤2 h build packets with the design call made, split into
in-process subagents. Savant: whole-area reading and batch linker checks; never design. Devin cloud
VMs: everything that boots or measures on a GPU, plus fixes outside locally held files. agy (Gemini):
judging stills. The machine boots nothing.

**Beats** (the lead plays or a VM plays at each; each ends in a push): 10:00 telekinesis; 11:00
selection skeleton; 14:00 the three verbs together; 14:00-18:00 Swarm rounds composed around the verbs,
teaching, perf; 18:00 both doors played; 22:00 mechanics freeze; 12-08 10:00 text freeze. Cut order if
late: new ships/guns → telekinesis fire/shatter/freeze → pad selection parity → draw-to-fly commit B.

## Read

- `schedule-v2.md`: what is building now and the next waves, one job per lane per wave.
- `briefs/<job id>.md`: the build brief for a job. A builder's brief is its whole assignment.
- `jobs-v2.json`: every job (id, lane, files, intent, dependsOn, movesSim, priority, status). Search by id.
- Architecture law: [`design/program/engine/INVARIANTS.md`](../../design/program/engine/INVARIANTS.md),
  beside [`TARGET.md`](../../design/program/engine/TARGET.md). `design/decision-memo.md` is why the
  structure was chosen; `design/neon-*.md` are the designs two jobs are built from.

## Change

The plan is data. Never hand-edit `jobs-v2.json`, `waves-v2.json` or `schedule-v2.md`.

1. Add an op to `ops-v2.json` under the `lead` source (`edit` a job's fields such as `status` and
   `landedIn`, `add` a job, `removeDep` / `addDep`), with a `reason`.
2. `node plans/first-hour/apply-ops.mjs` (rebuilds `jobs-v2.json` from `jobs-merged.json` plus the ops).
3. `node plans/first-hour/reorder.mjs` (rebuilds `waves-v2.json` and `schedule-v2.md`).
4. Commit the four files together.

Scheduling rules the tools enforce: one writer per lane per wave (SIM, RENDER, SCREENS, SAVE, AUDIO,
ASSETS); at most one job that moves the simulation golden per wave; a job whose files collide with
another stays out of its wave; landed jobs leave the schedule.

Lead and Neon decide the architecture; the lead writes the design call into every brief.
