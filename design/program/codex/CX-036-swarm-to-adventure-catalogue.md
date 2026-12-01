# CX-036: The shop window. Everything you used in Swarm appears in Adventure's catalogue with where to get it

Chunk: F · Wave 4 · Owners: `src/data/swarmCrossover.js` (01 §5: "the seam; extend it to every item"), the station
market and shipyard UI, and the codex screen

## Build
1. **Coverage:** every gun, power bend, head, hull and capstone usable in Swarm has a crossover entry:
   - its real name;
   - its picture (the existing hull and holo renders in `assets/ui/renders/hulls/*.holo.webp`, or the icon kit);
   - one line on where to get it in Adventure (vendor, faction rank, salvage, forge recipe);
   - the Adventure progression gate.
2. **In Swarm:** the Run Over screen (CX-024) shows "Seen this run: 3 new" with a link to the catalogue.
3. **In Adventure:** the codex screen gets a `Catalogue` tab. Each item shows owned or not, where to get it, and how far
   you are (e.g. "Concord rank 3 of 5"). The shipyard lists catalogue items when available.
4. **Copy:** each item's "where to get it" line follows CX-056's template `catalogue-where`. Never improvise lore.

## Targets
| Target | Measure |
|---|---|
| 100% of Swarm-usable items have a crossover entry with a non-placeholder picture | a coverage test |
| Every entry's source is real: the vendor, rank or recipe exists in Adventure data | a reference test |
| Bench shots of the catalogue tab pass | the bench |

## Don'ts
- No item reachable in the catalogue that cannot actually be obtained (§8.8: nothing reachable is a stub).
