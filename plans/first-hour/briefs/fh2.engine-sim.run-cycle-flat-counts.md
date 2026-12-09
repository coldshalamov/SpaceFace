# fh2-engine-sim-run-cycle-flat-counts: Run Swarm, die, press Again six times: nothing the game keeps grows

- **Player gets:** A pilot who presses Again all evening plays round one of run twenty with the same memory and the same speed as run one: no bus listener, tracked list or world table keeps what the last run left behind.
- **Feel / skill / environment:** Feel: Again stays instant in hour three. Skill: none. Environment: none.
- **Design call:**
  - `fh2-gap-pool-caps-table` bounds the named pools inside one long run. The other leak class is across runs: a system that adds a bus listener, a `Map` entry or a list row on `run:started` or `game:new` and never takes it off on `run:ended`. `test/reinit-listener-drain.test.mjs` proves three systems drain on re-init; nothing proves the whole game does across Again.
  - One generic gate, through the live producer: `test/run-cycle-flat-counts.test.mjs` boots the real headless game once (`bootHeadlessGame` in `src/testing/bots/harness.js`, production runtime profile), steps 600 ticks of a Swarm room, then repeats six times the same path the Again button takes (`runNewGameSimBoot` with `crucibleLaunch: true` and the same `crucibleSetup`, then `game:started`) and steps 600 ticks each time. After each cycle it takes a footprint: the total bus listener count (`bus._listeners`, summed over events), `state.entities.size`, and the size of every top-level `Map`, `Set` and `Array` on `state` and on each system's `this` that the runtime registry exposes (`rt.getSystem(...)`). Assert footprint of cycles 3-6 equals cycle 2 for every entry (cycle 1 may warm lazily; an entry that legitimately varies with the seeded room is excluded by name in an `ALLOWED_VARIES` list in the test, each with a one-line reason).
  - A growth the gate finds is fixed in the owner system: release in its `run:ended` or `_reset` path, or drop the unsubscribe in `destroy`. One owner writes each piece of state; fix it where it lives, not in a central sweeper.
  - Behaviour must not move: fixes only free things that the next run never reads. `check:sim` stays exact; a moved hash means the fix cleared something the next run reads, so revert that fix and list it.
- **Build:**
1. `test/run-cycle-flat-counts.test.mjs` with the footprint helper in the test file.
2. Fix each entry the gate names in its owner system (list each in the commit message).
- **Files:** test/run-cycle-flat-counts.test.mjs (new), plus the owner system files the gate names under src/systems and src/core (take only your hunks; each is named in the commit message). **Lane:** sim
- **Deletes:** Nothing; it adds the gate and removes retained state.
- **Done means on:** Every Again.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 3

## Risk tier and checks
Tier 3 (touches simulation systems, many callers). `node --test test/run-cycle-flat-counts.test.mjs test/reinit-listener-drain.test.mjs test/swarm-again-session-recook.test.mjs`; `npm run -s check:sim` exact; `node scripts/engine/behaviour-lock.mjs check`. No still. The strongest reviewer reads the diff; one fix round.

## Done when
- Press Again six times in a row: every round opens and plays the same as the first.
- Number: footprint entries that differ between Again 2 and Again 6, before (the gate on HEAD, report the names) -> 0.

## Stop rules
- Budget 90 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines. Entries not fixed in time go in the `ALLOWED_VARIES` list with the owner named, so the gate lands green and the next batch owns them.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `runNewGameSimBoot` Again path), never by setting the field by hand.
