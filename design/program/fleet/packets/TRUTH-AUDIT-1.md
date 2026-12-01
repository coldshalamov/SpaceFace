# TRUTH-AUDIT-1 — everything that landed today does what its receipt says, and broke nothing next to it

Seat: DeepSeek. Lock-free: no game boot, no game lock. The owner, 2026-12-01: "make sure what gets made works properly
and was done right, no regressions." The owner plays the game live tonight.

## Scope
About 144 commits landed on master today. List them with:
```
git log --since="2026-12-01 00:00" --no-merges --format='%h %s' -- src electron scripts styles index.html
git diff 65951bebeb^1 65951bebeb --stat -- src styles   # PR #1136 (statuses, fire, flamethrower), merged today
```
Group them by lane (the subject prefix before the colon, e.g. `SHIP-TRIAD-1`, `GL-ERROR-1`, `TEXTURE-LATE-1`,
`ADV-BERTH-1`, `D1`-`D9` from #1136). Each lane has a packet `design/program/fleet/packets/<LANE>.md` and usually a
receipt `.devshots/director/marathon/<LANE>.RECEIPT.md`. Some #1136 items have no packet; its PR body is the claim
(`gh pr view 1136 --json body -q .body`).

**Order (show route first):**
1. Swarm rounds 1-5: the survival and swarm systems, boss AI, `barkDirector`, `hud`, `swarmJuiceHud`, `swarmTeaching`,
   `survivalAnnounce`, `swarmCourse`, and #1136's flamethrower and thermite in Swarm.
2. The Adventure opening: undock, Helios, the dock, the first job, and the first haul road.
3. Presentation: residency, `presentationRunner`, `adaptiveQuality`, tumble and recovery presentation, textures and GL
   errors.
4. Everything else.

## For each lane, answer four questions in the receipt table
1. **Claim vs code.** Does the diff do what the receipt says? Trace it from the ordinary player route (input, the
   mode's update loop, or the event that fires it) to the change. Built but unconnected counts as a finding.
2. **Neighbours.** What else reads or writes what it touched?
   - One owner per piece of state: does it write state another system owns?
   - Mode guards: is Swarm-only code guarded from Adventure, and the reverse?
   - Saves: did a saved shape change without a migration?
   - Determinism: no `Math.random()`, `Date.now()` or `performance.now()` in `src/core`, `src/systems`, `src/sim`,
     `src/ai` or `src/combat`.
   - The render/HUD per-frame path: no new allocation per frame (object or array literals, closures, `.map`/`.filter`
     in a loop that runs every frame).
3. **Tests.** Run the focused tests the receipt names: `node --test --test-concurrency=2 <files>`.
4. **Verdict:** `OK`, `FIXED <sha>`, or `ROUTED` (a finding the lead must route), each with its cause at file:line.

## Then the suite, against this morning's baseline
- The baseline is the list of master failures in PR #1137's body (`gh pr view 1137 --json body -q .body`; it lists
  about 37 failing files on this morning's master).
- Run the suite in shards: `node --test --test-concurrency=2 test/<letter>*.test.mjs`. The machine is shared, so never
  run everything at once.
- Every red NOT on the baseline is a candidate regression. For each, find the commit with `git log -S` or by reading
  the test and the code it exercises, then classify it:
  - **regression:** fix the code, with the test as proof;
  - **the test pins an old rule a ruling or a packet changed today:** rewrite the test to the new rule, with the rule
    in its message;
  - **flaky or harness:** say so, with evidence.

## Fix rules
- Fix a regression yourself only when the cause is clear and the fix is small (under about 40 lines). Add a focused
  test and commit by exact paths: `TRUTH-AUDIT-1: <lane> — <one line>`.
- **Do not edit files that running lanes own.** Report those as `ROUTED`, with file:line and the fix you would make:
  - ADV-BERTH-1: `src/systems/world.js` (dock readiness), `src/core/dockRange.js`, `routeFollower`,
    `src/ui/berthOffer.js`, `src/render/dockingCradle.js`, and the bottom-left HUD plate;
  - VANISH-1: `src/render/residencyManager.js`, the warm path, `design/overhaul/backend-budgets.json`,
    `scripts/check-backend.mjs`;
  - FOUNDRY-PROPS-1: `src/render/arenaSets/foundrySet.js` and the Foundry layout;
  - LOAD-3: `src/render/partsLibrary.js`, `src/render/renderer.js`, `src/render/openingGpuAdmission.js`;
  - HUD-POLISH-1 (ZCode): `src/ui/orrery/speedDial.js`, `src/ui/orrery/flightCluster.js`, `src/ui/orrery/tokens.js`,
    and the HUD CSS;
  - BEAT-11-LOOK-1: `src/data/encounters/587-first-haul-ambush.js`, `src/systems/travelLanes.js`,
    `src/data/travelLaneRoutes.js`, `scripts/probe-first-haul.mjs`.
- `npm run check:sim` must keep its sha256 (`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`,
  unless a running lane re-recorded it today; check `git log -3 -- test/47a.telemetry.save-v27.expected.json`). A fix
  that moves it is either a bug in your fix or must be routed.
- Also run `npm run check:src-syntax` and `npm run check:src-imports` at the end.

## Receipt
Write `.devshots/director/marathon/TRUTH-AUDIT-1.RECEIPT.md`, appending as you go. Your run can end at any time, so the
receipt must always be current. It holds:
- the lane table: lane, claim, verified (how), neighbours checked, verdict, cause file:line;
- the suite table: shard, reds, baseline reds, new reds, and the classification of each new red;
- at the top, a 5-line summary: what is broken on the show route right now, worst first.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- Never loosen an assertion to make a test pass.
- Never write the word "demo".
