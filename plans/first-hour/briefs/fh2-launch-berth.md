# Leave Helios with a clean record and room to turn

`fh2-launch-berth` · Risk 3 · 90 minutes · Player value 5/5

A hands-off launch used to overlap the Cinder Run courier by 19 WU. Traffic chose berths against the old player position, then the pilot moved under a ship. The ordinary New Game path now supplies the seat during sector entry. The follow-up combined flight held position at (1400, −520) with the nearest edge 49 WU away. The idle freight scoop also requires a deliberate approach to take owned jettisoned cargo. A Reach demand on the radio and a recorded theft are separate events.

The next cold start stayed still but a civilian crossed the first burn. The cleanup tug could spawn five units off the launch axis, 74 ahead, when a spill happened on the station side. sweepingLine now seeks a clear berth on the spill side and releases a one-pod job when the pod is piled. The production simulation on seeds 73311 and 47 held the actual opening for 1,200 ticks, then ran KeyW for 96. Both moved 203 WU without an incident. These are two examples. Check the moving salvor, customs and job carriers in the ordinary flight on future traffic changes. The camera cannot establish who owns a charge.

## Build

Keep the existing seat and keep traffic reservations ahead of sector:enter. The remaining work is the full first-thrust corridor, actual incident attribution and saved heat. Keep test/launch-berth.test.mjs on the live world and onboarding owners. Complete the hands-off incident and intentional cargo cases through the same new-game path. Sweep the hull along its initial drift and first thrust against the berth and moving traffic. Place the pilot and the loose tow in a clear departure lane with the rope target in view. Keep the tow distinct from claimed freight. Attribute pickups to the acting ship and render an incident only from the current pilot record. Keep valid consequences, including an intentional grab of claimed cargo. No immunity timer or wiping the save.

**Files:** `src/core/newGameBoot.js`, `src/onboarding/rescueOpening.js`, `src/systems/onboarding.js`, `src/systems/lawSecurity.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`, `test/launch-berth.test.mjs`, `src/data/sectors.js`, `src/data/heliosPracticeYard.js`, `test/adv-harbour-2-opening.test.mjs`, `test/practice-yard-place.test.mjs`, `src/systems/plants/sweepingLine.js` **Lane:** sim

**Depends on:** None

## Done in play

Twenty seconds hands off in a new clean profile keeps the ship clear and the record clean. Deliberate theft still names the real cargo. Continue preserves legitimate heat. Use fixed steps and distinct seeds. Check the live HUD at reveal and after the first tow. Run check:sim and affected behaviour locks.

**Bench** · Leave Helios with a clean record and room to turn · `node --test test/launch-berth.test.mjs`
