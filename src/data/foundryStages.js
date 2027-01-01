// The Foundry's staged Swarm level, THE LAST TRAIN OUT: 14 stages on rounds 1 to 10.
// One table and plain functions of the run's stamp and the round. No state, no bus, no random draws.
//
// The stamp is run.telemetry.foundryLevel = { through }. runSession writes it once, when a run begins, and
// it stays with the run through every save. `through` is the last stage built when the run began, so a
// saved run comes back to the level it started. Without the stamp every round plays as it always has, with
// the hall open. A round is staged whole or not at all.
//
// foundryHall and the course tables may import this file, so it must not import them. Hall-local
// coordinates: +x is screen left, +z is screen up. test/foundry-stages.test.mjs holds them to the hall.

import { deepFreeze } from '../core/deepFreeze.js';
import { FOUNDRY_ARENA_ID } from './swarmArenaLayout.js';
import { SURVIVAL_PLANNER_MUTATORS } from './survivalMutators.js';

/** Stages finished and played. 0: no player gets the level. `?foundryStages=N` overrides it in a dev build. */
export const FOUNDRY_BUILT_THROUGH_STAGE = 4;

/**
 * Everything that can stand in the way. `stage` is the stage that opens it, null for a plate no stage
 * opens. `liveFrom` is the first stage in which its key works.
 * `key` is what breaks it: `speed` a body must land at, `mass` in tonnes, `blast` a ship going off beside it,
 * `billet` the white-hot crane load at any weight. A body of `strapMass` breaks one of its `straps`.
 * One ship is never worth more than a strap, whatever it weighs.
 * These are design limits, not ship weights: compare them with the live mass of the body that lands.
 */
export const FOUNDRY_WALLS = deepFreeze([
  { id: 'fuel_wall', x: -640, z: 710, half: 266, stage: 3, liveFrom: 3, key: { speed: 55, blast: 'detonator_dart' } },
  { id: 'west_freight', x: -1150, z: 800, half: 90, stage: 4, liveFrom: 4,
    key: { speed: 55, billet: true, mass: 120, straps: 3, strapMass: 60 } },
  // The Maw's own entrance: written, never the pilot's to break.
  { id: 'west_middle', x: -1150, z: 0, half: 230, stage: 6, liveFrom: 6, key: null },
  // The freed train.
  { id: 'east_freight', x: 1150, z: 800, half: 90, stage: 8, liveFrom: 8, key: null },
  // Its shutter has power once the coil is home (stage 11).
  { id: 'west_tunnel', x: -2600, z: 800, half: 44, stage: 14, liveFrom: 12, key: null },
  { id: 'west_north', x: -1150, z: -1300, half: 190, stage: null, liveFrom: null, key: null },
  { id: 'west_south', x: -1150, z: 1420, half: 190, stage: null, liveFrom: null, key: null },
  { id: 'east_north', x: 1150, z: -1300, half: 190, stage: null, liveFrom: null, key: null },
  { id: 'east_middle', x: 1150, z: 0, half: 230, stage: null, liveFrom: null, key: null },
  { id: 'east_south', x: 1150, z: 1420, half: 190, stage: null, liveFrom: null, key: null },
]);

/** The boxes a pilot rests in, and what each sells. `shutter` is the x of the inner door. */
export const FOUNDRY_SAFE_ROOMS = deepFreeze({
  weighbridge: { x0: -1500, x1: -1174, z0: 524, z1: 920, shutter: -1500, shops: ['repair', 'forge'] },
  lamp_room: { x0: 1174, x1: 1500, z0: 524, z1: 920, shutter: 1500, shops: ['repair', 'gun'] },
  // Entered from above, so it has no side shutter.
  signal_house: { x0: 2272, x1: 2576, z0: 184, z1: 456, shutter: null, shops: ['repair', 'forge', 'tap', 'crate'] },
});

