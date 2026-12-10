# Depth Program Map

This folder turns latent SpaceFace lore, systems, places, factions, and content into things the
player can see, visit, use, and remember. It owns detailed Depth scope; it is **not** a second global
status system.

## Read order

1. History and reference only; the plan is plans/first-hour/README.md.
2. [`../program/README.md`](../program/README.md) and [`../../build_map.md`](../../build_map.md) — older status and chunk maps, for facts about the code only.
3. [`BUILD_PLAN.md`](BUILD_PLAN.md) — canonical 31-chunk Depth scope, dependencies, and acceptance
   intent.
4. [`PROGRESS_LEDGER.md`](PROGRESS_LEDGER.md) — detailed receipts and chunk evidence; it cannot
   promote global completion.
5. The activated pipeline/spec below, then current code/checks/player evidence.

## Document roles

| Surface | Role |
|---|---|
| [`BUILD_PLAN.md`](BUILD_PLAN.md) | Detailed active scope for factions, ships, landmarks, wrecks, planets, props, NPCs, encounters, The Band, Ship's Ledger, Living Hull, and doctrine audit. |
| [`P1-sector-landmarks.md`](P1-sector-landmarks.md) | Worked landmark actualization pipeline. |
| [`P2-story-beat-embodiment.md`](P2-story-beat-embodiment.md) | Worked story-beat embodiment pipeline. |
| [`P3-faction-visual-identity.md`](P3-faction-visual-identity.md) | Worked faction identity/livery pipeline. |
| [`P4-set-piece-mission-types.md`](P4-set-piece-mission-types.md) | Worked structural mission-variety pipeline. |
| [`00_DEPTH_PROGRAM.md`](00_DEPTH_PROGRAM.md) | Earlier four-pipeline intake map; useful orientation, not a second backlog. |
| [`PLANNER_BRIEFING.md`](PLANNER_BRIEFING.md), [`PLANNER_PROMPT.md`](PLANNER_PROMPT.md) | Planning tools, not product authority or status. |
| [`research/verified/README.md`](research/verified/README.md) | Verified comparative research and provenance; evidence for decisions, not implementation instructions. |
| [`research/00_RESEARCH_SPRINTS.md`](research/00_RESEARCH_SPRINTS.md) and templates | Historical/reusable research machinery. Do not rerun without a named uncertainty. |
| [`unique-loot-reservations.json`](unique-loot-reservations.json) | Machine-readable reservation data; validate against live consumers before changing it. |

## Status and activation

- [`design/overhaul/12_PIPELINE.md`](../overhaul/12_PIPELINE.md) owns live status; admitted Depth scope is named on [`../../build_map.md`](../../build_map.md).
- The detailed ledger records evidence and remaining chunk detail. `DONE`, `IN-PROGRESS`, or a green
  narrow check there does not replace normal-route, visual, full-regression, and git proof.
- Valuable Depth-adjacent ideas not yet admitted belong in
  [`../program/06_RETAINED_FUTURE_BACKLOG.md`](../program/06_RETAINED_FUTURE_BACKLOG.md), not in a
  new competing queue.
- Before dispatch, verify current file ownership against live processes, active edits, and asset
  build state. Marker files are evidence to investigate, not permanent ownership by themselves.
  Asset outcomes never inherit historical triangle/byte/material counts as quality ceilings; use
  current framing and measured performance.
- Canon comes from [`../../docs/worldbuilding/README.md`](../../docs/worldbuilding/README.md), place
  identity from [`../world-identity/README.md`](../world-identity/README.md), technical contracts
  from [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md), and game-design intent from
  [`../GDD_2_0.md`](../GDD_2_0.md).

When prose, the ledger, and the live tree disagree, preserve the idea, correct the record, and trust
the current code/check/player-route evidence for implementation truth.
