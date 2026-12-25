<!-- LIFETIME: STABLE -->
# design/program/ — what lives here

This folder holds the INFERENCE material, the program banks and ticket ledgers, and the fleet runner's packet surface. History and reference only; the plan is plans/first-hour/README.md.
Everything else that used to live here — landed packets, receipts, old boards — is history and
lives in git.

## Current inventories

Generate the large JSON files locally. The old snapshots remain in Git at `e815816241`.

- `node scripts/engine/inventory.mjs` indexes the current source tree. Use `--check` for a read-only classification check or `--compare` to see changes since your local snapshot.
- `node scripts/asset-stocktake.mjs` builds the asset inventory and refreshes its Markdown summary. It also runs asset checks.

## The INFERENCE board

| File or folder | What it is |
|---|---|
| [`INFERENCE_LANES.md`](./INFERENCE_LANES.md) | The authoritative INFERENCE execution contract (what counts as a unit, the loop, termination). Operator prompt: [`INFERENCE_GOAL.txt`](./INFERENCE_GOAL.txt). |
| [`INFERENCE_PLANTS.md`](./INFERENCE_PLANTS.md) | The plants board: small authored world reactions. Build the OPEN rows exactly as written; never invent plants. |
| [`INFERENCE_IDEAS.md`](./INFERENCE_IDEAS.md) | The directed chore catalog. Earlier sections are drained; new chores append under a `## SEED <source>` heading (see `build_map.md` § "The chores factory"). |
| [`INFERENCE_CLASSES.md`](./INFERENCE_CLASSES.md) | The class-defect register for `class` units (one shared-helper repair everywhere + the check). |
| [`INFERENCE_CONVERGENCE.md`](./INFERENCE_CONVERGENCE.md) | Developer-on-duty mindset, cross-session memory and intake caps. |
| [`INFERENCE_INTENTIONAL_FUN.md`](./INFERENCE_INTENTIONAL_FUN.md) (+ `_GOAL.txt`) | The overlay for "busy sim, undesigned moments" (`INTENTIONAL` scope). |
| [`inference-ledger.json`](./inference-ledger.json), [`inference-memory.json`](./inference-memory.json), [`INFERENCE_DETECT_LAST.json`](./INFERENCE_DETECT_LAST.json) | Data stores the INFERENCE scripts read and write (`scripts/inference-*.mjs`). |
| [`../inference-workflows/`](../inference-workflows/README.md) | The 19 domain workflows and method docs (depth bars for INFERENCE units). |

## Program banks and ticket ledgers

The full table with what is open in each lives in [`build_map.md`](../../build_map.md) § "Program
banks and ticket ledgers". The folders:

- [`special-500/`](./special-500/) — 501 ratified special things; the ledger tracks their bespoke legs.
- [`strategic-chaos/`](./strategic-chaos/README.md) — thirteen owner-requested tactical-chaos commissions (`node scripts/strategic-chaos.mjs brief SC-01`).
- [`living-world/`](./living-world/README.md) — THE OPEN REACH district pack (`node scripts/living-world.mjs`).
- [`experience-commissions/`](./experience-commissions/DISPATCH_INDEX.md) — the 52 landed commission briefs (plans for the still-unbuilt ones).
- [`finish/chaos/`](./finish/chaos/README.md), [`finish/bible/`](./finish/bible/README.md), [`finish/campaigns/`](./finish/campaigns/) — the CHAOS units, the taste bible (rubrics, moments, verbs, bestiary, arenas), and the campaign status tails.
- [`lw/`](./lw/LEDGER.md), [`velocity/`](./velocity/TICKETS.md), [`dominion/`](./dominion/TICKETS.md), [`atlas/`](./atlas/00_COMMON_CONTEXT.md), [`dust/`](./dust/README.md) — small standing ticket ledgers and the tone program.
- [`jules/`](./jules/README.md) — the cloud-agent work-bank (audit branches before treating tasks as open).
- [`06_RETAINED_FUTURE_BACKLOG.md`](./06_RETAINED_FUTURE_BACKLOG.md) — the retention index with stable IDs.
- [`opening-experience-2026-10-27/`](./opening-experience-2026-10-27/) — implemented opening-route experiences with live-player acceptance debt.
- [`asset-experience/`](./asset-experience/EXPERIENCE_OPPORTUNITIES.md) — seven player moments wired from existing stock (`scripts/asset-stocktake.mjs` reads the JSON).

## The fleet runner's surface

- [`fleet/packets/`](./fleet/packets/) — the packet directory `scripts/fleet/run.mjs <ID>` reads; write a new brief there to dispatch it.
- [`fleet/graphics-asset-review/`](./fleet/graphics-asset-review/) — the **live asset-review campaign ledger** (`node scripts/fleet/asset-review.mjs summary`); the asset agent's workspace.
- [`fleet/drafts/`](./fleet/drafts/) — live specs (asset findings for Codex, MOB, G10 recon, G16 one glass).
- [`fleet/QUALITY.md`](./fleet/QUALITY.md) + [`fleet/FINISH-LINE.md`](./fleet/FINISH-LINE.md) — the whole-game stability routes and the first-hour bar.
- [`fleet/PROTOCOL.md`](./fleet/PROTOCOL.md) — how a packet worker reports.
- [`roadmap/active/`](./roadmap/active/) — the still-open admitted packets (PQ-049 express liner, PQ-050 fleet remaster, asteroid industry, physics-as-spectacle); [`roadmap/program-queue.json`](./roadmap/program-queue.json) is the packet identity store; [`roadmap/receipts/`](./roadmap/receipts/) is written by capture scripts.

## Feel and campaign law

- [`FUN_CONVERGENCE_LOOP.md`](./FUN_CONVERGENCE_LOOP.md) (+ `_GOAL.txt`) — the feel-guts loop; `scripts/check-rulings-guards.mjs` reads its guard section.
- [`GRAPHICS_PROGRAM.md`](./GRAPHICS_PROGRAM.md), [`GRAPHICS_3D_CAMPAIGN.md`](./GRAPHICS_3D_CAMPAIGN.md) (+ `_GOAL.txt`), [`VISUAL_WORLD_CLEANUP.md`](./VISUAL_WORLD_CLEANUP.md), [`MODEL_STOCKTAKE.md`](./MODEL_STOCKTAKE.md), [`FLEET_VISUAL_INTEGRITY.md`](./FLEET_VISUAL_INTEGRITY.md), [`DYNAMIC_GRAPHICS_INVESTIGATION.md`](./DYNAMIC_GRAPHICS_INVESTIGATION.md), [`ASTEROID_WORKS_ART_CAMPAIGN.md`](./ASTEROID_WORKS_ART_CAMPAIGN.md) / [`ASTEROID_WORKS_PLAYFIELD.md`](./ASTEROID_WORKS_PLAYFIELD.md) — the graphics/3D/asset program law.
- [`docs/systems/racing.md`](../../docs/systems/racing.md) — the racing packets (RF-01…RF-08).
- [`docs/systems/weapons.md`](../../docs/systems/weapons.md) — the weapons-and-powers audit matrix.
- [`ORPHAN_HARVEST_*`](./ORPHAN_HARVEST_PLAYBOOK.md), [`WORKTREE_RECOVERY.md`](./WORKTREE_RECOVERY.md) — orphaned-work recovery playbooks.

History and reference only; the plan is plans/first-hour/README.md.
