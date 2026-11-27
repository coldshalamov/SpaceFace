<!-- LIFETIME: STABLE -->
# design/perf/ — performance records

The **live performance program** is [`design/overhaul/10_ENGINE.md`](../overhaul/10_ENGINE.md)
(playable-flight spec, priorities, acceptance), with the measurement record in
[`design/overhaul/14_PERF_PLAN.md`](../overhaul/14_PERF_PLAN.md) and
[`14_PERF_HANDOFF.md`](../overhaul/14_PERF_HANDOFF.md), and the asset-residency architecture in
[`design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md`](../overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md).
Start there for anything about frames, hitches, boot or streaming.

Three documents stay here:

- [`STRUCTURAL-HORIZON.md`](./STRUCTURAL-HORIZON.md) — the whole-sim worker horizon and the wire-hop
  measurement behind `simLane=worker` (owner ruling 8: flip it to default when a within-session A/B
  on the owner's laptop shows the frame win and the parity/digest tests are green).
- [`TABLE_AUTHORITY_PLAN.md`](./TABLE_AUTHORITY_PLAN.md) — the authoritative plan for the sim's
  table/near/glass partitioning.
- [`DEMO_PERF_LEDGER.md`](./DEMO_PERF_LEDGER.md) — the 2026-11-07 performance scoreboard
  (superseded numbers live in the overhaul pages above).

Everything else perf — the ~59 dated PERF_* reports, campaign docs and lead diagnoses — is history
in git (retrievable by commit). Perf evidence images live under
`.devshots/`. Do not revive old perf plans as a second queue.
