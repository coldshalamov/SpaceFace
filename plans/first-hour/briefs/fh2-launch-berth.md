# Leave Helios with a clean record and room to turn

`fh2-launch-berth` · Risk 3 · 90 minutes · Player value 5/5

One fresh route showed WANTED CARGO THEFT before the first input. A second had no incident. Another opening met a CRUSHED warning under forward thrust. Treat the cause as open. Inspect the first theft receipt, victim, owner and pilot against the incident and displayed reason before changing law.

## Build

Exercise the seeded rescue cast and the 47-A start through the live new-game path. Sweep the hull along its initial drift and first thrust against the berth and moving traffic. Place the pilot and the loose tow in a clear departure lane with the rope target in view. Keep the tow distinct from claimed freight. Attribute pickups to the acting ship and render an incident only from the current pilot record. Keep valid consequences, including an intentional grab of claimed cargo. No immunity timer or wiping the save.

**Files:** `src/core/newGameBoot.js`, `src/onboarding/rescueOpening.js`, `src/systems/onboarding.js`, `src/systems/lawSecurity.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`, `test/launch-berth.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Twenty seconds hands off in a new clean profile keeps the ship clear and the record clean. Deliberate theft still names the real cargo. Continue preserves legitimate heat. Use fixed steps and distinct seeds. Check the live HUD at reveal and after the first tow. Run check:sim and affected behaviour locks.

**Bench** · Leave Helios with a clean record and room to turn · `node --test test/launch-berth.test.mjs`
