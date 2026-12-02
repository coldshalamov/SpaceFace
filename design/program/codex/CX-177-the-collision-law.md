# CX-177: The collision law. Bumps are free, slams hurt, and nothing pinballs unless the player started it

Chunk: B · Wave 3 · Owners: the collision damage path (`src/core/physics.js` contacts, the damage owner), CX-012's
room-kill credit, and CX-013's tumble damage. The owner's words (01 §9): "things float... NPCs... constantly crashing
into each other and triggering chain reactions of pinball crashing and everything's exploding". R11 is the ruling.

## The law (one formula for every contact: ship-ship, ship-rock, rock-rock, ship-structure)
- **Δv** is the relative normal speed at contact. **m** is the reduced mass (m₁m₂/(m₁+m₂)).
- **Free zone:** Δv < 60 WU/s does no damage, ever. Bumps, docking scrapes and drifting rocks touching are all free.
- **Damage:** D = k × m × (Δv − 60)², split between the bodies by each body's armour facing (front, side or rear
  multipliers from the hull data), and capped at 60% of the lighter body's max hull per contact.
- **Heat of impact:** a contact over 250 WU/s also tumbles the lighter body (CX-013).

## The calm rules (no pinball)
- **Damage chains need a player cause.** A body knocked by an NPC-NPC contact that itself did no player-caused damage
  cannot deal damage in its next contact within 2 s. Only impulses that trace back to the player (shots, throws, powers,
  rams, tows) within 3 s make a chain.
- NPCs avoid collisions at all speeds (CX-120's separation). Their remaining contacts fall in the free zone.
- Resting loose matter stays at rest. Spawns never overlap bodies (spawn with clearance).

## Credit
- A contact kill traced to the player's impulse (≤ 3 s) is the player's kill.
- If the final contact was with a room machine or the room's geometry at speed, it is a room kill (CX-012).

## Targets
- Tests:
  - the free zone (no damage below 60 WU/s);
  - the formula's shape;
  - the cap;
  - the chain rule (an NPC-NPC chain without a player cause deals 0).
- A 30-min calm test: 0 NPC deaths by collision without a player cause.
- The Bruiser bot's cue-kill share unchanged or higher (CX-011).
