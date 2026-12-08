# D-FH2-FIXSOON-B9 — BATCH: a retracted Swarm line really leaves the voice queue, TOO FAR shows on time, touch rope presses get their receipt

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (at most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gate 24a (.devshots/director/gates/gate24a.md): c5a578bf63d fix-soon and nit, 88cccf2d680 nits on ef3d252dd8d and daed74ac5fd.

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix9-voice-cancel-intent: a retracted Swarm instruction leaves the worker's voice queue (riskiest, do first)
Files: src/ui/survivalHud.js, src/ui/voiceArbiter.js, src/core/mainToSimEventSurface.js, test/swarm-one-instruction.test.mjs
- On the default worker lane, survivalHud runs on the main thread and voiceArbiter runs in the sim worker. They never share a helpers object, so c5a578bf63d's `this._helpers.voice.cancel(...)` (survivalHud.js ~1307) never fires in the shipped game: a retracted line keeps the arbiter's floor until its ttl runs out and later lines queue behind an instruction nobody can see.
- Send the cancel across the lane as an intent. In `_onVoiceSurface`, survivalHud emits `bus.emit('voice:cancel', { id: p.id })` and keeps its local `voice:clear` for the immediate paint. Drop the helpers.voice read. voiceArbiter.init subscribes `this.bus.on('voice:cancel', (p) => { const removed = this.queue.cancel(p && p.id); if (removed) this._flushPresentation(null); })` and unsubscribes in destroy like its other listeners. Do NOT make the arbiter listen to `voice:clear`: it emits that itself.
- Regenerate src/core/mainToSimEventSurface.js with `node scripts/lib/eventSurfaceCensus.mjs --forward-set` so `voice:cancel` crosses main to worker. Commit only the voice:cancel line(s) of that regeneration if it also moves unrelated entries; list any unrelated movement in the receipt.
- Reword the comments at survivalHud.js ~501 and the test ~199-204 to the true split (arbiter in the sim worker, HUD on the main thread). Make the test assert the `voice:cancel` emit, and add one test that a `voice:cancel` on the arbiter's bus removes the queued line.
Checks: test/swarm-one-instruction.test.mjs and the voiceArbiter tests (`git grep -l voiceArbiter -- test`, at most 6) through own-tree; check:sim through game-lock (the replays never emit voice:cancel, so the hash must not move).

## Job 2 — fix9-too-far-signature: TOO FAR · FLY CLOSER appears the frame the Rope is pressed
Files: src/ui/masslineHud.js
- A Rope press on a live passive out-of-range denial sets `current.asked = true` in place, and `asked` is not a signature field, so the words can show up to ~250 ms late. After the targetId field in the signature builder (~855-857) add `fields[index++] = denial ? denial.asked === true : false;` and grow the field count if the array is sized.
- Behaviour must not change otherwise.
Checks: `node --check`; the masslineHud tests (`git grep -l masslineHud -- test`, at most 8) through own-tree.

## Job 3 — fix9-touch-rope-receipt: a refused touch Rope press still says why
Files: src/systems/input.js, one test that names lineActionReceipt (`git grep -l lineActionReceipt -- test`)
- The `localTouchPress` fallback (input.js ~2343-2348) mints no lineActionReceipt, so a touch Rope press refused as out of range shows the mark with no TOO FAR words. Lane-frame touch, keyboard and pad presses already carry one.
- Mint the receipt on the localTouchPress branch the same way the tetherEdge branch does (same fields, source 'touch'). Read how the receipt is minted and consumed before editing; never change the keyboard/pad/lane-frame paths.
- Add one test: a localTouchPress refused out of range produces a receipt.
Checks: `node --check`; that test plus the input tests that name tether or receipt (at most 6) through own-tree; check:sim through game-lock.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF (src/ui/swarmTeaching.js and others are). Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/ui/swarmTeaching.js, src/ui/screens/crucible.js, src/ui/loadingPresenter.js, styles/intro.css, src/core/ except mainToSimEventSurface.js, and anything outside each job's files.
