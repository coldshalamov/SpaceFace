# ENG-LEAN-TRANSPORT-1 — one sim-to-screen transport: the ring plus render table is the default, spawns and kills stop waiting on the ACK

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: today structure (spawns, destroys, kills, vitals, events) still rides the reply that allows at most 2 un-ACKed
replies and merges on saturation (`src/core/wholeSimBrowserWorker.js` ~1426-1440, `localMergeReply`); main applies replies under a
6 ms per-frame budget and may park one up to 200 ms (`src/core/simLaneMain.js` ~2267-2287); a 2 s stale-ACK watchdog frees
credits. The worker's own comment records a busy main thread delaying spawns and destroys by seconds: late kills and pop-in, the
old freeze family in a milder form. The fix already exists and is built: lean transport (event ring + render table, no ACKs,
`src/core/leanTransport.js`, `src/core/simEventRing.js`, `src/core/renderTable.js`). It is off only because of ONE constant:
`export const TRANSPORT_LEAN_DEFAULT = false;` at `src/core/renderTable.js:40` (read at `src/core/simLaneMain.js:790` and
`src/core/wholeSimBrowserWorker.js:279` through `leanEnabled(TRANSPORT_LEAN_DEFAULT)`). Verified: the render table is ALSO written
every step by default (`wholeSimBrowserWorker.js:222-224` `onSimStep` -> `writeRenderTable`; descriptor made at
`simLaneMain.js:786`, handed to the worker at `:5227`) while its only reader (`leanTransport.js:660 copyTableToFacade`, created
at `simLaneMain.js:3272`) exists only when lean is on, so today it is a full second walk of every entity per step for no reader.
The design call: flip track A to lean as the default. That makes the render-table write earn its keep and removes the ACK gate on
structure. `SF_RENDER_PATH=legacy` stays as the A/B escape hatch; deleting the legacy reply path is a later job, not this one.

Number: (1) `TRANSPORT_LEAN_DEFAULT` false -> true. (2) The render-table write goes from "written, never read" to "read every frame on the
default path". (3) `npm run -s check:sim` and the behaviour-lock replays stay exit 0 / deterministic run-to-run with the flip
(transport only; no simulation hash may move). Before/after numbers for 3 come from the commands below.

Budget: 90 minutes. If the flip fails a check below and the cause is not a one-line fix inside your files, REVERT the flip and do
the fallback (below) instead, and say so in two lines. Never leave it half on.

## Build
1. Run the flip's blast radius first, headless: `node scripts/test-kit/own-tree.mjs --own=src/core/renderTable.js -- node --import ./scripts/test-kit/register.mjs --test test/lean-transport-table.test.mjs test/lean-transport-ring.test.mjs test/lean-transport-facade.test.mjs test/lean-transport-worker.test.mjs` with `SF_RENDER_PATH=lean` set in the environment (that is what the default will mean after the flip) and note any red.
2. Flip `TRANSPORT_LEAN_DEFAULT` to `true` in `src/core/renderTable.js`. Update `test/lean-transport-table.test.mjs:64` (it pins `false`): rewrite the assertion with the new rule in its message ("lean transport is the default; SF_RENDER_PATH=legacy forces the old reply path"). Fix any other test that pinned the old default the same way. Do not delete tests that only pin wording.
3. Check the three non-SAB cases the trace flagged (`spillOnly` ring, `poseChannel`, no `SharedArrayBuffer` / `crossOriginIsolated === false`): `simLaneMain.js:791-793` already derives `leanRingShared`; confirm by test that a realm without SAB falls back to the legacy reply path cleanly (worker `ready` says lean off, main keeps the ACK protocol). If it does not, make the fallback correct in `simLaneMain.js` (you own that file for this job, other hunks are other agents').
4. Run `npm run -s check:sim` and `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/lean-transport` twice with the flip; digests must be identical across the two runs and must equal the pre-flip digests (transport is not simulation). Report the digests' names, not hashes.
5. Delete what the flip makes dead and nothing else: the "created in both modes" wording in comments (`simLaneMain.js:780-785`, `simGameplayFactChannel.js:199`) is updated to match.

## Fallback (only if step 1 or 4 stays red after one honest fix attempt)
Revert step 2. Instead gate the unread write: pass `renderTable` in the worker init only when lean is requested (`simLaneMain.js:5227`: `...(leanRequested && renderTableForWorker ? { renderTable: renderTableForWorker } : {})`, and create the descriptor only then at `:786`). The worker already skips the writer when the init carries no table (`wholeSimBrowserWorker.js:271`, `:203`). Add a test that a default init has no table and a lean init has one.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests for touched files>` (at most 8 files per call).
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` exit 0 (the 47-A golden already moved at HEAD from other intended changes; report whether YOUR change moves it further, do not re-record).
- No game boots. The lead plays it once after landing.

## Do not touch
`src/core/wholeSimBrowserWorker.js`, `src/core/clock.js`, `src/core/timeEffects.js`, `src/systems/input.js`, `src/systems/telekinesis.js`, `src/render/**`, `src/ui/**`. If the flip needs one of them, stop at the edge and say exactly what change it needs in the receipt.

## Worker note
DeepSeek runs on an account with high concurrency. If the packet splits into independent pieces with disjoint files, the worker may use parallel subagents for the pieces, then integrate, test and commit. Never run tree-wide git reset/restore/stash/clean or git merge; stage exact paths and commit by path.
