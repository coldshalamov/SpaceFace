# fh2-look-bodies-rock-solid-placeholder: A rock is always a solid lit rock with a lit edge, never a see-through ghost

- **Player gets:** Every rock you meet, including one drawn in the first frames before its surface maps arrive, is an opaque lit stone with a visible dark side and a warm lit edge. No navy glassy limb, no half-transparent rim, no brown lump.
- **Feel / skill / environment:** Feel: the mass in the room is solid. Skill: you judge what you can rope and throw from a rock's silhouette and shaded side. Environment: rocks are the weapon, so a ghost rock that looks like nothing is a lie about what is throwable.
- **Design call:**
  - Advisor call 2 (look): "Rocks: the ghost-limb facet bug is fixed now." Merged job: this also carries the Adventure loose-rock lit edge, so the limb is deleted once and the edge is added once (one idea, one change); fh2-look-bodies-adventure-loose-rock-read is deleted. Themed rocks per arena are fh2-look-world-arena-rock-themes (after the cut).
  - Cause, from the code: rockTriplanar.js sets slot.limb = 1 for any family whose maps have not decoded (refreshSlotOn, line ~86) and the shader then adds only an emissive grazing term (~line 339-343) on top of a white placeholder albedo that sfTpFlatColor tints: a dark body with a lit rim and nothing between, which reads as glass.
  - Fix: delete the limb path. A not-ready family draws as solid rock using its family flat colour (ROCK_TRIPLANAR_FAMILIES[x].flat) lit by the normal pipeline, fully opaque and depth-writing. When maps arrive the surface detail replaces the flat colour in place; no fade, no second draw.
  - Lit edge, one term: the warm edge is produced by the scene lights through the existing sfTpRim term (lit by lights, no emissive add): raise sfTpFloor to 0.10 and sfTpRim to [0.35, 0.2, 0.08] on the silicate and metallic_ore specs. Nothing is emissive.
  - Facets: the hard facet look comes from the far LOD geometry owned by rc.rocks-instances; this job does not touch geometry.
- **Build:**
1. rockTriplanar.js: remove the sfTpLimb uniform, slot.limb, the limb branch and refreshSlotOn's mention.
2. Make the sfTpOn == 0 path apply sfTpFlatColor as albedo, keep sfTpRim, floor and AO terms, force diffuse alpha 1; material transparent false, depthWrite true.
3. Update ROCK_TRIPLANAR_FAMILIES floor and rim as above.
4. Extend test/rock-triplanar-material-sharing.test.mjs: a never-ready slot compiles the same program as a ready one, has no limb uniform, is opaque; the silicate and ore specs carry the new floor and rim.
5. Open adv-helios-traffic-t800 and foundry-r1-t900 stills; find a rock at the edge of the frame and confirm a shaded side and a lit edge, no glass rim.
- **Files:** src/render/rockTriplanar.js, test/rock-triplanar-material-sharing.test.mjs. **Lane:** render
- **Deletes:** The sfTpLimb uniform, slot.limb and the emissive-only limb branch; the separate loose-rock job.
- **Done means on:** Always on for every rock in every place; no switch.
- **Check:** node --test test/rock-triplanar-material-sharing.test.mjs; world-stills adv-helios-traffic-t800 and foundry-r1-t900, opened.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 0
