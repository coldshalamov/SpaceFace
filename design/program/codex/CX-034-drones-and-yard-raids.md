# CX-034: Drones carry the money, pirates hunt the drones, and your yard gets raided by named Swarm rounds

Chunk: E/F · Wave 5 (after CX-033) · Owners: CX-033's asteroid works, the encounter system, and the Swarm round
director (`swarmCourse.js`, the survival waves)

## The owner's words
"getting drones to pick up from them and take to the station, maybe they have an x percent chance of getting pirated
depending on the danger of the area, but you can make security drones... now it's self sufficient." And 01 §5: "your
asteroid works attract raids; a raid is a named Swarm round fought on your ground with your lane, your traps and your
turrets."

## Build
1. **Transport drones:**
   - physical bodies that fly the lane from the Silo to the station's market;
   - each carries one load;
   - the value is credited on arrival.
2. **Risk:** each trip rolls a pirate interception by the area's danger (0-30%), seeded, through `state.rng`. An
   interception is a *real encounter on the lane*: you can see it if you are near and fight it.
3. **Security drones:** escort transports and cut the interception chance by a measured amount (each escort -40%
   relative, at most 2).
4. **Yard raids:** when a yard's weekly income passes a threshold, a raid is scheduled (a warning 2 in-game hours
   ahead, on the radio). The raid is a **named Swarm round** (CX-020's data) fought at your asteroid:
   - your turrets (CX-033) fight;
   - your conduits can be cut;
   - losing costs stored material, never the yard.
5. **Self-sufficiency:** a yard with ≥ 2 security drones and ≥ 2 turrets survives raids without the player ≥ 70% of
   the time (seeded sims).

## Targets
| Target | Measure |
|---|---|
| A yard with 0, 1 or 2 escorts loses 25%, about 15% and about 9% of loads in a danger-25 area (±3%) over 400 trips | a sim test |
| A raid is a playable Swarm round at your yard, and the bot can defend it | the bot |
| Saves keep drones and raid schedules | the migration test |

## Don'ts
- Raids never destroy the yard (failure mutates, never deletes). No raid while the player is docked and away for over
  24 h of real time.
