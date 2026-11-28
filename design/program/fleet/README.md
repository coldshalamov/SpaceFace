<!-- LIFETIME: ACTIVE_PROGRAM -->
# design/program/fleet/ — the worker surface

This folder is what the headless fleet runner and the worker lanes use. Work is planned on
[`build_map.md`](../../../build_map.md) (chunks) and dispatched from the INFERENCE board or a
packet; live status is [`design/overhaul/12_PIPELINE.md`](../../overhaul/12_PIPELINE.md).

| Path | What it is |
|---|---|
| [`packets/`](./packets/) | The packet directory: `node scripts/fleet/run.mjs <PACKET-ID> <backend>` reads `packets/<PACKET-ID>.md`. Kept packets: `KNOWN-REDS.md` and `KNOWN-REDSSWARM.md` (the known-red ledgers) and `XR-DEMOSIMFIX-2.md` (cited by `design/overhaul/16_DEMO_HANDOFF.md`). Everything else was landed and lives in git history; write a new brief as a new packet file. The still-owed PRI tails (08b/c, 10b…o, 11b…f, 14b) live as `build_map.md` chunk C / reservoir rows, not as packets. |
| [`graphics-asset-review/`](./graphics-asset-review/) | The **live asset-review campaign ledger** (`node scripts/fleet/asset-review.mjs summary`) — the visual asset agent's workspace; coordinate, do not reorganize. |
| [`drafts/`](./drafts/) | Live specs (asset findings for Codex, MOB, G10 recon, G16 one glass). |
| [`QUALITY.md`](./QUALITY.md) | The whole-game stability routes (QUAL-01…09) with their latest measurements. |
| [`FINISH-LINE.md`](./FINISH-LINE.md) | The first-hour acceptance matrix (boot→title, PLAY→first hostile, clipped strings, what-next). |
| [`PROTOCOL.md`](./PROTOCOL.md) | Worker rules (single checkout, exact paths, receipt format). |
| [`README.md`](./README.md) | This file. |

## Running workers headless

```bash
node scripts/fleet/run.mjs <PACKET-ID> <devin1|devin2|devin3|flash> [--timeout-min=90]
```

Logs and the worker's receipt land in `.devshots/fleet/runs/<packet>.<backend>.<time>/`. Never two
workers on the same files. The runner resumes a worker after a provider rate limit.

## The gate

On a quiet machine, `npm run gate` checks source syntax, import lint, Adventure boot through the
real route, ten simulated seconds of the Swarm opening, and a deterministic 47-A replay. It prints
one line per step, then `GATE PASS` or `GATE FAIL`. See `.devshots/fleet/gate-last.txt`.
`npm run gate -- --quick` checks syntax, imports and Adventure boot. Run it after every batch;
red means fix or revert before anything else lands.

## Starting an agent

Paste the brief (a chunk from `build_map.md`, a packet from `packets/`, or an INFERENCE run per
[`../INFERENCE_LANES.md`](../INFERENCE_LANES.md)), plus the worker rules in
[`PROTOCOL.md`](./PROTOCOL.md). The old four-lane queue is history — see git history if you need a
landed row's wording.
