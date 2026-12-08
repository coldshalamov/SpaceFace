# fh2-content-first-hour-route-tests: One headless test per door walks the whole first hour

- **Player gets:** Nothing visible; a hand that never arms the next round, or a beat that never fires, goes red.
- **Feel / skill / environment:** Feel: the hour holds together. Skill: none. Environment: both doors.
- **Design call:** Two node tests drive the sim: Swarm door (round 1 clear, hand opens and waits, pick, round 2, boss round skipped by seeded wave jump, death, Again) and a new Adventure save (rope, raider, dock, ticket, tow). No boot.
- **Build:** 1. Swarm route test. 2. Adventure route test.
- **Files:** `test/first-hour-swarm-route.test.mjs`, `test/first-hour-adventure-route.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** CI on the ordinary route.
- **Check:** `node --test test/first-hour-swarm-route.test.mjs test/first-hour-adventure-route.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats, fh2-content-first-hour-first-hand
- **Wave:** 4
