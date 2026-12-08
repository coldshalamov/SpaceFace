# fh2-look-bodies-hitch-bold-mark: The Hitch wears one bold X-eyed grin you can read from the chase camera

- **Player gets:** A big sprayed grin with X eyes sits on the Hitch's aft deck, readable in Swarm chase view and larger in Adventure, always there. Close up you still read the fine DIE LAUGHING lettering beside it.
- **Feel / skill / environment:** Feel: a ship with a punchline (an X-eyed grin is dying laughing, the Hitch's own joke, and the same X-eyed spray as the crews' tag). Skill: it is the one fixed mark; earned tags sit elsewhere and pile up around it as the pilot's history. Environment: it is paint on a lit hull, so engines, sparks and sodium light play across it.
- **Design call:**
  - Advisor call 2 (look): "DIE LAUGHING: fine lettering stays for close views, plus one bold Hitch mark that reads at play zoom." Dossier 02 decision 1 option B. The owner (12-08): the specific stencil is less important than "cool and unique styling", so the bold mark is the grin, not bigger lettering that cannot be read at 3 to 5 px.
  - ONE art source: the grin is the smiley cell of the Foundry stencil atlas (assets/background/foundry-stencils-v1.png, STENCIL_CELL.smiley in foundryStencils.js), the same art as the crews' tag. A new tiny module src/render/smileyMark.js exposes `smileyCellRect()` and `drawSmileyCell(ctx, cx, cy, diameter, tint)` (drawImage of that cell, tinted bone white 0xE8E2CC, plus a 6% overspray fringe). No second hand-drawn grin exists; foundryStencils.js imports the cell rect from it. The grin's hull sheet is built at hull admission after the atlas image has decoded (admission is already async), never per frame.
  - Size is fixed in hull-space proportion: diameter 0.15 of the sheet span, placed on the aft dorsal deck at sheet u 0.30 (+u is the nose), v 0.46, so it scales with the hull and zoom. Target: at least 12 px across at the shipped Swarm zoom, judged on the foundry-r1-t900 still AFTER fh2-look-bodies-swarm-base-zoom lands. If it is under 12 px there, raise the fraction to 0.18 in the same change.
  - Cost: the personal layer is composited into the hull's existing 1024 stencil sheet, cached under `${decalId}+hitch`; that is at most nine extra 1024 sheets (one per decal, about 4 MB each, 36 MB worst case, only the owned decal is ever built in a run, so one in practice), built at admission and rebuilt only when paint changes, never per frame. The chosen decal drawer is clipped away from the aft panel rect (u 0.14 to 0.46, v 0.34 to 0.66). The personal layer ignores the wear fade; only paint wear touches it.
  - Applies to the player's own Kestrel only (kestrelWearsPersonalMark(palette) true after the never-hidden job). Never on NPC hulls.
  - The remaining decal-id gate on the nose art (pal.decalId === "borrowed_time" in visualFactory.js) is a different function and is deleted by hitch-ghost-and-deed-panel, which depends on this job and lands in the same wave; the kestrelWearsPersonalMark gate is already gone via never-hidden. No existing still id is added: use foundry-r1-t900 (the Hitch is in it).
- **Build:**
1. Create src/render/smileyMark.js; point foundryStencils.js at its cell-rect export (no behaviour change there).
2. src/render/illustratedStencils.js: add an optional `{ personal: "hitch" }` arg to stencilSheetFor and stencilPayloadFor; composite order is decal drawer (clipped) then the grin via drawSmileyCell; strength 1 for the personal layer regardless of wear.
3. Find the callers of stencilPayloadFor (git grep) in partsLibrary.js and illustratedSurface.js and pass personal: "hitch" when kestrelWearsPersonalMark(palette) is true.
4. Extend test/hull-stencil-decals.test.mjs: payload key differs with the personal layer; the sheet has opaque ink inside the aft panel rect and none of the decal's ink inside it; NPC palettes get no personal layer; the grin's diameter is 0.15 of the sheet span.
5. Shoot foundry-r1-t900 and a Shipworks bench shot, open both PNGs, measure the grin's width.
- **Files:** src/render/smileyMark.js, src/render/arenaSets/foundryStencils.js, src/render/illustratedStencils.js, src/render/illustratedSurface.js, src/render/partsLibrary.js, test/hull-stencil-decals.test.mjs. **Lane:** render
- **Deletes:** Foundry-only ownership of the smiley cell rect (now one shared export); nothing else is left behind.
- **Done means on:** Always on for the player's Hitch in every mode; the starter Hitch wears it from the first frame.
- **Check:** node --test test/hull-stencil-decals.test.mjs test/kestrel-hero-marking.test.mjs test/foundry-stencils.test.mjs through own-tree; world-stills foundry-r1-t900 opened and measured; Shipworks bench shot opened.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-hitch-mark-never-hidden
- **Wave:** 1
