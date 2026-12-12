# Leave Helios with a clean record and room to turn

`fh2-launch-berth` · Risk 3 · 90 minutes · Player value 5/5

One fresh route showed WANTED CARGO THEFT before the first input. A second had no incident. Another opening met a CRUSHED warning under forward thrust. The offset seat in the combined route held speed zero for 20 wall seconds with no incident. The first forward burn cleared the station but crossed a ship and raised a ramming warning. Separate moving traffic from the first tow lane through the harbour route owner. Keep valid collision consequences. The theft cause is open. Inspect the first theft receipt, victim, owner and pilot against the incident and displayed reason before changing law.

## Build

The authored seat now passes the 90 m ring at 120 m and the cast opens on the free side. Keep test/launch-berth.test.mjs on the live world and onboarding owners. Complete the hands-off incident and intentional cargo cases through the same new-game path. Sweep the hull along its initial drift and first thrust against the berth and moving traffic. Place the pilot and the loose tow in a clear departure lane with the rope target in view. Keep the tow distinct from claimed freight. Attribute pickups to the acting ship and render an incident only from the current pilot record. Keep valid consequences, including an intentional grab of claimed cargo. No immunity timer or wiping the save.

**Files:** `src/core/newGameBoot.js`, `src/onboarding/rescueOpening.js`, `src/systems/onboarding.js`, `src/systems/lawSecurity.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`, `test/launch-berth.test.mjs`, `src/data/sectors.js`, `src/data/heliosPracticeYard.js`, `test/adv-harbour-2-opening.test.mjs`, `test/practice-yard-place.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Twenty seconds hands off in a new clean profile keeps the ship clear and the record clean. Deliberate theft still names the real cargo. Continue preserves legitimate heat. Use fixed steps and distinct seeds. Check the live HUD at reveal and after the first tow. Run check:sim and affected behaviour locks.

**Bench** · Leave Helios with a clean record and room to turn · `node --test test/launch-berth.test.mjs`
