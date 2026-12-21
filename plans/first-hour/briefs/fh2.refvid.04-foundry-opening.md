# Face the Foundry gate on a fresh ordinary start

`fh2-refvid-04-foundry-opening` · PLAY-SWARM · fair-start · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Opening review.** The candidate resets heading during round setup and changes the camera ease. Restrict the change to a fresh standard Foundry run, including a real fresh restart. Preserve practice, live continuation, saved orientation and subsequent rounds. The duration of an ease does not define the instant it starts. Use the door phases below. A skipped first encounter in the Swarm replay needs an explanation before changing its expected result.

**Files:** `src/systems/survivalRun.js`, `src/render/foundryOpeningCamera.js`, `src/data/foundryHall.js` **Lane:** render

**Check in play.** Compare first start with practice, resume and round two. Retain the opening encounter.

## 05  Direct the first fight

The Foundry's first opponent is currently easy to put behind the camera. The earlier comparison held forward from a heading pointing along positive X. The door is in negative X. Fix the initial relationship once and leave the pilot alone thereafter.

### Where everything belongs

| Existing hall-local feature | Position or extent | Use |
| --- | --- | --- |
| Player | (0, 260), normal flight height | Face the actual gate centre at the start of a fresh standard round one. |
| Gate face | (−280, 260), open from Z 188 to 332 | The first target area. The gatehouse centre is 80 m farther back. |
| Press | (0, 430) | The second opportunity, visible above the start. Keep the existing warning and impact sequence. |
| Near stones | (−30, 175), (−60, 345), (−110, 365) | Immediately usable ammunition on the two flanks. |
| Far stones | (−215, 165), (−200, 360), (90, 175) | A second throw or cover for a return pass. |
| Freight line | Z 800, runs along X | The next recognisable route after leaving the start pocket. |

The rocks already exist. Retain their authored sizes and placements. Do not duplicate them. Keep the open lane between the rocks, including the existing clearance around the gate. The rest of the hall stays in its established coordinate system.

### Opening choreography

- **Before control.** Resolve the hall from the player's actual start. Set the initial ship bearing to `atan2(gate.z − ship.z, gate.x − ship.x)` once before the first active input. Leave speed at its existing starting value. Never force the nose back in response to moving the pointer. Exclude later waves, practice, continuation of a live flight, other arenas and Adventure.
- **Lamp, 0–1.0 s on the door clock.** Keep the ship and the mouth together. Emphasize the two real jamb lights. Paint a broken ivory centre seam on the leaves and a small face split across them. The grin literally opens when the door parts. Three rising relay clicks come from the door. Leave the existing danger colours for actual hazards.
- **Grind, 1.0–1.9 s.** The slit of hot light widens with the leaves. Reveal only the bodies the physical slit exposes. Accept fire throughout. A shot on a leaf sparks there. A shot fitting through the gap continues. The gate's collision, sight test and drawn opening must agree at every step. If the present gate uses a single all-or-nothing seal, use the same two moving intervals for collision and drawing.
- **Open, 1.9 s.** The last tooth seats. Start a 0.45 s ease to the normal flight composition, keeping the player visible. Follow the real door phase once the picture is revealed. If the door is already open on reveal, start there. Never replay the opening during a later UI pause.
- **Release, 2.2 s.** Preserve the gate owner's pack release, safe hold before the player's first action and existing maximum hold. No new director, no enemy teleport and no forced damage. Keep the real Ten Wasps. Give the front pair the first clean silhouettes by removing competing decoration from the throat.
- **When the pilot acts early.** Immediately accept the input. Begin the same 0.45 s move from the picture currently on screen. If the player asks for chase, fold the current overhead framing into that one camera transition. Never jump first to normal overhead and then start a second move. A pilot accelerating into a closed gate meets real steel. No invisible braking, damage exemption or forced steering.
- **After the first break.** A surviving Wasp crossing the lit press gets the ordinary targeting and physics treatment. If no enemy goes that way, there is no scripted substitute. A player can clear the room with a gun alone. The press is an opportunity.

**Art direction.** Stamp the black broken smile across the door in worn ivory paint, 56 m wide at the centre of the opening. Put one bright bolt on the left half. Use the same bolt and smile at reduced size on the roof. This lets a player recognise the gate on the return pass without having to read a label. A red pressure stripe belongs on a moving die. A cyan corner belongs on something a pilot can grab. Save high-contrast yellow and black for the actual swept area of moving machinery.

**Source route.** Start with `src/systems/survivalRun.js` at `_planCurrentWaveIntro` and the existing first hall placement in `src/systems/foundryHallRuntime.js`. Read `hall.gateDoor.pos` from `src/data/foundryHall.js`. Avoid rotating the player in a query function that also runs during wave planning. Keep the existing phase times and hold in `src/systems/foundryGate.js`. Connect `src/render/foundryOpeningCamera.js` to those phases, and use the gatehouse and door rows in `src/render/arenaSets/foundryLevelArchitecture.js` for the physical picture.
