# fh2-feel-verbs-pad-hero-rumble: The pad feels the big hits and the throw

- **Player gets:** On a controller, a hero hit slams the grips, a rope or telekinesis throw kicks by how much mass left your hand, and your own hard hull hits thump.
- **Feel / skill / environment:** Feel: a studio ships haptics with hit-stop. Skill: the rumble steps up with the mass thrown, so a pad player feels a big haul. Environment: none.
- **Design call:** The haptics system already exists (`src/systems/gamepad.js`: `HAPTIC_VERB_PULSES`, `startPulse`, the settings gate `accessibility.haptics` = off/low/full, default full); hero beats, throws and tumbles are just absent from the table. Add rows, no new setting: `hero:beat` { strong 1.0, weak 0.5, ms 80 }, `massline:throw` { strong 0.6, weak 0.4, ms 100 }, `telekinesis:cast` { strong 0.5 to 0.9 by thrown count, weak 0.5, ms 140 }. Tumble gets none (it would fire constantly). The hero row obeys the same 0.8 s gate by construction (it is the same event) and every row obeys the existing level gate (`hapticsAcceptingFeedback`). Own-hull hits already pulse through the weapon-impact family; leave them.
- **Build:**
  1. Add the three rows and their subscriptions next to the `tether:latched` ones in `gamepad.js`.
  2. Test `test/gamepad-hero-rumble.test.mjs`: each event starts one pulse, `off` suppresses all, `low` scales down per the existing law.
- **Files:** src/systems/gamepad.js, test/gamepad-hero-rumble.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Play with a controller, land a heavy throw. Lands switched on, no flag.
- **Check:** node --test test/gamepad-hero-rumble.test.mjs test/gamepad*.test.mjs; npm run -s check:sim
- **Budget:** 25
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-beat-world-stop, fh2-feel-frame-29-pad-lock-select
- **Wave:** 2
