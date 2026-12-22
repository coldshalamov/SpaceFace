// New jobs for the stones at Pallas. See ../blocks/pallas.md and ../HOW_TO.md.
const brief = 'design/overhaul/world/blocks/pallas.md';
const plant = ['scripts/lib/plantOrder.mjs', 'src/runtime/flightPlants.js'];
export const rows = [
  {
    id: 'CONTENT-PALLAS-STANDING-STONES', board: 'engine', priority: 90, budgetMin: 60, movesReplays: false, dependsOn: ['SIM-LOOM-STONES'],
    files: ['+src/systems/plants/pallasStandingStones.js', ...plant, '+test/pallas-standing-stones.test.mjs'], tests: [], deletes: [],
    title: 'Eight stones at Pallas never move, and one tug tends the ring',
    player: 'Outside the ring of loose stones stand eight much bigger ones you can swing off. A small old tug goes round nudging back any stone that has drifted.',
    design: [
      'Read the pieces table in the block page. Positions are sector-local and hang off the ring centre SIM-LOOM-STONES exports, never a second copy of it.',
      '1. Eight rooted bodies, r 60, evenly round a circle of 760. They take the Rope and never move.',
      '2. The keeper\'s hut at (3040, 1740): one body, one lamp, a bare round patch on the roof.',
      '3. One tug, r 10, on a circle of 600. Every 20 seconds it goes to the stone furthest from its spot and pushes it home. It carries no weapon and says nothing.',
    ],
    check: 'Swing round a standing stone with a loose one on the Rope. Did you ever try to throw a standing stone? If so they look too much alike.',
    brief, firmness: 'vision',
  },
  {
    id: 'CONTENT-PALLAS-STONE-THIEVES', board: 'design', priority: 90, budgetMin: 75, movesReplays: false, dependsOn: ['SIM-LOOM-STONES', 'CONTENT-HELIOS-DEAD-HULL-CROWD'],
    files: ['+src/systems/plants/pallasStoneThieves.js', ...plant, '+test/pallas-stone-thieves.test.mjs'], tests: [], deletes: [],
    title: 'Scrappers drag stones off from Pallas in one long line',
    player: 'A column of eight thin yellow ships Ropes stones out of the ring in pairs and tows them south-west to a cutter. Let a stone go on the far side of them and it comes home through the lot.',
    design: [
      'Read the pieces table in the block page.',
      '1. They are the scrappers from CONTENT-HELIOS-DEAD-HULL-CROWD, with the same towing. Eight come in from the south-west in a column, take four stones in pairs and tow them down the line to the cutter at (560, 3080).',
      '2. They leave the player alone until the player touches a stone they are towing or hits one of them.',
      '3. A stone that reaches the cutter is gone for good and its spot stays empty in the save.',
      '4. Breaking the cutter keeps them away for one game day.',
    ],
    check: 'Play it for five minutes. Are you letting go behind them on purpose?',
    brief, firmness: 'vision',
  },
];
export const groups = [{ id: 'world-pallas', direction: 'The stones at Pallas are the whole place: eight stand, twenty-four fly home, and somebody is always stealing them.', parts: ['CONTENT-PALLAS-STANDING-STONES', 'CONTENT-PALLAS-STONE-THIEVES'] }];
