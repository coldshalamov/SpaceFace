# fh2-converge-replay-rerecord-closeout: The shared replays are re-recorded once, after the wave

- **Player gets:** Nothing visible; every replay matches the build that ships.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Tumbler, kill words, hit-bridge and tumble-pin may move a golden; their builders record in private dirs (`--dir=.devshots/lock/<job>`) and never touch `design/program/engine/replays`. This job is the single writer: after every owner job has landed, run `node scripts/engine/behaviour-lock.mjs check`; for each replay that moved, read the owning job's private dir, confirm the move is explained by a job in this list (deterministic run to run, digests close), copy only those `.expected.json` files, and check `git log -1 -- design/program/engine/replays` has not moved since recording. An unexplained move is a bug in the owning job: revert that job, not the golden.
- **Build:**
  1. Run the check; list moved replays.
  2. Re-record in `.devshots/lock/fh2-converge-closeout`; verify run-to-run determinism.
  3. Copy the explained files; commit by path.
- **Files:** `design/program/engine/replays/*.expected.json` (only the moved ones). **Lane:** sim
- **Deletes:** Stale goldens.
- **Done means on:** `behaviour-lock check` is 17/17 exact.
- **Check:** node scripts/engine/behaviour-lock.mjs check; npm run -s check:sim.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-converge-tumbler-gun-in-the-hand, fh2-converge-kill-words-sim-marker, fh2-converge-hit-bridge-damage-packets-b, fh2-converge-tumble-pin-credit, fh2-converge-sim-flags-field-arms-delete
- **Wave:** 4
