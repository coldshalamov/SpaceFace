import { FILM_SHOTS, POWER_SHOTS } from './power-sets.mjs';

// This is both the question index for look.mjs and the allowlist for game-evidence.yml.
// Give each repeatable question one name. Only checked-in recipes run on the worker.
export const viewports = ['1280x720', '844x390'];
export const doors = ['adventure', 'swarm', 'continue'];
const opening = 'swarmOpeningFlight';
const compare = (big, delay) => ['--production', big ? '--pilot=stationary' : '--pilot=fixed',
  ...(big ? ['--big'] : ['--check-lane']), '--waves=3', '--turn-after=' + delay, '--seconds=' + (big ? 66 : 50)];

export const pilots = [
  { id: 'first-flight', question: 'Adventure first flight, Rope and the 47-A payout', helper: 'adventureFirstFlight' },
  { id: 'gate', question: 'R1 idle versus a key tap, R2 front lift and rear door. Which ships arrive, wait, break or close?', helper: 'swarmGateApproach' },
  { id: 'shutter', question: 'R2–3 Kestrel flight. Does a shot hit a Dart, cover, steel or an exposed follower as the shutter opens?', helper: 'swarmGateVolley' },
  { id: 'approach', question: 'R1 how soon is a pack on screen, in a dive and near Rope ammunition on ten Kestrel routes?', helper: 'swarmApproach' },
  { id: 'fuel-wall', question: 'R3 staged fuel wall. Can the Hornet catch the first Dart and break the wall with it?', helper: 'swarmFuelWall', args: ['--compare'] },
  { id: 'hold', question: 'Can a fixed Hornet clear R1, then take real fire and fail to clear R2 without turning?', helper: opening,
    args: ['--production', '--pilot=fixed', '--waves=2', '--seconds=50', '--check-lane'] },
  { id: 'aim', question: 'Stationary Hornet holds a fixed line through R1 and starts tracking immediately in R2', helper: opening,
    args: compare(false, 0) },
  { id: 'angle', question: 'Track from R2, then make one short W+D turn if a machine keeps shielding the last target', helper: opening,
    args: [...compare(false, 0), '--take-angle'] },
  { id: 'delay', question: 'Hold the original line through R1 and the first 23 s of R2, then track the rear attack', helper: opening, args: compare(false, 23) },
  { id: 'rope', question: 'Can a stock Hornet clear R2 on the Rope with the gun silent?', helper: opening,
    args: ['--production', '--pilot=rope', '--quiet-second', '--waves=2', '--seconds=79'] },
  { id: 'big', question: 'Big Swarm R1–3, immediate tracking, light losses and kills paid', helper: opening, args: compare(true, 0) },
  { id: 'big-recover', question: 'Can the same Big Swarm pilot recover after a two-second wait in R2?', helper: opening, args: compare(true, 2) },
  { id: 'big-delay', question: 'Big Swarm, same hull and seed, 23 s delay in R2', helper: opening, args: compare(true, 23) },
  { id: 'crucible', question: 'What happens if a stock Hornet shoots, tows, rushes, misses or throws the Foundry pot?', helper: 'swarmCrucible' },
  { id: 'potato', question: 'R3 return a Dart with Shove or shoot it. Who gets credit for the impact and the blast?', helper: 'swarmHotPotato', args: ['--compare'] },
  { id: 'bomb', question: 'Bomb stick, near miss, interception, loaded throw and detonation', helper: 'swarmBombCarry', args: ['--compare'] },
  { id: 'bruiser', question: 'R4 front plate, charge, gun, early sled hit and loaded kill', helper: 'swarmBruiserFight' },
  { id: 'maw', question: 'R5 return a shell to the Maw and finish the boss', helper: 'swarmMawFlight', args: ['--clear'] },
  { id: 'charge', question: 'R6 hold a load or bowl a Bruiser with a Bruiser', helper: 'swarmChargeFight' },
  { id: 'long-shots', question: 'R7 can a rock block a Lancer shot, kill the sniper and earn 35 Scrap?', helper: 'swarmRoundSeven' },
  { id: 'mines', question: 'R8 sweep three Jackal mines on a stock Hornet and collect the 40 Scrap', helper: 'swarmMineSweep', args: ['--clear'] },
  { id: 'mines-big', question: 'R8 Big setting, three hostile mine sweeps and round payment', helper: 'swarmMineSweep', args: ['--big', '--clear'] },
  { id: 'raider', question: 'R9 throw Raider wrecks against a Bruiser, R10 live Corsairs and press', helper: 'swarmRaiderFight', args: ['--wing'] },
  { id: 'ace', question: 'R10 can a stock Hornet soften a moving Corsair, throw it through the starting press and collect 50 Scrap at clear?', helper: 'swarmAcePressFight', args: ['--clear'] },
  { id: 'playground', question: 'Can a Kestrel throw a rock past the Foundry bank, around Lagrange and ahead through the Cryo reactor?', helper: 'swarmPlayground', args: ['--compare'] },
  { id: 'keelbreaker', question: 'How far does the lightened Maw charge, does it reach the Mule and how much speed does it give the pilot?', helper: 'swarmKeelbreaker', args: ['--compare'] },
  { id: 'picket', question: 'R12 staged Kestrel vs Picket. How long is the warning, and when do pulse, roll and Shove work?', helper: 'swarmPicket' },
  { id: 'umbrella', question: 'R11 can a stock Hornet kill a Warden in the first three deaths for 55 Scrap?', helper: 'swarmRound11', wave: 11, plays: ['gun', 'umbrella'] },
  { id: 'lights-out', question: 'R13 can the Hornet claim the first Ghost by 15 seconds for 65 Scrap?', helper: 'swarmRound13', wave: 13, plays: ['gun', 'ghost'] },
  { id: 'anchor', question: 'R14 can the Hornet break the Anchor with a thrown body by 30 seconds?', helper: 'swarmRound14', wave: 14, plays: ['gun', 'throw'] },
  { id: 'foreman', question: 'R15 can the Hornet finish the Mirrorjaw Foreman with an asteroid for 75 Scrap?', helper: 'swarmRound15', wave: 15, plays: ['gun', 'rock'] },
  { id: 'delivery', question: 'R12 can a stock Hornet pull a loaded freight box loose, carry out its rider and collect 60 Scrap?', helper: 'swarmDelivery', wave: 12, plays: ['tow', 'reel'] },
  { id: 'passage', question: 'Can a stock Hornet clear Round 16 without hitting live freight and earn 80 Scrap?', helper: 'swarmPassage' },
  { id: 'large-bills', question: 'R17 can a Hornet break a Screen with a heavy hull and collect 85 Scrap?', helper: 'swarmRound17', wave: 17, plays: ['gun', 'tow'] },
  { id: 'robbery', question: 'R18 can the stock Hornet recover all the Scrap stolen by Reavers before the clock runs out?', helper: 'swarmRound18', wave: 18, plays: ['gun', 'chase'] },
  { id: 'law', question: 'R19 can the stock Hornet push a Lawman or Cutter under freight for 95 Scrap?', helper: 'swarmRound19', wave: 19, plays: ['gun', 'bait'] },
  { id: 'yardmaster', question: 'R20 can the stock Hornet finish the Yardmaster with freight or during a container stagger for 100 Scrap?', helper: 'swarmRound20', wave: 20, plays: ['gun', 'deliver'] },
  { id: 'wasp-wall', question: 'R21 can a Hornet sling a Wasp through a Bruiser or Anchor and earn 105 Scrap?', helper: 'swarmRound21', wave: 21, plays: ['gun', 'sling'] },
  { id: 'chain-gang', question: 'R22 can a Hornet swing a shackled ship into its partner and collect 110 Scrap?', helper: 'swarmRound22', wave: 22, plays: ['gun', 'swing'] },
  { id: 'choir', question: 'R23 can the Hornet pick out the singer before any other zealot falls for 115 Scrap?', helper: 'swarmRound23', wave: 23, plays: ['gun', 'singer'] },
  { id: 'sale', question: 'R24 can a stock Hornet pay at two different pads before the sale ends and collect the bonus?', helper: 'swarmRound24', wave: 24, plays: ['gun', 'buy', 'late'] },
  { id: 'anvil', question: 'R25 can a stock Hornet throw a body into the open stern seam for 125 Scrap?', helper: 'swarmRound25', wave: 25, plays: ['gun', 'seam'] },
  { id: 'wardens', question: 'R26 can a stock Hornet kill both Wardens within ten seconds for 130 Scrap?', helper: 'swarmRound26', wave: 26, plays: ['gun', 'pair'] },
  { id: 'tailgate', question: 'R27 can a stock Hornet kill the Bruiser while he is still riding freight for 135 Scrap?', helper: 'swarmRound27', wave: 27, plays: ['gun', 'lane'] },
  { id: 'black-friday', question: 'R28 can the stock Hornet kill three distinct hull types with the room for 140 Scrap?', helper: 'swarmRound28', wave: 28, plays: ['gun', 'throw'] },
  { id: 'quiet', question: 'R29 can the stock Hornet drop ten ships in ten seconds after the gates open for 145 Scrap?', helper: 'swarmRound29', wave: 29, plays: ['gun', 'burst'] },
  { id: 'crown', question: 'R30 can the stock Hornet return the Forge Regent’s crown for 150 Scrap?', helper: 'swarmRound30', wave: 30, plays: ['gun', 'crown'] },
  { id: 'raid-throw', question: 'Can the Hitch sling a raider into a kill on both Adventure openings? What did it actually hit?', helper: 'adventureRaidThrow' },
];