/**
 * Where a stage's `room` things stand, hall-local. Presses, columns and the coil are already in the hall.
 * The yard is new: low walls above and below, the fuel wall facing the Court, door 1 behind. The one ingot
 * stack inside it at (-720, 600) has to move.
 */
export const FOUNDRY_STAGE_PLACES = deepFreeze({
  presses: [{ x: 600, z: 40 }, { x: 600, z: -160 }],
  yard: { x0: -1126, x1: -664, z0: 444, z1: 976 },
  columns: [{ x: -1525, z: -330 }, { x: -1825, z: 235 }],
  press_pair: [{ x: -1675, z: 340 }, { x: -1675, z: 540 }],
  arc_coil: { x: 1525, z: -60 },
});

/**
 * Where the level's one train stands on the freight rail, hall-local: `x` is the middle of its lead car,
 * and four more trail 100 apart behind it. It faces the Court. The tail straddles the raised shutter, the plow up against
 * the crack. At the `wedge` it has come out over the yard into the middle of the Court.
 */
export const FOUNDRY_TRAIN = deepFreeze({
  berth: { x: -1240, facing: 1 },
  wedge: { x: 120, facing: 1 },
});

/**
 * Stage 4's crane. Loads go through small ships and kill them; a hull of `spentBy` tonnes or more, or a boss,
 * spends one. The next leaves the moment one is spent or lost, and after the first they drop at `nearDropZ`.
 * One is lost when it is gone, when a shut wall keeps it from the pilot, or when he has had it on his Rope and
 * left it more than `lostAt` behind, further than he can see. It stays on the floor until a later load comes
 * down on it or the crane has too many out (FOUNDRY_CRANE.maxLoads).
 */
export const FOUNDRY_HOT_CRANE = deepFreeze({ spentBy: 58, nearDropZ: 500, lostAt: 650 });

const C = (enemyId, count) => ({ enemyId, count });
/** The plan gives the number and not yet the ships. `from` is what it does say. */
const undecided = (count, from = null) => ({ enemyId: null, count, from });

/**
 * One row a stage. `cast` is every ship it deals before `late` starts, its `boss` among them. `ending.kind` is one of:
 *   cast_dead    every ship of the cast is dead
 *   wall_down    the same, and `wall` is open
 *   fly_through  the pilot crosses the line of `wall`, going the way of `toward` (the sign of x)
 *   boss_dead    `boss` is dead (an id in SWARM_BOSS_ROTATION)
 *   delivered    `what` is set down in `room`
 * `late`: the cast is spent and the wall still stands, so these come every `everyS`. They pay nothing. `gives`: from
 * that asking on, counted from 0, the wall gives way a little by itself each time, one strap or all of it, so a pilot
 * who only shoots is never shut in. The fuel behind the one has been cooking all along; the train leans on the other.
 * `seconds` and `dies` (the share of pilots who start the stage and die in it) are targets, never rules.
 * `safeRoom` follows the stage. Stages 1 to 4 are settled. The rest hold only what the plan fixes.
 */
