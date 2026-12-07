<!-- LIFETIME: VOLATILE -->
> **HISTORY — not a source of work.** Superseded (2026-11-27): work is planned on `build_map.md` (chunks) and dispatched
> through the INFERENCE board (`design/program/INFERENCE_LANES.md`) or a fleet packet;
> `design/overhaul/12_PIPELINE.md` owns status. Read for background only.

# Copy-ready prompts for SpaceFace agents

```yaml
refreshed: 2026-08-09
baseCommit: 8b7b1d3b26181fdc38325a63f5e9d85574bf321b
expiresAfterCommits: 10
expiresAfterDays: 2
```

These prompts are intentionally plain. The agent obtains technical detail from the canonical map,
live board, queue row, packet, code owners, and tests. Give one prompt to one thread. A thread finishes
one task and stops; it does not start an open-ended campaign.

## Prompt A0 — INFERENCE (think, complete, rotate)

Copy `INFERENCE_GOAL.txt` as the whole prompt. Do not paraphrase.

```text
INFERENCE
```

That is the default: five units. Look at play. Infer a real weakness.
Complete it. Rotate to a different kind. Detect is a hint, not a pick list.
Or `INFERENCE 8`, `INFERENCE 3 MISSIONS`, `INFERENCE 5 NPCS`, etc.
Then paste the contents of `design/program/INFERENCE_GOAL.txt`.

## Prompt L — a finish lane (open-ended area ownership)

The unit is a lane from [`FINISH_LANES.md`](./FINISH_LANES.md), not a queue leaf.

```text
LANE <name> — read design/program/FINISH_LANES.md, your lane's brief, and the law it inherits.
Then play your area on the default route at the shipping camera before touching code and write
down everything that falls short of the lane's bar — including what no packet names. The lane's
named work is the known checklist; your review finds the rest. Work both in the order that makes
the area converge fastest. Iterate like a developer: play your own changes, judge them, fix what
you would not ship. Close the lane's queue units as you land them, run the checks that cover each
landing's real failure modes, commit only your files by pathspec, and report in build_map §1.4
words. The lane is done when its checklist is clear AND a stranger would call the area finished.
Defects outside your files follow AGENTS.md §7 — fix small, subagent medium, one ledger row for
big. Do not stop at a green check while the area still plays wonky.
```

Lane names: `THE MACHINE` · `THE HAND` · `THE FIGHT` · `THE WORLD` · `THE LONG GAME` ·
`THE PICTURE` · `THE INSTRUMENT` · `THE EAR` · `THE RELEASE`.

## Prompt A0-IF — INFERENCE for undesigned moments

Copy `INFERENCE_INTENTIONAL_FUN_GOAL.txt` as the whole prompt. Do not paraphrase.

```text
INFERENCE 5 INTENTIONAL
```

Then paste the contents of `design/program/INFERENCE_INTENTIONAL_FUN_GOAL.txt`.

## Prompt A0-H — orphan harvest / unused models / leftover agent copies

Copy `ORPHAN_HARVEST_GOAL.txt` as the whole prompt. Do not paraphrase. The
playbook and ledger it names are mandatory.

```text
This is a campaign: harvest leftover agent work and unused models into the live game. Do not use INFERENCE. Do not stop after one unit.

Law: design/program/ORPHAN_HARVEST_PLAYBOOK.md. Follow it for classify, review, merge, finish, wire, plan updates, and cleanup. The running board is design/program/ORPHAN_HARVEST_LEDGER.md.

Mission:
1. Mine C:\sf-agents and leftover branches. Mark each copy done, near-done, partial, superseded, or junk. Merge only done work, or near-done work after you finish its one missing seam. Checkpoint everything else so it cannot rot. Port onto current master owners. Do not merge a branch wholesale.
2. Review unused models in the main project. First model unit: rebuild the compressed Hitch the player actually flies from the later polish that was left off the release copy. Never paste uncompressed source over that release. Then other unused ships, traffic, markings, and Ceres props. Polish if they are still wonky. Wire only what beats live and is not broken. A clay tube with boxes does not ship.
3. After every unit, update the ledger and the owning plan or queue row.

One unit at a time in the main checkout. Do not create worktrees. Classify, finish a near-done seam if there is one, run ONE subagent review panel and ONE focused proof, then MERGE, CHECKPOINT, DROP, or ADAPT. Never merge half-done or failing work. Never re-review the same hash. Never rerun the same failing check unchanged. If the first repair pass is not merge-safe, checkpoint and take the next unit.

Commit and push each merged unit on the current branch by name. Do not delete a copy until its ledger row exists and every port from it is pushed.

Keep going until every known copy and unused model has a ledger row, every MERGE is on the main line, every near-done item is finished or honestly checkpointed with a next action, and DROP copies are safe to delete.

RESULT: DONE only when no finished work remains only on an orphan copy and the ledger is complete.
```

