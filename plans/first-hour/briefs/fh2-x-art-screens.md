# The title doors, Run Over lift, legendary cards and the 47-A release wear the new art

**Player gets.** The title doors open onto painted bays, Run Over shows your hull in an empty service lift, the six legendary perks have stencil icons on their cards, and a new Adventure opens on the 47-A release panel.

**Design call** (director 12-13): wire Codex's produced art exactly where its producer says it binds:

| R5 | New product | Integration owner and binding |
| --- | --- | --- |
| 3 | `ui/generated/title/{hangar,swarm,adventure}-x3.webp` | Wall at `ui/views/menuFrames.js:30`, live mark at 74. Adventure and Swarm at `ui/orrery/titleDoorsLayouts.js:25–26,141–173`. The artwork flexes within the button. Used twice the largest desktop picture area, with room for focus zoom. Keep labels, frames and swipe live. |
| 8 | `ui/generated/run-over/service-lift-x3.webp` | Result layout at `ui/orrery/crucibleResultsLayouts.js:434,603` with the live top poster from `ui/screens/crucible.js:5235,5728`. Center the hull at 76% across and 46% down. |
| 9 | `ui/generated/legendary-x3/{48,96}/<id>.webp` | Card face at `ui/pilotCards.js:166,588`, separate power chip at 634. Resolve bare and legendary_ IDs for domino, graviton_heart, volatile_hulls, bumper_walls, chain_feeder and echo. The catalog also has second_sun, outside the six R5 designs. Keep its fallback. |
| 11 | `ui/generated/codex/entries/47a-release-x3.webp` | New Adventure embark only, `ui/loadingPresenter.js:698`. Pass the art to setScene with the live releaseDocket. Restore shares the default Adventure art, so leave that default alone. |

**Rules.** Root AGENTS.md. Products are committed (Codex Astra, 12-13, receipt .devshots/fleet/runs/AST-X3-art-masters.astra.2026-12-13T09-47-21//RECEIPT.md). Masters in art/masters/ are not shipped. Wire each product into its live owner so the player meets it on the ordinary route, delete the asset it replaces from the runtime path (keep the file only if another live reader uses it), and give every new texture correct colour space, wrap, mips (WebP/PNG: generate on upload, trilinear) and anisotropy. Look at the result: take the stills named below, open them, compare to the old frame, and fix what reads wrong (tint, scale, seams, too busy at gameplay zoom). The look is judged against the house style: neon clockwork and spray-smiley punk, riveted plate lit by neon.

**Look check:** node scripts/ui-bench.mjs --shot=title, --shot=run-over, the pilot-card and loading shots (before and after), opened; --walk every control on the screens you changed.

**Check** focused tests through own-tree for every owner touched; one still per change · tier 2 · seat Opus

**Files:** src/ui/views/menuFrames.js, src/ui/orrery/titleDoorsLayouts.js, src/ui/orrery/crucibleResultsLayouts.js, src/ui/screens/crucible.js, src/ui/pilotCards.js, src/ui/loadingPresenter.js
