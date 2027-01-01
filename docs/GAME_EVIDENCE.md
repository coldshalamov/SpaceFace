<!-- LIFETIME: STABLE -->
# Look at the game before starting a copy

Run `node scripts/ci/look.mjs overview` for live starts, worker results, UI examples and the latest fully loaded world pictures. The jobs can finish on different commits. Each line names its source. When a flight picture is missing or no world frame finished loading, **Earlier pictures only** points to a previous usable capture cached from that branch. Its date and commit stay separate. For a specific question, skip the other downloads.

Run `node scripts/ci/look.mjs` for the index or `node scripts/ci/look.mjs --find=rope` to search it.
Both work locally without starting a game. Search also maps check names to jobs and finds ordinary test files by name.
Pass a check name for its output and log path. Pass an exact test path for the result of that file in the full suite.
**PASS** gives the count and shard from a completed file on the recorded commit and attempt. **FAIL** lists the failures.
**UNKNOWN** includes older runs, partial data and files with only skipped tests. An empty failure list alone proves nothing.

```sh
node scripts/ci/look.mjs swarm
node scripts/ci/look.mjs pilot-cards-deal
node scripts/ci/look.mjs first-flight --json
node scripts/ci/look.mjs hold aim delay rope
node scripts/ci/look.mjs --find=camera
node scripts/ci/look.mjs feel
node scripts/ci/look.mjs check-gameplay-core
node scripts/ci/look.mjs test/foundry-gate-cover.test.mjs
```

For a comparison, give several pilot names together. They share one GitHub lookup, one download and one commit. A missing pilot is reported instead of silently filling the gap from another build. Add `--json` for all observations in the order requested.

With a topic the command uses authenticated GitHub CLI access to SpaceFace Actions.
It prints the source commit, run link, time, result and local directory. **Open the named PNG** or read the JSON or log there.
`--json` includes the individual observations. Downloads go under `.devshots/game-evidence/<artifact ID>/`.
Agents asking about the same archive share one download. The latest lookup lasts five minutes.
Use `--refresh` to check GitHub again. With `--offline` the reader can also reuse another agent's pinned run. Add `--run=<id>` to demand that exact run.
Reading never dispatches a job. No player saves are involved.

## Which question?

