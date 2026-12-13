# fh2-feel-environment-lagrange-throat-swallows: The Lagrange core swallows what you throw into it

- **Player gets:** In Lagrange Rift you rope an enemy, swing him west and let go; the collapsed core pulls him in, he stretches and is gone, the kill pays the room rate, and the core's pull is a visible, readable thing to aim at. You can also fall in yourself if you let the pull win.
- **Feel / skill / environment:** Feel: the room has one terrifying, beautiful thing and it eats. Skill: new pilots stay on the calm ridge, good pilots throw hulls into the throat, masters ride the pull around the core for speed (the slingshot job). Environment: the core is a real well in the physics, so a thrown rock, a wreck and a Wasp all fall toward it by the same law.
- **Design call:**
  - Advisor call 1 (rooms): "A space room is one real landmark that is the hazard." This is that landmark's kill. The gold standard favours a hazard whose effect on every thrown body is obvious over a timed set piece, so there is no timer: the throat is always on.
  - Verified at HEAD: `lagrangeInnerThroat` (`lagrangeCrucible.js:114`, radius 95, strength 780, well) is returned by `planLagrangeSpaceInstall` and merged into toys at `arenaModuleLibrary.js:249`, and `stepCrusher` (`arenaModuleLibrary.js:458`) already supports `fieldKind: 'well'`. What is unproven is that a body inside the throat dies with a room-kill cause and the right pay. Write the test first, then fill the gap; do not rebuild what works.
  - Rule: any hostile hull or loose body whose centre stays inside `LAGRANGE_THROAT_RADIUS` (95 WU) for 0.25 s is consumed. A hostile killed this way records cause `environment` (pays `SWARM_ROOM_KILL_PAY` 2.5x). The player ship is not consumed: inside the throat it takes 20 percent of max hull per second and cannot be pulled past the centre, so a mistake is costly and escapable with boost. Loose rocks and wrecks are consumed silently.
  - R11 applies: only a body the player or a hazard moved in the last 3 s counts as a room kill.
  - Totems are never consumed: a body carrying the `hazardTotem` tag (`HAZARD_TOTEM_TAG`, the Gravity Core and any coil towed in) is exempt; inside the throat it is pushed back out at 300 WU/s^2 so it cannot be lost, and the throat never pays a kill for it.
  - The burning shelf: `reentry_burn` furnace toy exists (`lagrangeCrucible.js:187`, handled at `survivalArena.js:2063`) but its note says it needs a heat consumer. Verify in the same test that a hull in the shelf's reentry lip takes the planet table's burn (`planets.js` `burnDps` 6.5, damage type `reentry_burn`, routed through combat); if absent, wire it with that one number and no new tuning.
  - Lagrange's field budget is two slots and both are used (core well, planet limb); the throat must not take a third. It is a toy, not a field slot.
  - No drawn rings: reach, throat and rim read through bodies, arcs and light (no-rings ruling, 00_RULINGS.md; only the Tab selection circle is exempt). No camera shake on hazard kills (R10: the camera answers your ship and hero beats; the hit lands on the body that was hit).
- **Build:**
  1. Write `test/lagrange-core-swallows.test.mjs`: install the Lagrange room, throw a Reaver hull and an asteroid at the core from 700 WU out; assert the Reaver dies with an environment cause, 2.5x pay and a swallowed event, the asteroid is removed, and the player ship in the throat takes the damage rule instead of dying instantly.
  2. Add the totem exemption and the shelf burn assertions to the same test.
  3. Fix whatever the test shows: the consumer in `survivalArena.js` for well-kind crusher toys (consume instead of anvil stamp), the cause tag, and the event `lagrange:swallowed` (payload: id, mass, cause) for audio and the render read job.
  4. Keep `lagrange-level-layout` and `swarm-space-level-foundation` green; any new level field must pass `spaceLevelAudit.js` (floorGravity false, omitDeck true).
  5. Name every replay that moves (space-room Swarm replays only, if any exist); adventure exact.
- **Files:** `src/systems/lagrangeCrucible.js`, `src/data/arenaModuleLibrary.js`, `src/systems/survivalArena.js`, `src/data/lagrangeLevel.js`, `test/lagrange-core-swallows.test.mjs` (new), `design/program/engine/replays`. Read only: `src/data/swarmSpaceLevels.js`, `src/contracts/spaceLevelAudit.js`, `test/lagrange-level-layout.test.mjs`. **Lane:** sim
- **Deletes:** The "furnace declarations still need a heat consumer" waiting note in `lagrangeCrucible.js` if the burn consumer is wired or explicitly left to a later job (say which); the dead two-pylon installer branch only if `git grep` shows no caller (report it).
- **Done means on:** Playing Swarm in Lagrange Rift, a hull thrown into the core dies there with the room's pay, on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/lagrange-core-swallows.test.mjs test/lagrange-level-layout.test.mjs test/swarm-space-level-foundation.test.mjs; npm run -s check:sim. Never a game boot.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-foundry-machines-catch-throws
- **Wave:** 1
