# fh2-feel-environment-cryo-mass-and-rim: Cryo Graveyard opens with ice in reach and a closed rim around the fight

- **Player gets:** You launch from the warm lip of the wrecked liner with ice boulders and a loose hull plate in reach, three straight freeze channels ahead and the reactor plume beyond, and a closed rim of ice monoliths and hulk plate that keeps the fight in the graveyard.
- **Feel / skill / environment:** Feel: cold, still, and everything is a wreck. Skill: warmth is shelter and the channels strip your helm to 0.35, so a pilot learns to hop between warm hulks and throw from cover. Environment: the plume and the cold channels are the room's two edges, and thrown ice is the weapon.
- **Design call:**
  - Advisor call 1 (rooms): mass within reach of the start inside a physical rim, same rule as Lagrange. Cryo's start is (-820, 520) on the liner's warm lip (warmRadius 420).
  - Mass in reach: one pocket `cryo-pocket-start` centred about (-640, 360), radius 130, 6 ice boulders plus one loose hull plate, within 350 WU of the start (rocks are unaffected by the helm cold; no warm-lip requirement).
  - Rim: the eight ice spires (`iceSpires()`, fit 110, at the corners) are not a closure. Build a closed ellipse with semi-axes 2100 (x) by 1580 (z) around the room origin (gates sit at z = +-1540 and x = +-2040). Perimeter is about 11,700 WU; place slots every 300 WU along it (39 slots, yaw tangent), even slots `place_rock_ice_monolith` at fit 300, odd slots `place_dead_hulk` plate at fit 260, and skip every slot whose centre is within 270 WU of a gate position (about two slots per gate, so 31 placed and four gate gaps of about 540 WU). Real colliders; nothing invisible. The existing wrecks and the `cryo-liner` landmark sit inside the ellipse (liner (-1120, 760): (1120/2100)^2 + (760/1580)^2 = 0.52 < 1) and stay.
  - The cold channels, warm islands and plume stay exactly as authored (`CRYO_CHANNELS`, `CRYO_ISLANDS`, `CRYO_PLUME`); this job adds mass and a rim only. `cryo-level-layout.test.mjs` must pass with the new records.
  - No drawn rings: reach, throat and rim read through bodies, arcs and light (no-rings ruling, 00_RULINGS.md; only the Tab selection circle is exempt). No camera shake on hazard kills (R10: the camera answers your ship and hero beats; the hit lands on the body that was hit).
- **Build:**
  1. Add the pocket and the rim solids to `cryoLevel.js`, reusing the pure rim helper the Lagrange job put in `swarmSpaceLevels.js` (say so in the report).
  2. Write `test/cryo-rim-and-reach.test.mjs` pinning reach, rim closure and gate gaps.
  3. Confirm the top-up rule (restock only when emptied and the pilot is more than 600 WU away).
  4. Name replays that move; adventure exact.
- **Files:** `src/data/cryoLevel.js`, `src/systems/cryoDriftArena.js`, `test/cryo-level-layout.test.mjs`, `test/cryo-rim-and-reach.test.mjs` (new), `design/program/engine/replays`. Read only: `src/contracts/spaceLevelAudit.js`, `src/data/spaceSetpieceCatalog.js`, `design/program/codex/SPACE-ARENA-2-cryo-graveyard.md`. **Lane:** sim
- **Deletes:** All eight corner ice spires, `ice-spire-0` to `ice-spire-7` and the `iceSpires()` function: every one lies outside the new rim (for (-1880, -1120) the ellipse test gives 0.80 + 0.50 = 1.3 > 1; the other seven are the same), so they would float beyond the wall.
- **Done means on:** A Swarm run in Cryo Graveyard starts with ice to throw and ends inside a closed ring on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/cryo-level-layout.test.mjs test/cryo-rim-and-reach.test.mjs test/swarm-space-level-foundation.test.mjs; npm run -s check:sim. Never a game boot.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-lagrange-slingshot
- **Wave:** 2