| What you want to see | Pass to `look.mjs` | What produced it |
|---|---|---|
| Did the menu, picker, draft and first flight reach keyboard control? | `doors`, `swarm`, `adventure`, `continue` | [Boot](../.github/workflows/boot.yml) flies real Chromium on software graphics. Each attempt keeps the checkpoints it reached, a movement proof and missing pictures. Older successes may have only logs. |
| Do bombs, lamps, hull marks, dust and the lost-ship screens reach the player's own picture? | `adventure-ordnance`, `adventure-hull-marks`, `adventure-full-speed`, `adventure-ship-lost-opening`, `adventure-ship-lost`, `swarm-run-over-opening`, `swarm-run-over` | The same two Boot launches, after each door has passed. The real game and its worker, with a [staged scene](../scripts/ci/evidence/live-stage.mjs): a laid bomb, one in its last warning, a mine, a charge on a raider whose target card is up, a hauler with lit lamps, three kills and a scar. Time is slowed so that software graphics can hold the moment. `lost` names a fact the worker holds and the page does not, `outOfFrame` a staged body that the picture does not show. A black picture is kept and marked. A missing one never fails the door. |
| What do a kick, a sling and a ram look like in the real game? | `adventure-kick-1` to `-3`, `adventure-sling-1` to `-3`, `adventure-ram-1` to `-3` | The same Adventure launch. The worker flies each on the pilot's own keys: D and Shift at cruise, F and Shift together at the end of a swing with a heavy ice rock, and an Atlas at the top of its run through three raiders. `step` is how many simulation steps after the event the picture was asked for. A missing one never fails the door. |
| What do the powers and the swarm at the pointer look like in the real game? | `powers`, `--find=telekinesis`, or a picture such as `swarm-pull-2` or `swarm-pointer-lock-chase` | The Swarm launch, after its door has passed. Each of Rope catch, Pull, Shove, Pin, Bomb, telekinesis and Plow has three pictures: `-1` just after the press (telekinesis: the box drawn), `-2` at its height, `-3` just after. `swarm-pointer-idle`, `-sweep`, `-lock` and `-load` are each taken from `-overhead` and in `-chase`. Real keys and a real mouse on the page. [The scene](../scripts/ci/evidence/power-stage.mjs) is staged: wasps that hunt you with cold guns and loose ice on the widest open floor, time slowed so that software graphics draws a frame every few steps. `step` counts simulation steps from the moment the game itself announced it. `sharpness 0.7` means that the machine was slow and the world was drawn at seven tenths and enlarged. `alive` and `fastest` say what became of the staged bodies by the last picture. Slow frames shorten what the swarm draws on wall time, so its 0.46 s strokes may be seen half done. A missing one never fails the door. |
| Does the first ram or the first kill of a launch hold the simulation up? | `swarm`, the line under `swarm-run-over-opening` | The Swarm launch of the same Boot run, once its door has passed. Milliseconds in the simulation worker: `step` is an ordinary step, `quietWorst` the worst of half a second with nothing staged, `ram1` and `ram2` the worst step of a staged ram, `kill1`, `kill2` and `kill4` the kill itself plus the worst step after it. The browser profile is new, so nothing is compiled beforehand. The picture is drawn on the same processors: compare `kill1` with `kill4` and `quietWorst` over several runs, not with a frame. `killsBefore` above 0 means the first kill came earlier. |
| What happens between a new pilot's first pull and a paid dock? | `first-flight` | A fresh Adventure worker follows flight guidance, takes 47-A home and checks the wallet. |
| Can the Hitch kill with the first raid throw? | `raid-throw` | The Adventure pilot catches a live raider on seeds 4242 and 8008. Compare line length at peak speed, the intended target, first contact and kill credit in `--json`. Each run ends at the credited kill or the attempt limit. The full dock and Swing Drive check lives in `test/wave-a6-opening-slice.test.mjs`. |
| Where do the Wasps come from and can shots get through? | `gate`, `shutter` | Rapier hall fixture. Compare an idle Hornet, a tap and a crate catch beside the fire pot in R1, then the front lift and rear arrivals in R2. Times are ticks from the first active step and positions are offsets from the start. `shutter` checks shot contacts and the drawn door stroke on each step. |
| Can I throw a Dart through a fuel wall? | `fuel-wall` | Staged R3 Hornet with hull replenished at a fixed mark. Follow the catch, release, flight path and break credit. When the wall stays up, compare nearby cuts and parallel approaches. The named flight still has to work. |
| Does a fast departure leave the fight or its ammunition behind? | `approach` | The ten Kestrel openings from the arrival tests. The Rapier fixture holds hull constant. `first` and `dive` are seconds, `bare` counts ticks without a loose body in reach while four enemies are in view. Missed headings include the flight path and reinforcement positions. |
| When does the opening punish fixed aim? What does the Rope buy? | `hold`, `aim`, `angle`, `delay`, `rope`, `big`, `big-recover`, `big-delay` | `hold` should clear R1 but draw fire and take damage in R2. After 50 seconds without turning, a surviving pilot should still have an attacker in reach. An empty room, distant straggler or effortless clear fails that check. `aim` and `delay` hold the same R1 aim, then track in R2 immediately or after 23 seconds. `angle` allows one W+D turn for blocked shots at the last enemy. Check `turn` for whether it fired. Big also tries a two-second wait. The Rope play keeps the gun silent in R2. In `--json`, `duel.pops` shows key presses, `duel.blasts` shows actual explosions and `duel.hits` shows hull loss. Any repositioned ships have start and end offsets relative to the pilot in `rescues`. Compare ticks, shots, damage and survival. |
| Did the trick actually land and pay? | `crucible`, `potato`, `bomb`, `bruiser`, `maw`, `charge` | Fire pot controls, R3 Dart returns and misses, moving Bomb and interception controls, R4 sled versus throw, R5 returned shell and R6 held versus released load. In `maw --json` check `rope.events` for a missed mark, denial or break during the first 20 ticks. Then compare `follow.death` at the kill with `halves` and `jaw` after the last step. A paid return can still leave no jaw. `pilots` lists all worker observations. |
| Will a rock stop a Lancer shot or kill the sniper? | `long-shots` | R7 stock Hornet with guns, a swinging rock and, if needed, Pin and release. Check `cover`, `rockKill`, `earned` and `missed` separately. A finished comparison can include a missed 35 Scrap bonus. |
| Can the Hornet get through Rush Hour untouched by freight? | `passage` | R16 checks for a loaded departure, a clean crossing and the 80 Scrap award at clear. |
| Can I pull a Reaver off the freight line? | `delivery` | R12 stock Hornet, towing alone versus reeling. Compare `seats`, `attempts`, `catches`, `peakHold` against `required`, then `cuts`, `carried` and the actual bonus at clear. A completed observation can include a miss. |
| How do later rounds play? | `mines`, `mines-big`, `raider`, `picket` | R8 mine sweeps and pay on both settings, R9 wreck throw with an R10 roster check, then a staged R12 timing comparison of eight Picket defenses. |
| Can a Hornet feed a live Corsair to the press? | `ace` | The production worker starts at R10 with the moving wing. Follow the gun hits, box throw, closest approach to the opening press, lethal stroke and one paid kill. This check stops at the kill. The separate [contact tests](../test/swarm-ace-press.test.mjs) stage the approach to compare hull condition and aim. |
| Can a rock lead me through each arena? | `playground` | Three first rounds on a Kestrel, with a real catch, cut and flight, then test shots for cover. Compare the named attempt with the straight run. If both miss, the pilot tries nearby cuts and approaches. `path` records the ship and load every half-second as x, z and their two velocities. |
| Does the Maw actually hit the pilot? | `keelbreaker` | Staged R5 Mule. Sets the boss to its second act, keeps the pilot alive to launch and applies the real lightening status. Compare direct `hits` with `via` for a body that hit the pilot after meeting the Maw. Check the speed change, lunge and wall stun. |
| Can I read this HUD, screen or card on a phone or at a desk? | `screens`, `menus`, `swarm-ui`, `nav`, `station`, `in-game`, or an indexed shot such as `station-market` | [UI bench](UI_VISUAL_ITERATION.md) mounts the real UI on sample state at 1280×720 and 844×390. It proves layout only. Archived `ui-adventure` and `ui-swarm` may hold a single fixture. Check the file name. |
| How does the staged Foundry look, view by view? | `hall`, or a view such as `fuel-live`, `white-deck-near` or `train-out` | [Foundry bench](../scripts/foundry-bench.mjs) draws the hall from recorded moments on a software renderer, with no game behind it. Run `node scripts/ci/look.mjs hall`, then open a PNG from the folder it prints: `<view>.png` is play distance, `<view>-near.png` is closer, `train-out` is a strip of four moments. `visitors` stands models that no other picture reaches (a salvage cutter, a lane signal) on the deck beside the Hornet. Add yours to `GUESTS` in the bench. `flawed` means every picture arrived but the page reported faults or missing models, listed in `hall/report.json`. Missing pictures count as a failed capture. It shows look, not speed. |
| How do the wreck holds look from inside? | `holds`, or `ward-nine-dive`, `bonded-rows` and so on | The same bench draws the seven holds with the game's walls, models, light and Chase camera (`--page=hold-bench`). `<hold>.png` is from above, `<hold>-dive.png` is below the deck. There is no sky, freight or HUD. |
| What does a pilot meet on the frontier? | `frontier`, `hold-bonded-rows`, `orcus-tide` | The running game at Sker's hold and Orcus's ring. Every other `scenes` run takes them first, because the world replays can use its whole time. |
| What do the world and the machines look like? | `world`, `maw-jaw`, `press`, `shop-warning` | Replayed Helios traffic, a crowded Foundry, the Iron Maw and a shop at rest, warning and impact. `maw-jaw` stages the killing blow at tick 800 and follows the actual piece for 30 ticks. Tick 700 and most later ones fail with `no clear space`, as the kill would in play. The shop clock is staged. The shared previews use one final draw after the scene settles. If a later shot times out, check each earlier picture’s readiness and fallback count. |
| How do ships and camera move between views? | `motion-blood`, `motion-strafe-chase`, `--find=motion` | [Motion sheets](../.github/workflows/motion-sheets.yml) stage nine views on demand. |
| Did a render change matter? | `foundry-r1-t100`, `ships-read-hornet`, `yard-station`, `belt-rock-near` | [Drawing proof](../.github/workflows/drawing-proof.yml) keeps matched before, control, after and a cost verdict. |
| What already ran for my system? | `feel`, `--find=47a`, `--find=thruster`, `failures` | [Check](../.github/workflows/check.yml) and [endurance](../.github/workflows/endurance.yml) include per-command logs. Confirm the named command in the downloaded report as grouping can change. The [suite failure list](../.github/workflows/all-tests.yml) alone cannot certify a completed suite. |

