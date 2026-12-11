# fh2-wire-tidy-after-deletes: scripts and the off-switch baseline still name code that was deleted

**Tier 1, 20 min. Lead call (wire audit 8, 12-11).** Deletes landed tonight; these callers did not follow.

## The work
1. `src/ai/gunnery.js` was deleted by `fh2-feel-frame-17-delete-lead-pip-solver`. `scripts/check-combat-ceiling.mjs` (the `check:combat-ceiling` npm script) still imports `computeLeadPipOverlay, leadSolution, hasBallisticWeapon` from it and fails at load. Delete the checks that use them (the `leadSolution`, `HUD lead pip wired`, three `computeLeadPipOverlay`, and `hostile gunship + ballistic weapon` rows); keep the weak-point, flag and `solveLeadAngle` rows. `scripts/check-wave15-flight-boot.mjs:155` does `import('/src/ai/gunnery.js')`: remove that import and the lead-pip step that uses `gun`.
2. `src/systems/weapons.js:3281` comment names `src/ai/gunnery.js`; reword to the sim lead.
3. `test/no-new-off-switches.test.mjs` `FROZEN_BASELINE` and `test/fixtures/off-switch-baseline.json` still list switches whose code is gone (`CULTURE_FACES_SHIPPED`, `BODIES_LEAN_DEFAULT`, `EFFECTS_LEAN_DEFAULT`, `HAZARD_TOTEMS_DEFAULT_ON`, `DECAY_POSITIVE`, `SWARM_PERKS_REACH_RUN`, `floorGravity`, `telemetryDemand`). Remove each name that no longer appears in `src/`; keep `PHOTO_FILTERS_DEFAULT` (a per-session photo-mode toggle, not a feature switch).

## Done when
`node --check` on the touched scripts; `node scripts/check-combat-ceiling.mjs` runs green; `node --test test/no-new-off-switches.test.mjs` green. No other file.
