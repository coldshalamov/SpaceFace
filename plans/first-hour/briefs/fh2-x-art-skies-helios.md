# Helios and Cryo get their own skies; the Helios dock and rescue rock get real surfaces

**Player gets.** Helios reads gold-green at the edge of the sky, Cryo reads split ice, the Helios dock shoulder is hazard-striped plate, and the rescue rock is pale fractured silicate you can pick out from ordinary rock.

**Design call** (director 12-13): wire Codex's produced art exactly where its producer says it binds:

| R5 | New product | Integration owner and binding |
| --- | --- | --- |
| 2 | `background/helios-dock-shoulder-x3.webp` | Harbor, `render/harbourUnderlay.js:214–223,324,445`. Use valid shoulder UVs and retain the vertex tint. The zero-filled UV fallback needs coordinates before taking this strip. |
| 5 | `ships/release/surfaces/common-rock/rescue_{basecolor,normal,orm}-x3.webp` and appended `.ktx2` | Rescue identity from `runtime/adventureRockRecipes.js:13–23`. Carry the rescue key to the pooled surface choice at `render/rockSurfaceLibrary.js:6,61,94`. The sibling lookup is `render/textureBank.js:72`. Keep the standard rock set for other bodies. |
| 10 | `background/helios-amber-estuary-x3.png` and appended `.ktx2` | Helios accent, `data/sectorVisualProfiles.js:56`, `render/deepSkyPlates.js:36–38,262`. Leave orbital void as base. Replicated the final three rows for four-pixel block alignment using the world texture convention. |
| 14 | `background/deep-sky/sky-cryo-ice-shelf-x3.png` and appended `.ktx2` | Cryo room base at `render/deepSkyPlates.js:35`, `render/look.js:39`, `render/renderer.js:26810` in _applySectorLook. Clear any warm accent even on same-sector room changes. Both skies fade over the outer 8.5% to RGB 5,8,14. Clamp both axes. |

**Rules.** Root AGENTS.md. Products are committed (Codex Astra, 12-13, receipt .devshots/fleet/runs/AST-X3-art-masters.astra.2026-12-13T09-47-21//RECEIPT.md). Masters in art/masters/ are not shipped. Wire each product into its live owner so the player meets it on the ordinary route, delete the asset it replaces from the runtime path (keep the file only if another live reader uses it), and give every new texture correct colour space, wrap, mips (WebP/PNG: generate on upload, trilinear) and anisotropy. Look at the result: take the stills named below, open them, compare to the old frame, and fix what reads wrong (tint, scale, seams, too busy at gameplay zoom). The look is judged against the house style: neon clockwork and spray-smiley punk, riveted plate lit by neon.

**Look check:** world-stills for Helios harbour, the rescue rock and a Cryo room (before and after), opened and compared.

**Check** focused tests through own-tree for every owner touched; one still per change · tier 2 · seat Opus

**Files:** src/render/deepSkyPlates.js, src/data/sectorVisualProfiles.js, src/render/look.js, src/render/renderer.js (_applySectorLook only), src/render/harbourUnderlay.js, src/render/rockSurfaceLibrary.js, src/render/textureBank.js, src/runtime/adventureRockRecipes.js
