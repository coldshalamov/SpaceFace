# Foundry gets its scuffed deck, toothed press and distant cranes

**Player gets.** The Swarm Foundry floor is riveted deck plate with gaskets, the press reads as teeth sliding through slats with live light in the gaps, and the far wall has a crane skyline instead of flat haze.

**Design call** (director 12-13): wire Codex's produced art exactly where its producer says it binds:

| R5 | New product | Integration owner and binding |
| --- | --- | --- |
| 1 | `background/foundry-deck-x3.webp` | Foundry floor, `render/arenaSets/foundrySet.js:1283–1296`. One gasket per deck plate. Keep original cold-rolled steel on all three structure reads of floor.map at 1574, 1595 and 1610. |
| 6 | `background/foundry-press-slider-x3.webp` and `foundry-press-slats-x3.webp` | Press motion and bed, `render/arenaSets/foundrySet.js:1461` and `render/arenaSets/foundryLevelArchitecture.js:490,548–555`. Repeat U, clamp V. Use the slat faces on actual geometry with open gaps for live light. |
| 16 | `background/foundry-far-works-x3.png` | Distant works only in `render/arenaSets/foundryStencils.js:445,470`. Preserve haze, near gantries and round tint. The PNG is upright, with the base on the bottom row. |

**Rules.** Root AGENTS.md. Products are committed (Codex Astra, 12-13, receipt .devshots/fleet/runs/AST-X3-art-masters.astra.2026-12-13T09-47-21//RECEIPT.md). Masters in art/masters/ are not shipped. Wire each product into its live owner so the player meets it on the ordinary route, delete the asset it replaces from the runtime path (keep the file only if another live reader uses it), and give every new texture correct colour space, wrap, mips (WebP/PNG: generate on upload, trilinear) and anisotropy. Look at the result: take the stills named below, open them, compare to the old frame, and fix what reads wrong (tint, scale, seams, too busy at gameplay zoom). The look is judged against the house style: neon clockwork and spray-smiley punk, riveted plate lit by neon.

**Look check:** node scripts/engine/world-stills.mjs for the Foundry rooms (before and after), opened and compared.

**Check** focused tests through own-tree for every owner touched; one still per change · tier 2 · seat Opus

**Files:** src/render/arenaSets/foundrySet.js, src/render/arenaSets/foundryLevelArchitecture.js, src/render/arenaSets/foundryStencils.js