const ROWS = [
  { id: 'ten_wasps', name: 'Ten Wasps', round: 1, area: 'court', seconds: 25, dies: 0.03,
    idea: 'Swing the crate, or ring the gate lamp and take all ten at once for the clear bonus.',
    killer: 'Sitting still in the pack.',
    cast: [C('wasp_swarmer', 10)], room: ['spill_crate', 'start_press', 'gate_lamp'],
    ending: { kind: 'cast_dead' } },
  { id: 'second_helpings', name: 'Second Helpings', round: 2, area: 'court', seconds: 35, dies: 0.1,
    idea: 'Collect three, then let go: only a haul let go breaks the Reaver.',
    killer: 'The Reaver, if you hold on too long.',
    cast: [C('wasp_swarmer', 15), C('reaver_pirate', 1)], room: ['crane', 'presses'],
    ending: { kind: 'cast_dead' } },
  { id: 'hot_potato', name: 'Hot Potato', round: 3, area: 'court', seconds: 40, dies: 0.2,
    idea: 'A lit Dart is a bomb with a handle. Send one into the fuel store.',
    killer: 'Darts lighting off round your own haul.',
    cast: [C('detonator_dart', 19), C('reaver_pirate', 1)], room: ['yard'],
    ending: { kind: 'wall_down', wall: 'fuel_wall' },
    late: { everyS: 10, cast: [C('detonator_dart', 2)], gives: 4 } },
  { id: 'mind_the_gap', name: 'Mind the Gap', round: 4, area: 'court', seconds: 55, dies: 0.2,
    idea: 'Carry something worth not wasting: a white-hot load to the freight door.',
    killer: 'The Bruiser, while you are slow and loaded.',
    cast: [C('wasp_swarmer', 21), C('load_tug', 2), C('bruiser_brawler', 1)], room: ['yard', 'hot_crane'],
    ending: { kind: 'fly_through', wall: 'west_freight', toward: -1 },
    // Each of these is also a strap-breaker: the danger brings the key.
    late: { everyS: 20, cast: [C('bruiser_brawler', 1)], gives: 1 },
    safeRoom: 'weighbridge' },
  { id: 'the_charge', name: 'The Charge', round: 5, area: 'melt', seconds: 40, dies: 0.2,
    idea: 'Stand in front of a column and make the Bruiser miss.',
    killer: 'The charge itself.',
    cast: [C('bruiser_brawler', 2), C('detonator_dart', 6)], room: ['columns', 'press_pair'],
    ending: { kind: 'cast_dead' } },
  { id: 'iron_maw', name: 'Iron Maw', round: 5, area: 'melt', seconds: 75, dies: 0.3,
    idea: 'It smashes in through the middle wall. Make it charge steel, then feed it.',
    killer: "The Maw's charge and broadside.",
    boss: 'iron_maw', cast: [C('dreadnought_boss', 1), undecided(11, ['detonator_dart', 'wasp_swarmer'])], room: ['columns'],
    ending: { kind: 'boss_dead', boss: 'iron_maw' } },
  { id: 'vermin', name: 'Vermin', round: 6, area: 'court', seconds: 30, dies: 0.15,
    idea: 'Insects pour in through the holes you made. Hit them as one thing.',
    killer: 'Being surrounded with nothing on the Rope.',
    // Mites come from the Brood's own table (src/data/swarmBrood.js), not the ship roster.
    cast: [{ broodId: 'mite', count: 18 }, C('choir_zealot', 4)], room: ['red_barrels', 'maw_jaw', 'standing_train', 'presses'],
    ending: { kind: 'cast_dead' } },
  { id: 'let_her_go', name: 'Let Her Go', round: 6, area: 'court', seconds: 40, dies: 0.25,
    idea: 'Yank the wedge out. The train smashes the far door and takes the power with it. Run after it.',
    killer: 'The pack at your back while you pull.',
    cast: [C('wasp_swarmer', 8), C('detonator_dart', 6), C('load_tug', 1), C('bruiser_brawler', 1)], room: ['standing_train'],
    ending: { kind: 'fly_through', wall: 'east_freight', toward: 1 },
    late: { everyS: 20, cast: [C('bruiser_brawler', 1)] },
    safeRoom: 'lamp_room' },
  { id: 'long_shots', name: 'Long Shots', round: 7, area: 'cold_side', seconds: 45, dies: 0.25,
    idea: "Your haul stops the Lancers' shots. Then throw your shield at them.",
    killer: 'Three Lancers lined up on a bare ship.',
    cast: [C('lancer_sniper', 9), C('wasp_swarmer', 17), C('load_tug', 2)], room: ['ingots'],
    ending: { kind: 'cast_dead' } },
  { id: 'lights_out', name: 'Lights Out', round: 8, area: 'cold_side', seconds: 45, dies: 0.2,
    idea: "They can only be seen in the coil's blue flicker. Drag them into it.",
    killer: 'A mine you did not see.',
    cast: [C('quiet_ghost', 14), C('mine_layer_jackal', 8), C('load_tug', 2)], room: ['arc_coil'],
    ending: { kind: 'cast_dead' } },
  { id: 'tug_of_war', name: 'Tug of War', round: 9, area: 'cold_side', seconds: 50, dies: 0.25,
    idea: 'Raiders rip the coil loose and want it. Take it home.',
    killer: 'Two raiders hooked on at once.',
    cast: [C('tether_control_raider', 10), C('wasp_swarmer', 18), C('bruiser_brawler', 4)], room: ['arc_coil'],
    ending: { kind: 'delivered', what: 'arc_coil', room: 'signal_house' },
    safeRoom: 'signal_house' },
  { id: 'quiet', name: 'Quiet', round: 10, area: 'east_platform', seconds: 40, dies: 0.3,
    idea: 'Set the room up. Then you ring for them.',
    killer: 'Your own greed.',
    // Nobody comes until the bell is rung.
    bell: true, cast: [undecided(12), C('bruiser_brawler', 2)], room: ['ingots'],
    ending: { kind: 'cast_dead' } },
  { id: 'corsair_wing', name: 'Corsair Wing', round: 10, area: 'east_platform', seconds: 65, dies: 0.35,
    idea: 'Rope one ace, use him on the other four.',
    killer: 'The wing turning in together.',
    boss: 'corsair_wing', cast: [C('corsair_raider', 5), C('detonator_dart', 6), C('load_tug', 2)], room: [],
    ending: { kind: 'boss_dead', boss: 'corsair_wing' } },
  { id: 'the_last_train', name: 'The Last Train', round: 10, area: 'east_platform', seconds: 35, dies: 0.15,
    idea: 'Rope the last car and hang on. Shove what is ahead.',
    killer: 'The walls, if you swing wide.',
    cast: [undecided(10)], room: ['train'],
    ending: { kind: 'fly_through', wall: 'west_tunnel', toward: -1 } },
];

