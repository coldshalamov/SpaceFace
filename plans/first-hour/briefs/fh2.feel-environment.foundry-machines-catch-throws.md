# fh2-feel-environment-foundry-machines-catch-throws: Throw a Wasp at the furnace, the press or the crusher and the machine takes him

- **Player gets:** You rope a Reaver, whip him around, let go, and he lands in the furnace mouth, under the press or in the crusher bite; the machine kills him, the room pays 2.5x, and a hull that skids across the plate into the furnace still counts. A tumbling body that slides in at the edge of a machine is caught the same as one that flies in.
- **Feel / skill / environment:** Feel: the machine is a character with a mouth you aim at, and a kill by it is the best sound in the room. Skill: a new pilot lets the machine happen to him, a master times the throw to the cycle and skids a wrecked hull into the furnace on purpose. Environment: the press, furnace, crusher bite and shutter bars are the room's weapons and the player authors which hull goes in.
- **Design call:**
  - Advisor call 1 (rooms): the room pays (room kills 2.5x) and `gameplay.swarm-room-plan` (landed) already owns which machines are live per round. This job does not touch that table; it makes every live machine catch a thrown body the way a person would expect once the floor law is on.
  - Gap to close: machines test a body's ground footprint (`survivalArena.js` ~2193-2205 press bed, ~2291-2294 crusher anvil; the furnace and shutter toys likewise). Under the floor law a thrown hull tumbles, skids and rests at a different offset than in zero-g. Every machine verdict must read the ground footprint and ignore height, must catch a body resting inside the footprint (a skid, not only a flight), and must tag the kill with a cause the reward table already pays as a room kill: `environment` ("The environment") for furnace and shutters, `terrain_collision` ("The arena") for press and crusher (`PHYSICAL_CAUSE_WORDS`, `survivalRewards.js:31`).
  - R11 stays: a body nobody has moved in 3 s cannot be killed by a machine (the one provenance rule). A thrown or towed body counts as moved by the player.
  - No drawn rings: reach, throat and rim read through bodies, arcs and light (no-rings ruling, 00_RULINGS.md; only the Tab selection circle is exempt). No camera shake on hazard kills (R10: the camera answers your ship and hero beats; the hit lands on the body that was hit).
- **Build:**
  1. Write the test first: for each machine in the Foundry (press, crusher, furnace, shutter pair), put a Reaver-class hull at three starts (flying in at 700 WU/s, skidding in at 150 WU/s after a landing, resting just inside the footprint after a throw) with player provenance. Assert it dies, the cause is a room-kill phrase, and the pay multiplier is `SWARM_ROOM_KILL_PAY` (2.5).
  2. Run it; for each failing case fix the machine verdict in `survivalArena.js` / `arenaModuleLibrary.js` (`stepCrusher`) so the footprint test is height-blind and covers rest. Keep every machine's warning-surge-calm cycle exactly as authored.
  3. Add one assertion that a hull the player has not moved for 3 s is not killed (R11), so the fix cannot become a free kill on idle enemies.
  4. Report which machine cases were already fine and which were fixed.
- **Files:** `src/systems/survivalArena.js`, `src/data/arenaModuleLibrary.js`, `src/systems/survivalRewards.js`, `test/foundry-machines-catch-throws.test.mjs` (new), `design/program/engine/replays`. Read only: `src/data/foundryHall.js`, `src/data/foundryArenaPlan.js`, `plans/first-hour/briefs/gameplay.swarm-room-plan.md`. **Lane:** sim
- **Deletes:** Any zero-g-era special case the test shows is dead under the floor law (named in the report); nothing else.
- **Done means on:** In every Swarm round that arms a machine, throwing a hull into it kills it and pays the room rate on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/foundry-machines-catch-throws.test.mjs test/floor-marks-room-kills.test.mjs; npm run -s check:sim (swarm and boss replays may move; name each, re-record in a private lock folder, adventure exact). Never a game boot.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-switches-closeout
- **Wave:** 1
