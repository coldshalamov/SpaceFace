# fh2-feel-environment-foundry-hazard-markings: The Foundry marks its own danger the way a real factory does

- **Player gets:** Yellow-and-black hazard chevrons are stencilled on the plate around the press bed, the crusher bite and the furnace mouth, with a keep-clear stencil and an amber work-light that pulses in the seconds before each machine cycles. You can read where the machine will take a body before it moves.
- **Feel / skill / environment:** Feel: a working factory that tells you what is dangerous in its own painted language, with the punk spray drifting it only slightly (the odd spray tag beside a stencil, never a reskin). Skill: a new pilot reads the paint and stays clear, an expert reads the same paint as the aiming mark for a throw. Environment: the marking is the information, so a thrown hull aimed at the chevrons is an event the player authored, not a prompt.
- **Design call:**
  - Keep list (README): the Foundry stays an enclosed factory hall in worn metal and neon industrial. Polish adds to it; this job adds paint and light to plates and replaces no set piece. Judge the place by its own identity, not the concept art.
  - Advisor call 1 (rooms): "Foundry crates and walls in worn steel with stencils and spray tags (already launched)" belongs to rc.foundry-kit-art and rc.foundry-deck-art. This job owns only the danger paint at the machines and the pre-cycle light; it does not touch crates or walls.
  - Use the existing stencil atlas cells (`STENCIL_CELL`: keepClear 14, arrow 11, triangle 13, bay 10) plus diagonal chevron strips built as geometry rows in `foundryStencilRows` (no atlas edit, so this stays in the render lane). Strips ring each machine footprint at its authored size (press bed, crusher anvil radius, furnace mouth) at `STENCIL_Y`, so the floor receives them like every other stencil and contact shadows fall across them.
  - Warm light: `foundryEventLight.js` has `foundryGroundEventSpec(kind, severity)`; add a `machine_warning` kind that pours an amber pool over the footprint through the machine's warning phase (`warningS`) and ends at the surge. It is a floor-event sprite from the existing pool (cap 48), never a new dynamic light.
  - No drawn rings: strips are chevron rectangles on the plate, not circles. `MAX_SMILEY_TAGS` (3) stays.
- **Build:**
  1. Read the machine footprints from the same hall data the sim reads (`foundryHall.js`, `foundryArenaPlan.js`) so paint and kill zone cannot disagree; export one `machineFootprints(plan)` helper next to `foundryStencilRows`.
  2. Add chevron rows (two-tone and worn: alpha and dirt variation from a seeded hash of the row index; reuse the plate grime multiply the other stencils use) and a keep-clear stencil at the entry edge of each footprint.
  3. Add the `machine_warning` event light and call it from the existing machine warning hook in `foundrySet.js` (the place the shutter bar and crusher jaw motion read the cycle).
  4. Shoot stills with `scripts/engine/world-stills.mjs` (Foundry, round 12 at t700, and the press shop) or `node scripts/ui-bench.mjs --shot=<id>` where a Foundry still exists. Open the PNGs, fix what you see, and put before and after in the report.
- **Files:** `src/render/arenaSets/foundryStencils.js`, `src/render/arenaSets/foundrySet.js`, `src/render/arenaSets/foundryEventLight.js`. Read only: `src/data/foundryHall.js`, `src/data/foundryArenaPlan.js`, `design/frontend/STATION_STANDARD.md`, `docs/UI_VISUAL_ITERATION.md`. **Lane:** render
- **Deletes:** Any ad hoc hazard stripe or machine-edge decal the stills show duplicating these (named in the report).
- **Done means on:** The press shop, crusher and furnace carry painted danger marks in every Swarm run in the Foundry, lit amber before each cycle. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node scripts/engine/world-stills.mjs (Foundry press shop and furnace stills), open and judge the PNGs; node --test on the foundry stencil and arena-set tests (git grep -l foundryStencils -- test). Never a game boot.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
