# CX-014: Gravity wells, black holes and planets are stage weapons you can see and use

Chunk: B/E · Wave 3 · Owners: fields (`src/systems/fields.js`, `src/core/fields/**`), the world sectors, and the look
(`07_LOOK_AND_LIGHT.md`)

## Why
The owner's examples, again and again: "punt an enemy into a black hole from across the screen", "you know that
there's a big black hole or a planet or something nearby them". Law 3 names gravity wells and planets as room weapons.

## Creative call (made)
- **Contextualize:** a well must read as dangerous at a distance, pull visibly, and kill spectacularly without
  becoming a ring or a blur blob.
- **Approaches considered:**
  - (A) a lensing shader that bends the starfield behind it;
  - (B) an accretion disc of junk visibly spiralling in;
  - (C) a debris ring. Rejected: it is a ring;
  - (D) light bending, so nearby bodies are lit from one side by the disc;
  - (E) audio infrasound rising as you near it.
- **Chosen:** A+B+D, with E from CX-066.
- **Amplified:** **spaghettification.** A body crossing the event radius stretches along the radial axis over 0.4 s,
  sheds sparks, and is gone with a short white tick of light, one frame on the body only. Ships fighting the pull show
  thrusters at 100% burn, angled away.
- **Anchor:** Interstellar's Gargantua (lensing plus a lit disc), at the game's scale and in its palette.

## Build
1. **One well entity type** (sim), with a mass, an event radius and a falloff (using `fieldKernel`). Calm (R11): it
   pulls only loose bodies already moving, or bodies the player threw or tumbled; resting junk orbits stably.
2. **The look:**
   - the lensing pass (a screen-space distortion masked to the well, one pass, half-res is fine);
   - an instanced accretion of junk;
   - a disc light that lands on nearby hulls.
3. **Placement:**
   - one Swarm arena variant gets a well at a side (a round twist, CX-020);
   - two Adventure locations on the first-hour map get a dormant well or a planet edge;
   - planets kill by atmosphere: a burn-up streak plus the hull glowing.
4. **Credit:** a well kill is a room kill (CX-012).

## Targets
| Target | Measure |
|---|---|
| A thrown Wasp crossing the event radius is destroyed within 0.6 s, and the kill is credited as a room kill | a sim test |
| Resting junk near a well is still orbiting after 10 min (calm) | a sim test |
| The lensing pass costs ≤ 0.6 ms GPU at preset Low on the owner's laptop | GPU timer |
| Filmstrip: a Tumbler shot (CX-013) sends a Wasp into the well | the frames |

## Don'ts
- No ring, no blur halo, no full-screen distortion.
- Never pull the player's ship stronger than full thrust can escape, unless they are inside the event radius.