// The views of the staged Foundry that decide most (scripts/foundry-bench.mjs --list has the rest). Each also gives a close picture.
const hallViews = ['hall-start', 'gate-lamp', 'fuel-live', 'fuel-open', 'cab-red', 'hot-loads', 'door-1-strap', 'white-deck',
  'train-out', 'cab-blue', 'shutter-open', 'shutter-shut', 'room-pads', 'dead-door',
  'gravity-core', 'gravity-core-knocked', 'visitors'];

// Each of the seven wreck holds from above and in Chase below the deck (tools/hold-bench.js).
const holdViews = ['lockjaw-quarry', 'ward-nine', 'bonded-rows', 'shadow-orrery', 'signal-house', 'dead-letter', 'blowhole'];

// The creature's looks, its first moths, its flood, and what is left of it.
const thingViews = ['porcelain', 'oil', 'deep', 'drawer', 'moths', 'flood', 'fed', 'scrap', 'friend', 'strip'];

export const screens = [
  { id: 'menus', question: 'Title, new pilot, settings and pause', shots: ['title', 'new-game', 'settings', 'pause'] },
  { id: 'swarm-ui', question: 'Swarm door, crowded HUD, hit, draft, tally and results',
    shots: ['crucible-door', 'swarm-crowd-100', 'swarm-roped-hit', 'pilot-cards-deal', 'swarm-tally', 'crucible-results'] },
  { id: 'nav', question: 'Adventure flight HUD, aiming, chart, journal and the lost ship',
    shots: ['flight', 'flight-line-target', 'chart', 'mission-log', 'game-over'] },
  { id: 'station', question: 'Dock, first jobs, market, bar and shipworks',
    shots: ['station-hub', 'station-contracts', 'station-market', 'station-bar', 'station-shipworks'] },
  { id: 'in-game', question: 'Station shutter mid-travel, factions, upgrades, research and plotted route',
    shots: ['station-shutter', 'station-factions', 'crucible-door-upgrades', 'pilot-tree', 'tech-tree-progress', 'chart-route'] },
  // Short enough that the hall below still gets its whole window.
  { id: 'holds', question: 'Seven wreck holds from above and from inside: do the walls read as a hull, and is the way through clear?',
    page: 'hold-bench', views: holdViews, minutes: 6, shots: holdViews.flatMap(view => [view, view + '-dive']) },
  // The creature of the opening, drawn by tools/thing-bench.js in a staged room.
  { id: 'creature', question: 'Is the creature one body with weight, does it hold on to things, and does your own light stay the brightest thing?',
    page: 'thing-bench', views: thingViews, minutes: 4, shots: thingViews },
  // Last, and only into spare time, so that it cannot cost the screens above their pictures.
  { id: 'hall', question: 'Staged Foundry hall: fuel wall, white deck, train, crane cab, shutter, dead door, pads, Gravity Core, and a salvage cutter beside a lane signal',
    views: hallViews, minutes: 11, shots: hallViews.flatMap(view => [view, view + '-near']) },
];

