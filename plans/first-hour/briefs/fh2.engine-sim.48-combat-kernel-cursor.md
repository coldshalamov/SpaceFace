# fh2-engine-sim-48: The combat step walks its roster a slice at a time, so a wave or a restore never stalls the pre-physics phase

- **Player gets:** The first second of a new wave, a sector entry or a load no longer hitches; ships come in armed and damageable on the next tick, and a pile of simultaneous attacks resolves over two ticks instead of one long one.
- **Feel / skill / environment:** Feel: combat keeps its pulse when many things start at once. Skill: a skilled player who triggers a chain (stunt, bomb, tether throw) is not punished with a stall at the payoff. Environment: all arenas and the Adventure sectors, since every combatant passes the same walk.
- **Design call:**
  - Evidence: `actions` max 130.0 ms against a 1.33 ms mean (d-bench-hitch-0.json; worst step 2290: `actions` 123.96 plus `tacticalAI` 87.19). The `actions` system is one line, `this.kernel.prePhysics(dt)` (src/systems/actions.js), so the burst is inside `prePhysics` in src/combat/kernel.js:258. Its three burst sources, read at HEAD:
    1. The quiet latch (kernel.js:258-275) rescans every combatant when `now >= rescanAt`, every `COMBAT_PREPHYSICS_QUIET_RESCAN_S = 0.5` s: a whole-roster walk in one tick, twice a second.
    2. First-seen combatants: `ensureCombatant` (src/combat/runtime.js:66) builds the runtime, catalog entries and bounds for each new hull inside the same walk. The spawn ledger of job 45 admits at most 4 hulls a tick, but a sector entry, a save restore and a mission spawn bring dozens in one tick.
    3. `sortedEntitiesFromSource` re-sorts the whole roster whenever the membership version moves (kernel.js:707-742), and the version moves on every spawn and death in a fight.
  - Jobs 29 and 29b already own what the roster contains (fixed walls out; type flips). This job owns how the walk is paid. It does not change who participates.
  - Design: three bounded rules, all counted in units, never milliseconds.
    1. **Rolling rescan.** The quiet latch stops forcing a full walk. The rescan walks `ceil(roster / 30)` combatants per tick from a saved cursor, so the whole roster is revisited every 0.5 s exactly as now, in 1/30 slices. A busy find on any slice drops the latch as today.
    2. **First-seen budget.** `COMBAT_ENSURE_PER_TICK = 8` new combatants per tick, in entity-index order; the player and any entity named by a pending hit this tick are always ensured first. An entity not yet ensured is not yet a combatant for exactly the tick it waits: it takes no damage and starts no action, and a hit on it is held (re-queued, never dropped) for the next tick. With the ledger at 4 hulls a tick the budget never delays an ordinary wave; it only slices restores and sector entries.
    3. **Incremental order.** The sorted roster is kept sorted: a membership change inserts or removes by binary search on the existing key (the same id order the sort produced), so a death costs log n, not a re-sort. The order, and therefore every replay, is unchanged.
    4. **Action starts** are split out into job 48b so this job stays inside its budget.
  - What the shooter sees when a hit is held: the hit is applied on the tick its target is ensured, carrying its original timestamp (so kill credit, the order of kills and ricochet bookkeeping use the time the hit happened, not the time it was applied). The hit spark and the hit sound are emitted at hit time, never delayed, so the player sees and hears the impact on the frame it happens. The player is exempt from every cap in this job.
  - Replay-moving only for the budgeted cases (restores, sector entries, more than 16 starts in one tick); judged "plays the same" per AGENTS.md. Record behaviour-lock replays only into `--dir=.devshots/lock/fh2-engine-sim-48` and name any that moved.
  - `src/combat/kernel.js` carries another agent's uncommitted hunks: commit only your own.
- **Build:**
1. Rolling rescan cursor in `prePhysics` and `postPhysics`' matching latch.
2. The first-seen budget in the walk, with the held-hit re-queue (original timestamp kept, spark and sound at hit time); exported constants `COMBAT_ENSURE_PER_TICK` and `COMBAT_RESCAN_SLICES`, and kernel diag counters `ensuredThisTick` and `rescanTouchedThisTick` that job 51 reads.
3. Incremental sorted roster (binary-search insert and remove) replacing the re-sort.
4. Test (test/combat-kernel-cursor.test.mjs, new): a 60-combatant roster arriving in one tick ensures at most 8 a tick and none is lost; the rescan touches at most ceil(n/30) per tick and visits all within 30 ticks; the incremental order equals a fresh sort after 200 random spawns and deaths; a hit on a not-yet-ensured entity lands on the next tick with its original timestamp and its spark event is emitted on the hit tick; one line fails if either exported constant or counter is missing.
- **Files:** src/combat/kernel.js, src/combat/runtime.js, test/combat-kernel-cursor.test.mjs (new). **Lane:** sim
- **Deletes:** the whole-roster quiet rescan, the re-sort on membership change.
- **Done means on:** Always; the only prePhysics walk.
- **Check:** node --test test/combat-kernel-cursor.test.mjs plus the combat tests, through own-tree with your files; npm run -s check:sim (expect it to hold; if a replay moves, it is one of the budgeted cases, say which); then the one number: `bench-sim-fight --scene=swarm12 --profile` row `actions` max, HEAD against after, target under 6 ms.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29b
- **Wave:** 2
