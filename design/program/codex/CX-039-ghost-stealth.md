# CX-039: The Ghost. Cold drift, shadows, sabotage, and the shot from out of sight

Chunk: B/D · Wave 5 · Owners: AI perception (`src/ai/perception.js`), the ship systems (heat, thrust), and the Pilot
Tree's Ghost branch

## The owner's words
"I thought it might be fun to introduce some stealth temporary mode where you can sneak around and do some rogue stuff
too." Ghost style (01 §4): "They never saw which way it came from." It leans on cold drift, shadows, sabotage charges
and ambush multipliers (Adventure-heavy; a small branch in Swarm).

## Creative call (made)
- **Approaches considered:**
  - (A) an invisibility cloak;
  - (B) a heat signature: engines off and you go cold;
  - (C) shadows of big bodies hide you;
  - (D) sound: loud weapons reveal you;
  - (E) decoys.
- **Chosen:** B+C+D. A physical stealth model, no magic cloak.
  - **Cold drift:** cut the engines, coast on momentum, and your heat signature decays over 3 s.
  - **Shadows:** the sun's shadow of big bodies (rocks, hulls) hides you from enemies on the far side (a sim
    line-of-sight test against the body).
  - **Noise:** firing a loud gun reveals you for 4 s within a radius by gun family.
- **Amplified:** **sabotage charges** stick to enemy hulls or to structures and blow on your command. A Ghost can rig a
  pirate nest's reactor, drift out cold, and set it off from the shadow of a rock. The room-kill credit applies
  (CX-012).
- **Anchor:** Hitman's disguise-free stealth (be where they don't look), and submarine games' "go quiet" cold running.

## Build
1. **Perception (sim):** enemies detect by sight cone × your heat × noise × shadow occlusion. Deterministic, with each
   factor tested.
2. **Cold drift input:** a held key (default `C`, rebindable) cuts thrust. The HUD shows a small "cold" state (the
   existing HUD finish, no ring).
3. **Sabotage charges** (Ghost branch nodes): stick, detonate, and count as room kills.
4. **The ambush multiplier:** damage ×2 on enemies who have not detected you in the last 5 s.
5. **Teaching:** one Adventure job on the first-hour map that is best done quietly (a reactor sabotage) and is
   possible loud.

## Targets
| Target | Measure |
|---|---|
| A cold-drifting player behind a rock's shadow is undetected by a patrol passing at 300 WU in ≥ 9 of 10 seeded trials | a sim test |
| A loud gun reveals within its family's radius in 10 of 10 | a sim test |
| The Ghost persona completes the reactor job undetected in ≥ 3 of 5 runs | the bot |

## Don'ts
- No invisibility shader, no mission fail on detection (failure mutates: the job turns into a fight).
