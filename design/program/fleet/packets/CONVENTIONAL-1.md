# CONVENTIONAL-1 — convert the unconventional parts so professional tools apply

Seat: Claude (Fable) or Neon. Read-and-design packet (no src edits). Read AGENTS.md, design/overhaul/21_ONE_OWNER_PLAN.md
(the measured frame split and symptom table) and the RENDER-CORE-0 receipt when it lands
(.devshots/fleet/runs/RENDER-CORE-0.neon2.*/RECEIPT.md). Fill the "technique / open-source reference" and candidate-choice sections of design/overhaul/22_UNIFIED_SYSTEMS.md
(the spec of the ten unified systems) and commit it by exact path. Note: instancing by kind buys little in this game
(only 8 of 157 draws repeat geometry+material; 114 distinct materials) — discount any savings that assume it. Never `git log -S/-G --all`.

## Owner (2026-11-29)
"If there is not an obvious solution, it's because much of this game was hacked together with unconventional
methods, and this invalidates us from being able to use the conventional tools... but you could solve that problem
too by converting it." "I'm fully supportive of cannibalizing people's open source work if it contains solutions —
there are tons of open source game repos." "In the set of all possible solutions find the one closest to optimal
with preferably less than an extreme amount of work." The game should look beautiful (not photoreal) and play tight.

## Deliver
1. **Inventory of home-grown machinery** in the frame path and what conventional tool or technique it blocks or
   duplicates. Examples to check:
   - the canonical material/program cache and ~84 onBeforeCompile hooks vs standard three.js materials
     (MeshStandard/Physical with maps, or NodeMaterial);
   - the custom render-package pipeline and its CPU-detach/residency/admission layers vs the standard
     GLTFLoader + KTX2 + meshopt + a LoadingManager preload of the run's cast;
   - per-entity view sync, representative actors and mesh rebinding vs a flat entity table driving instance attributes;
   - the custom bloom/post chain vs pmndrs `postprocessing`;
   - vfx.js (16k lines) vs three.quarks (already a dependency);
   - the DOM HUD vs a canvas/WebGL HUD layer;
   - the sim→main mirror/journal/ACK transport vs one snapshot feed.
   For each: lines of code, measured ms (from the plan's split), and the conventional replacement.
2. **Open-source references:** for each owner in doc 21, one or two open-source engines or games and the
   specific technique to adopt. PlayCanvas engine (batching, GPU particles, asset preload), Babylon.js
   (thin instances, GPU particles, asset containers), three.js examples, pmndrs projects, three.quarks,
   @three.ez/instanced-mesh, and open-source three.js games. Read the actual source (web fetch is fine).
   Name the file and the idea. Code may be copied where the license allows; record the license.
3. **The candidate set and the choice:**
   - (a) keep three.js and convert the home-grown layers to conventional usage;
   - (b) switch the render layer to Babylon.js or PlayCanvas;
   - (c) three.js WebGPURenderer with TSL;
   - (d) a whole-engine port (the repo has a Godot comparison slice: scripts/runtime-engine-comparison/).
   For each: the work in sessions, what it fixes from the symptom table, the risk, and what it costs the
   existing content (ships, materials, Nocturne look, saves, sim). Use hard math from the measured split.
   Pick the closest-to-optimal with less than extreme work, and say why the others lose.
4. **The conversion program:** ordered packets with gates (per doc 21's owners), sized in sessions, with
   the deletion ledger extended. Include the visual bar: what "beautiful for what it is" needs from the
   render core (native resolution, consistent materials, bloom that reads, particles that read).
