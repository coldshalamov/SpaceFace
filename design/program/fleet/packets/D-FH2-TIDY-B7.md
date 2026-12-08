# D-FH2-TIDY-B7 — BATCH: the kill-replay file keeps only what ghost wrecks use, and a rope-share tumble whooshes for the player

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- 2 jobs. Write the receipt at minute 0 and update each row as the job lands. Commit each job the moment its checks pass.
- Do not push. No game boots. Start no background game-lock runs: run each check in the foreground and exit once the batch is done.

Checklist row: receipt review wf_1eb8cdfe-571 (12-08 18:15) follow-ups on D-FH2-KILL-RECORD and D-FH2-FIXSOON-B11.

**Changes:** two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** both jobs LANDED (or REVERTED with the refuter's reason); every replay stays exact (check:sim sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

**Budget:** 45 minutes.

## Job 1 — tidy7-kill-replay-dead-exports: the kill-replay file keeps only what ghost wrecks use

**Files:**
- `src/systems/killReplay.js`
- `test/fb-one-kill-recorder.test.mjs`
- `test/wave-b9-kill-replay.test.mjs`

**Background.** `e01435735ac` stopped Swarm deaths recording a kill replay. Since then `killReplayActions`, `skipKillReplay` and `replaySampleAt` have no caller outside tests. Check that yourself with `git grep -n "<name>" -- src scripts tools`.

**Changes:**
1. Delete each function that has no caller in src, scripts or tools.
2. Delete the test cases that only exercise those functions. Keep every case that covers the Adventure black box (`ADVENTURE_TAPE_S`, the pose stride, `uniqueWrecks.js`, `runShareCode.js`). If a test file ends up empty, delete the file.
3. For `captureKillReplay`, `noteKillReplaySample` and `resetKillReplay`: keep any that src still calls, and delete any that nothing calls.

**Checks:**
- the two tests through own-tree;
- `git grep -n "killReplayActions\|skipKillReplay\|replaySampleAt" -- src test scripts tools` prints nothing;
- `npm run -s check:sim:quick` through game-lock is exact.

## Job 2 — tidy7-tether-share-whoosh: a tumble the player causes through a shared rope whooshes

**Files:**
- `src/systems/tetherGameplay.js`
- `test/tumble-whoosh-local.test.mjs`

**Background.** A tumble passed down the player's rope (`_shareHelmLoss` / `_publishBridleCatchHitstun`) publishes hitstun provenance with `tag: 'massline_share'` or `'twin_bridle_catch'` and no `actorId`. `src/audio/combatVerbCues.js` (~554-559) admits the tumble whoosh only for player-credited contacts, so these player-caused tumbles are silent. Admitting every `tether_share` would wrongly whoosh NPC bridle tumbles, so do not do that.

**Change.** Stamp the rope owner's actor id on that provenance: `actorId` = the id of the ship whose rope it is (the attachment's owner), whoever that is. The existing player-id clause then admits only the player's own shares. Do not edit `combatVerbCues.js`.

**Checks:**
- `test/tumble-whoosh-local.test.mjs` gains two cases: a player-owned share whooshes, and an NPC-owned share stays silent. It must pass through own-tree.
- `npm run -s check:sim:quick` through game-lock. This is sim code: if any hash or replay moves, REVERT the job and write in the receipt which field moved. Never re-record a golden in this packet.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Preserve line endings: run `file <path>` before and after, and check `git diff --numstat` before every commit.
- Never run git reset, restore, checkout --, clean, stash, merge or rebase. Commit only by path: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal neon-industrial look stays.
- The house pattern style is neon clockwork: never fantasy, never steam.

## Do not touch
- `src/systems/survivalResults.js` and `src/ui/screens/crucible.js` (a lane job holds them).
- Anything outside each job's files.
