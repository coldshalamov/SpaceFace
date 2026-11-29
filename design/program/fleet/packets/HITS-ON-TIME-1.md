# HITS-ON-TIME-1 — the hit flash lands on the frame the bolt arrives

Seat: Devin SWE-2.1 (implementation). Commit when green (stage exact paths / only your own hunks,
never `git add -A`; merge never rebase). RECEIPT.md with RAW output of every check. Do not boot the game.

## The defect (VFX scout, 2026-11-28)
`combat:fire` is gated to the committed picture (src/render/vfx.js ~3040), but `combat:damage` (and
kill cues) ride the reliable reply queue, which is budgeted to 6 ms a frame and parked across frames
(src/core/simLaneMain.js ~2266-2291); ambient sparks older than 250 ms are dropped (~2271, ~2357). In
heavy fights the hit flash, sparks and hull flash land frames after the bolt vanished, or never — the
"hitchy, disappointing" impact the owner describes. Earlier packet FEEL-BOLTS-1 (commits e19d8b2b7a,
e00eed0ca2, c39f8e7fd4) already put bolts, ships and combat actors on the snapshot-fence presented
clock; build on it.

## Build
Carry the damage / hit / kill presentation cues on the same committed-outcome path `combat:fire`
already uses (the per-tick combat packet), tagged with their sim tick, and fire each cue when the
presented clock reaches that tick, positioned from the PRESENTED target pose (not the sim pose). The
reliable queue keeps gameplay facts (credits, XP, UI receipts); only the picture moves. No cue may be
dropped for age while the target is still on screen; cap the per-frame VFX spawn cost by coalescing
same-target hits within a frame instead of dropping.

## Verify
- Unit tests: a hit at tick T presents on the frame whose presented time first reaches T (not later);
  under a simulated reliable-queue backlog of 30 ms the hit still presents on time; same-target hits in
  one frame coalesce; nothing older than its target's despawn is drawn.
- Run the tests touching your files, test/combat-presented-clock.test.mjs, and `npm run check:sim`
  (presentation-only: it must not move).
