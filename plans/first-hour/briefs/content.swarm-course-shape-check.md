# BUILD BRIEF: content.swarm-course-shape-check — the Pit's thirty rounds can no longer be authored as an unreadable wall, a mixed minefield or a round with nothing new

Lane SIM. Stage 2. First hour true. Priority P1. About 1.5 hours in two landing steps. movesSim false. dependsOn nothing (it lands before `content.swarm-rounds-6-30`, which empties the lists this job creates).

## QUESTIONS FOR THE LEAD (build proceeds on the stated default; none block)

Q1. Rules that fail on today's table (section 2 lists the rounds). Default: this job lands **green**, not red-skipped. Each rule carries an explicit `PENDING` offender list of today's failing rounds. The test asserts (a) every round NOT on a rule's list passes that rule, (b) every round ON the list still fails it (so a fixed round must be removed from the list in the same change), (c) each list is no longer than the ceiling recorded from today's count. The lists can only shrink. `content.swarm-rounds-6-30` finishes by deleting the lists (all rules then hard-fail with no exceptions). No `test.skip` anywhere.
Q2. `content.swarm-rounds-6-30` (intentAppend 4) adds an `affix` field to the cast row contract for rounds 21-29, and it does not exist yet. Default: the check reads `row.affix` defensively (absent, a string id, an array of ids, or an array of `{ id }`; anything else counts as none). Rules 4 and 6 use it today as "no affixes authored". Round 28 (and any future row that legitimately holds two explosive sources) needs a `row.answer` string, which castRound rows lack today; the content job adds it, this job only reads it. No affix field is added to `swarmCourseCast.js` here.
Q3. "A new affix" in rule 4. The content job puts `shielded` on the round 23 singer and again on round 26's Wardens. Default: an affix is new in a round when its (affix id, enemy id) pair has not appeared in any earlier round. Say so if the lead means affix id alone; it is one line.
Q4. The old golden (`test/swarm-course-golden.test.mjs`) byte-froze rounds 1-9 at every arena seed. The `content.swarm-rounds-6-30` convergence paragraph (7) in `plans/first-hour/ops-v2.json` says "fold into the shape check below the old test/swarm-course-golden.test.mjs hashes, then delete that golden", but this job's own intent only says delete. Default: delete it and its fixture, carry no hashes. Rounds 6-9 are rewritten by the content job and the hashes would fail on it by design. Rounds 1-5 stay protected by the existing "plans exactly its cast" and "boss rounds keep their champions" tests in the same file (section 6).
Q5. The two axis-opposite bearing pairs in rule 6 (section 3). Default: `nw`/`se`, `ne`/`sw`, `front`/`rear`, `diagonal_a`/`diagonal_b`, a starting value (a bearing with no listed pair, or an unknown one, fails the check with a plain message rather than passing). Before coding, read the gate positions the arenas use (`src/data/swarmArenaLayout.js`, `SURVIVAL_GATE_GROUPS` at `src/data/survivalWaves.js:32`) and, if a pair is not actually across the room, use the geometric opposite and say so in the test comment.

## 1. What the player gets (plain words)

Nothing changes in the game; the safeguard is for rounds not yet written. After this job nobody can author a Swarm round that opens with a wall of bodies too thick to read, sends enemies from five or more directions in the same two seconds, introduces two new enemy kinds at once, ships a late round (20-29) with nothing new in it, makes a boss opening crowded, or puts two kinds of explosives in the same round so the room sets itself off. Round 8 keeps its Jackal mines and its Darts: shoving the Darts into the mines is a chain the player starts, and the Darts come in from the side opposite the minefield. The test runs in well under a second with no game running, and every failure message says what the player would feel.

## 2. What exists today (verified at HEAD with the commands named)