const byRound = new Map();
for (const row of ROWS) {
  if (!byRound.has(row.round)) byRound.set(row.round, []);
  byRound.get(row.round).push(row);
}

/** The 14 stages in order. `part` of `parts` is the stage's place inside its round. */
export const FOUNDRY_STAGES = deepFreeze(ROWS.map((row, index) => {
  const rows = byRound.get(row.round);
  const stage = { number: index + 1, part: rows.indexOf(row) + 1, parts: rows.length, boss: null, bell: false, late: null, safeRoom: null, ...row };
  rows[stage.part - 1] = stage;
  return stage;
}));
for (const rows of byRound.values()) Object.freeze(rows);

const NONE = Object.freeze([]);

/** A built-through number as whole rounds: 5 is 4, because round 5 also holds stage 6. Anything else is 0. */
export function wholeFoundryStages(number) {
  if (!Number.isInteger(number)) return 0;
  let whole = 0;
  for (const stage of FOUNDRY_STAGES) if (stage.part === stage.parts && stage.number <= number) whole = stage.number;
  return whole;
}

/**
 * The stamp for a run that is about to begin, or null. `stages` is the number the play screen sent. A begin
 * request without it (a recording, a test, a tool) never gets the level. Runs compared with other pilots
 * (daily, weekly, ghost, pasted code) keep the old rounds until the level is finished.
 */
export function foundryLevelStamp({
  stages, ruleset, arenaId, startWave = 1, practice, daily, weekly, ghost, pastedCode, circuit, bigSwarm, mutators,
} = {}) {
  const through = wholeFoundryStages(stages);
  if (!through || ruleset !== 'swarm' || arenaId !== FOUNDRY_ARENA_ID) return null;
  if (startWave > FOUNDRY_STAGES[through - 1].round) return null;
  if (practice || daily || weekly || ghost || pastedCode || circuit || bigSwarm) return null;
  // Heavies only, and the other rules that change a round's ships or fill its room.
  if (Array.isArray(mutators) && mutators.some((id) => SURVIVAL_PLANNER_MUTATORS.includes(id))) return null;
  return { through };
}