## Prompt A0-I — 3D stocktake (research the shelf, write the A-list plan)

Copy `MODEL_STOCKTAKE_GOAL.txt` as the whole prompt. Do not paraphrase. The law
file it names is mandatory. This session inventories and plans. It does not model.

```text
This is a research campaign: audit every 3D thing the player can see, start from the models we already have, and write the plan that gets the picture to one A-list manufactured world. Do not use INFERENCE. Do not model. Do not wire. Do not stop after a catalog dump.

Law: design/program/MODEL_STOCKTAKE.md. Follow it for truth sources, how to count, verdicts, efficiency order, artifacts, and bans. Copy this file as the whole prompt. Do not paraphrase.

Bar: Hitch is the floor, not the photocopy. One game. Complete hulls. Jets are jets. A valid file is not accepted art. Chase camera only (play_chase / play_chase_abeam / play_chase_close). No seats. Do not dump Hitch. Do not cut default quality.

PQ-193 (build_map.md §13D) is the live never-broken board. PQ-050 is one-ship remaster. PQ-136 is unused-pack fielding. This session does not replace those packets. It proves what they missed and writes the missing rows into them.

Mission:
1. Inventory from LIVE MAPS, not a filename grep. partsLibrary.js, assetLoader allowlists, ships.js roster, release_manifest.json, WORLD_VISUAL_CENSUS.md, npm run check:asset-reachability, npm run check:live-whole-ship-admission, and the default Helios / Kessler flyby at the shipping chase camera. Dated catalogs (needed-assets.md, VISUAL_ASSET_CATALOG 2026-08-08) are archaeology only — re-prove every row.
2. For every player-visible slot AND every unused authored body: name the thing, the live file or “code-built, no file”, whether it is packaged and allowed to publish, the chase-camera grade vs Hitch, shelf cousins, and one verdict: KEEP / ADMIT / IMPROVE-IN-PLACE / ENCLOSE / REPURPOSE / REMAP-AFTER-PROOF / RETIRE / COMMISSION-LAST.
3. Write three artifacts, then stop:
   - design/program/MODEL_STOCKTAKE_MANIFEST.md — the tables.
   - design/program/MODEL_STOCKTAKE_PLAN.md — the ordered work in owner words. Each row names an existing leaf (PQ-193.xx, PQ-050.xx, PQ-136, PQ-049.05). New leaf only when no packet owns the slot. Call out anything §13D missed.
   - Queue fold only if a new leaf is required: PQ-193.md + build_map.md §13D + program-queue.json. Do not create PQ-194. Do not duplicate Hornet or liner G7.
4. Efficiency order is law: nothing invisible or falling apart → reverse is a jet → upgrade the object already on camera → field unused bodies that beat live → one flyable remaster at a time → places in the live game → commission last → retire half-built junk so nobody wires it. Reuse before authoring. Do not start variety until the opening flyby is true.
5. Performance is equal picture: residency, packages, join-by-material. Never “make Hitch cheaper.” Distant LOD selectors are later, not this list.

Hitch / Kestrel is the owner-accepted quality floor (design/program/MODEL_STOCKTAKE_MANIFEST.md, assets/ships/fleet_remaster_v1/HITCH_QUALITY_FLOOR.md): a change keeps or raises the accepted look, judged by side-by-side stills against the accepted version. Do not remap an unpackaged factory remaster. Do not recommend a glow blob, a second needle trail, or a procedural fallback hull.

RESULT: DONE only when the manifest and the plan exist, every slot has a verdict, the plan folds into the existing packets, and a stranger can read the plan and know what to build vs improve vs throw away vs never start.
```

## Prompt A0-G — 3D objects / same-bar remaster

Copy `GRAPHICS_3D_GOAL.txt` as the whole prompt. Do not paraphrase. The campaign
file it names is mandatory.

