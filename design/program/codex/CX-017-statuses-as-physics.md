# CX-017: Statuses that matter. Fire spreads, cryo slows mass, shock arcs, and each meets the room

Chunk: B · Wave 4 · Owners: PR #1136's statuses (merged 2026-12-01: fire spread, thrown fire, cryo, ionized shock, the
flamethrower and thermite in Swarm, the fire brazier behind a flag, status visuals, the effects lab), and
`design/overhaul/31_WEAPONS_AND_STATUS.md`

## The idea
Statuses are physics, not numbers:
- fire spreads by contact and burns hotter on fuel (freight, pirates' tanks);
- cryo adds mass and drag (frozen ships tumble slower and hit harder: law 2);
- shock arcs to nearby metal.

They combine with the room (law 3) and with each other.

## Build
1. **The physical effects (sim, deterministic):**
   - **cryo:** +40% mass and +60% linear drag for its duration, so a frozen Wasp thrown becomes a cannonball;
   - **fire:** spreads to touching bodies after 0.6 s of contact, and fuel-tagged bodies explode at full burn;
   - **shock:** arcs to the 2 nearest metal bodies within 120 WU.
2. **Combinations (the table, exact):**
   - fire + cryo = **shatter** (cryo removed, 2× impact damage for 1 s);
   - shock + burning = **short** (an explosion, as in CX-016);
   - cryo + shock = **lock** (stun 1.5 s).
3. **Room meets status:**
   - a furnace ignites what passes;
   - a coolant leak (a new Foundry hazard) freezes;
   - a pylon shocks.
4. **The look:** each status shows on the hull and on the bodies it touches (#1136's visuals). Combinations get a
   one-frame localized flash plus their sound (CX-066).
5. **Builds:** the Gunner's flamethrower line and the Conjurer's cryo bends become viable destination variants (add
   them to CX-022's table as optional builds).

## Targets
| Target | Measure |
|---|---|
| A frozen Wasp thrown into a second Wasp deals ≥ 1.8× the unfrozen damage | a sim test |
| Each combination triggers in a scripted test | the tests |
| Fire never spreads without player origin (R11: calm) | a 10-min bot test |
| Filmstrips per status and per combination | the frames |

## Don'ts
- No damage-over-time numbers spam (CX-018 merges them). No full-screen tint.
