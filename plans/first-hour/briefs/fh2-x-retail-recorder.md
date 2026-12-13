# One frame sample feeds the hitch report; duplicate recorders leave the frame loop

**Player gets.** The frame loop stops paying for six overlapping recorders, and the player-report hitch ring keeps working.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

3. **Frame loop.** Reject “keep only frameTruth” as written. `core/frameTruth.js:307–309` returns an inert recorder in retail. The always-on hitch ring saves player reports (`core/hitchRecorder.js:14–34,144–157`). After free-run, `core/presentationRunner.js:459–460,1535,1724,1980–1981,2001` at `1e6623b59a4` still distinguishes pacing, retail hitch samples and development witnesses. Make one sample feed the bounded retail hitch report and optional development detail. Remove duplicate collection and unused dev imports. Keep pacing, recovery and the existing report consumer. Do not enable the full dev trace on retail.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-retail-recorder; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 2 · seat Opus

**Files:** src/core/presentationRunner.js, src/core/frameTruth.js, src/core/hitchRecorder.js (plus the live callers the design call names; list every file you touch in your report)

**Also (director 12-13, from the player-build review):** the player build exposes `window.SF` and `__SF_HITCH_RECORDER__`: `src/core/hitchRecorder.js` installs them in every session with no dev check, so the probe's NO_DEV_HOOKS check fails. The one retail sample this job builds must not publish globals in a player build (dev/automation launches only, through the existing launch-config dev flag).
