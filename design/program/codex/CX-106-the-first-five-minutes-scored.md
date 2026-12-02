# CX-106: The first five minutes, scored beat by beat, in both doors. The hook engineered, not hoped for

Chunk: C/D/I · Wave 3 (after CX-007; pairs with CX-054, CX-057, CX-105) · Owners: the title, Swarm round 1-2 data
(`src/data/swarmCourse.js`, the teaching layer), Adventure's opening (`src/systems/onboarding.js`), and the bots

## Why
The owner's goal: "the Swarm mode to really be the addictive slam-bang that everyone plays at first". A stranger
decides in five minutes. Today the first minutes are fixed by audits. This plan **scores them**: every 30 seconds has a
target feeling and a measured event, like a film's beat sheet.

## The creative call (the protocol)
1. **Contextualize.** The hook must show the game's unfair advantage (mass on a rope) before the player has learned
   anything, and must hand them a "how did I do that?" moment within four minutes.
2. **Diverge.**
   - (A) a cold open mid-fight;
   - (B) a playable title (fly in the hangar);
   - (C) a tutorial gauntlet;
   - (D) a "watch then do" demonstration by an ally;
   - (E) the first round composed as a toybox.
3. **Cross-pollinate.**
   - B+E: the title's hangar mouth (CX-054) is where your ship idles, and pressing Swarm launches you straight out of
     it into round 1 with no loading cut (CX-002's warm path).
   - D+E: round 1's first wave includes one heavy rock already rolling toward a Wasp pair, so the very first thing you
     see is the room killing something.
4. **Amplify.** **Round 1 is a toybox with a fuse.** It is laid out so that whatever the player does first (shoot,
   latch, boost, press a power), something physical and funny happens within 5 seconds, by construction:
   - a rock cluster next to the spawn;
   - a Wasp pair docile until shot (calm until touched);
   - a crusher on its cycle at the left wall;
   - a canister that flies if shot.
5. **Anchor.** Super Mario 64's castle grounds (play before any goal) and Titanfall 2's opening gauntlet (verbs taught
   by situations, each paying off instantly).

## Swarm: the beat sheet (all times from pressing the Swarm door; measured by CX-007's novice persona, median of 20 runs)
| Time | Beat | Target event | Threshold |
|---|---|---|---|
| 0:00-0:05 | Launch from the hangar mouth into the Foundry: no load cut | first control | ≤ 5 s (CX-002) |
| 0:05-0:20 | **The room kills first:** the rolling rock flattens a Wasp pair in view | first death on screen, caused by the room | ≤ 15 s, 100% of runs |
| 0:20-0:45 | First shot lands, a Wasp tumbles (CX-013) | first player kill | ≤ 35 s |
| 0:45-1:30 | The Line situation (CX-057): a rock between you and a pair; latch → throw | first throw kill | ≤ 90 s in ≥ 70% |
| 1:30-2:00 | First level-up card (3 choices, ≤ 6 s), first power offered | first power cast | ≤ 2:00 |
| 2:00-3:00 | Round 2's twist keeps its name's promise within 10 s (CX-020) | twist observable | 100% |
| 3:00-4:00 | **The first signature moment** (CX-105) is offered | first incident offer | ≤ 4:00 in ≥ 60% |
| 4:00-5:00 | Round 3 starts. Kiln's verdict line names your style so far (CX-068) | style named | 100% |

## Adventure: the beat sheet
| Time | Beat | Target |
|---|---|---|
| 0:00-0:10 | Undock into a lit, busy Reach: traffic doing work (CX-091), Helios sunlit (CX-042) | ≥ 4 work signatures in view |
| 0:10-1:00 | The opening rock lesson: latch, swing and throw the yard's loose rock into a target crate | first throw ≤ 60 s |
| 1:00-2:30 | Fly to Helios: the lane boost (CX-097) and one road-cast sighting (CX-031) | something to do every 30 s |
| 2:30-3:30 | Dock: the clamps close, then the station screen (CX-042), with no black frame | dock ≤ 3:30 |
| 3:30-4:30 | Take the first job (one obvious offer) and undock | job accepted ≤ 4:30 |
| 4:30-5:00 | The road warns (ambushArmed) | warning shown ≤ 5:00 |

## Build
1. **The toybox layout** for round 1 (data): the rolling-rock opener, the spawn-side rock cluster, the shot-reactive
   canister, and the crusher on a readable cycle. Calm until touched, except the scripted opener roll, which is the one
   authored exception (R11 allows the room's own advertised cycle, CX-012).
2. **The hangar-to-arena launch** with no load cut (CX-002/054).
3. **A beat harness:** `node scripts/beat-sheet.mjs --door=swarm|adventure` runs the novice persona 20 times and writes
   each beat's median time and hit rate against these tables. CX-080 adds it to the daily scoreboard.
4. **Fix every missed beat at its cause:** spawn placement, teaching situations (CX-057), warm paths (CX-002),
   twist timing (CX-020).

## Targets
Every row in both tables at or under its threshold, in the median of 20 novice runs, on the owner's laptop and in the
headless sim.

## Don'ts
- No text tutorials, no pausing, no unskippable anything. No difficulty spike in the first 5 minutes (the novice never
  dies before 3:00 in ≥ 90% of runs).

## Round 1 toybox, decided positions (Foundry, CX-136 coordinates; the player starts at (0, -260) facing north)
| Element | Position | Detail |
|---|---|---|
| The rolling rock (the opener) | spawns at (-500, 150) rolling east at 140 WU/s | 6 t, so it reaches the Wasp pair at (250, 150) about 5 s after round start, in view |
| First Wasp pair (the victims) | (250, 150), idle, facing west | calm: they do not attack until shot or 8 s pass |
| Spawn-side rock cluster | 5 rocks of 1-3 t at (-150 to 150, -100) | within Line reach (520 WU) of the start |
| The shot-reactive canister | (180, -150) | 0.5 t; a hit launches it, and it can kill a Wasp |
| A crusher on its cycle | (-700, 300), stamping every 4 s on junk | visible from the start (the room advertises itself, CX-012) |
| First real wave | the east gate (1100, 0) at 0:25, Wasp ×3 | then ×3 at 0:40 and ×2 at 0:55 (8 total, CX-114 row 1) |