```text
This is a campaign: raise live 3D objects to one quality bar. Do not use INFERENCE. Do not stop after one unit.

Law: design/program/GRAPHICS_3D_CAMPAIGN.md and docs/visual-assets/FLYABLE_SHIP_WORKFLOW.md. Camera is the 60° chase at 144 WU (close 58 WU). Capture with tools/blender/spaceface_chase_camera.py. No seats, no studio three-quarter, no cabin kits.

Bar: Hitch / Helios wholeships at chase size. A tube+ring next to a real ship is a fail. Variable quality is worse than a slightly softer house style. Do not dump Hitch down.

Author assets. Same-slot GLB replace is allowed. Do not add shader families. Hitch/Kestrel is the owner-accepted quality floor: a change keeps or raises the accepted look, judged by side-by-side stills against the accepted version.

Order:
1. Nav buoy + lane beacon (repeating satellites).
2. pod_cargo_container.
3. 47-A evidence spindle: candidate GLB, then hook it in scenarioProps47a.js.
4. Mining drone + conveyor barge.
5. Hornet skin+wells in fleet_player_bodies_v1/hornet only. Do not run the all-fleet promote. Do not model a cabin.

Each unit: reference first (imagen, or existing reference/, or Codex terminal handoff in AGENT_PROMPTS.md § E). One skin with holes, not glued boxes. Join by material. Dry-run chase_visible_faces.py. Chase stills vs Hitch. Commit that unit, then the next.

Default bloom/shadows/particles stay on. Do not pass by making the mesh cheaper-looking.

RESULT: DONE when units 1–4 are on master and Hornet has a chase-camera candidate.
```

## Prompt A0-W — Asteroid Works / mining minigame unreadable or ugly

Copy `ASTEROID_WORKS_PLAYFIELD_GOAL.txt` as the whole prompt. Do not paraphrase.
The design law and campaign files it names are mandatory.

```text
This is a campaign: put the player inside the asteroid and rebuild the screen's look from the ground up. The mine is the screen. Do not use INFERENCE. Do not stop after one unit.

Law: design/ASTEROID_WORKS_DESIGN_LAW.md is the positive target — read §2 rulings and §3 art direction first, then your leaf's sections; its hex, type, px, and ms values are law, and its §11 invariants are how a no-vision agent proves a leaf. Campaign bans: design/program/ASTEROID_WORKS_PLAYFIELD.md §0 spirit and §3 vanilla collapse. Chrome idea: design/frontend/SCREENS_E_ASTEROID_WORKS.md. Dispatch: node scripts/program-dispatch.mjs --id PQ-130. Take the first claimable leaf. --next still returns fleet remaster.

Owner rulings 2026-08-20: the board is a perfect axis-aligned chess grid (zero tilt); fog of war is removed — every cell's material visible from the first frame; the current chrome is "gray, bleak, and vibe-coded, harsh fonts" and is DELETED, not restyled — warm palette, vendored Instrument Sans / Spline Sans Mono / Bricolage, sentence case, no uppercase transforms, soft shapes; events happen on the board with sound, never as a permanent text log; at most 15 visible words in the default drive view; board >= 88% of the glass.

A polished copy of the gunmetal console fails ("a polished turd"). A vanilla collapse fails: shorter CSS bays, zoom-only camera, tan x0.7, bigger sparkles, slower MOVE_COOLDOWN, truncated inspector strings, restyled gray keys. If that is the PR, you have not started.

Order:
1. PQ-130.01 Theater — board sovereign; crest + rig cluster only; new visual language lands here; flat grid; two zoom registers; one shared render/grading pipeline.
2. PQ-130.02 Surgical drive — tap seats one cell; hold delay then cruise; visible bore bite; rewrite check-drill-smooth.
3. PQ-130.03 This asteroid's rock — warm mineral palette; dusk lighting (warm key inside, cool rim outside).
4. PQ-130.04 Cells speak — three-channel material identity; seams as outlined bodies with counts and split preview; fog gate off.
5. PQ-130.05 The vehicle — the safety-yellow rover; bit heat glow; visible hopper fill.
6. PQ-130.06 Hover as instrument — cursor lens beside the pointer; context bay deleted.
7. PQ-130.07 The sim speaks — every event on the board per law §5; ledger becomes a silent drawer.
8. PQ-130.08 The mine's voice — own soundscape per law §8; music bus not zeroed on this screen.
9. PQ-130.09 Build like chess — earned palette keys; ghost placement with valid-face glow and why-glyphs.
10. PQ-130.10 The site reads — cables/lanes/lamps/want-chips/port crates/courier launch; site-zoom return.

No camera-facing soft squares. No quality cuts.

Each leaf: play tether -> Asteroid Works at a normal window. Whole-theater stills, not cube crops. Prove the law §11 invariants that apply. check:playable after implementation. Commit only that leaf, then the next.

RESULT: DONE when a stranger sees warm rock and a vehicle first, tells ore/gas/stone apart with the lens closed, moves one cell on purpose, hears the mine, and the leftover chrome is friendly field equipment they would touch — not a gray console.
```

## Prompt A0-WA — Asteroid Works objects are procedural stand-ins