- `test/swarm-course-cast.test.mjs` (424 lines, `wc -l`) holds eight sim-driven tests (`grep -n "^test("`: lines 140, 154, 174, 209, 229, 271, 321, 405, 417) and imports `swarmCastFor`-family data plus `swarmBossFor`, `bossPackagesFor`, `isSwarmBossWave`, `swarmCastQuota`, `swarmPressureAt`, `swarmRosterFor`, `resetSwarmPressureState` from `src/data/swarmMode.js` (lines 36-44). The test at line 154 pins each round's authored body count to `swarmPressureAt(w, 0)`. `content.swarm-rounds-6-30` voids that claim (rounds 16-29 all open at 19 bodies today); it, not this job, rewrites that one test.
- `src/data/swarmCourseCast.js` (528 lines): `SWARM_COURSE_CAST` is 30 rows. Rows 1-10 are `recipeRound(...)` (they carry `plan` and a one-line `answer`, e.g. round 8's `"Shove the Darts into the Jackal's own mines"`); rows 11-30 are `castRound(...)` and carry **no** `answer`. No row carries `affix`. `swarmCastFor(wave, arenaId)` is at :436 (it swaps in Foundry-only variants of rounds 1 and 4 when `arenaId` is the Foundry; those differ only by `pressApproaches` routes, so the check reads the arena-free row), `swarmCastIdsFor` :448, `swarmCastFirstWaveFor` :462. `afterOpeningBeat` already exists on resolved packages (:1543) and on round 1's recipe (seven of its ten Wasps).
- `src/data/swarmMode.js:1496` `swarmCastPackages(wave, bossOverride)` is the pure resolver the planner calls (`survivalWavePlanner.js:488`). It folds in the boss's packages, resolves `gate`, `gateIndex`, `'free'` and `'same'` to a literal bearing (`swarmGateFor` :1608, `swarmFreeGateFor` :1721), and returns `{ atTick, gateGroup, enemyId, count, debut?, staged?, afterOpeningBeat?, distance? }`. `SWARM_DEBUT_TICKS = 4 * 60` (:142). The test must read bearings and ticks from this, never from the raw rows, because `gateIndex` rows have no bearing until resolved. A tick is 1/60 s, so a 2 s window is 120 ticks.
- `src/data/swarmCourse.js` (133 lines): `SWARM_COURSE[i].twistId` is the round's room verb (null for 14 rows, e.g. rounds 1-6, 9-11, 14, 15, 17, 25, 26, 30; `mine_drift` on round 8).
- Affixes: `src/data/swarmThreats.js:54` lists nine, including `volatile`. They are rolled at runtime from round 21 (`SWARM_AFFIX_FROM_WAVE = 21`, :74) and are not authored per round, so authored data carries none today.
- `test/swarm-course-golden.test.mjs` (82 lines) reads `test/fixtures/swarm-course-golden-r1-9.json`. `git grep -n "swarm-course-golden"` shows the only code that opens the fixture is that test. Mentions elsewhere are comments or history: `src/data/swarmBossTricks.js:14`, `design/program/codex/CX-020-thirty-composed-rounds.md:76`, `design/program/fleet/packets/W2-FREIGHT-LANE.md:40`.
- `test/swarm-course-cast.test.mjs` is **CRLF** (`file` reports CRLF line terminators); `test/fixtures/swarm-course-golden-r1-9.json` and the `src/data` files are LF. New lines in the test file must be CRLF too (a mixed-ending file makes the whole file show as changed): after editing, `git diff --stat -- test/swarm-course-cast.test.mjs` must show only added lines, and `git diff --check` must be clean.
- `design/program/engine/inventory.json` (generated by `node scripts/engine/inventory.mjs`; its `--check` covers `src` files only) lists `test/swarm-course-golden.test.mjs` as an importer of two src files. Do not hand-edit or regenerate it (a shared generated file other agents move); name it in the report so the lead regenerates.
- `content.swarm-rounds-6-30` also adds `beats:[{trigger,packages}]` to rows 6-29 (state-triggered second and third arrivals through a different door). They are not on a tick clock, so rules 1 and 2 (two-second windows) judge the opening arrivals only, which is what `swarmCastPackages` returns. Rules 3 and 6 (kinds and explosives) must also read `row.beats[].packages[].enemyId` defensively, so a Jackal or Dart hidden in a later beat is still counted and a kind first seen in a beat still counts as that round's debut. No `beats` exist today.
- `git status --short test/swarm-course-cast.test.mjs test/swarm-course-golden.test.mjs src/data/swarmCourseCast.js` printed nothing at the time of writing (clean).

**What each rule reports on today's table.** Computed with a throwaway node script (not committed, not in the repo) that imported `swarmCastPackages`, `SWARM_COURSE_CAST` and `SWARM_COURSE` and walked rounds 1-30 (counts below come from that run; the builder's own test will print the same lists):

