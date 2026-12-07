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
| 2 | Tab selects enemies, Shift-Tab objects; guns track "where the enemy will be" | S2/S3: one selection, one aim point with lead; every picker moved, private pickers deleted | targeting lane | 82e3e703418, a0350df6c79, Line latch 6c27527fe63, powers aim e0d54a4a1bc in; aim assist, dead picker next |
| 3 | red 3D "cyberpunk transmutation/summoning circle" under enemies, smaller gray under objects | S4: the pointer becomes the selection sigil (owner exception to no-rings, `00_RULINGS.md`) | render lane | pointer fc8ce86d146 in; sigil look to be judged on lab stills (agy + lead) |
| 4 | pointer = "dynamic energy particle pointer", sweeps to the unit, red/gray/"sometimes blue" (game focus) | S4 free reticle, sweep, colour states; blue = lesson/objective focus | render lane | in; blue focus open |
| 5 | "can't unselect enemies too easily ... drag a bit ... not break loose unless moved off its base a lot" | S1 elastic leash (one exported table), render lean | input + render | select edges + pointer leash cf071e6689c in (pad LB+R3 / LB+L3); render lean open |
| 6 | "the camera has to expand to encompass the pointer" | S5 framing; telekinesis aim-entry push moved to render | render lane | lock framing 9e544183794 in; telekinesis aim push open |
| 7 | telekinesis "almost like a freeze", snaps back fast | `briefs/tk.telekinesis.md` §3 | telekinesis sim | cast ff88d6bb573, tap pull 1577faff6e4 in; fallback-clock pull, leftovers, Powers node next |
| 8 | the main screen's "2 little underwhelming cards" → a designer's use of the space | big door panels with art, promise, verbs, best/save state | screens lane | panels e59aed6aeef in (picture sent); flight HUD hidden on title (to confirm on the VM boot) |
| 9 | "advisor makes the plans ... pass them down to deepseeks or sonnets or devins ... pipeline all the development" | seat roles (below); advisor at each beat | lead | running |
| 10 | DeepSeek on HIS OpenCode Go account, "maxing it out", "subagent swarms on each thread" | fleet `deepseek` = his account, ≤6 in-process subagents per run | fleet | 1165174ae00 in; feed from packet-writer |
| 11 | savant free on his account, 4M context, ~2000 tok/s, "not great at reasoning" | savant = batch linker check at each beat (diff + importers → stale callers, dead listeners), Sonnet confirms | lead | moved to his account; first batch check at the next beat |
| 12 | "keep everything busy especially the cloud lanes", and agy-fleet | lane queues `queue-lane1/2.txt` (≥3 items each), lane-keeper lands PRs the same hour; agy = vision judge of stills | lane-keeper; neon1 (agy) on Swarm rounds; zcode on phone rows | lanes fed 08:50; SWARM-VERB-ROUNDS-1 + FH1-PHONE-B-ROWS queued 09:05 |
| 13 | "intentionally bringing together workstreams ... minimizing drift and unmerged leftovers" | thin playable slices committed within 60 min; shared files by own hunks; orphan sweep each heartbeat; packets archived | every lane; sweeper | 69 packets archived (10257f0f94c, 0ee5c5560f9); orphan test files listed, not yet resolved |
| 14 | the draw/camera/pointer/selection/powers system is "close-knit" → build it as unified systems, "2x or 3x", later "5x" | unified-frame architecture: design panel → one build plan → lanes | lead (workflow running) | design in flight; must name the 5x path (frame, load, sim) |
| 15 | "should never be hitching and freezing with my GPU at 25%" | requirement on #14: per hitch class (compile, upload, GC, sim catch-up, worker stall), what removes it and which VM number proves it | lead + cloud lanes | open |
| 16 | "writing down and making plans out of everything I say ... consulting the advisor" | this ledger | lead | in |
| 17 | "3 tabs open ... 2 servers of the game live, managing resources ... is key" | no local game boots; boots only on the cloud VMs; new local agents only under ~26 GB commit | lead | done 09:45 (all closed) |
| 18 | the game said "BOOT SIM WORKER UNAVAILABLE" | top bug: a cloud lane boots committed HEAD (candidate branch) to tell a broken HEAD from a builder mid-edit | lane-keeper → lane 1/2 | open, first in line |
| 19 | "this game shouldn't be nearly as heavy as it is, I bet you could get a 5x speedup" | folded into #14/#15 as the target | lead | open |
| 20 | (morning real-camera review, 9 B rows) the fight doesn't read: labels wash out on the bright floor, rope a 1 px hairline, both sides' bolts look alike; phone panels cut | Swarm HUD backing rule; FH1-FIGHT-READ-1 (rope 2.5 px floor, warm enemy fire / cool player fire, one hue rule); phone rows after the show | screens lane; DeepSeek | queued 08:55 |
| 21 | "intentionally designed and configured" enemies, "cool swarm levels" | SWARM-VERB-ROUNDS-1: rounds 1-5 a one-verb ladder (telekinesis pack, Tab-lock strafer, rope, heavy only thrown mass hurts, ace in the chaff) | neon1 | queued 09:05 |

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
