# Give each wing one order and one motor

`fh2-engine-sim-19` · Risk 3

The pilot should be able to break one tooth out of an attack front, use a rock to spoil a charged shot and let a hired guard defend a miner. The player needs the opening to persist through a pass. Never redistribute slots mid-commit.

`src/ai/core/brain.js` owns ordinary pack steering, warning lanes, shared attack slots and turn reservations. Hold fire and retreat cancel a live attack. The tactical stack retains authored escorts and named objectives. `src/systems/wingmen.js` writes the guard anchor and intercept threat. `src/ai/doctrine.js` carries that threat through the squad vote and filters competing contacts. A reported location permits pursuit. Fire still needs a sighting. A retreat always wins.

Exercise the existing Wasp opening, heavy abort, solid obstruction, crew loss and save cases alongside the real guard producer. Run `node --test test/ai-core-orders-formations.test.mjs test/ai-core-roe-flee.test.mjs test/wingman-guard-asset.test.mjs test/wingman-mining-order.test.mjs`. Include the batch flight replays after changes to simulation decisions.