/** The live run's stamp, or null when it plays the old rounds. Every reader of the level asks this first. */
export function foundryLevelOf(run) {
  const level = run?.telemetry?.foundryLevel;
  if (!level || run.kind !== 'survival' || run.ruleset !== 'swarm' || run.arenaId !== FOUNDRY_ARENA_ID
    || run.practice === true || run.telemetry.circuit != null || !wholeFoundryStages(level.through)) return null;
  return level;
}

/** The stages of a round, in part order. Empty when the round plays as it always has. */
export function foundryStagesOfRound(level, round) {
  const rows = byRound.get(round);
  return level && rows && rows[rows.length - 1].number <= wholeFoundryStages(level.through) ? rows : NONE;
}

/** The stage a round is on, or null. */
export function foundryStageAt(level, round, part = 1) {
  return foundryStagesOfRound(level, round)[part - 1] ?? null;
}

/** The safe room the pilot rests in once this whole round is won, a key of FOUNDRY_SAFE_ROOMS, or null. */
export function foundrySafeRoomAfter(level, round) {
  const stages = foundryStagesOfRound(level, round);
  return stages.length ? stages[stages.length - 1].safeRoom : null;
}

const wallTable = (state) => Object.freeze(Object.fromEntries(FOUNDRY_WALLS.map((wall) => [wall.id, state(wall)])));
const ALL_OPEN = wallTable(() => 'open');
const BEFORE_ROUND_ONE = wallTable(() => 'sleeping');
const opens = (wall, number) => wall.stage != null && wall.stage <= number;
const AS_STAGE_STARTS = FOUNDRY_STAGES.map(({ number }) => wallTable((wall) => (
  opens(wall, number - 1) ? 'open' : wall.liveFrom != null && wall.liveFrom <= number ? 'live' : 'sleeping')));
// Nothing can be broken in a break, so no wall is live there.
const AFTER_STAGE = FOUNDRY_STAGES.map(({ number }) => wallTable((wall) => (opens(wall, number) ? 'open' : 'sleeping')));

/**
 * { wall id: 'sleeping' | 'live' | 'open' } as a stage starts, or with `cleared` after its whole round is won.
 * Sleeping: stands, and only sparks. Live: stands, and its key works. Open: is not there.
 * A wall broken during its own stage is the level keeper's to remember: this still answers 'live'.
 * Shared frozen tables, so asking every step costs nothing.
 */
export function foundryWallStates(level, round, part = 1, cleared = false) {
  if (!level || !Number.isInteger(round)) return ALL_OPEN;
  if (round < 1) return BEFORE_ROUND_ONE;
  const stages = foundryStagesOfRound(level, round);
  if (!stages.length) return ALL_OPEN;
  if (cleared) return AFTER_STAGE[stages[stages.length - 1].number - 1];
  return AS_STAGE_STARTS[stages[Math.min(part, stages.length) - 1].number - 1];
}

/**
 * Where the train stands as a round is set up, or null when it has none: in its berth until door 1 has been
 * opened, against its wedge until it has gone through door 2. A round with no stage has today's trains.
 */
export function foundryTrainPlace(level, round) {
  const walls = foundryWallStates(level, round);
  if (walls.west_freight !== 'open') return FOUNDRY_TRAIN.berth;
  return walls.east_freight !== 'open' ? FOUNDRY_TRAIN.wedge : null;
}

// run.wave is the round being fought in these phases, and the round already won in all the others.
// Between the change to wave_intro and run:wavePlanned it is still the old round: act on run:wavePlanned.
const FIGHTING = new Set(['wave_intro', 'active', 'ended']);

/** The live run's walls. */
export function foundryWallsOf(run, part = 1) {
  return foundryWallStates(foundryLevelOf(run), run?.wave, part, !FIGHTING.has(run?.phase));
}
