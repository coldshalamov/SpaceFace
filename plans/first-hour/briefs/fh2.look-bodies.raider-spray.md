# fh2-look-bodies-raider-spray: Outlaw raiders wear the crews' tag and scratch tallies

- **Player gets:** Pirate hulls carry a sprayed grin and tally scratches.
- **Feel / skill / environment:** Feel: punk drift on the bad guys. Skill: faction tells. Environment: spray on metal.
- **Design call:**
  - Dossier decision 2C: player and raiders spray; civil stays clean. NPC-only stencil style reach_tag, not in the player SHIP_DECALS picker; mapped through PAINT_PROFILES pirate and smuggler decal.
  - The sprayed grin is the same atlas smiley cell the Hitch mark uses (src/render/smileyMark.js from hitch-bold-mark); no second grin is drawn.
- **Build:**
1. Add style to illustratedStencils.js.
2. Set PAINT_PROFILES pirate decal.
3. Test.
- **Files:** src/render/illustratedStencils.js, src/data/palettes.js, test/faction-stencil-identity.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on.
- **Check:** node --test test/faction-stencil-identity.test.mjs.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-wear-by-class, fh2-look-bodies-hitch-bold-mark
- **Wave:** 2
