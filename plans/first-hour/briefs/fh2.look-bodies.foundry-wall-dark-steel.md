# fh2-look-bodies-foundry-wall-dark-steel: The Foundry walls draw as dark worn steel, not pale slabs

- **Player gets:** The hall's walls and wall banks read as dark bolted steel with a rust-brown foot and a yellow edge band, so hulls, rocks and the lit deck stand out against them and the room feels like an enclosed factory.
- **Feel / skill / environment:** Feel: a heavy, dark working hall lit by furnace light. Skill: a pilot reads the wall line against the floor and judges a bank shot off it. Environment: walls are the surface rocks and enemies are thrown into, so their edge must be legible at every zoom.
- **Design call:**
  - Advisor call 2: "Foundry: fix what exists and never rebuild props. The walls draw dark steel." Dossier 02 weak 2: frames show pale beige slabs; the comment block at foundrySet.js ~1088 says the cause is "still to be found".
  - Cause, from reading the code: the wall bank mesh "Foundry bank foundations" is built with instance colours (0x484d51 body, 0x6a6862 panels, 0x70573c foot, 0xb18a41 hazard edge, foundrySet.js ~1633-1639) but the stored-light swap at ~1375 gives every steel object the plain structure material, which has no instanceTint. Only the machinery mesh is given the instanceTint program (~1386). The walls therefore ignore their own colours and draw white times the worn-steel map (mix 0.66..1.22), which is the pale slab. This is the whole bug; it is not the triplanar patch.
  - Fix: give the wall bank mesh the same makeFoundryStoredLightMaterial(steel, storedLight, { wornSteel, instanceTint: true }) program as the machinery, and fill the wall rows' instanceColor lane with the authored hexes. Do not touch geometry, heights, solids or the machinery colour lane.
- **Build:**
1. In the foundrySet.js stored-light block (~1360-1400) build one shared instance-tint structure material and assign it to the object named "Foundry bank foundations" and to "Foundry blast door leaves" and "Foundry press rams" if they also carry set colours; keep plain structure for the rest.
2. Make sure setBankBlock rows mark walls.instanceColor.needsUpdate when banks change, and that the machinery billet-range fill-with-1 loop is not applied to the wall mesh.
3. Delete the stale comment about the unfound triplanar interaction; replace it with two lines saying the walls use the instance-tint stored-light program.
4. Add test/foundry-wall-tint.test.mjs: build the set with the existing test harness used by test/foundry-stencils.test.mjs, assert the wall bank mesh material program key contains "instance-tint" and that a sampled wall instance colour is not 0xffffff.
5. Open the foundry-r1-t900 and boss-iron-maw-t800 stills (node scripts/engine/world-stills.mjs show <id>) and confirm wall faces are darker than the lit deck pools and the edge band still reads.
- **Files:** src/render/arenaSets/foundrySet.js, src/render/arenaSets/foundryStoredLightMaterial.js, test/foundry-wall-tint.test.mjs. **Lane:** render
- **Deletes:** The "still to be found" probe comment and the plain-structure assignment for the wall bank mesh.
- **Done means on:** Always on in every Foundry round and boss; no switch.
- **Check:** node --test test/foundry-wall-tint.test.mjs test/foundry-stencils.test.mjs; node scripts/engine/world-stills.mjs show foundry-r1-t900 and boss-iron-maw-t800, open both PNGs.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 0
