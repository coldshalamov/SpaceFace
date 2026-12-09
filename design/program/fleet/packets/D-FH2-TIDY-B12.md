# D-FH2-TIDY-B12 — BATCH: the Help screen's pad routes are true, and two stale test pins go

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- 3 jobs; each touches one or two files. Write the receipt at minute 0 and update each row as its job lands. Commit
  each job the moment its checks pass, through `scripts/fleet/own-commit.sh` (PROTOCOL.md, "Shared files").
- Do not push. No game boots. Start no background game-lock runs: run each check in the foreground and exit once the
  batch is done.
- First check each job at HEAD. If HEAD already fixes it, record "already fixed at HEAD by <sha>" and move on.

Checklist row: receipt review wf_1ca4a5bd-594 (12-09 07:45) follow-ups on D-FH2-TIDY-B9 and FH2-FEEL-SWARM-CURVE-09-P1.

**Changes:** three file-disjoint jobs below. Each is built by its own subagent, refuted by a fresh one, and committed
on its own with its `[fh2:<job id>]` tag.

**Number:** each job LANDED (or REVERTED with the refuter's reason). `test/inf-teach-help-live-bindings.test.mjs` and
`test/no-new-off-switches.test.mjs` pass at HEAD. No simulation file changes.

**Budget:** 45 minutes.

## Job 1 — tidy12-help-pad-wheel-routes: the Help sheet never teaches a pad route that does not exist

**Files:**
- `src/ui/screens/help.js`
- `test/help-pad-wheel-routes.test.mjs` (new)

**The problem.** `WHEEL_SLICE_PAD_ACTIONS` in help.js gives a context-wheel pad fallback for Gather, Mine and
Scanner. None of those three is a slice on the context wheel: the wheel's slices are listed once in
`src/ui/contextWheel.js` (`SLICES`). So the Help sheet tells a controller player to open the wheel for a verb that is
not there.

**Lead's design call.** The pad fallback lists only actions that really are wheel slices. Build the allowed set from
`SLICES` (import it, or read the ids it exports) instead of a second hand-kept list. A verb that has no pad route says
nothing, rather than naming a wrong one. The test fails at HEAD for Gather and passes after the fix.

## Job 2 — tidy12-help-live-bindings-red: the Help live-bindings test and the discoverability check pin today's screen

**Files:**
- `test/inf-teach-help-live-bindings.test.mjs`
- `scripts/check-controls-discoverability.mjs`

**The problem.** `test/inf-teach-help-live-bindings.test.mjs` is red 4/4 at HEAD. `ef07072ebc8` (the Help sheet shows
Cloak only for a pilot who has one) changed what the sheet lists. `scripts/check-controls-discoverability.mjs` also
pins a heading and a row the sheet no longer has.

**Lead's design call.** Read the Help sheet's current code and rewrite both pins to the rule as it now stands: Cloak's
row appears only when a cloak is fitted, and every other live binding still shows its real key. Pin behaviour (rows
present for a given loadout), not exact wording. If a case only pins wording that no longer exists, delete it and say
so in the receipt. Never weaken a case that still checks a real rule.

## Job 3 — tidy12-offswitch-baseline-name: the off-switch baseline drops the deleted weapon-level switch

**Files:**
- `test/no-new-off-switches.test.mjs`

**The problem.** `FROZEN_BASELINE` still names `SWARM_WEAPON_LEVELS_ON_SALE`. Weapon levels left the game in
`bf283ba45a4` and `3a07b9d2431`.

**Lead's design call.** Remove the name. Then `git grep -n SWARM_WEAPON_LEVELS_ON_SALE` across `src`, `test` and
`scripts`, and list any other leftover in the receipt (do not edit files outside this job). The baseline only shrinks.
