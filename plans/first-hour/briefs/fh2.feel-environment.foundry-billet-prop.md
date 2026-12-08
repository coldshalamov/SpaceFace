# fh2-feel-environment-foundry-billet-prop: A 55 t steel billet is a real prop that flattens what it lands on

- **Player gets:** A heavy steel billet you can rope, tow and drop. Let it fall onto a Wasp pack and the pack is flattened and paid at the room rate; a billet resting on the plate is cover, an anchor and ammunition.
- **Feel / skill / environment:** Feel: a slab of dead weight that lands with a thud. Skill: a pilot who tows it over the pack and lets go authors the kill. Environment: the billet is a real `prop` under the Foundry floor law (gravity 150), so damage is mass and gravity, not a script.
- **Design call:**
  - Decided, not discovered: the billet falls from hover height, 60 WU above the plate, from rest. It lands at about 134 WU/s (sqrt(2 x 150 x 60)), above `landingMinSpeed` 45, so the existing landing effects fire. There is no collision branch for bodies above the play plane.
  - Kill rule: the same height-blind ground-footprint verdict the machines use (`fh2-feel-environment-foundry-machines-catch-throws`): on landing, every hostile hull whose ground position is inside radius 70 WU of the billet centre dies, cause `terrain_collision` ("The arena"), paid at `SWARM_ROOM_KILL_PAY` (2.5). R11 does not apply: a hull under a landing billet dies whether or not it moved, because the billet is the moving mass.
  - Mass 55 t, rope rule R12: latching always allowed; the small Hitch uses it as a swing post, a heavy ship can tug it.
- **Build:**
  1. Write `test/foundry-billet-prop.test.mjs` first: a billet spawned 60 WU above the plate over a Wasp pack lands at 120 to 150 WU/s, kills the hulls inside 70 WU with a room-kill cause and the 2.5 multiplier, rests on the plate within 4 s, and can be roped and moved after rest; digests identical across two runs.
  2. Add the `billet` prop row (mass 55 t, footprint 70 WU, look reuses the Foundry crate material) to `foundryArenaPlan.js` and the landing footprint verdict to `survivalArena.js` beside the machine verdicts.
  3. Name every replay that moves (swarm and boss only); adventure exact.
- **Files:** `src/data/foundryArenaPlan.js`, `src/systems/survivalArena.js`, `test/foundry-billet-prop.test.mjs` (new), `design/program/engine/replays`. Read only: `src/data/arenaFloorLaw.js`, `src/systems/survivalRewards.js`. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** The billet exists as a ropeable prop in the Foundry on the ordinary route once the crane job arms it; there is no switch.
- **Check:** node --test test/foundry-billet-prop.test.mjs test/floor-gravity-1.test.mjs; npm run -s check:sim (swarm and boss replays may move; name each, adventure exact). Never a game boot.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-foundry-machines-catch-throws
- **Wave:** 4
