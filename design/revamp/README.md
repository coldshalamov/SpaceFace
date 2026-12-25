# Revamp Documentation Map

The revamp suite is a library of outcome-oriented build packets for making the simulation visible,
legible, inhabited, and tactile. It contains valuable design detail and historical implementation
receipts, but it is **not** the current whole-game backlog.

## Read order

1. History and reference only; the plan is plans/first-hour/README.md.
2. [`../program/README.md`](../program/README.md) and [`../../build_map.md`](../../build_map.md) — older status maps, for facts about the code only.
3. [`REVAMP_MASTER.md`](REVAMP_MASTER.md) — revamp north star and packet map; recheck its dated
   architecture, ownership, and status claims against the live repo.
4. The activated `BP-*` packet or detail file.
5. Current owning code, checks, public route, and evidence.

Unscheduled revamp outcomes are retained in
[`../program/06_RETAINED_FUTURE_BACKLOG.md`](../program/06_RETAINED_FUTURE_BACKLOG.md). Admit one
coherent slice there; do not reactivate an entire wave or old prompt.

## Document roles

| Family | Role |
|---|---|
| [`BP-04_ECONOMY_VISIBLE.md`](BP-04_ECONOMY_VISIBLE.md), [`BP-05_STORY_WIRE.md`](BP-05_STORY_WIRE.md), [`BP-08_VISUAL_ASSET_SPEC.md`](BP-08_VISUAL_ASSET_SPEC.md), [`BP-12_CAUSAL_ECONOMY.md`](BP-12_CAUSAL_ECONOMY.md), [`BP-13_PIRATE_ECOLOGY.md`](BP-13_PIRATE_ECOLOGY.md) | The outcome/detail packets still in the tree: economy, story, assets, causal economy and pirate ecology. They define intent only when activated by the program. |
| [`detail/`](detail/) | [`A_sector_station.md`](detail/A_sector_station.md) and [`E_salvage_economy_contracts.md`](detail/E_salvage_economy_contracts.md): deeper sector/station and salvage/economy evidence ideas. Treat as a curated quarry, not automatically committed tasks. |
| [`DETAIL_BRAINSTORM_R2.md`](DETAIL_BRAINSTORM_R2.md), [`DETAIL_DOCTRINE.md`](DETAIL_DOCTRINE.md) | Source quarry and anti-flatness reasoning. Promote one deduplicated outcome at a time. |
| [`MASSLINE_PHYSICS_IDENTITY.md`](MASSLINE_PHYSICS_IDENTITY.md) | Behavioral intent reference; translate legacy seams to the current V3/tactical architecture. |
| [`BP-08_VISUAL_ASSET_SPEC.md`](BP-08_VISUAL_ASSET_SPEC.md) | Visual coverage and identity input. Historical asset budgets and finish notes are neither ceilings nor acceptance proof. |

The other BP packets (01–03, 06, 07, 09–11), the other detail lanes, the packet index and the dated
receipts, history and progress ledgers are no longer in the tree. [Retired documents](../../docs/RETIRED-DOCS.md)
lists those retired on 2026-12-17; the rest are in git history. Current flight-HUD execution is [`../HUD_FLIGHT_ATTENTION.md`](../HUD_FLIGHT_ATTENTION.md).

## Safe use

- Preserve product outcomes; re-derive implementation against current live systems and the authority
  chain in the root `AGENTS.md`.
- Deduplicate a candidate against Alpha, Depth, SPEC2, SPEC3, world identity, and live code before
  admitting it.
- A narrow check, backend carrier, or old `DONE` row is not player acceptance. Require normal-route
  behavior and current visual/audio evidence where applicable.
- Do not inherit palette, panel, glow, geometry, asset-count, iteration-count, triangle, byte, or
  entity-cap numbers as arbitrary law. Validate constraints through current taste, framing,
  determinism, save compatibility, and profiling.
- Performance fixes preserve visual quality and target batching, culling, cache reuse, allocation,
  cadence, LOD/HLOD, and frame pacing first.
- Coordinate protected ownership: station UI, input, render, assets, and active graphics lanes must
  not be overwritten by a broad revamp interpretation.

If a revamp idea still improves the game after that audit, give it a stable retained-backlog ID,
admit a bounded slice to the active program, and keep its source link as provenance.
