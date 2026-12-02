# CX-164: Home. Your first yard grows a hangar where your hulls wait and a trophy wall that remembers every fight

Chunk: F/E · Wave 6 (after CX-033, CX-048, CX-163) · Owners: the asteroid works (a new building, the Hangar), the hull
ownership data, and the trophy items (CX-163 signature items, CX-038 rival scars, CX-105 incidents)

## The creative call (the protocol)
1. **Contextualize.** The owner's vision is ownership, like GTA Vice City's businesses: "you're stacking money... in
   the service of combat". Owning things should be *visible*, and somewhere you come home to.
2. **Diverge.**
   - (A) a hangar holding owned hulls;
   - (B) a trophy wall of boss parts;
   - (C) a crew of workers at your yard;
   - (D) a yard radio station;
   - (E) a memorial for wingmen.
3. **Cross-pollinate.**
   - A+B: the Hangar's back wall is the trophy wall, so every visit shows your history.
   - C+D: your yard's drones and staff speak on your own channel (a few lines from COPY).
4. **Amplify.** **The trophies are physical.** Iron Maw's plate is a 2 t body bolted to the wall. In a raid on your
   yard (CX-034), you can rip a trophy off the wall with the Line and throw it at the raiders. Your history is
   ammunition.
5. **Anchor.** The Batcave's trophy room, Mass Effect's Normandy cabin, and GTA's owned properties.

## Build
1. **The Hangar building** (CX-033 rules: on dirt, needs power, costs 40,000 cr per CX-122). It appears on the rock
   (CX-152) as a large lit door in the rock face.
2. **Docking at your yard** opens the Hangar screen (the station layout, CX-146 style). It has:
   - **Hulls:** your owned hulls on stands, `Fly this` to switch;
   - **Trophies:** the wall (a 3D view of the wall with items);
   - **Yard:** a summary (income, storage, drones).
3. **Trophies:** each CX-163 signature item, each settled rival's scarred plate (CX-038), and the Forge ledger if you
   kept it (CX-142). Each sits on the wall as a physical body. During raids at this yard they are latchable.
4. **Yard channel lines** (exact; add them to COPY.md): `Yard's quiet. Drones running.`, `Storage near full.`, and
   `Welcome home.` (on docking after 1+ in-game day away).

## Targets
Tests:
- the Hangar's rules;
- switching hulls;
- trophies appear when earned;
- a trophy is latchable and throwable in a raid at the yard;
- a raid bot uses one in ≥ 1 of 5 raids.

A filmstrip of the trophy wall with 3 trophies.

## Don'ts
- No decorating UI (no furniture placement). Trophies have fixed slots, in the order earned.
