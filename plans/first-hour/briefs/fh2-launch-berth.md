# Leave Helios with a clean record and room to turn

`fh2-launch-berth` · Risk 3 · 90 minutes · Player value 5/5

A hands-off launch used to overlap the Cinder Run courier by 19 WU. Traffic chose berths against the old player position, then the pilot moved under a ship. The ordinary New Game path now supplies the seat during sector entry. The follow-up combined flight held position at (1400, −520) with the nearest edge 49 WU away. The idle freight scoop also requires a deliberate approach to take owned jettisoned cargo. A Reach demand on the radio and a recorded theft are separate events.

## Build

Keep the existing seat and keep traffic reservations ahead of sector:enter. The remaining work is the full first-thrust corridor, actual incident attribution and saved heat. Keep test/launch-berth.test.mjs on the live world and onboarding owners. Complete the hands-off incident and intentional cargo cases through the same new-game path. Sweep the hull along its initial drift and first thrust against the berth and moving traffic. Place the pilot and the loose tow in a clear departure lane with the rope target in view. Keep the tow distinct from claimed freight. Attribute pickups to the acting ship and render an incident only from the current pilot record. Keep valid consequences, including an intentional grab of claimed cargo. No immunity timer or wiping the save.

**Files:** `src/core/newGameBoot.js`, `src/onboarding/rescueOpening.js`, `src/systems/onboarding.js`, `src/systems/lawSecurity.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`, `test/launch-berth.test.mjs`, `src/data/sectors.js`, `src/data/heliosPracticeYard.js`, `test/adv-harbour-2-opening.test.mjs`, `test/practice-yard-place.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Twenty seconds hands off in a new clean profile keeps the ship clear and the record clean. Deliberate theft still names the real cargo. Continue preserves legitimate heat. Use fixed steps and distinct seeds. Check the live HUD at reveal and after the first tow. Run check:sim and affected behaviour locks.

**Bench** · Leave Helios with a clean record and room to turn · `node --test test/launch-berth.test.mjs`
