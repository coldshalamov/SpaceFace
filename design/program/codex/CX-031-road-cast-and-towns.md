# CX-031: The road has a cast and the towns have a recipe, so travel is never empty

Chunk: D/E · Wave 4 · Owners: travel lanes (`src/systems/travelLanes.js`, `src/data/travelLaneRoutes.js`),
encounters, and the Town Recipe and Road Cast design (find it: `grep -ril "road cast\|town recipe" design/`)

## Creative call (made)
- **Contextualize:** Freelancer's trade lanes were exciting because things happened on them. An empty lane is a
  loading screen with a ship in it.
- **Approaches considered:**
  - (A) random combat every N km;
  - (B) a cast of recurring road characters;
  - (C) roadside places (a wreck, a beacon, a stranded tug);
  - (D) dynamic traffic doing visible work;
  - (E) weather (ion storms, rock streams).
- **Chosen:** B+C+D. **The Road Cast** is a fixed set of 12 roadside character types:
  - a toll-runner;
  - a stranded tug asking for a tow;
  - a salvage crew working a wreck;
  - a Concord patrol checking cargo;
  - a pirate scout who flees to warn their pack;
  - a hermit miner;
  - a racing courier;
  - a funeral barge;
  - a broken beacon;
  - a smuggler's drop;
  - a rival hauler;
  - a drifting derelict with a recorder.

  Each has 2-3 outcomes, and every outcome is physical (tow, throw, fight, carry).
- **The Town Recipe:** every town has a dock, a job board, a market, one resident with a want, one hazard nearby, and
  one view (a lit landmark).
- **Amplified:** **the road remembers.** Help the stranded tug, and on your next pass that tug's crew flies escort for
  you once. Kill the pirate scout before it flees, and the next ambush on that lane is smaller (CX-038).
- **Anchor:** Red Dead Redemption 2's random encounters (strangers with needs on the road) and Freelancer's lane
  traffic.

## Build
1. The 12 cast types as encounter data plus small behaviours, all through the one encounter system. Never a second
   system.
2. **Spacing:** on any lane leg longer than 60 s of travel, at least one cast encounter or roadside place is visible
   before the halfway point.
3. **Towns:** every town on the first-hour map meets the recipe. Audit, then fill the gaps.
4. **The memory hooks:** the tug escort, the scout outcome → ambush size, through the one world-memory owner (CX-038).
5. **Copy:** every cast member's lines come from `CX-031-cast-lines.md` (the lead's). If it is missing, mark them
   `COPY-PENDING` and use one neutral line.

## Targets
| Target | Measure |
|---|---|
| On the first-hour lanes, the longest stretch with nothing on screen to do is ≤ 30 s | the route bot's "empty time" metric |
| Each cast type is resolvable in ≥ 2 physical ways by the bot | the per-type tests |
| Town recipe audit: 100% of first-hour towns pass | the audit test |

## Don'ts
- No dialogue trees (a refusal). Characters talk in one or two radio lines and act physically.
