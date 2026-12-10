# fh2-engine-sim-04: The combat trace stops canonicalising every event nobody reads

- **Player gets:** Every hit, action and attachment event stops paying a number-rounding and key-sorting walk; fights do less work and make less garbage per event.
- **Feel / skill / environment:** Feel: less per-event work in dense fights. Skill: none directly. Environment: none.
- **Design call:**
  - Advisor call 4 item 1: "the combat trace canonicalising with the digest off". src/combat/trace.js appendCombatTrace runs `canonicalizeInPlace` (or a deep `canonicalize` clone) on every event even when `combatTraceDigest` is OFF (the shipped default), then `trace.events.splice(0, excess)` on a 4096-entry array once full.
  - Store the raw event frozen-by-convention and canonicalise at the boundaries that read it: `readCombatTrace` (used by scripts/sf-sim-cli.mjs) and the save capture of `combat.trace`. When the digest is ON (golden runs) the append path is unchanged. The ring drops by head index with a compaction every 512 drops instead of a splice per append.
  - Saved bytes and the combat digest a reader derives must be identical, so the proof is check:sim exact plus a test that a canonicalised read of lazily stored events equals the eager result for events with floats, undefined and Map/Set nodes.
  - Moved to wave 1 (critic): every reader must be found before the store changes. The builder lists them with `git grep -n "readCombatTrace\|combat\.trace\|combatTrace" -- src scripts` in the report; the job adds a save-capture equality test (save bytes of a 600-tick fight, lazy versus eager, identical) and an sf-sim-cli digest equality test. Counter proof: canonicalise calls per appended event is 0 with the digest off.
- **Build:**
1. trace.js: lazy store, `canonicalView(events)` at readCombatTrace and at the save capture seam (find readers with git grep "combat.trace" and "readCombatTrace").
2. Head-index ring with batched compaction; keep `trace.events` as a plain array in saved state.
3. Test the lazy-versus-eager equality and the 4096 capacity behaviour.
- **Files:** src/combat/trace.js, test/combat-trace-lazy.test.mjs (new). **Lane:** sim
- **Deletes:** Per-event canonicalisation and per-append splice on the default path.
- **Done means on:** On for every fight; digest-ON golden runs unchanged. No flag, no default-off switch.
- **Check:** node --test test/combat-trace-lazy.test.mjs and the existing combat trace tests; npm run -s check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
