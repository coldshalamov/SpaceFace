# CX-176: Cargo has mass. What you carry hangs off your hull, slows your turns, and makes you the wrecking ball

Chunk: B/F · Wave 5 (after CX-047, CX-153) · Owners: the cargo/hold system, the flight model, the Line's mass law
(CX-010), and the hull rendering (CX-048)

## The creative call (the protocol)
1. **Contextualize.** The game's first law is that mass decides who moves. Yet a full hold today is a number, not a
   weight. Haulers should *feel* loaded, and the economy and the fight should meet in the hull.
2. **Diverge.**
   - (A) cargo adds mass to the hull;
   - (B) cargo pods hang visibly on the hull;
   - (C) cargo can be jettisoned as a weapon;
   - (D) loaded ships are slower targets;
   - (E) cargo shifts under hard turns.
3. **Cross-pollinate.**
   - A+B: you see your load and you feel it.
   - C+A: dumping cargo makes you nimble instantly, and the dumped pods are heavy towable bodies.
4. **Amplify.** **The loaded Kestrel becomes a wrecking ball.** With 12 t aboard, a light hull crosses into the medium
   class: the Line's mass law flips, and the enemy you latch now swings behind you instead of you around it. Hauling
   changes how you fight on the way.
5. **Anchor.** Death Stranding's cargo weight and balance, and Elite Dangerous's laden handling. Played here as fight
   physics.

## Rules
- **Mass:** the hull mass plus cargo mass (1 t per unit, CX-128's tonnage). The flight model (CX-153) uses the total.
  Handling scales by (hull mass / total mass)^0.5, capped at a 45% slowdown.
- **Look:** cargo shows as pods clipped to the hull's cargo points (parts library, CX-152's pod), 1 pod per 3 t, up to
  6 visible.
- **Jettison** (existing bench `flight-jettison`): drops pods as physical bodies (towable, sellable, CX-049). A
  jettisoned pod thrown by your Line is a weapon (its mass counts).
- **The Line:** the mass class (CX-117) is computed from the total mass. Crossing a class boundary shows a one-time card
  (COPY: `Loaded. You're the heavy one now.`).
- **Swarm:** no cargo. Swarm is unaffected.

## Targets
- Tests:
  - handling scales with total mass;
  - the class flips at its boundary;
  - jettisoned pods are towable bodies with their mass.
- A filmstrip of a loaded Kestrel towing a Wasp (the Wasp swings behind it).
- The route bot's haul times stay within CX-122's pay assumptions (±15%).
