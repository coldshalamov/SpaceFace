<!-- LIFETIME: ACTIVE_PROGRAM -->
# design/program/fleet/ — the worker surface

This folder is what the headless fleet runner and the worker lanes use. History and reference only; the plan is plans/first-hour/README.md.

| Path | What it is |
|---|---|
| [`packets/`](./packets/) | The packet directory: `node scripts/fleet/run.mjs <PACKET-ID> <backend>` reads `packets/<PACKET-ID>.md`. Everything here was landed and lives in git history; write a new brief as a new packet file. (Doc 16 was retired to git history, CLEANUP-1 I1.) The still-owed PRI tails (08b/c, 10b…o, 11b…f, 14b) live as `build_map.md` chunk C / reservoir rows, not as packets. |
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

The lead runs `npm run gate` per landed job. It exports the headless inputs from committed HEAD,
finds the last green ancestor, runs contracts, checks the quick 47-A replay against its golden
and verifies deletions since that ancestor. Landing needs no build, game boot or game-lock.

Per batch, `npm run gate -- --release` runs those checks on the same commit and verifies the
retail bundle. Unchanged bundle inputs and toolchain allow reuse after a byte check. The gate
flies Swarm, Play Again and Adventure on hardware D3D11 under game-lock, then checks the bundle
digest again. Play stays pinned.

See `.devshots/fleet/gate-last.txt` for stage times and the verdict. Each stage has its own time
limit. With `CI=true` the record goes only to `.devshots/fleet/gate/artifacts/<commit>.json`.

## Starting an agent

Paste the brief (a chunk from `build_map.md`, a packet from `packets/`, or an INFERENCE run per
[`../INFERENCE_LANES.md`](../INFERENCE_LANES.md)), plus the worker rules in
[`PROTOCOL.md`](./PROTOCOL.md). The old four-lane queue is history — see git history if you need a
landed row's wording.
