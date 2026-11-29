# PHYS-FAILSAFE-2 — two edges left by the body-quarantine fix

Seat: Devin SWE-2.1. Commit when green (stage only your own hunks). RECEIPT.md with RAW output of
every check. Do not boot the game.

PHYS-FAILSAFE-1 (09df970737) plus the reviewer's fix 3786e76416 made one failed physics body
quarantined instead of fatal (src/core/sg02DynamicBodyOwner.js, physics.js). The Opus review left two
edges:
1. The PLAYER'S OWN SHIP is removed if it reaches the retry limit. That must never happen: for the
   player entity keep retrying (back-off capped at ~1 s) and keep the session alive; if it truly cannot
   be minted after the ladder, route to the normal respawn/"ship lost" flow with a diagnostic row, never
   a silent despawn of the player.
2. Errors thrown BEFORE any physics-engine call (building the body spec or proxy) now end the run;
   before 09df970737 they were retried quietly. Treat them as per-body failures (quarantine + retry),
   not as engine corruption. WebAssembly traps stay fail-closed (the reviewer's 3786e76416).
Tests in test/runtime-native-commit.test.mjs for both. Run the tests importing the changed files and
`npm run check:sim`.
