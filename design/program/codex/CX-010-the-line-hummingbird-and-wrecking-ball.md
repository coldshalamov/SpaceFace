# CX-010: The Line. It is the most complete system in the game; measure whether throws land, then tune what exists

Chunk: B · Wave 3 · Director's cut · 2026-12-02 · Track B (order: `PRIORITIES.md`) · Conflicts: CX-047 (hull mass tables) runs after
this; CX-016, CX-046 and CX-103 also touch `tetherGameplay.js`, so land the drawn and heard parts first

## The owner's words (01 §9)
"when you're small the tether makes you swing around THEM like a little misquito or hummingbird they can't hit, while
maybe later you decide to play a huge ship that's way heavier, now the tether plays differently, now when you tether
something and pull, YOU PULL THEM, now they're out of control swinging behind you and you're towing them dashing them on
the rocks around you dragging them."

Law 1: mass decides who moves. The rope never refuses (R12).

## Read this first (Director's review, second pass, 2026-12-02)
An earlier Director's-cut draft of this plan ordered a load meter, a sweet-spot tone, an arc laid on the floor, aim
help that bends a throw toward a target, and a clamp to replace a latch ring. The code was then read end to end.
Every one of those either exists already or contradicts a decision the shipped code states in its own words: the
prediction "names the meeting and never steers the body" (`src/systems/masslineThrow.js`, lines 1-11 and 100).
**Those orders are withdrawn. If any of them was built, remove it.** A thrown body goes where physics sends it. The
game helps the player choose the moment, never the direction.

## What exists today (keep all of it; extend these owners, build no second system)

| Thing | Where | What it does |
|---|---|---|
| Finding a body to latch | `src/systems/tetherGameplay.js`, `src/combat/masslineTargetScoring.js` | Cursor grace 64-128 WU, aim-ray grace 22-64, a 38° cone; Swarm prefers hostiles of mass 32 or less |
| The promise before the latch | `src/ui/masslineHud.js` (about 716-733, 247-262) | A 24 px diamond on the candidate (open: can; dashed half: out of range; crossed: denied) and `MASS n · WON'T BUDGE / HEAVY HAUL / EVEN PULL / SWINGS LOOSE` |
| Who orbits whom | `src/ui/lineRelation.js` | `TOW`, `TUG`, `ANCHOR` (anchor at 3× your mass) |
| The latch moment | `src/render/vfx/tetherCableEventMethods.js`, `src/render/vfx/latchHeftRead.js` | Flashes at both ends, a white pulse down the Line in 0.22 s, sparks coloured by material and sized by the target's share of the mass |
| No ring | `src/render/masslineLatchRim.js` | Hard off ("No rings around things", the owner). Nothing to replace |
| The load, seen | `src/render/vfx.js`, `src/render/masslineSwingTrace.js` | The Line runs cyan → amber at load 0.55 → red, and pale gold while the release window is open; a swing ribbon above 12 WU/s |
| The load, heard | `src/audio/masslineInstrument.js` | A tone at `90 + load × 220` Hz that swells with load; the release plays faster for a better grade |
| The grade of a release | `src/systems/masslineControlLaw.js` (141-152) | Score = tangency × speed readiness (15 to 95 WU/s) × grip: `razor` ≥ 0.85, `clean` ≥ 0.65, `good` ≥ 0.35, `messy`. A pill on the body says so for 1.8 s |
| Help with the moment | `gameplay.masslineReleaseAssist` in `masslineThrow.js` | `snap` (the code's default): a press within 90 ms of the solution, or buffered up to 350 ms early, releases on it. `arm`: hold and it releases itself. `off` |
| Help with the target | `masslineThrow.js` | The aim target soft-snaps to the nearest valid body within 48 WU of the cursor |
| Where it will go | `src/ui/masslineHud.js`, `src/presentation/releaseGhost.js`, `vfx.js` | A dashed path to the predicted meeting while a throw is armed (blue, gold when the window opens); a short segment showing where the payload goes if cut now; dashes ahead of your own ship on a self-sling |

## What is weak, why, and the fix

### Gap 1. Nobody knows whether throws land
The convergence bot's last full run: 8 latches, 2 throws that counted, 0 fed to the boss, in 75 s
(`.devshots/converge/DAILY.md`). There is no number for how often a release hits anything. Every other question
about the Line waits on that number.
**Build these measures first** (in `scripts/converge/metrics.mjs` and the bot log; each from events the code already
emits):

| Measure | Definition |
|---|---|
| `throwHitWithin2s` | Of releases with payload speed ≥ 25 WU/s, the share where the payload strikes a hostile within 2 s (`tether:whipImpact` with tier solid or crushing) |
| `firstThrowS` | Seconds from first control to the first such hit |
| `releaseGradeMix` | Share of releases graded razor, clean, good, messy |
| `hummingbird` | Share of latched time in which the player, not the target, is the body that orbits (`lineRelation` is `ANCHOR`) |

Record today's values for the bot on Easy and Standard, three runs each, the median.

### Gap 2. If throws do not land, widen the shipped windows; never steer
**Only if** `throwHitWithin2s` on Easy is under 55%: make two existing numbers depend on difficulty, in one table
beside their constants in `masslineThrow.js`.

| Difficulty | Snap window (today 90 ms) | Aim-target snap (today 48 WU) |
|---|---|---|
| Easy | 140 ms | 72 WU |
| Standard | 90 ms | 48 WU |
| Hard and above | 90 ms | 48 WU |

**Before changing either number, log why throws miss.** For every release that hits nothing, the bot log records
one cause: `no target within 600 WU`, `released outside the window`, `target moved` (it was within 48 WU of the path
at release and was not at arrival), or `blocked` (the payload struck a solid first). Widen a window only if
`released outside the window` or `target moved` is the largest cause. If `no target` or `blocked` is the largest,
the fault is the room or the round, not the Line: report it and change nothing here.

Re-measure after the one step. Stop when Easy reaches 55%. **If one step does not reach it, stop anyway** and
report the cause table; a second widening is the lead's decision. These are sim numbers: re-record the golden in
the same change and say so.

### Gap 3. The Settings row names the wrong default
`src/ui/screens/settings.js` (about lines 1118-1122) labels `arm` as "(default)". The code's default is `snap`
(`src/core/gameState.js`, line 86). **Decided: `snap` is the default** (the player's own press releases). In the `rowSelect('Line release assist', …)` options, change
`['arm', 'Auto-release on solution (default)']` to `['arm', 'Auto-release on solution']` and
`['snap', 'Snap window on manual release']` to `['snap', 'Snap window on manual release (default)']`.

### Gap 4. Three path drawings: make sure the player sees one
The armed-throw path, the "if cut now" segment and the self-sling dashes each answer a different question, and each
is right alone. **Step 1:** photograph a held swing with a throw armed. **Fix only if two are on screen together:**
while the armed-throw path is drawn, the "if cut now" segment is hidden. One prediction at a time.

## Targets
| Target | Measure |
|---|---|
| The four measures exist and today's values are recorded | the bot log; the receipt |
| `throwHitWithin2s` on Easy ≥ 55% | three bot runs, the median |
| `firstThrowS` ≤ 25 s for the bot | the same runs |
| The Settings row marks `snap` as the default | the bench shot `settings` |
| At most one predicted path on screen at a time | the photograph in gap 4 |

## Build order
1. The measures (gap 1). 2. Gap 3. 3. The photograph of gap 4. 4. Gap 2, only if the number asks for it.

## Don'ts
No steering of a thrown body. No ring. No second load meter, tone, path or grade beside the shipped ones. The rope
never refuses (R12).
