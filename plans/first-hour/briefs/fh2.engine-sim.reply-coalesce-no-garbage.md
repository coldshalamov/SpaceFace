# fh2-engine-sim-reply-coalesce-no-garbage: When the worker falls behind, merging its replies makes no garbage

- **Player gets:** In the worst moments of a big fight, when the worker is already behind and has to merge several steps into one reply, it no longer pays a burst of allocation on top, so the catch-up is shorter and the hitch after a spike is shorter.
- **Feel / skill / environment:** Feel: spikes recover fast. Skill: none. Environment: none.
- **Design call:**
  - The coalescer in `src/core/wholeSimBrowserWorker.js` (`localMergeLatestRows` :1435, `localMergeAuxRows` :1417, `localMergeVitalPatch` :1405, `postTickLikeReply` :1540) runs exactly when the worker is late, and it allocates the most then: a `Symbol()` per vitals row whose id is not an integer, `JSON.stringify(row.segs)` per row as an identity, a `new Map` per key per reply, `Array.from(rows.values())` and `{ ...reply }` copies at post (:1542-1544), `[...upserts.values()]` and `[...removals]` per merge, and a spread per merged vitals patch.
  - One structure replaces it: a reply-owned `LatestRows` table per key, an array of rows plus an `Int32Array` id-to-slot index (vitals ids are integers; the `segs` rows are keyed by a small interned integer minted once per distinct `segs` string and kept in a module Map that is cleared when the table is cleared). Merge writes a row into its slot in place, appending when new; removals mark the slot. Publication hands the row array to the post (the structured clone is the one copy; it must clone only the live slots, so the table compacts into a reused scratch array of exactly `count` rows). The vitals patch merge writes fields onto the retained row in place (no spread) with the same last-write-order rule the code states at :1459.
  - Wire format and the order of rows stay identical; the main lane sees the same reply. This is publication, not computation: every replay and the check:sim golden stay exact.
  - `laneSimulationService.js` belongs to the reply-residual job; this job edits only `wholeSimBrowserWorker.js` and the new table module.
- **Build:**
1. `src/core/replyLatestRows.js` (new): the slot table, interning, compact-for-post.
2. Replace `localReplyLatestRows` (WeakMap of Maps), `localMergeLatestRows`, `localMergeAuxRows`, `localMergeVitalPatch` and the `Array.from`/spread at post with it; delete the old functions.
3. `test/reply-coalesce.test.mjs`: build ten synthetic replies with overlapping vitals ids, a reused (retired and respawned) id, aux upserts and removals, and `segs` rows; coalesce with the new table and with the retained old logic copied into the test as the oracle; assert identical published rows and order. Then run 2,000 merges under `--expose-gc` and assert heap growth under a bound set in the test.
- **Files:** src/core/wholeSimBrowserWorker.js, src/core/replyLatestRows.js (new), test/reply-coalesce.test.mjs (new). **Lane:** sim
- **Deletes:** The Map-of-Maps coalescer and its three merge helpers.
- **Done means on:** Always; it is the only coalescer.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-converge-transport-switch-arms-delete, fh2-engine-render-worker-single-publish
- **Wave:** 3

## Risk tier and checks
Tier 3 (reply path of the simulation worker, many callers). `node --test test/reply-coalesce.test.mjs test/lean-transport-worker.test.mjs test/lean-transport-ring.test.mjs test/lean-transport-table.test.mjs`; `npm run -s check:sim` must print the same hash (exact); `node scripts/engine/behaviour-lock.mjs check` (replays exact). No visible still. The strongest reviewer reads the diff; one fix round.

## Done when
- A big fight plays the same; the world never shows a missing or doubled vitals update after a spike (the oracle test proves identical published rows).
- Number: bytes allocated by 2,000 coalesced merges in the new test, before (the old logic in the oracle) -> under a quarter of it; `bench-sim-fight.mjs --scene=swarm12 --profile` rows `lane.reply.*` do not rise.

## Stop rules
- Budget 70 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the worker's own coalescing entry points), never by setting the field by hand.
