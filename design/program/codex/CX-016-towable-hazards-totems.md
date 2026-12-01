# CX-016: Towable hazards. Latch an Arc Coil, a gravity totem or a brazier and drag it into the fight

Chunk: B · Wave 4 · Owners: HAZARD-TOW-1's work (read `.devshots/director/marathon/HAZARD-TOW-1*.md`, and
`git log --grep HAZARD-TOW`), the fire brazier flag from PR #1136, and the Line systems

## The owner's idea (memory `owner-towable-hazards-totems`, 2026-11-30)
Electric, gravity, fire and shield objects you latch and tow, turning the Line into a way to carry a weapon. The Arc
Coil in the Foundry came first. It was **switched OFF for the 2026-12-01 show**, because its proof was unfinished and
nothing janky goes on stage.

## Creative call (made)
- **Contextualize:** a towable hazard is a heavy object with an aura of effect. It must be readable (what it does),
  physical (mass matters on the Line), and calm until touched (R11).
- **The four totems:**
  - **Arc Coil:** chains lightning between itself and up to 3 enemies within 160 WU every 0.8 s while moving at
    ≥ 80 WU/s. Moving it is the trigger.
  - **Gravity totem:** a small well (CX-014 kernel) within 140 WU, which drags enemies into a clump behind you as you
    tow it.
  - **Brazier:** sets fire (#1136 statuses) to whatever it touches, and leaves a burning wake on the deck.
  - **Shield pylon:** a directional shield sheet facing away from your ship along the Line, which blocks shots from
    behind the tow.
- **Amplified:** totems combine. Tow a coil through a brazier's wake and the lightning ignites the burning targets
  (fire plus shock = a "short" explosion, using #1136's status combinations).
- **Anchor:** Bulletstorm's leash pulling explosive barrels, and Half-Life 2's gravity gun carrying a saw blade. The
  hazard is the ammunition.

## Build
1. **Finish the Arc Coil** to the bar HAZARD-TOW-1 set:
   - frames that show the chain arcs landing on hulls with light;
   - the coil readable as "electric" at rest (exposed coils, a blue work-light).
   Then switch it on in the Foundry. Add the gravity totem, the brazier (behind its existing flag) and the shield
   pylon, one commit each.
2. **Physics:** every totem has real mass, from 3 to 8 tonnes, so the Line's mass law applies (CX-010). A Hitch orbits
   a coil, and an Atlas drags it.
3. **Calm:** an untouched totem is inert. Effects trigger only from motion or a player latch.
4. **Placement:** 1-2 totems per Swarm arena from round 4 on (CX-020's twists), and at least 1 in an Adventure combat
   site.

## Targets
| Target | Measure |
|---|---|
| A towed coil at ≥ 80 WU/s chains to 3 Wasps in range, and each takes damage within 0.8 s | a sim test |
| An untowed coil never damages anything in 10 min of bot play | the bot |
| Combination: shock on a burning target triggers the "short" with ≥ 1 extra kill in a scripted test | a sim test |
| A 12-frame filmstrip per totem in use, where the effect lands on hulls | the frames |

## Don'ts
- No rings. Lightning and arcs are force made visible (light on surfaces), not sprites.
- Do not switch a totem on in a default arena until its filmstrip has been reviewed (its receipt must show it).