| Rule | Failing rounds today | Why |
|---|---|---|
| 1 bodies in any 2 s window (limit 10 for 1-15, 12 for 16-30) | 10, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23, 24, 26, 27, 28, 29 (16 rounds) | worst windows: r10 11, r11 14, r12 15, r14 12, r15 11, r16 19, r17 14, r18 19, r21-24 19, r26 19, r27 18, r28 19, r29 19 |
| 2 distinct bearings in a 2 s window (limit 4) | 16, 23, 24, 28, 29 | r16 5, r23 8, r24 5, r28 8, r29 8 |
| 3 more than one new kind debuting | 19 | Lawman and Cutter both first appear |
| 4 rounds 20-29 add nothing new | 26 | "The Umbrella, Again": no new kind, no new verb (twistId null), no affix |
| 5 boss opening above 11 | none | boss openings are 10, 11, 11, 11, 10, 11 |
| 6 more than one explosive source | 8, 28 | r8: Jackal, Dart and the `mine_drift` card (three), and the Darts share bearing `nw` with the mines; r28: Jackal and Dart, no `answer` to name both |

Passing today: rule 1 on 1-9, 13, 19, 20, 25, 30; rule 2 everywhere else; rule 3 everywhere else; rule 4 on 20-25, 27-29; rule 5 everywhere; rule 6 everywhere else. Kinds debut today at: r1 Wasp, r3 Dart, r4 Zealot, r5 Dreadnought (boss), r6 Bruiser, r7 Lancer, r8 Jackal, r9 Tether Raider, r10 Corsair, r11 Warden, r12 Reaver, r13 Ghost, r14 Anchor, r15 Mirrorjaw (boss), r17 PD Screen, r19 Lawman and Cutter, r20 Yardmaster (boss), r25 Anvil (boss), r30 Regent (boss).

## 3. The design call (made by the lead; not reopened)

Extend `test/swarm-course-cast.test.mjs` with a pure data check: no sim, no boot, no `Math.random`, under a second. No parallel test file. Import the cast table and the resolver; fail on:

