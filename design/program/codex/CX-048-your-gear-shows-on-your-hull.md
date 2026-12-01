# CX-048: Your gear shows on your hull, with your kill tally and your scars

Chunk: F/H · Wave 5 · Owners: hull rendering (the Forge parts library `src/render/partsLibrary.js`, hardpoints), the
loadout data, and CX-038's decals

## The owner's words (01 §5)
"The same gun, ten hours later, is yours: it shows on your hull, it has your kill tally, and it changes how the open
world treats you."

## Build
1. **Hardpoint meshes:** each gun family has a mounted mesh, from the parts library or built with the Forge kit, that
   appears at the hull's hardpoints when equipped. Heads (CX-029) show at the Line emitter.
2. **Kill tallies:** each equipped gun keeps a kill count (saved). At 10, 50, 100 and 500 kills a tally mark appears
   on the gun mesh (a small decal row of stencil ticks).
3. **Scars:** hull damage leaves persistent scorch and dent decals that fade only on a full repair at a shipyard (a
   choice: the shipyard offers `Keep the scars` as a free option).
4. **Reputation:** factions react to equipped notorious gear: a rival's gun equipped (CX-038) makes that faction's
   pilots flee at first contact 30% of the time.

## Targets
| Target | Measure |
|---|---|
| Every gun family has a mounted mesh, visible in the shipyard and in flight | the frames per family |
| Tallies persist across saves | the migration test |
| Mounted gear does not change the hull's silhouette class (CX-047's IoU stays under the threshold) | the test |

## Don'ts
- No gear that floats off the hull. Everything sits on a hardpoint.
