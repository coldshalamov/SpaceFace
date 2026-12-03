# Player bots

Headless player bots live here. They are test infrastructure only: production game code must not
import this directory.

Run one:

```sh
node scripts/bot-run.mjs --mode=swarm --rounds=1-5 --persona=rigger:ordinary --seed=73311
node scripts/bot-run.mjs --mode=adventure --route=first-hour --persona=ghost:ordinary --seed=73311
```

Useful options:

- `--runs=5` repeats a measurement, incrementing the seed by one per repeat;
- `--rounds=1-5` chooses the Swarm clear target;
- every run writes `.devshots/bots/<run>/metrics.json` and `intents.log`.

## What the bot may know

The browser player sees the room, hull bars, target pips, the Line, incoming projectiles and HUD/run
readouts. A headless boot has no renderer, so `createBotWorldSnapshot(state)` builds the closest
headless visible surface: public positions, velocities, headings, radii, hull fractions, team,
entity type, visible label, projectile ownership, the active Line flag, and the HUD-facing run/mode
state. It deliberately does **not** expose AI plans, spawn plans, cooldown tables, archetype scripts,
or any other private owner state. The pilot consumes only that snapshot.

This is the documented CX-007 interpretation of “render snapshot and HUD state” in a sim-only
process. It is the seam CX-006 should reuse; when a renderer-backed public snapshot exists, this
adapter can be swapped without changing the pilot.

## How the bot acts

`BotInputBridge` sends normalized lane input descriptors to the registered input system:
`keydown`, `keyup`, `cursorProjection`, `pointermove`, `mousedown` and `mouseup`. Those are the same
reducer inputs the keyboard/mouse adapter uses in the worker lane. The bot never calls weapon,
flight, tether or combat functions.

Keyboard seats used: W/S thrust and reverse, A/D yaw, X brake, Shift boost, F Line, and 1–5 powers.
The mouse seat is a world-plane cursor plus LMB fire.

The Adventure runner uses the player-facing berth prompt, chart actions and Jobs board lead.
The headless adapter sends the same navigation, docking and job intents as those surfaces and
uses the shared station transition. It leaves flight and combat to the normal pilot and sim.

## Personas

`personas.js` holds the six styles from the game design: Gunner, Bruiser, Rigger, Conjurer,
Juggernaut and Ghost. Skills are novice, ordinary and expert:

| skill | reaction | aim error |
|---|---:|---:|
| novice | 450 ms | 12° |
| ordinary | 300 ms | 6° |
| expert | 180 ms | 2° |

Persona dials weight range, aggression, evasion, rope use, power use, boost use and fire discipline.
Intent lines are deliberately greppable, for example:

```text
[bot rigger:ordinary] latching asteroid 278 to throw at ship 294
```

## `metrics.json` schema

Current schema id: `spaceface.botMetrics.v1`.

Top-level fields:

- `mode`, `route`, `persona`, `seed`, `endReason`;
- `simSeconds`, `wallMs`, `speedup`;
- `final`: wave/phase/player survival/entity count;
- `roundsCleared`: Swarm wave numbers whose clear receipt was observed;
- `adventureMilestones`: simulated times for the observed first-hour stops. Completion requires
  the beacon, the Helios job and departure, a cleared first-haul encounter, and settlement of
  that same accepted job;
- `intentLog`: timestamped public intent lines.

Fun measures:

- `tenSecondTest.percent`: percentage of ten-second windows with both a player action and a visible
  reaction. A player action is a gun shot, power cast or Line use. A reaction is currently a damage
  or kill receipt against something other than the player. This is a conservative first proxy for
  “something was thrown or knocked and something reacted”; collision-impulse evidence should replace
  generic damage when a public impulse receipt is available.
- `kills.roomShareVsBullets`: ship/drone kills attributed to room-like causes (collision, impact,
  massline, rock or hazard, including a collision impactor) divided by room+bullet kills.
- `verbUse`: input-level counts of Line latches, throws, swings, power casts, gun shots and evasive
  inputs. These are attempted player verbs; a latch count means the player pressed the Line at a
  visible body, not that the attachment completed.
- `hummingbird`: the share of latched time in which the PLAYER is the body that orbits the anchor
  (`lineRelation` is `ANCHOR`: the anchor is bolted down or at least three times the player's
  mass). `latchedSeconds`, `orbitSeconds` and `share` are reported; this replaced the old
  angular-velocity trace, which measured spinning rather than who orbits whom.
- `throwHitWithin2s`: of releases whose payload left at 25 WU/s or more, the share whose payload
  struck a hostile within two seconds at solid or crushing tier (`tether:whipImpact`). The
  `causes` block attributes every miss to exactly one of `blocked` (a solid was struck first),
  `noTarget` (no hostile within 600 WU of the payload at release), `outsideWindow` (the release
  was not inside the lit release window) or `targetMoved` (the aimed geometry no longer met the
  payload). A release whose two-second window was still open when the run ended is counted as
  `unresolved`, never as a miss.
- `firstThrowS`: simulated seconds from first control to the first solid-or-crushing hostile hit
  by a thrown payload.
- `releaseGradeMix`: counts and shares of `tether:releaseRated` classification, split into
  `deliberate` player releases and `all` ratings (breaks and target loss are evidence, not
  coaching).
- `dangerReads`: every `ai:telegraph` cue is paired with the bot's first evasive input within four
  seconds. `medianMs` is the readability proxy. Unanswered cues remain in `telegraphs` but do not
  count as answered reads.
- `stuckAndDeadEnds`: reports a visible hostile whose distance did not improve for over twenty
  seconds, or a pilot that stayed nearly motionless with hostiles present for over twenty seconds.

## Limits and the next input hook

The existing lane reducer is sufficient for keyboard and simple mouse input. The missing public hook
is a structured world-plane pointer sample: today the bridge sends `cursorProjection` every tick,
which is a worker-lane implementation detail rather than a named testing intent. A future hook
should accept `{ type:'botPointer', x, z, buttons }`, validate it as player input, and project it
through the same input reducer without requiring DOM coordinates. That hook was not added because
CX-007 forbids edits to existing files.