## How close to here?

A local commit can be hundreds of changes ahead of the last push. The reader compares the captured commit to local HEAD without fetching git objects.
The counts cover tracked game and tool paths, excluding untracked work. For a particular change, use `git --no-lazy-fetch diff <captured-sha> HEAD -- src/path.js` and `git diff HEAD -- src/path.js`.
An unknown checkout, divergent history or a changed system needs a closer look. A picture from yesterday may still explain where to look.
It cannot verify today's edit.

- Boot defaults to the newest completed push. Other topics find the newest available named artifact. The run can have failed elsewhere. Check the selected door or case and the workflow result separately. A successful capture can show a dead pilot.
- Select `--branch=master` or `--branch=foundation/integration`, or pin `--run=<id>` to compare the same build. For a five-attempt Continue run, `node scripts/ci/look.mjs continue --run=<id> --attempt=all` checks all five held W flights on the same build. A ship backed away under S still has to move forward again. Use `--attempt=1` through `--attempt=5` to inspect one visit.
- Older motion dispatches may target another commit. The reader uses the checkout log where available. Pictures and worker scripts cannot establish hardware cadence, live controls on a phone or how a change feels in the hand.
- If a capture is missing, inspect [the queue](AGENT_FAST_LOOP.md) with `node scripts/ci/integration.mjs --status`. The workflow or source may still be local. A run can also expire, stop before collecting data or lack access. Local tests stay useful for your edits.

