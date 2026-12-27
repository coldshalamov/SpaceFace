# Foundry gets its scuffed deck, toothed press and distant cranes

**Player gets.** The Swarm Foundry floor is riveted deck plate with gaskets, the press reads as teeth sliding through slats with live light in the gaps, and the far wall has a crane skyline instead of flat haze.

**December 26 revision.** Keep the [current flight direction](../../../design/bible/areas/art-direction.md).
The press and overhead skyline survive the earlier pass. The deck, machine sheet and low camera have new sources.

| R5 | New product | Integration owner and binding |
| --- | --- | --- |
| 1 | `background/foundry-hatch.webp` and `background/foundry-machine-trim.webp` | One gasket per floor plate. The left half of the machine sheet holds the trim islands and the full right half holds the service shutter. Preserve the mapping in `foundrySteelSheet.js`. |
| 6 | `background/foundry-press-slider-x3.webp` and `foundry-press-slats-x3.webp` | Press motion and bed, `render/arenaSets/foundrySet.js:1461` and `render/arenaSets/foundryLevelArchitecture.js:490,548–555`. Repeat U, clamp V. Use the slat faces on actual geometry with open gaps for live light. |
| 16 | `background/foundry-far-works-x3.png` and `background/foundry-clerestory.webp` | `foundryStencils.js` shows the far wall skyline overhead and the continuous upper mill behind the walls in chase. |

**Rules.** Root AGENTS.md. Products are committed (Codex Astra, 12-13, receipt .devshots/fleet/runs/AST-X3-art-masters.astra.2026-12-13T09-47-21//RECEIPT.md). Masters in art/masters/ are not shipped. Wire each product into its live owner so the player meets it on the ordinary route, delete the asset it replaces from the runtime path (keep the file only if another live reader uses it), and give every new texture correct colour space, wrap, mips (WebP/PNG: generate on upload, trilinear) and anisotropy. Look at the result: take the stills named below, open them, compare to the old frame, and fix what reads wrong (tint, scale, seams, too busy at gameplay zoom). The look is judged against the house style: neon clockwork and spray-smiley punk, riveted plate lit by neon.

**Look check:** node scripts/engine/world-stills.mjs for the Foundry rooms (before and after), opened and compared.

**Check** focused tests through own-tree for every owner touched; one still per change · tier 2 · seat Opus

**Files:** src/render/arenaSets/foundrySet.js, src/render/arenaSets/foundryLevelArchitecture.js, src/render/arenaSets/foundryStencils.js
