# fh2-engine-sim-55c: the dense batched AI sensor path reads the shared step grid (follow-up of 55b, landed PARTIAL at 62aba439264 and d4343b673d5)

**Lane:** sim. **Budget:** 60 minutes. **Risk tier:** 3.

## What the player gets
Steadier frames in crowded Swarm fights: AI sensing in dense batches stops keeping its own spatial hash.

## The work
`src/systems/aiPorts.js` around lines 596-606: the dense batched sensor path still builds and queries the old spatial hash (shared superset and dressing-batch behaviour). Move it onto the shared step grid query that the singleton path already uses (including the cell-footprint radius that keeps cloak-ghost contacts alive), keep batch sharing, delete the old hash build in aiPorts. Test: a dense batch with a ship cloaking just outside range still emits the fading contact. `check:sim:quick` twice, same hash.
Wired-in: live AI sensing every Swarm tick.
