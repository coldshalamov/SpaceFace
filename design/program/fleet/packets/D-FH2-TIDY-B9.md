# D-FH2-TIDY-B9 — BATCH: the Help sheet names Cloak only for a pilot who has one, the Swarm census says what it caches, and a loading stage belongs to its newest wait

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- 3 jobs. Write the receipt at minute 0 and update each row as the job lands. Commit each job the moment its checks pass. At minute 40, start nothing new.
- Do not push. No game boots. Start no background game-lock runs: run each check in the foreground, and exit once the batch is done.

Checklist rows: gate 26i (wf_625e2f03-6c0) nits on fd72e12388e and c64eb6ec660, and the B16 finisher's open item (the Help sheet still lists Cloak for every pilot).

**Changes:** three file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** all three jobs LANDED (or REVERTED with the refuter's reason). check:sim stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb, and every replay stays exact.

**Budget:** 45 minutes.

## Job 1 — tidy9-help-cloak-when-fitted: the Help sheet shows Cloak only to a pilot who has a cloak

**Files:**
- `src/ui/screens/help.js`
- `test/help-flight-verbs.test.mjs`

**Background.** Since `10fa04f01fb`, the Q wheel seats the Cloak slice only when `state.massline2.cloak.available` is true. The Help sheet (`help.js` ~151, ~178, ~201, ~376) still lists Cloak and its key for every pilot, so a pilot with no cloak is told about a verb they cannot use.

**Changes:**
- Build the Cloak rows from the same flag the wheel reads.
- A pilot with no cloak sees no Cloak row. A pilot with a fitted cloak sees it as today.
- The key-binding list in Settings keeps the cloak binding, so the player can still rebind it before they own one. Only the Help sheet's verb rows follow the flag.

**Checks:** that test gains both cases (no cloak, cloak fitted) and passes through own-tree, along with any test that imports `help.js` (at most 3 more).

## Job 2 — tidy9-census-cache-contract: the Swarm census states and pins what it caches

**Files:**
- `src/systems/survivalWave.js`
- `test/survival-wave-census.test.mjs`

**Changes:**
1. Delete the dead write `if (member) member.combat = combat;` (~2077) and its test assertion "the record rides the member". Nothing reads `member.combat`: the passes read `row.combat`.
2. Comment `_census` (~2046-2053): member state (alive, disabled, forceFlee, pirateDisengage, combat capabilities) must not change between census reads inside `update()` unless the change bumps `_cohort.rev`.
3. In `_resetWave` (~2656-2664), set `this._censusState = null`, so the census never keeps a previous run's cohort and entities alive.
4. Add one test that uses the real CohortMap (built through `_resetWave`), flips a member's `data.disabled`, and asserts the count changes only after the cursor advances.

**Checks:**
- the census test plus `test/swarm-overhaul-straggler-release.test.mjs` and `test/swarm-hunt-order.test.mjs`, through own-tree;
- `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick`, which must be exact;
- `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs check --jobs=1 --only=swarm-r12-tape`, which must PASS. If the id is wrong, pick the longest swarm replay in `design/program/engine/replays`.

If any replay moves, REVERT the job and write which field moved. This is a pure tidy, so nothing may move.

## Job 3 — tidy9-loading-span-newest-handle: a loading stage belongs to its newest wait

**Files:**
- `src/core/loadSession.js`
- `test/boot-stage-ledger.test.mjs`

**Background.** Within one live session, a second handle for the same stage can arrive while the first is still pending. `begin()` (~83-84) then hands it the first handle's token, so the older handle settling late closes the newer handle's wait early, and the span keeps the older start time.

**Change.** When `watchOpeningHandles` (~206-210) sees a different handle for a key that is already open, end the open span with its held token and begin a fresh one, so the newest handle owns the span.

**Checks:** a new test case (a second handle for an open stage; the older settles first; the span stays open until the newer settles, with the newer start time) and the rest of boot-stage-ledger, through own-tree.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Preserve line endings: run `file <path>` before and after, and check `git diff --numstat` before every commit.
- Never run git reset, restore, checkout --, clean, stash, merge or rebase. Commit only by path: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`.
- Run every sim check only through `node scripts/fleet/game-lock.mjs run --`. The shared machine ran out of memory on 12-08 when checks ran outside it.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal neon-industrial look stays.
- The house pattern style is neon clockwork: never fantasy, never steam.

## Do not touch
Anything outside each job's files.
