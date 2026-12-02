# CX-018: Every hit lands on the thing hit: impact, punch and damage that read with no screen shake

Chunk: B · Wave 3 · Owners: hit feedback in `src/render/vfx/**`, `src/combat/**` and the damage-number UI

## The owner's words
"Making screen shakes on events like a shot landing or shooting, considering how many swarms of tons of objects and
enemies are in this game, it would just cause the whole screen to violently shake out of control all the time." R10:
impact is felt on the thing that was hit.

## Build: the impact kit (every hit uses one entry, sized by impulse and damage)
1. **The light hit** (Hose, Pew): a small spark cone at the hit point along the normal, a 1-frame hull flash *masked to
   the hit side* (not the whole hull), and a pitched tick sound (CX-066).
2. **The medium hit:** the above, plus a plate-dent decal on the hull for 4 s and debris flecks that carry the target's
   momentum.
3. **The heavy hit** (Thump, cue rock, ram):
   - the above;
   - a **per-body impact punch, never a freeze** (the owner's #1 complaint, 2026-11-29, was bodies freezing while others move, then blipping): the struck panel flashes white-hot for 2 frames, the hull compresses about 3% along the hit direction and recovers in about 100 ms (settle), and the body visibly carries the push; presentation only, the sim is untouched;
   - a shock ring on the *deck surface* under the impact, as a decal that expands and fades. It sits on a surface, so
     it is not a ring around a ship;
   - the tumble (CX-013).
4. **The kill:**
   - a localized flash on the body (never full-screen);
   - a burst of hull chunks with the body's momentum;
   - a lingering wreck or scorch for 6-10 s, which is a physics body, so it can be thrown;
   - the kill-feed line (CX-056).
5. **Damage numbers:** they rise from the hit point, use tabular figures, are coloured by type, merge per target per
   0.5 s window, and never appear inside a sentence (COMBAT-READ-1's rule). Off by default in Adventure, on by
   default in Swarm, and a toggle in Settings.

## Targets
| Target | Measure |
|---|---|
| A static test proves the camera never moves from impacts: no camera offset from any hit event | `node --test test/no-screen-shake.test.mjs` |
| Every gun family's hit is a visible change in ≤ 1 frame at the hit point (the frame diff ≥ X in the hit's 24 px box) | a frame-diff harness |
| The impact punch never touches the sim: check:sim is unchanged by toggling it, and no body's drawn pose holds still while it should move | sha256 |
| Filmstrips: a light, a heavy and a kill | the frames |

## Don'ts
- No camera shake, no chromatic-aberration pulse, no full-screen flash, no global time scale.
