# D-FH2-TIDY-B8 — BATCH: one rope throw speaks with one lead voice, and the level-up comment names today's chord

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- 2 jobs. Write the receipt at minute 0 and update each row as the job lands. Commit each job the moment its checks pass.
- Do not push. No game boots. Start no background game-lock runs: run each check in the foreground and exit once the batch is done.

Checklist row: receipt review wf_1eb8cdfe-571 (12-08 18:15) follow-ups on D-FH2-FIXSOON-B11, with the lead's taste call on the rope-throw voices.

**Changes:** two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** both jobs LANDED (or REVERTED with the refuter's reason); a rope throw that tumbles a hull triggers one whoosh, not two; the sim hash does not move (audio and a comment only).

**Budget:** 40 minutes.

## Job 1 — tidy8-rope-throw-one-voice: one rope throw, one whoosh

**Files:**
- `src/audio/combatVerbCues.js`
- `test/rope-throw-one-voice.test.mjs` (new)

**The problem.** One rope throw of a hull plays three voices at once:
- `sfx_rope_throw_whoosh`, from `'massline:throw'` (~329);
- `sfx_tumble_whoosh`, from `'combat:tumbled'` (~330);
- the positional `massline.tumble` wobble.

**Lead's design call.**
- The release whoosh is the player's verb, so it owns the moment.
- For 0.5 s after a `'massline:throw'` cue on a body, a `'combat:tumbled'` cue for that same body plays no tumble whoosh. Use simTime or the cue clock the file already uses, never wall time.
- After that window the tumble whoosh works as today, so a hull that is hit again still whooshes.
- The positional wobble stays as it is: it is the body's own sound and sits under the whoosh.
- Key the window by body id. Keep a small map, pruned when a window expires, so the cue path allocates nothing per frame.

**Checks:**
- The new test covers three cases: throw, then tumble within 0.5 s gives one whoosh; tumble at 0.6 s gives a whoosh; a tumble of a different body gives a whoosh.
- `test/tumble-whoosh-local.test.mjs` and `test/combat-verb-cues.test.mjs` through own-tree.

## Job 2 — tidy8-levelup-comment: the level-up comment names today's chord routing

**Files:** `src/ui/survivalHud.js` (comment only).

**Change.** The comment at about line 1378 says the promotion chord is "the voice a chain tier and a cleared round already use". A cleared round now plays `sfx_round_clear`. Rewrite the comment to name what actually shares the chord today: read the cue table in `src/audio/` to find out. Change no code.

**Checks:** `node --check src/ui/survivalHud.js`; `git diff -- src/ui/survivalHud.js` shows comment lines only.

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
Anything outside each job's files.
