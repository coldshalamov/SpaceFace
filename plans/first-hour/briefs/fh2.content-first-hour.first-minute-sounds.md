# fh2-content-first-hour-first-minute-sounds: The first minute of Swarm is not silent: hand, card, plate

- **Player gets:** The hand deal, a teaching card retiring because you did the thing, and the round slam each have a sound from the first run on.
- **Feel / skill / environment:** Feel: the game answers you. Skill: the card-retire tick marks the first thing you learned. Environment: Kiln's floor speaks in stencil thunks.
- **Design call:** Three synth recipes in `audioRecipes.js`, built only from existing primitives: `hand_deal` (rising triple, 0.35 s), `card_retire` (one soft two-partial tick, 0.12 s, quieter than any weapon cue so it never masks a fight), `plate_slam` (stencil thunk with a low sub; 20 percent louder on a zone-start round). Wiring: `hand_deal` on the hand-dealt event the hand engine from `fh2-feel-swarm-curve-04-hand-of-three` already emits; `card_retire` on the teaching card's retire event (read the retire event name in `src/data/swarmTeaching.js`; if the card emits none, add `swarm:teachRetired { verb }` at the retire site, one line); `plate_slam` on `swarm:roundSlam`. `sound-beats` keeps the rest (rare card, feat stamp, champion call, ticket accept) and no longer owns `hand_deal`.
- **Build:**
  1. Add the three recipes.
  2. Wire the three events in `audioSystem.js`.
  3. Test: each event plays its named recipe once; `card_retire` does not play twice for one retire.
- **Files:** `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `src/data/swarmTeaching.js`, `test/first-minute-sounds.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm round 1 on the ordinary route.
- **Check:** `node --test test/first-minute-sounds.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-teaching-ledger, fh2-content-first-hour-first-hand
- **Wave:** 1
