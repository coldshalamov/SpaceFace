# fh2-feel-environment-foundry-bridge-crane: The bridge crane: a billet falls where the siren says

- **Player gets (cycle half; the falling billet itself is `fh2-feel-environment-foundry-billet-prop`):** On a couple of named rounds a bridge crane carries a 55 t steel billet over the pack lane. A siren sounds and a stencilled drop zone lights on the plate; if nobody touches it, the billet drops and flattens what is under it. Rope the billet first and you can swing it into the pack, drop it where you choose, or ruin the crane's timing.
- **Feel / skill / environment:** Feel: a big slow dangerous machine at the Foundry's own scale, with a siren. Skill: an optional trap that rewards the pilot who steals it; the first time you see the drop zone you leave it, the tenth time you tow the pack under it. Environment: the billet is a real prop under the floor law, so the damage is gravity and mass, not a script, and the player can author the drop.
- **Design call:**
  - The one scripted-looking set piece in this area, used as seasoning (README: scripted or activatable set pieces sparingly). It is systemic underneath: a 55 t `prop` held at height over a lane, released on a clock, falling under `FOUNDRY_FLOOR_LAW` (gravity 150), landing with the existing landing effects (`landingMinSpeed` 45) and killing through `collisionConsequences` with cause "Thrown mass" or "The arena" (both pay 2.5x).
  - Armed per round through the course row's `room.machines` list (`gameplay.swarm-room-plan`, landed): add the machine id `crane` (at most 2 machines per round, none armed in the first 6 s, never over the player start). Rounds 11 and 24 only for the first hour. Cycle: siren and amber drop-zone light 4 s, release, rest, then a new billet is fetched 20 s later.
  - Rope rule (R12): latching is always allowed. At 55 t the billet is an ANCHOR for the small Hitch (a swing post), and a heavy ship can TUG it. It is released on the clock or when the player's rope load exceeds its hold rating (6x the player ship mass), which is the "steal".
  - The drop is decided, not discovered: the crane releases the billet at hover height (60 WU above the plate) with a short fall, and the kill is the billet's ground-footprint verdict from `fh2-feel-environment-foundry-billet-prop`. There is no above-plane collision branch anywhere.
- **Build:**
  1. This job builds on the billet prop job's prop, test and footprint verdict; it adds only the crane cycle around them.
  2. Add the crane row to `foundryArenaPlan.js` (rail along the east wing lane, billet spawn point, drop zone footprint) and the `crane` machine id to the course `room.machines` vocabulary; rounds 11 and 24 name it.
  3. Add the crane cycle to `survivalArena.js` machine toys with the same 6 s arming rule and `roomStill` deferral as the other machines.
  4. Emit `foundry:craneWarning` and `foundry:craneDrop` for the hazard-markings light and for the environment-verb sounds job (`fh2-feel-environment-environment-verb-sounds`, which wires them).
  5. Test (`test/foundry-bridge-crane.test.mjs`): siren and drop-zone light 4 s, release, rest, next billet 20 s later; no crane armed in the first 6 s or over the player start; round 11 and 24 name it and no other round does; digests identical twice.
  6. Name every replay that moves (swarm and boss only); adventure exact.
- **Files:** `src/data/foundryArenaPlan.js`, `src/data/foundryHall.js`, `src/systems/survivalArena.js`, `src/data/swarmCourse.js`, `test/foundry-bridge-crane.test.mjs` (new), `design/program/engine/replays`. Read only: `plans/first-hour/briefs/gameplay.swarm-room-plan.md`, `src/data/arenaFloorLaw.js`. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Rounds 11 and 24 of a Foundry Swarm run include the crane on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/foundry-bridge-crane.test.mjs test/floor-gravity-1.test.mjs; npm run -s check:sim. Never a game boot.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-foundry-billet-prop, fh2-feel-environment-foundry-hazard-markings, fh2-feel-environment-delete-law-only-rooms-systems
- **Wave:** 4
