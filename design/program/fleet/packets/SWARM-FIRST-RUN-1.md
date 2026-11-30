# SWARM-FIRST-RUN-1 — the first Swarm run keeps its promises: real rooms, picks in the breath, Kiln hosts

Seat: Devin SWE-2.1 Max (devin3) for the continuation (Ember timed out on quota); Ember or DeepSeek otherwise. Files: the Swarm door's arena list (src/ui/screens/crucible.js ~:434–460, ~:2730–2732),
the level-up pick timing owner (grep the Swarm level-up / "Pick one" flow in src/systems and src/ui), the round-clear
plate (src/ui/survivalHud.js / src/ui/swarmHudLayer.js — small Edit-tool hunks: COMBAT-READ-1 edits these too),
src/data/swarmCourse.js (round briefs), Kiln's lines (src/ui/screens/crucible.js ~:5141–5153 and wherever combat callouts
pick her lines), plus tests. NOT src/systems/swarmArena.js or src/render/arenaSets/** (FOUNDRY-HALL-1 owns them).

## Why
Ruling R26: every place and moment commits to what it is. The Swarm design of record is
design/program/experience-commissions/12_SWARM_THE_PIT.md (read it: "Zombies, in a room made of GTA"; Madame Kiln runs
the Pit — dry, amused, eight words or fewer, reacts to what you did, never explains). The owner shows Swarm to
developers tomorrow evening. An experience audit (2026-11-30) found the first run breaking its own promises:
1. **Dead-end rooms on the door.** The arena arrows cycle unlocked rooms: Foundry → Ceres Mining Belt → Tethys Exchange.
   Ceres and Tethys have no law of their own, no ladder seed (pay no stars) and no art (`ARENA_TILE` omits them, so a
   glyph shows). Lead decision: the door offers only rooms that are real; Ceres and Tethys leave the first-run door
   until they are real rooms (keep them reachable by code/flag so nothing is deleted).
2. **Level-up freezes the fight mid-round.** "Pick one" stops the fight ~17 s into round 1 and opens with a red
   "118 Scrap short" line (fresh-eyes `swarm2-1796046355140/030-*.png`). The rulings (00_RULINGS.md, "Decisions the
   director made" #1) say picks wait for the breath between rounds (with an option to pick at once in slow motion).
   Make the game do what the ruling says; never lead a reward screen with a shortfall line.
3. **"Wave 1 clear" beside "Round 1 clear"** on the clear plate. One word: Round.
4. **Round words that lie about the room.** One 30-round course for every arena: round 4 says "The lane kills for you"
   but freight lanes exist only in the Foundry and Tethys (src/systems/freightLane.js:148); Kiln's "my room … darling"
   lines play in the Hive. Rounds 1–5: wording true to the room the player is in (per-arena overrides where the room
   lacks the thing); Kiln's room lines only where she is the host.
5. **Kiln is a name, not a host.** She signs Run Over and has ~8 lines. Give her the moments: one line at round start,
   round clear, the boss and Run Over, in her voice (doc 12's list is the bar), shown as a host plate in the Pit's
   style — her name, the line, a beat — without blocking play or covering the fight. No portrait asset exists: do not
   invent a cheap one; a strong typographic plate is better than a bad face.

## Check (all required)
- `node scripts/ui-bench.mjs --shot=crucible,crucible-results,<level-up and round-clear shots if they exist> --walk`;
  open the PNGs; describe them in the receipt.
- A Swarm round-1–2 capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`):
  open frames at round start, first level-up, round clear; the pick must arrive in the breath, not mid-fight.
- Focused tests per item (door list, pick timing, words per arena, Kiln moments). `npm run check:sim` unchanged (if the
  pick timing moves a Swarm hash only, say so). `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths.

## Continue (2026-11-30): first attempt timed out on quota; its work is committed in 5fba976e3c
Done: items 1 (door), 3 (Round), 4 (room-true words, Kiln room lines), Kiln moment lines in src/data/swarmJuice.js.
Left: (a) item 5's host PLATE at round start / boss / clear — test/swarm-first-run-1.test.mjs "the host plate rides the
round start, the boss and the clear" fails until it is wired; (b) item 2 — level-up picks wait for the breath between
rounds (rulings decision #1), never freeze the fight mid-round, never lead with a shortfall line. Then the checks.
