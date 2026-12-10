# fh2-engine-sim-07: A kill stops building a 300-frame replay that only the last kill ever uses

- **Player gets:** Kill bursts stop allocating 18,000-60,000 small objects a wave; the Run Over replay and black box still show the killing blow.
- **Feel / skill / environment:** Feel: a mass kill is smooth. Skill: the death replay stays exact so a player can study how they lost. Environment: none.
- **Lead note (12-09):** `3cfe84b9c27` and `5a7f7b5030a` deleted the dead results-replay exports, including `replaySampleAt`. Start from HEAD: keep only the ghost-wreck capture's real readers, and do not bring back a sampler that nothing calls.
- **Design call:**
  - Waste X4, queued under F-TAPE-SCARS: `_onEntityKilled` calls `captureKillReplay` which pushes one sample and then `samplesFromRing()` allocates a fresh array of up to CAP = 300 four-field objects (killReplay.js:59-68, 114-138); only `_lastKillReplay` is read at publish (survivalResults.js:845, 1368) and death builds a second copy for the black box (:1103).
  - At kill time store `{head, count}` and a typed-array copy of the tail (Float32Array of 4 x count, reused: two alternating buffers) in `_lastKillReplay`; build the object list once in `_publish` and `_onPlayerDeath`. `replaySampleAt` reads one sample at a time from the typed buffer.
  - Keep the ring and the shape of the published record identical. Critic C item 3 warns: the ring is the live source for share-code and unique-wreck black boxes (runShareCode.js:85-91, uniqueWrecks.js:1418-1422), so this job changes object building only and deletes nothing from the ring.
  - Counter proof: replay-tail builds per round fall to one lazy build on first read, asserted by a counter; nothing is built at round change.
- **Build:**
1. killReplay.js: typed tail snapshot at kill; lazy object build helper.
2. survivalResults.js: build at publish and at death only.
3. Test: a scripted kill then death yields byte-identical replay frames before and after; 100 kills allocate no per-sample objects.
- **Files:** src/systems/killReplay.js, src/systems/survivalResults.js, test/kill-replay-lazy-tail.test.mjs (new). **Lane:** sim
- **Deletes:** Per-kill 300-object arrays.
- **Done means on:** Always on; Run Over and black box read the lazy tail on the default route. No flag, no default-off switch.
- **Check:** node --test test/kill-replay-lazy-tail.test.mjs test/killcam-tape.test.mjs; npm run -s check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
