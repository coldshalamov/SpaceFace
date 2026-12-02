# CX-107: The Line has a mastery ceiling. Swing-traversal, five named techniques, and Line Trials with ghosts and medals

Chunk: B/C · Wave 4 (after CX-010, CX-029, CX-046) · Owners: the Line systems (`src/systems/tetherGameplay.js` and the
constraint), Line Class (CX-046), the Swarm door (a new Trials tab), and CX-079's replay buffer for ghosts

## The creative call (the protocol)
1. **Contextualize.** The Line is SpaceFace's hero verb (01 §1, law 1). Today it is a tool with a floor (latch, throw,
   tow) and no ceiling. Great hero verbs have both: a beginner gets value in 10 seconds, and an expert is still finding
   lines after 100 hours.
2. **Diverge.**
   - (A) swing-traversal around static anchors;
   - (B) named techniques with input timing;
   - (C) a time-trial mode;
   - (D) combat combos that chain Line moves;
   - (E) a rope-only challenge in Swarm.
3. **Cross-pollinate.**
   - A+C: **Line Trials**, courses that can only be flown fast by swinging.
   - B+D: techniques that are also combat moves, such as the pendulum dodge through a Lancer beam.
   - C+E: a daily trial seed beside the Daily Swarm (CX-025).
4. **Amplify.** **Flying without thrust.** A gold medal on every trial is possible with the engines off after the
   start: anchor to anchor, all momentum from swings. The fastest route through a rock field is a chain of releases,
   like an orbit-hopping comet.
5. **Anchor.** Spider-Man (2018) web-swinging (the momentum and release-timing feel), Just Cause's grapple, and the
   Trials series (short courses, instant retry, ghosts, medals).

## Five techniques (named, taught, each with a test)
| Technique | Input | Physics (sim, deterministic) | Unlock |
|---|---|---|---|
| **Sling** | latch a static anchor at speed, release at the tangent | momentum kept, with a +12% release-flick bonus inside a 120 ms window at the tangent | Line Class 2 (CX-046) |
| **Pendulum dodge** | latch while a telegraph is live, swing out of its path | constraint swing. Grants 200 ms of reduced hitbox only while swinging through a beam's edge | Line Class 3 |
| **Reel-shot** | hold reel, then release near the anchor | reel adds speed toward the anchor; releasing near it converts that to a slingshot | base |
| **Hammer** | latch a body lighter than you, orbit it 1+ full turn, release | the released body keeps its orbital speed: a thrown body at up to 1.8× normal throw speed | Line Class 4 |
| **Whip** | snap a slack Line at a target | a slack-to-taut transition faster than X damages what the Line's mid-span touches | Line Class 7 |

Each technique has a one-line card (CX-057) the first time the game sees you nearly do it. Copy:
- Sling: `Release on the curve to keep the speed.`
- Pendulum: `Swing through it.`
- Reel-shot: `Reel in, let go late.`
- Hammer: `Spin it, then let go.`
- Whip: `A slack Line bites.`

## Line Trials (a tab on the Swarm door: `Trials`)
- **10 handcrafted courses** in the arenas (CX-026) and in two Adventure belts. Each is a 30-90 s run of gates through
  rock and machinery, with anchors placed for swing lines.
- **Medals:** gold equals the expert bot's best time over 20 attempts ×1.00, silver ×1.15, bronze ×1.30. The bot
  proves gold is reachable with engines off after the start, for at least 6 of 10 courses (the amplified idea).
- **Ghosts:** your best run's input-and-state replay rides beside you, translucent (reusing CX-079's buffer format).
  Local only.
- **Instant retry:** one key, ≤ 1 s, no load.
- **Daily trial:** seeded by date (the CX-025 pattern), with a local best board.
- **Incident reports** (CX-105) for trial feats. New lines:
  - `Incident report: course completed without fuel.`
  - `Incident report: gates passed at unsafe speed.`

## Build
1. The five techniques in the sim (tests per technique), with Line Class gates.
2. The Trials data format (gates, anchors, start and finish), 10 courses, the medal computation from the expert bot,
   ghosts and instant retry.
3. The UI: a Trials tab in the CX-055 finish, a course list with medals, and the ghost toggle.

## Targets
| Target | Measure |
|---|---|
| 5 of 5 technique tests pass, and each is reachable by keyboard, controller and touch | `node --test`, the input test |
| An engines-off gold is achievable on ≥ 6 of 10 courses (expert bot) | the bot |
| A novice bot earns bronze on course 1 within 5 attempts | the bot |
| Retry ≤ 1 s, and the ghost costs ≤ 0.2 ms per frame | the probe |

## Don'ts
- The rope never refuses (R12). No technique that clamps or invents momentum beyond its stated bonus. No
  online leaderboards (no servers).
