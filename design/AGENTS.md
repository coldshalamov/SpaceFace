<!-- LIFETIME: STABLE -->
# design/ agent orientation

What the game is: [`design/overhaul/`](./overhaul/README.md), under the owner's words and the
[rulings](./overhaul/00_RULINGS.md). Root `AGENTS.md` is the one rulebook. The plan of record is
`plans/first-hour/README.md`.

`ARCHITECTURE.md` is the technical contract, `VISION.md` the owner's statement of the fantasy,
`GDD_2_0.md` the product pillars; current code, checks and player-route evidence are the
implementation truth.

## What each subtree is

| Path | What it is | When to read |
|---|---|---|
| `design/overhaul/` | What the game is: rulings, 01 The game, per-area design pages, the engine spec, the residency architecture | Every session starts somewhere in here |
| `design/game/` | Docs 09–20 — the design authority for content and craft (creative direction, the Armory, the Pit, jobs, outposts, arenas, story, ladder, acceptance standard, first hour) | When building or judging content and feel |
| `design/frontend/` | `design/frontend/STATION_STANDARD.md` is the current visual guidance (owner, 2026-10-30); `design/frontend/ORRERY.md` (amended) is the retained visual language | Any UI/HUD/menu work |
| `build_map.md` | An older work plan (big chunks, reservoir, chores): history and code facts, never orders | When you need history or a code fact it records |
| `design/program/` | Program documents, `design/program/INFERENCE_*.md`, `design/program/fleet/` packets and protocol, `design/program/strategic-chaos/`, and the retention index `design/program/06_RETAINED_FUTURE_BACKLOG.md` | Code facts behind a job or retained future intent |
| `design/inference-workflows/` | The INFERENCE board's 19 domain workflows and method docs | INFERENCE runs |
| `design/program/FUN_CONVERGENCE_LOOP.md` | The feel-guts loop (fixed seeds, one hypothesis, before/after numbers) | Anything about flight/handling feel |
| `design/expansion/` | THE WEIGHT expansion bible (the build map's stage-two chunk N) | Stage-two content work |
| `design/alien-ecology-program/`, `design/depth-program/` | Retained design sources for later programs | When their slices are shaped |
| `design/VISION.md`, `design/GDD_2_0.md`, `design/FEEL_CONTRACT.md` | The fantasy, the pillars, the feel bars — high in the authority order | Design judgment calls |
| `design/adr/`, `design/lab/adr/0001-deterministic-gameplay-lab.md` | Architectural decision records | Architecture changes |

## Facts about this tree

- Design pages carry intent; implementation truth lives in the code, checks, `docs/systems/` and
  player-route evidence. A document that disagrees with the build is stale until corrected.
- New work is a row in `plans/first-hour/fh2-jobs.json` plus a brief under `plans/first-hour/briefs/`,
  never a new plan document beside these.
- Archived plans, superseded programs, packets, receipts and reviews live in git history; the working
  tree keeps no archive folders.
- Future intent is labelled retained/future, with one-line survivals distilled into `build_map.md`
  rather than whole stale trees on disk.
- Runtime/build dependencies and authored media follow `docs/OPEN_SOURCE_INTAKE.md` §0 (license,
  performance, determinism/save, maintenance).
- Policy classification and conflict handling: `docs/POLICY_MANIFEST.md`.