Copy `ASTEROID_WORKS_ART_GOAL.txt` as the whole prompt. Do not paraphrase. The campaign,
technique contract and review workflow it names are mandatory. Needs Blender (MCP bridge or
headless). Take `PQ-131.00` (loader + works camera) first; every asset unit depends on it.

```text
This is a campaign: replace every procedural stand-in object in the Asteroid Works mine with an authored asset at the flight ships' bar. Do not use INFERENCE. Do not stop after one unit.

Law: design/program/ASTEROID_WORKS_ART_CAMPAIGN.md + docs/visual-assets/ADVANCED_MODEL_TECHNIQUE_CONTRACT.md + docs/visual-assets/MODEL_ADVERSARIAL_REVIEW_WORKFLOW.md + design/ASTEROID_WORKS_DESIGN_LAW.md section 2.7. Dispatch: node scripts/program-dispatch.mjs --id PQ-131. Take the first claimable unit.

Bar: Hitch / Helios wholeships at play size through the works camera (straight down, 31 degrees, ~120 px per cell at 1080p; 19 px at the site register). A works still beside a flight still must read as the same game. A procedural stand-in is scaffolding, never acceptance.

Order: .00 loader + works camera; .01 rover; .02 Core; .03 extractor; .04 refinery; .05 derrick; .06 conduit kit; .07 gas tap; .08 fabricator; .09 port + crates + pod; .10 inclusion kit.

Each unit: reference first; Blender blockout at works scale; one skin with holes; unique UVs, bakes, authored PBR; LOD0+LOD1; scripts/build-hull-release-assets.mjs; manifest entry; wire through loadWorksPart with the named hooks and delete the procedural builder; works-camera stills beside a flight still; three subagent reviews listing every defect at play size; revise until KEEP; commit only that unit, then the next. check:asteroid-theater and check:playable stay green. No quality cuts, no billboards, no emissive outlines, no scaled box stacks.

RESULT: DONE when every inventory row is an authored, reviewed, wired asset on master.
```

## Prompt A0 — overnight / “the work in the build map” / non-INFERENCE

```text
This is a campaign, not one task. Start at build_map.md. Do not use
INFERENCE_CONVERGENCE_METHOD.md or INFERENCE_LANES.md unless the user said INFERENCE.

The fleet remaster campaign is PQ-050 (its packet owns its law). Run
`node scripts/program-dispatch.mjs --id PQ-050`, take the first claimable ship, follow
ADVANCED_MODEL_TECHNIQUE_CONTRACT.md and MODEL_ADVERSARIAL_REVIEW_WORKFLOW.md.
Each ship: follow design/program/roadmap/active/PQ-050.md (its cycle and review law).
(play_chase D=144, play_chase_abeam, play_chase_close D=58 from
tools/blender/spaceface_chase_camera.py); reviews as PQ-050.md prescribes.
obvious defect at play size; implement all revises that read on the chase camera;
then do the whole ship again. Zoomed gray plates, studio three-quarters, and seats
do not count. Clean up old stills before commit. Wire only that ship, then the next.
Do not stop after one ship. Keep Hitch at or above its owner-accepted look. Do not model a cabin.
```

## Prompt A0-P — hitching / “make the game play smoothly”

```text
This is a campaign, not one task. The game is hitching. Start at
build_map.md §8.4 and design/archive/perf/PERF_HITCH_CAMPAIGN.md.
Do not use INFERENCE. Do not lower default quality.

Run node scripts/program-dispatch.mjs --id PQ-129 and take the first
claimable leaf. Wave A names every >32 ms frame. Wave B removes the
named compose/compile/upload/admission brick. Wave C crowded 60 fps
waits until hitch count is halved.

One leaf at a time. Headed Electron or headed Chrome on the real GPU.
flight-compose-gate.test.mjs is not smoothness proof. Run check:playable
after every implementation leaf. If the classifier names a different
owner than the claimed leaf, write a reject receipt and take the named
owner. Keep going until the campaign stop condition is met.
```

## Live-route visual cleanup (taste model)

Copy `VISUAL_WORLD_CLEANUP_GOAL.txt` as the whole prompt. Do not paraphrase it into a mesh or
shader recipe. Claude Opus 5 max (or equal) owns the look; the controller reviews stills.

```text
This is a campaign: make the Kessler / Helios opening look like one game, and make reverse thrust
read as a jet. Copy design/program/VISUAL_WORLD_CLEANUP_GOAL.txt as the prompt. Read
design/program/VISUAL_WORLD_CLEANUP.md first. Name your options before you edit. Hitch is the owner-accepted quality floor: a change
keeps or raises the accepted look.
```
