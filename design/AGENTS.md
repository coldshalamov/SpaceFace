<!-- LIFETIME: STABLE -->
# design/ agent orientation

What the game is: [`design/overhaul/`](./overhaul/README.md), under the owner's words and the
[rulings](./overhaul/00_RULINGS.md). The rule and the live board are in the root `AGENTS.md`;
nothing in this folder is a second rulebook.

`ARCHITECTURE.md` is the technical contract, `VISION.md` the owner's statement of the fantasy,
`GDD_2_0.md` the product pillars, and current code, checks, and player-route evidence the
implementation truth.

## What each subtree is

| Path | What it is | When to read |
|---|---|---|
| `overhaul/` | The plan of record: rulings, 01 The game, per-area design pages, the engine spec, the live board, the next-run brief, the stage-one campaign, the residency architecture | Every session starts somewhere in here |
| `game/` | Docs 09–20 — the design authority for content and craft (creative direction, the Armory, the Pit, jobs, outposts, arenas, story, ladder, acceptance standard, first hour) | When building or judging content and feel |
| `frontend/` | `STATION_STANDARD.md` is the current visual guidance (owner, 2026-10-30); `ORRERY.md` (amended) is the retained visual language. Older frontend law is history | Any UI/HUD/menu work |
| `../build_map.md` | The work plan: big chunks, stage-two chunks, reservoir, chores factory. Its current extension is the Director's cut in `program/codex/` | When taking or planning work |
| `program/codex/` | The current build plans (the Director's cut, 2026-12-02) and the implementation packets — the detailed extension of `../build_map.md`. Read `DIRECTOR-BRIEF.md` → `PRIORITIES.md` → the marked plans | Any work on the current build plans |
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
- Plans that are not yet chunks or chores belong in [`../build_map.md`](../build_map.md) (reservoir)
  or its current extension, the Director's-cut library in `program/codex/` — not in new files beside these.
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
