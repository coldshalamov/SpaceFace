# D-FH2-FIXSOON-B17 — BATCH: the chart's hold row reads the real hold, touch pylon presses keep their queue, and three stale lines tell the truth

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`. At most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new. Do not push. No game boots.

Checklist rows: gate 26g (wf_7c1c4a4a-b41) unrelated reds at HEAD and nits on 77c55b3def7, f0ebf62cdcf, 5de723f2fbf, fb8387fccbb and f44b6cb6124.

**Changes:** three small file-disjoint jobs below. Each is built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** every job in this batch LANDED (or REVERTED with the refuter's reason), its named test red at HEAD goes green, and the sim hash does not move.

**Done when:**
- every job is LANDED, or REVERTED with the refuter's reason;
- each job's named tests pass at HEAD plus the batch, through own-tree;
- `npm run -s check:sim:quick`, run through `node scripts/fleet/game-lock.mjs run --`, stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

**Budget:** 45 minutes.

## Job 1 — fix17-chart-hold-row: the chart's Cargo row shows the ship's real hold with its unit

**Files:**
- `src/ui/galaxyMap.js`
- `test/inf-chart-hold-4242.test.mjs`

**The failure.** `test/inf-chart-hold-4242.test.mjs` fails both cases at HEAD: it gets '0/250' where it expects '0/40 u'. The chart Economy tab's Cargo row (galaxyMap.js ~7139-7146) prints `${usedVolume}/${capVolume}` with no ' u' unit, and its capVolume reads 250.

**Decide from the data, then fix:**
1. Read what the player's starter ship's hold really is. Use the same source the station cargo screen and the flight HUD use for hold capacity.
2. If the row reads the wrong source (250 is a different capacity, for example mass or a station store), make it read the true hold, and print the unit the rest of the UI uses for volume (' u').
3. If 250 is the true current hold and the test pins an old ship, keep the code and update the test with the new rule in its message.

Either way, the chart and the cargo screen must show the same number.

**Checks:** that test, plus `git grep -l "galaxyMap" -- test` filtered to Economy/cargo tests (at most 4), through own-tree.

## Job 2 — fix17-touch-pylon-buffer: touch pylon presses keep the 64-edge queue

**Files:** `src/systems/input.js` and/or the mobile touch reducer it uses (find it from the failing test's imports), plus `test/arsenal-presentation-input-integrity.test.mjs`.

**The failure.** In `test/arsenal-presentation-input-integrity.test.mjs` ~308, 'touch pylon buffering keeps the existing 64-edge bound' gets `_keyEdgeQueue.length` 0 where it expects 64. The red predates the gate commits, so a recent change to touch edge buffering is the likely cause.

**Steps:**
1. Find which commit stopped the edges being queued. Use `git log -5 --format='%h %ci %s' -- <file>` on input.js and the reducer, plus the revhook load-hook bisect recipe if needed.
2. Then do one of:
   - **Edges still matter:** restore the queuing for touch pylon edges. A touch player who taps Pylon several times in one frame must not lose taps.
   - **Path deliberately deleted:** if the queue was removed on purpose, because touch now reaches the sim another way, rewrite the test to pin the new path, with the new rule in its message.

**Budget:** 25 minutes. If the cause is not found in that time, REVERT nothing, write what you found into the receipt, and move on.

**Checks:** that test plus up to 4 input tests that name touch or pylon, through own-tree; `check:sim:quick` through game-lock (exact).

## Job 3 — fix17-stale-lines: docs, one loose test and the smoke's dwell tell the truth

**Files:**
- `ARCHITECTURE.md`
- `SAVE_SCHEMA.md`
- `test/market-quote-once-per-render.test.mjs`
- `scripts/probe-player-build.mjs`
- `scripts/run-vm-lane.mjs`
- `src/render/vfx/hazardArcVfx.js` (comment only)

**Changes:**
1. **Damage-numbers docs.** `ARCHITECTURE.md` ~328 and `SAVE_SCHEMA.md` ~559/573 still list the deleted `showDamageNumbers` key. Name `settings.gameplay.damageNumbers` (default true; a legacy false migrates once on read) instead.
2. **Market quote test.** In `test/market-quote-once-per-render.test.mjs` ~53-65:
   - assert at least one quote per visible row (`n >= 1 && n <= allowed`);
   - match the buy price in the row's buy cell specifically, using a word-boundary regex.

   **Write the regex with the Edit tool, never through a shell heredoc**: a backslash-b passed through a shell turns into a backspace byte. Check `git show HEAD | grep -c $'\x08'` is 0 after the commit.
3. **Smoke dwell.** In `scripts/probe-player-build.mjs`, the setup dwell can no longer run on the one-press Swarm route. Line ~136 rejects coldLaunch with swarmArena, and the dwell sits only on the arena branch. Add setupDwellMs to the title dwell before the door press on the one-press route, and record it as actualSetupDwellMs. Keep `scripts/run-vm-lane.mjs` arms meaningful, and say in the receipt what each arm now measures.
4. **Arc VFX comment.** `src/render/vfx/hazardArcVfx.js` ~24: the header comment says 'a reduced-flash player gets one steady bolt'. Make it read 'a reduced-motion player gets one steady bolt; reduced-flash dims and slows the strikes'. Comment only; no code change in this file.

**Checks:**
- `node --check` on both scripts;
- the market test through own-tree;
- `git grep -n showDamageNumbers -- ARCHITECTURE.md SAVE_SCHEMA.md` prints nothing.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Preserve each file's line endings. Check `git diff --numstat` before every commit: hundreds of lines means a CRLF flip; convert it back.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal neon-industrial look stays.
- The house pattern style is neon clockwork: never fantasy, never steam.

## Do not touch
- `src/ui/swarmTeaching.js`, `src/ui/screens/crucible.js`, `src/ui/loadingPresenter.js`.
- Anything outside each job's files.
