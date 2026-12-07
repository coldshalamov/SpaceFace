# RESEARCH-NEON-RENDER (read-only research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; Rapier3d WASM in places; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is being written to .devshots/codex/deep-review/ (readers/, census/, journeys/, research/): skim what is there for your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Your area: the RENDER side. Write the genius spec for how SpaceFace should render, and compare it to what src/render (renderer.js is 41,000 lines; partsLibrary.js 21,000; vfx.js 19,000; visualFactory.js; the readiness/residency/admission/precompile modules) does today. Cover: WebGL2 vs WebGPU (three WebGPURenderer + TSL) for Electron desktop, the owner's Intel integrated laptop GPU and iPhone-class phones; one render table fed by the simulation; instancing and batching for every dynamic body; culling and LOD; zero pop-in (every look prepared and every shader program compiled before a level opens, behind the loading screen); the neon-industrial look (PBR, IBL, emissive, bloom, tone mapping AgX vs ACES, anti-aliasing, temporal stability); VFX budgets; draw-call and frame budgets per tier. For each: today (file:line), optimal, the port steps, what gets deleted.

Write the result to .devshots/codex/deep-review/research/neon-render.md and a short RECEIPT.md.

Changes: none (research only).
Number: one research file with today-vs-optimal and port steps for every render system listed.
Budget: 150 minutes.
