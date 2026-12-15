# SpaceFace • Make the throw worth telling someone about

[Build map](../../build_map.md) · [Build jobs](fh2-jobs.json) · [Frame and loading plan](PERFORMANCE-PLAN.md) · [Small finishing jobs](../../design/program/INFERENCE_IDEAS.md)

## Director's cut • 12 December 2026

Start with the [worker boundary](briefs/fh2-rush-adapters.md), the [crowd simulation](briefs/fh2-rush-split.md) and the [three enemy tells](../../build_map.md#second-pass--what-the-game-showed-us). Keep the moment when the pilot can turn a failed enemy attack into a successful throw.

**First make the ordinary flight trustworthy.** Choose Adventure. Take the ship. Put the wrong-weight rock on the rope. Lose it to the black hull, recover it, dock, get paid, fit something, undock, save, quit, continue. Every break in that sentence outranks another mission. Swarm has an equally short test of trust. Catch the dart, throw it through the pack, see the result, take a card, feel its effect, die and go again. A beautiful screenshot of the arena cannot settle either question.

The game has a wonderful unit of surprise. **The thing that was trying to kill you becomes your ammunition.** A fast ship misses its shot, gets caught by the tail and swings wide. Its thrusters stutter. You let go, hit it sideways with the cannon and watch its nose pass its own engines. It skips off the loading plate, catches two more ships and comes back on the other side of the gravity well. That last part should still surprise the person who built the room.

### Where to put a strong engineer first

| If this is broken | Take these briefs first | The difference in the pilot's hands |
|---|---|---|
| Launch, restart, return to a slot | [Worker publication](briefs/fh2-launch-worker.md), [Continue](briefs/fh2-launch-continue.md), [save identity](briefs/fh2-checkpoint-identity.md) | One live ship in the right place, one recoverable error when loading fails |
| Pop-in or first-contact freeze | [Link completion](briefs/fh2-resident-link.md), [incoming raider](briefs/fh2-resident-raider.md), [first pose](briefs/fh2-picture-arrival.md) | A threat has a silhouette, trim and visible weapon before it can hit you |
| Stutter under load | [Performance plan](PERFORMANCE-PLAN.md), [actual bolt chain](briefs/fh2.engine-sim.11-projectile-store.md) | Full world speed during a crowded release, a gate crossing and an autosave |
| Input or job disappears | [Short tap](briefs/fh2-hands-short.md), [lost contest](briefs/fh2-passage-contest.md), [ticket](briefs/fh2-passage-ticket.md), [dropped tow](briefs/fh2-passage-boulder.md) | A mistake costs a manoeuvre. The player can recover without restarting |
| The fight feels ordinary | [Cartwheel](briefs/fh2-strike-glance.md), [free tumble](briefs/fh2-strike-drift.md), [a useful wreck](briefs/fh2-break-carry.md) | The hit has direction. You can interfere with the result while it is still moving |

These are integration priorities, not a release calendar. Independent art, sound and gameplay jobs can proceed on other paths. The existing job file owns ids, prerequisites, files, risk and budget. Status comes from git. Open means proposed work, including jobs that teach a new use for an existing feature. Historical text below yields to these calls and the owner's latest rulings.

### Leave the monster on stage

The power curve has a rhythm. **Offer, exploit, complicate, cash out.** The hand is a promise about the next fight. Keep the table of 30 and the one arena chosen at launch. Do not invent a second spawn director to implement pacing.

| Course | What I can discover | What finally asks me to change |
|---|---|---|
| 1–5 | First real choice between a broader volley, force and handling. Second pick alters the trajectory. Third can deepen it. Hot Potato lines up a ridiculous return shot. | A plated front has an open back. The local champion commits to a readable attack. |
| 6–10 | After the boss, give me a whole round of chargers to carve through with my new toy. Then give me rocks, mines and a hostile rope to steal. | The Wing tries to regroup. Take the missing pilot's place and shoot from inside it. |
| 11–15 | The Bench refit gets an uncovered line of targets beside the Warden. Freight and a dark crossing pay off awareness. | Mirrorjaw copies the shot. It cannot copy the wall I put behind it. |
| 16–20 | Traffic carries the fight. Recover stolen Scrap by body-checking the thief. Turn a queue broadside. | The Yardmaster goes after a specific load. Make it chase the wrong end of its own hook. |
| 21–25 | Fold a wall, swing a pair, pull a singer out of the Choir and raid the half-price floor. | The Anvil is too heavy to throw. It makes a superb anchor. |
| 26–30 | Cross the Warden beams, ride a blind spot, mow down the mixed convoys. Trip Quiet early when the ambush is set. | Jam the intake. Break the crown. Finish with the piece you tore off. Bank victory before the encore. |

Keep enemies aggressive. Vary angles of approach, cover, counterplay and recovery. Each new trick gets a broad target before it faces a counter. No scaling an opponent's health against the player's success. No cancellation of a hard-won build. No forced ten-second card exam. Never require the stylish solution. A gunner can win. A pilot who steals the room gets richer and has a better story.

### Adventure carries the same trick home

Keep the existing smuggler, gifted starter hull, 47-A and four acts. A release docket belongs on the existing departure surface. The first action is still flying. Change the meaning of an object already in the pilot's hands before adding lore. An honest weight is what the berth pays for. A wrong weight is what makes the pilot curious. The living material on salvaged dead metal and the precursor machinery progressively explain why a pilot can feel and redirect mass. The pilot can always use base verbs. Earn the extraordinary versions along the existing branches and fittings. Keep ordinary work, piracy and yard ownership viable alongside the campaign.

A Swarm loss can still leave a desire. Name one combination the pilot actually pulled off and give the nearest **honest** Adventure route to its missing part. Offer a pin, never a switch of mode. Discovery, availability, ownership and fitted rank are four different facts. No transfer of Scrap, credits or temporary power. No demand to play Swarm to progress the story.

### Production cuts

- Cut the extra early-round table. The course owns the line, the cast owns the bodies, the ladder owns loose mass. One encounter composer.
- Cut the planned 2.44× health staircase and its compensating collision multiplier. Let the same shove work in both doors.
- Cut live full-scene breakage. Preserve actual heavy pieces, the rope socket and solved motion. Spend particles on the spray. The sparks cannot secretly kill something.
- Cut post-launch model assembly, invisible enemies as a fallback and cold shader work in play. Keep the in-memory movie. Prepare the reachable set behind the existing transition.
- Cut separate crafting tiers, an alien mana bar, an exposition prologue, extra map modes and permanent starting advantages. The existing Rig, Pilot Tree, chart and physical jobs already have work to do.

## Choose one assignment

Start with the [foundation program](foundation/FOUNDATION.md). Its domain assignments and the
[built-but-off backlog](fh2-jobs.json) share the same rows. Search for `builtButOff` to see each
catalogue number, the work still owned by that row and the commits for completed work.

Use `node scripts/fleet/fnd-next.mjs 20` for the current FND file leases. Inspect a row with
`node scripts/fleet/fnd-packet.mjs STRUCT-2 --dry-run`. Foundation briefs live directly on
the rows. Tag a completed part with `[FND:STRUCT-2]` using its own id. A surviving delete keeps
the original claim open. Follow `supersededBy` to the job that owns the remaining work.

The first section of [the manifest](fh2-jobs.json) contains the assignments. Each describes one change the pilot can notice and how to test it. The detailed briefs below it preserve paths, individual requirements and original delivery tags. The assignment takes precedence over older implementation suggestions. Keep an existing better solution and remove duplicate work. INFERENCE has a separate owner.

```sh
node plans/first-hour/fh2-status.mjs --parallel=4
node plans/first-hour/fh2-status.mjs --job=departure-roster --available
node plans/first-hour/fh2-status.mjs --find=throw
node plans/first-hour/fh2-status.mjs --check=chart,log
```

1. Start with foundation work and the first hour. Later content is visible with `--all`. Check the live owner before assigning. The forecast avoids dirty paths, their consumers and overlapping writes. The first row can run together. Recompute after integration.
2. Give one builder the related parts together. Use `--available` before editing to see the clean subset. Keep that list. Once edits exist, the same command sees those paths as occupied. A detail id such as `--job=departure-ticket` opens its source brief in the context of the assignment.
3. Check the shared producer once after wiring its consumers. The printed check combines existing tests, removes duplicate filenames and uses a single test worker. Keep only your own edits in `--own`. Include new test files you added. Combine adjacent assignments with `--check=id,id`. No boot for a local logic change.
4. The director runs affected replays and a shared route check at integration. Keep one tag per completed part on the same commit. A partial landing frees its paths. A revert restores just the affected work. `--parts --json` retains the original individual status view.

## Working references

* [Design decisions and production order](../../build_map.md) and [owner rulings](../../design/overhaul/00_RULINGS.md)
* [Architecture](../../design/program/engine/INVARIANTS.md), [performance](PERFORMANCE-PLAN.md) and [playable flight](../../design/overhaul/10_ENGINE.md)
* [Module owners](../../docs/MODULE_MAP.md), [fast checks](../../docs/TASK_ROUTER.md) and [small polish](../../design/program/INFERENCE_IDEAS.md)

The job's `brief` field resolves its filename. Older ids and filenames can differ. Finish the player-facing path and remove the bypass. Use the risk checks in [AGENTS.md](../../AGENTS.md). An authorized landing uses a subject tag like `[fh2:fh2-carry-fitted]`. A newer revert reopens the job. Earlier design calls live in Git at `6c218c0453a:plans/first-hour/README.md`.
