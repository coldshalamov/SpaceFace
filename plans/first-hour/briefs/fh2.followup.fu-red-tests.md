# fu-red-tests: three already-red test files brought up to today's rules (game is right in all three)

- **Player gets:** Nothing visible. Three test suites that were red at HEAD go green against today's game, so a future red actually means something.
- **Design call (verified at HEAD by running each file through own-tree on HEAD game code):** all three failures are stale tests, no game bugs.
  1. `test/input-contexts.test.mjs` — 1 failure: `rows.length <= 11` (:217) vs 12 Swarm rows. Swarm returns the full 12-row `SWARM_HELP_ROWS` (`src/data/swarmControls.js:48-61`) via `src/data/inputContexts.js:275-279`; the blanket 11-cap predates that table. Non-Swarm cards are ≤11 by construction.
  2. `test/pq-194-06-pause-shell.test.mjs` — 2 failures: `replaceChildren is not a function` from `src/ui/screens/pause.js:356`. `replaceChildren` is standard DOM (the strip element is a real node, `src/ui/kit/journalStrip.js:92`); the test's hand-rolled Mini class (:10-45) lacks it. Pause's other non-standard call (`insertBefore`) is already `typeof`-guarded (:338), so the harness is the only gap.
  3. `test/inf-teach-help-live-bindings.test.mjs` — 3 failures at HEAD (autoFire Help row, bulletTime Flight row, scanner seam line), each pinning a pre-wheel law: wheel-only verbs are named by the wheel (`src/ui/contextWheel.js:49`), bulletTime is the telekinesis slow-time effect in no binding table (`src/data/telekinesis.js:23`), scanPulse now has its real R17 key (`src/data/inputBindingLabels.js:30`). **An uncommitted rewrite of this file already sits in the working tree by another agent and passes 5/5 against HEAD game code.** Do not overwrite it, do not regenerate from HEAD, and do not sweep it into your commit — verify it as found (see Done when) and leave it to its owner.
- **Build (test files only; no game edits):**
  1. `test/input-contexts.test.mjs`: make the cap per-context — 12 for swarm, 11 otherwise — with a comment/message stating the new rule (12-row `SWARM_HELP_ROWS`).
  2. `test/pq-194-06-pause-shell.test.mjs`: add `Mini.replaceChildren(...nodes)` to the harness (detach current children, append the given nodes; pause passes one element). Change nothing else in the harness.
  3. `test/inf-teach-help-live-bindings.test.mjs`: verify only. Run the working-tree copy through own-tree against HEAD game files and confirm 5/5. Make no edit to it and include it in no commit.
  4. Do not touch (all verified right): `src/data/inputContexts.js`, `src/data/swarmControls.js`, `src/ui/screens/pause.js`, `styles/kit.css`, `src/data/inputBindingLabels.js`, `src/ui/screens/help.js` (the optional autoFire Help row is explicitly NOT taken — the wheel-names-its-verbs rule stands, and help.js is dirty with another agent's work).
- **Files (committed):** `test/input-contexts.test.mjs`, `test/pq-194-06-pause-shell.test.mjs`. **Verified-only, never committed:** `test/inf-teach-help-live-bindings.test.mjs`. **Lane:** screens

## Risk tier and checks

- **Tier 1.** Checks: `node scripts/test-kit/own-tree.mjs --own=test/input-contexts.test.mjs,test/pq-194-06-pause-shell.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/input-contexts.test.mjs test/pq-194-06-pause-shell.test.mjs` all pass; and separately the inf-teach working-tree run: `node scripts/test-kit/own-tree.mjs --own=test/inf-teach-help-live-bindings.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/inf-teach-help-live-bindings.test.mjs` passes 5/5 (that `--own` run is verification only — the file stays uncommitted and untouched).

## Done when

- Both committed test files pass in full via own-tree; each carries the new rule in a comment/message.
- The inf-teach working-tree file is verified 5/5 and byte-untouched by you (its diff is still exactly its owner's).
- `git show --stat <sha>` lists only the two committed files.

## Stop rules

- Hard budget: 25 minutes. At budget, commit what is green or revert your own edits, and say why in two lines.
- If a run contradicts the verified facts (e.g. a game file changed under you), stop that file, name it, commit the rest if green.
- Never write the word "demo". Keep line endings. Never edit game files in this job.