export const scenes = [
  { id: 'world', question: 'Helios traffic, the Iron Maw, its broken jaw and the crowded Foundry',
    shots: ['adv-helios-traffic', 'boss-iron-maw-t800', 'foundry-r12-t300', 'maw-jaw'] },
  { id: 'press', question: 'Foundry shop passage at rest, last warning and impact',
    shots: ['shop-open', 'shop-warning', 'shop-strike'] },
  { id: 'frontier', question: 'The frontier in the running game: the Bonded Rows at Sker, the Tide at Orcus and the Funnel at Proteus',
    shots: ['hold-bonded-rows', 'orcus-tide', 'proteus-cut'] },
];

// A slot may point at a producer which already exists. No extra job or boot for those.
// Pictures the two launches add after their verdict (live-moments.mjs): the real game, a staged scene.
const moments = {
  adventure: { question: 'Live start and first flight, then full speed, a sideways kick, a well-timed sling, marks on the hull, laid ordnance, an Atlas through a row and the lost ship',
    shots: ['full-speed', 'kick-1', 'kick-2', 'kick-3', 'sling-1', 'sling-2', 'sling-3', 'hull-marks', 'ordnance',
      'ram-1', 'ram-2', 'ram-3', 'ship-lost-opening', 'ship-lost'].map(s => 'adventure-' + s) },
  swarm: { question: 'Live start and first flight, then Run Over', shots: ['swarm-run-over-opening', 'swarm-run-over'] },
};
const slot = (id, question, workflow, artifact, kind, extra = {}) => ({ id, question, workflow, artifact, kind, ...extra });
const lane = (name, question, items) => [
  slot(name, question, 'game-evidence', 'game-' + name, name),
  ...items.map(item => slot(item.id, item.question, 'game-evidence', 'game-' + name, name, { part: item.id, shots: item.shots })),
];
export const checkGroups = [
  ['feel', 1, 'Flight, AI, weapons, cameras, propulsion and shake checks'],
  ['static', 3, 'Source, data and architecture checks'], ['sim', 4, 'Simulation and replay checks'],
  ['browser', 8, 'Browser route checks'], ['campaign', 6, 'Adventure routes and saves', 0],
  ['visual', 2, 'Long visual browser routes', 6],
];
export const checks = checkGroups.flatMap(([group, total, question, start]) =>
  Array.from({ length: total }, (_, i) => {
    const index = i + 1;
    const key = group + (total === 1 ? '' : '-' + index);
    const artifact = start == null ? 'check-report-' + key : 'endurance-' + group + '-' + (start + i);
    return slot(key, question, start == null ? 'check' : 'endurance', artifact, 'checks', { group, index, total });
  }));
