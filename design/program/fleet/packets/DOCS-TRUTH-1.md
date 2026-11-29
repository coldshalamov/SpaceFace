# DOCS-TRUTH-1 — make the plan documents tell the truth (docs only)

Seat: DeepSeek (cursor). Docs only: edit ONLY the markdown files named below. Commit when done (stage
exact paths only, never `git add -A`). Write RECEIPT.md in your run folder listing every edit.

The owner's rule (AGENTS.md): nothing may tell an agent to wait, hold, park, queue or ask before landing
working code; and agents must not chase proxy numbers. Several docs still do. Do exactly this:

1. Delete or rewrite as plain facts (no orders) the wait/hold/queue instructions at:
   design/overhaul/12_PIPELINE.md lines ~137-151 ("Queued behind", "To open when"), ~179 ("Before
   landing..."), ~191 ("Hold"); build_map.md ~71, ~390, ~608 (stage-two chunks wait for a gate), ~584
   (owner art-approval gate blocks asset production); design/overhaul/17_AGENTIC_CAMPAIGN.md ~45;
   design/program/INFERENCE_IDEAS.md ~17, ~32, ~48-49; design/program/INFERENCE_LANES.md ~121;
   design/program/INFERENCE_PLANTS.md ~9; design/program/MODEL_STOCKTAKE.md ~130;
   design/program/MODEL_STOCKTAKE_PLAN.md ~91; design/reference-sector/SECTOR_IDENTITY_SHEETS.md ~16,
   ~233; design/alien-ecology-program/09_VERTICAL_SLICE.md ~332;
   design/depth-program/research/verified/implementation_pipeline.md ~39;
   design/program/ASTEROID_WORKS_ART_CAMPAIGN.md ~22; design/perf/PERF_OPTION_SPACE.md ~332.
   Line numbers are approximate; find the sentence. Keep any FACT the sentence carries.
2. Remove these proxy targets (replace with the intent, e.g. "the player chooses the first fight"):
   build_map.md ~131 (first contact within 2 minutes of New Game, recurring every 3-5 minutes),
   ~261 (expedition offers inside a minute), ~291 (sector law nameable within 60 s);
   design/overhaul/04_SWARM.md ~184, ~191 (first throw within 15 s).
3. In build_map.md, mark as LANDED (with the commit short hash from `git log --oneline --since=2026-11-24`)
   each of these rows if git log shows it landed: B.1, B.3, B.4, B.5, T6, T11, T12, T15, C.5, D.2, D.3,
   F.3, I.1. If you cannot find a commit for one, leave it and say so in the receipt.
4. In design/overhaul/07_LOOK_AND_LIGHT.md and 01_THE_GAME.md section 6, add the owner's ruling: no
   rings around ships, targets, bosses or minimap glyphs (he hates "Sonic rings"); effects are force
   made visible on surfaces. Replace "rings" in the effect-shapes list with "shockwaves on surfaces".
Do not rewrite anything else.
