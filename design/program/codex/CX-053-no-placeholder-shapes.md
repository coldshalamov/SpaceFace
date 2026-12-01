# CX-053: No placeholder shapes anywhere a player can reach. Every box, slab and pod is a real asset

Chunk: H · Wave 3 · Owners: the asset pipeline (the Forge kit, `docs/visual-assets/README.md`, skill `forge-graphics`),
the residency fallbacks (`AuthoredResolvingMarker`, the place fallbacks), and the arena and station sets

## The truth (2026-12-01)
Seen on the show route:
- a giant pale-blue octahedron: the Candle Fleet's pending `AuthoredResolvingMarker`, fixed to a loading glint by
  ADV-BERTH-1;
- floating lamps and crosses, removed;
- a lit grey box standing in for the opening's cargo pod while its payload body is pending;
- a big flat dark slab at the Helios berth (frame `009-beat-docked.png`);
- grey cubes in the Foundry (FOUNDRY-PROPS-1).

## Build
1. **A census:** a script walks every scene on the show route and the first-hour map (via the CX-007 route bot) and
   logs every draw that is a fallback, placeholder or untextured material:
   - `MeshBasicMaterial` with no map on a prop;
   - any `*Fallback*`, `*Placeholder*` or `*Resolving*` object;
   - any prop mesh that is a unit box or octahedron.

   Output `.devshots/codex/placeholder-census.json` with the position, the owner file and a frame crop.
2. **Fix each:**
   - make the real asset resident in time (CX-004);
   - or build it with the Forge kit (the parts library in `assets/ships/parts/`);
   - or remove it if it is not content.
3. **A gate:** `placeholderDraws` on the show route, budget 0, in `backend-budgets.json`.

## Targets
| Target | Measure |
|---|---|
| The census finds 0 placeholders on the show route and in the first hour | the census |
| Every fix has a before and after crop | the receipt |

## Don'ts
- Never hide a real gameplay object to pass the census (the cargo pod is towable gameplay: make it real, never
  invisible).
