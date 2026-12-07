# RESEARCH-NEON-FIRST-HOUR (read-only design research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. Two doors open onto the same fight: Swarm (fast replayable run) and Adventure (persistent world). The owner will show the FIRST HOUR of this game: everything a new player meets in the first hour of either door, plus the core verbs (flight, guns, powers, rope/latch/tow/throw, enemies, boss, camera, HUD, screens, sound, loading, frame rate).

You are an independent game designer giving a second opinion to Claude planners. Inputs: .devshots/codex/deep-review/journeys/*.json (traced player routes through the code, where present), .devshots/codex/deep-review/playtest/issue-1324.md and issue-1325.md (two cloud testers just played Swarm on desktop and Adventure + phone: their worst-first findings), .devshots/codex/deep-review/research/neon-gameplay.md (your earlier gameplay review), design/overhaul/25_FIRST_HOUR_PLAN.md and 26_OWNER_DIRECTIONS_LEDGER.md.

Write THE FIRST-HOUR TARGET: minute by minute for each door, what the player should see, do, feel and hear (title, first launch, loading, first flight, first fight, first power, first rope/throw, first boss, death/retry, first station or dock, first upgrade or reward, the hook that makes them start run two). For each beat: the target (concrete: timings, counts, camera, sound, feedback), what the game does today (cite file:line or the playtest finding), the gap, and the smallest professional change that closes it (name the system and files). Then the ten changes that would most improve the first hour, ranked, each with the system it lives in. Be bold and specific; judge as a player and a designer, not as a metric.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Write .devshots/codex/deep-review/research/neon-first-hour.md and a short RECEIPT.md.

Changes: none (research only).
Number: one beat table per door plus a ranked top ten.
Budget: 120 minutes.
