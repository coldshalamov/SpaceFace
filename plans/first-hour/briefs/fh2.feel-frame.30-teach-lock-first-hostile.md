# fh2-feel-frame-30-teach-lock-first-hostile: The first hostile teaches the lock and the box, on every device

- **Player gets:** The first time a hostile is near in Adventure (as Swarm already does), a small stencilled card names the key to lock it (Tab; LB flick on a pad; tap on a phone) and, once locked, the key to hold for slow time. The card goes away the moment the player does it.
- **Feel / skill / environment:** Feel: the two-fighter frame and the slow-time hold are the game's best tricks; nobody finds them by accident. Skill: this is where the skill ladder starts. Environment: not applicable.
- **Design call:** Swarm already teaches the lock through src/ui/swarmTeaching.js (SWARM_TEACH_MECHANIC.lock cards and a Tab keydown that retires them); this job does not build a second teacher. It extends that one: (a) the lock card also offers in Adventure flight on first hostile within 600 WU, once per save; (b) the key text comes from the live binding map per device (keyboard Tab, pad flick text from job 29, phone tap from job 25); (c) after the first lock a second card names the telekinesis hold (right mouse; pad: LB then A hold; phone: two-finger hold) once, retired when used. Cards use the existing card style; no world-space art.
- **Build:**
  1. In src/ui/swarmTeaching.js let the lock and telekinesis cards be offered by the Adventure flight route as well (same offer function, a context argument), with the per-save told flag in the existing deedRecord markTold.
  2. Resolve the key words per device through the existing binding label helpers.
  3. Tests: Adventure first hostile offers the lock card once; locking retires it and offers the hold card once; a pad profile shows the flick text.
- **Files:** src/ui/swarmTeaching.js, src/data/swarmTeaching.js, test/swarm-teaching-lock-adventure.test.mjs (new). **Lane:** screens.
- **Deletes:** Nothing; one teacher serves both doors.
- **Done means on:** First Adventure hostile on the ordinary route, switched on.
- **Check:** node --test test/swarm-teaching-lock-adventure.test.mjs through own-tree; node scripts/ui-bench.mjs --shot=flight opened by eye with the card visible.
- **Budget:** 60 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-29-pad-lock-select, fh2-feel-frame-25-touch-tap-select, content.swarm-rounds-1-5
- **Wave:** 3