1. Authored arrivals in any 2 s window (120 ticks, window start at each package's `atTick`) above 10 bodies for rounds 1-15, above 12 for rounds 16-29. Round 30 uses the 16-29 limit (it passes today at 11). A package flagged `afterOpeningBeat` arrives at the end of the opening beat, not at its authored `atTick` 0: place it at `SWARM_DEBUT_TICKS`. Message example: `round N throws B bodies in two seconds — a wall of bodies the player cannot read`.
2. More than 4 distinct `gateGroup` bearings among arrivals in one 2 s window. Message: the player is surrounded before they can pick a target.
3. More than one new enemy kind debuting in a round. A kind debuts in the first round whose stream, resolved packages (boss packages included) name it. Message: two new things to learn at once.
4. Rounds 20-29 each add at least one of: a new kind, a new room verb (`twistId` not used in any earlier round), a new affix (Q2, Q3). Message: the round teaches nothing new. (CONVERGENCE 12-06 gives rounds 20-24 a new silhouette or verb; this is its guard.)
5. A boss-round opening above 11 (sum of resolved package bodies on rounds 5, 10, 15, 20, 25, 30). Message: the boss is buried under its chaff.
6. More than one explosive source in a round. Sources, counted once each per round (not per package): a Jackal mine (`mine_layer_jackal` in the stream or packages), a Dart fuse (`detonator_dart`), a volatile affix (`row.affix` naming `volatile`, Q2), a mine card (`twistId === 'mine_drift'`). Message: the room sets itself off, a chain the player did not start.
   - **LEAD CALL 12-06 (overrides the flat "more than one" wording for exactly this case).** Two sources are allowed only in a row whose stated answer (`row.answer`) names both: Jackal is named by `/jackal/i`, Dart by `/dart/i`, mine card by `/mine/i`, volatile by `/volatile|explod/i`. Any three, or any two with no `answer` naming both, fail. Round 8 keeps its Jackal mines and Darts. When the two allowed sources are Jackal and Dart, the Darts must enter from the bearing opposite the minefield: no Dart package shares a bearing with any Jackal package, and every Dart package's bearing is the axis-opposite (Q5) of the bearing of the largest Jackal package, so the round can never set itself off. Today's round 8 fails this twice: it also deals the `mine_drift` card (the content job drops it, per its intentAppend 3), and the Darts arrive at tick 264 on `nw`, the same bearing as the four mines.
7. Do **not** check an arenaPhase/twist conflict table (not verified).
8. Delete `test/swarm-course-golden.test.mjs` in the same change (Q4).

Landing form (Q1): each rule is a named function over `(round, resolvedPackages, row, course)` returning a plain-words failure or null. A `PENDING` object maps rule name to today's failing rounds (the table in section 2) with a `CEILING` count beside each. Because `afterOpeningBeat` and affix reads are defensive, the code stays valid when the content job adds fields.

## 4. Files owned and NOT to touch

Owned: `test/swarm-course-cast.test.mjs` (edit), `test/swarm-course-golden.test.mjs` (delete), and `test/fixtures/swarm-course-golden-r1-9.json` (delete; not in the job's file list but orphaned the moment its only reader goes, verified in section 2).
NOT to touch: `src/data/swarmCourseCast.js`, `src/data/swarmCourse.js`, `src/data/swarmMode.js` (the content job owns them; import only). Do not edit the stale mentions of the golden in `src/data/swarmBossTricks.js:14`, `design/program/codex/CX-020-thirty-composed-rounds.md` and `design/program/fleet/packets/W2-FREIGHT-LANE.md`; list them in the report so the lead can delete them. Do not rewrite the line-154 pressure test (content job).

## 5. Steps (each lands on its own with the game working; commit by exact path)

Before each step: `git status --short test/swarm-course-cast.test.mjs` and `git log --oneline -3 -- test/swarm-course-cast.test.mjs`. If the file is dirty with another agent's hunks, commit only yours with `scripts/fleet/own-commit.sh`.

Step 1 — the check.
a. Add imports: `swarmCastPackages`, `SWARM_DEBUT_TICKS` from `../src/data/swarmMode.js` (extend the existing import at :36-44), `SWARM_COURSE` from `../src/data/swarmCourse.js`.
b. Add a section "THE SHAPE OF THE COURSE" after the existing tests: helpers `resolved(round)` (`swarmCastPackages(round)` with `afterOpeningBeat` bodies moved to `SWARM_DEBUT_TICKS`), `windows(round)` (sliding 120-tick windows from each arrival tick), `kindsOf(round)` (stream ids, resolved package ids), `debuts(round)` (kinds not seen in earlier rounds), `explosiveSources(round)`, `affixOf(row)`.
c. Six rule functions per section 3, each failure string stating the experience.
d. `PENDING` and `CEILING` per section 2 (rule 1: 16 rounds, rule 2: 5, rule 3: 1, rule 4: 1, rule 5: 0, rule 6: 2; these are today's counts, not targets. The numeric limits 10, 12, 4 and 11 are the lead's starting values from the job intent, kept as written; the content job aims lower, 6-8 bodies in rounds 6-15 and 8-10 in 16-29, and that aim is not a gate here). One `test()` per rule: it fails with the round and message for any round outside its list, fails with "round N now passes: remove it from PENDING" for any listed round that passes, and fails if the list is longer than its ceiling. A final test asserts every `PENDING` round is within 1-30 and no list holds a duplicate.
e. `node --check`, then the test (section 7). Commit: `git commit -m "Swarm: the course's shape is checked as data (wall of bodies, bearings, new kinds, explosives); today's offenders are listed and can only shrink" -- test/swarm-course-cast.test.mjs`.

Step 2 — retire the golden (step 1 already stands alone and green; the golden still passes until here, and nothing reads it afterwards).
a. `git rm -- test/swarm-course-golden.test.mjs test/fixtures/swarm-course-golden-r1-9.json` (exact paths only; this stages just those two). Update the now-false comment in `test/swarm-course-cast.test.mjs` if it names the golden (it does not today).
b. Re-run the cast test and `git grep -n "swarm-course-golden" -- test scripts package.json` (no live reader may remain).
c. Commit by path: `git commit -m "Swarm: retire the rounds 1-9 byte golden; the shape check and the cast tests now guard the course" -- test/swarm-course-golden.test.mjs test/fixtures/swarm-course-golden-r1-9.json`.

## 6. Tests

All in `test/swarm-course-cast.test.mjs`, new, pure data, one `test()` each:
- **no wall of bodies**: no round outside the list puts more than 10 (rounds 1-15) or 12 (16-30) bodies on the player in any two seconds; every round on the list still does.
- **no surround**: no round outside the list sends five or more bearings in one two-second window.
- **one new thing at a time**: no round outside the list debuts more than one new enemy kind.
- **late rounds teach something**: rounds 20-29 each bring a new kind, room verb or affix (round 26 on the list today).
- **boss openings stay light**: no boss round opens above 11 bodies (list empty today).
- **the room never sets itself off**: no round carries more than one kind of explosive, except a round whose stated answer names both; the allowed Jackal-and-Dart round brings the Darts in from the side opposite the mines. Rounds 8 and 28 are listed today.
- **the lists only shrink**: list length at or below the ceiling, no duplicates, listed rounds still fail.
- Unit pins on the rule functions with hand-made rows (not the real table): a 13-body one-tick window fails rule 1; a 12-body round at round 16 passes; an `afterOpeningBeat` body lands at the beat end; Jackal plus Dart with an `answer` naming both and Darts on the opposite bearing passes; the same with Darts on the Jackals' bearing fails; Jackal plus Dart plus `mine_drift` fails even with the answer; no `answer` fails. The existing eight sim tests stay unchanged and green.

Deleted: `test/swarm-course-golden.test.mjs`. It pinned a byte-hash of rounds 1-9 that the content job is about to rewrite on purpose (a test that pins an old rule you were asked to change may be deleted).

## 7. Checks

- `node --check test/swarm-course-cast.test.mjs`
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 -Own test/swarm-course-cast.test.mjs test/swarm-course-cast.test.mjs` (one call; the new tests must each report in well under a second; the file's existing sim tests take their usual time).
- `node scripts/test-kit/own-tree.mjs --own=test/swarm-course-cast.test.mjs -- npm run -s check:sim` (exact; no source changed so the sim hash is unmoved by construction; one run is enough).
- After step 2: `git grep -n "swarm-course-golden" -- test scripts package.json` prints nothing.

## 9. Rules

Never `git merge`, `pull`, `stash`, `rebase`, `git add -A` or `commit -a`; no tree-wide reset, restore or clean; never `git checkout --` or restore a file you did not edit in this job; never build a revert list from `git status` or `git diff`. Keep line endings as found (check the file's existing CRLF or LF before editing and keep it). Do not push. No game boots. Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## 10. Report

Lead with done or not done. Name `design/program/engine/inventory.json` (stale importer rows for the deleted test) with the other stale mentions. Then: the two commit shas; what the player now gets (nothing visible; future rounds cannot ship as a wall, a surround, a double debut, an empty late round, a crowded boss opening or a self-detonating room); the check output (the rules' printed offender lists matching section 2, and the safe-test line); and what is unverified: that the axis-opposite pairs in Q5 match the arena gate geometry, that the `affix` field shape matches what the content job lands (Q2), and the stale golden mentions left in `src/data/swarmBossTricks.js:14`, `CX-020-thirty-composed-rounds.md:76` and `W2-FREIGHT-LANE.md:40`. Note for `content.swarm-rounds-6-30`: it empties every `PENDING` list (the test tells it which round is still red), deletes `PENDING` and `CEILING`, and rewrites the line-154 pressure test.

## LEAD ANSWERS (22:15 2026-12-06)
1. Q1 default accepted: land green with explicit PENDING offender lists that may only shrink. Each list entry names the round and the rule; the content job empties them.
2. Q2 default accepted: read `row.affix` and `row.beats[].packages` defensively.
3. Q3 default accepted: a new affix is a new (affix id, enemy id) pair.
4. Q4 default accepted: delete the golden and its fixture; carry no hashes forward.
5. Q5 default accepted for the opposite-bearing pairs.
