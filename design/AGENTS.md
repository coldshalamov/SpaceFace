<!-- LIFETIME: STABLE -->
# design/ agent orientation

What the game is: [`design/overhaul/`](./overhaul/README.md), under the owner's words and the
[rulings](./overhaul/00_RULINGS.md). The rule is in the root `AGENTS.md`;
nothing in this folder is a second rulebook. History and reference only; the plan is plans/first-hour/README.md.

`ARCHITECTURE.md` is the technical contract, `VISION.md` the owner's statement of the fantasy,
`GDD_2_0.md` the product pillars, and current code, checks, and player-route evidence the
implementation truth.

## What each subtree is

| Path | What it is | When to read |
|---|---|---|
| `overhaul/` | What the game is: rulings, 01 The game, per-area design pages, the engine spec, the residency architecture | Every session starts somewhere in here |
| `game/` | Docs 09–20 — the design authority for content and craft (creative direction, the Armory, the Pit, jobs, outposts, arenas, story, ladder, acceptance standard, first hour) | When building or judging content and feel |
| `frontend/` | `STATION_STANDARD.md` is the current visual guidance (owner, 2026-10-30); `ORRERY.md` (amended) is the retained visual language. Older frontend law is history | Any UI/HUD/menu work |
| `../build_map.md` | An older work plan (big chunks, reservoir, chores). Facts about the code, never orders. History and reference only; the plan is plans/first-hour/README.md | When you need history or a code fact it records |
| `program/codex/` | The 2026-12-02 Director's-cut plans and packets: verified code facts, superseded as orders by `../plans/first-hour/` | For code facts behind a job |
| `inference-workflows/` | The INFERENCE board's 19 domain workflows and method docs | INFERENCE runs |
| `program/INFERENCE_*.md` | The INFERENCE execution contract, plants board, idea catalog, class register, convergence memory, fun overlay | INFERENCE runs; `INFERENCE_GOAL.txt` is the operator prompt |
| `program/FUN_CONVERGENCE_LOOP.md` | The feel-guts loop (fixed seeds, one hypothesis, before/after numbers) | Anything about flight/handling feel |
| `program/strategic-chaos/`, `program/living-world/` | Source-grounded content programs (their scripts read them) | When their chunk calls for them |
| `expansion/` | THE WEIGHT expansion bible (the build map's stage-two chunk N) | Stage-two content work |
| `alien-ecology-program/`, `depth-program/` | Retained design sources for later programs (not queues) | When their slices are shaped |
| `VISION.md`, `GDD_2_0.md`, `FEEL_CONTRACT.md` | The fantasy, the pillars, the feel bars — high in the authority order | Design judgment calls |
| `adr/` | Architectural decision records | Architecture changes |

## Rules for this tree

- One owner per document; consolidate rather than duplicate. When a document disagrees with the
  build, fix the document in the same pass as the code.
- New work is a job in [`../plans/first-hour/`](../plans/first-hour/README.md) (an entry in `fh2-jobs.json` plus a brief), never a new plan document beside these.
- Archived plans, superseded programs, packets, receipts and reviews live in git history. Do not
  recreate archive folders in the working tree.
- Preserve valuable future intent, but label it retained/future instead of claiming it is admitted
  or implemented; distill one-line survivals into the build map rather than keeping whole stale
  trees on disk.
- Runtime/build dependencies and authored media follow
  [`../docs/OPEN_SOURCE_INTAKE.md`](../docs/OPEN_SOURCE_INTAKE.md) §0. License, performance,
  determinism/save, and maintenance stay documented.
- Acceptance comes from the relevant checks plus player-facing evidence where applicable; worker
  reports, self-scores, and transcript claims are not proof.

For policy classification and conflict handling, see [`../docs/POLICY_MANIFEST.md`](../docs/POLICY_MANIFEST.md).