## Leave the next builder an answer

1. Search first. Reuse a job that already reaches the moment. For a recurring gap, turn the smallest useful observation into a persistent Actions check or capture.
2. Register it in the [question catalog](../scripts/ci/evidence/catalog.mjs). Give it a stable short name and describe the decision it supports. That one entry feeds both the index and [the collector](../scripts/ci/evidence/collect.mjs). Existing producers can be indexed directly.
   - For a screen, add a real `node scripts/ui-bench.mjs --list` ID to its group. For a scene, add an explicit `world-stills.mjs show` ID.
   - For a play, add a helper under `test/helpers` and a row in `pilots`. Record setup, seed, actions and outcome as one JSON object per line. Log the outcomes before asserting the promised behavior. An optional short `summary` string gives the command a readable line beside the full JSON. Keep deliberate misses and losing controls. A recording alone cannot tell the next builder whether a trick worked. Keep inputs fixed, saves temporary and player data out of artifacts.
   - For a genuinely different job, keep the checked-out SHA, run, status, output and limitations, then register the reader and a small fixture test. Extend this table for a new family of questions.
3. Run `npm test -- test/game-evidence.test.mjs` with your changed sources. On publication, open the resulting file via `look.mjs` and verify the promised observation. Use a local game only for a remaining question that requires one, under [the shared lock](../AGENTS.md).

[Game evidence](../.github/workflows/game-evidence.yml) runs the pilots, screen groups and world views in parallel on relevant integration pushes.
Published master refreshes world views too. Boot keeps pictures from its existing launches, and adds the staged ones above in about three minutes. These archives last seven days.
A passed movement check can still report a missing picture. Failed boots list refused game files by status and path when available. Blank frames and covered flight pictures are discarded. Swarm gets a second chance at the flight picture after movement. A missing image leaves the key result intact. `scenes` lists settled images and any incomplete group.
For a particular group on a published branch after the workflow reaches master, first check for a recent or running sample. Then, if needed, choose `pilots`, `screens` or `scenes`.

```sh
gh run list --workflow game-evidence.yml --limit 5
gh workflow run game-evidence.yml --ref foundation/integration -f lane=scenes
```

Use the [measurement board](AGENT_FAST_LOOP.md#parallel-measurements) for comparing candidate settings.