const motions = ['blood', 'column-topple', 'column-topple-chase', 'strafe', 'strafe-chase',
  'minigun', 'minigun-chase', 'to-chase', 'to-overhead'];
const stills = ['foundry-r1-t100', 'ships-read-hornet', 'yard-station', 'belt-rock-near'];
export const catalog = [
  slot('doors', 'Live title → Adventure, Swarm and saved Continue, input and flight', 'boot', 'title-to-flight-1', 'boot'),
  ...doors.map(id => slot(id, moments[id]?.question || 'Reload and return to control',
    'boot', 'title-to-flight-1', 'boot', { part: id, shots: moments[id]?.shots })),
  slot('powers', 'Every power in the running game, just after the press, at its height and after: Rope catch, Pull, Shove, Pin, Bomb, telekinesis and Plow. Then the swarm at the pointer idle, sweeping, locked on an enemy and holding a load, from overhead and in third person',
    'boot', 'title-to-flight-1', 'boot', { part: 'swarm', only: true, shots: POWER_SHOTS.map(s => 'swarm-' + s) }),
  slot('powers-motion', 'The swarm in motion, as a strip of twelve and a clip, in colour and in grey: a sweep past a crate, the Rope thrown, swung and let go from overhead and in third person, Shove in a crowd and with nobody near, round 9 while firing, and Shove with reduced motion',
    'boot', 'title-to-flight-1', 'boot', { part: 'swarm', only: true, shots: FILM_SHOTS.map(s => 'swarm-' + s) }),
  ...lane('pilots', 'All worker flights, outcomes and controller inputs', pilots),
  ...lane('screens', 'Layout at desk and phone sizes using UI bench fixtures', screens),
  ...lane('scenes', 'World replays and shop views on integration, master or request', scenes),
  slot('failures', 'Which tests failed or never finished?', 'all-tests', 'failures-all', 'tests'),
  ...motions.map(id => slot('motion-' + id, id === 'blood' ? 'Nine frames of the Foundry light battle'
    : 'Nine frames of ' + id, 'motion-sheets', 'motion-' + id, 'motion')),
  ...stills.map(id => slot(id, 'Before, control, after and drawing cost', 'drawing-proof', 'drawing-proof-' + id, 'drawing')),
  slot('ui-adventure', 'Archived HUD fixture, check the shot names', 'motion-sheets', 'ui-adventure', 'legacy'),
  slot('ui-swarm', 'Archived UI fixture, may only show tutorial text', 'motion-sheets', 'ui-swarm', 'legacy'),
  ...checks,
];

export function lookup(key) {
  const direct = catalog.find(item => item.id === key);
  if (direct) return direct;
  if (/^test\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.test\.mjs$/.test(key)) {
    return { ...lookup('failures'), id: key, testFile: key, question: 'Did this test file pass?' };
  }
  const group = catalog.find(item => item.shots?.includes(key));
  if (group) return { ...group, shots: [key], ...(group.kind === 'boot' && { picture: key }) };
}
