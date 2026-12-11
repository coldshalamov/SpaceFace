# fh2-perf-closed-hull-merge: Closed-list hulls (player, bosses) are merged by material at cook time

- **Player gets:** The player ship costs about 8 draws instead of about 31, saving 1-2 ms of main-thread JS.
- **Design call:** The player rig and bosses stay per-entity but must not cost a draw per leaf (31 colour draws for the player at 10_ENGINE.md:288). Extend the cook scripts so every closed-list hull ships merged by material, with moving parts (turret yaw, plumes) kept as separate parts. Land only if the frame bench shows the player root above about 12 draws at medium.
- **Build:**
1. Read draws per owner from the frame bench.
2. Extend the cook merge; rebuild the packages.
3. Compare stills.
- **Files:** scripts/lib/rootPartDetailMerge.mjs, scripts/lib/cockpitDomeStaticMerge.mjs, scripts/build-render-package-pilots.mjs, assets/ships/render-packages/pilots.json. **Lane:** render
- **Deletes:** Nothing here; flip-delete-hull-merge then deletes the load-time merge.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=swarm-r1-t900`
- Before number (source): Draws attributed to the player root and prepareFrame p50, once.
- Target: Player root at most 8 draws; look unchanged in the still.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 90 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.

## Changed approach
- 12-10: a fixed-surface cook merge cannot reach 8 draws on the Hornet: 23 root draws = 11 packaged primitives (3 fixed opaque, 8 hooks/canopy/lights) + 10 runtime bow-retro draws + 2 heat-scorch overlay draws.
- Next try: merge/instance the runtime bow retros (src/render/thruster/retroMounts.js) and the heat-scorch overlay (src/render/livingHullPresentation.js) first, then the packaged hooks.
