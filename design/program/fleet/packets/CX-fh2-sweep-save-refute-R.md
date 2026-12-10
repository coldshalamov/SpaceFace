# CX-fh2-sweep-save-refute-R — Refute today's save and boot fixes
**Changes:** none (read-only review)
**Number:** list of must-fix findings, each with what the player sees
**Budget:** 25 minutes.

This is a read-only review. Edit nothing, commit nothing. Tonight at 17:45 master ships to the public web build, and a save bug is the worst thing we can ship. Five save/boot fixes landed today with no independent review. Read each with `git show <sha>` and try to REFUTE it. For each: can it lose a save, load the wrong save, corrupt a save, break loading of an old save, or hang or blank the title or Continue on the ordinary route?

- d528d61502e: Continue and Load skip an unreadable newest slot (saveSystem, mainMenu, saveLoad, laneSystemFacades).
- 657ea96c78c: recovery after a worker loss returns to the newest durable manual save or autosave, stamped (gameStartRecovery, saveSystem).
- dce980bcbd3: the v29 rig migration (Bank Shot, Long Reel, Wide Mind): migrations.js, saveVersion.js, pilotTree, pilotAdventure.
- b90140823df: a worker init error shows at the title at once (simWorkerChannel).
- 7aebeb59950: a fast Continue on the title skips an unreadable slot, and the title shows the Swarm best (mainMenu).

Concrete inputs to try (reason through them against the code, or run a node one-liner against HEAD):
1. Newest slot is a truncated JSON file, or valid JSON with wrong `version`, or missing `meta`; the next slot is fine. Continue must load the next slot, never the broken one, and must not delete or overwrite the broken one.
2. Every slot unreadable: Continue must show a clear empty state, not hang or blank.
3. Two slots with identical timestamps, a slot whose timestamp is in the future, a manual save older than an autosave: which is "newest"? Does Continue pick the same slot the Load screen lists first?
4. Worker dies mid-autosave (write half done): does recovery pick the half-written file, or overwrite the last good one? Does a late receipt from the dead worker revert a newer manual save?
5. An old save at every version from v1 to v28 and a v29 save through the migration chain: do ranks of Long Reel, Wide Mind, Bank Shot survive, refund the right amount, never double-grant, never go negative, and does a v29 save loaded twice (save, load, save, load) stay stable? A save with the rig fields absent, null, or a string. Is the saveVersion bump matched by a migration entry for every step, and does check-save-compat still pass?
6. Worker throws at init before the title paints, throws after, throws twice: does the title still show buttons, and does a later good init clear the error?
7. Fast Continue pressed before the save index finishes streaming; Continue pressed twice; Swarm best of 0, undefined, or huge: does the title blank or throw?
8. Does any of this write to storage on the read path (a skipped slot being "repaired" or deleted)?

Report findings only, ranked by what the player sees. Mark each finding CONFIRMED (with the exact input and the line) or SUSPECTED. Say plainly which of the five commits you consider safe.
