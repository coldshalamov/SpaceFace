# fh2-look-bodies-foundry-crew-tag-wall: The crews leave one big sprayed grin on the Foundry wall, two on the deck

- **Player gets:** Above the gate a big magenta X-eyed grin is sprayed on the dark wall; two more mark the deck beside pillars. Three in the whole hall.
- **Feel / skill / environment:** Feel: someone lives and works here and has an attitude. Skill: none; it is a landmark you navigate by. Environment: tags sit on the room's own surfaces, hand-made and sparse.
- **Design call:**
  - Advisor call 2 (voice): "The punk mark is the crews' X-eyed tag, two or three per place, never on HUD chrome." Today MAX_SMILEY_TAGS is 3 on the deck (foundryStencils.js:25, loop at ~103); the hall total stays 3 after this job: 2 on the deck, 1 on the wall. The deck-tag count today is 3, so exactly one deck tag is removed.
  - One art source: the wall tag uses the same atlas smiley cell (STENCIL_CELL.smiley) that the Hitch's bold mark reads through src/render/smileyMark.js. This job does not draw a grin; it only places the existing cell. It depends on hitch-bold-mark because that job edits foundryStencils.js first.
  - Wall tag: 90 WU, magenta spray, a vertical quad flush with the north wall face at 45% wall height, hash32-placed above the gate. No new atlas cell.
- **Build:**
1. foundryStencils.js: MAX_SMILEY_TAGS to 2 on deck; add wall rows with a vertical orientation to buildFoundryStencilGeometry (same mesh, one draw).
2. Update test/foundry-stencils.test.mjs for 2 deck plus 1 wall and a hash-stable position.
3. Open foundry-r1-t100 and look for the wall tag.
- **Files:** src/render/arenaSets/foundryStencils.js, src/render/arenaSets/foundrySet.js, test/foundry-stencils.test.mjs. **Lane:** render
- **Deletes:** The third deck tag.
- **Done means on:** Always on in the Foundry.
- **Check:** node --test test/foundry-stencils.test.mjs; world-stills show foundry-r1-t100, opened.
- **Budget:** 65 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-foundry-wall-dark-steel, fh2-look-bodies-hitch-bold-mark
- **Wave:** 1
