// Who comes in stages 1 to 4 of the staged Foundry level, when and where.
//
// foundryStages.js says how many of which ship a stage deals. This file deals them. A row has the shape of a
// swarmCourseCast.js row, so the round planner turns it into a plan like any other round's: the wave owner,
// the round card and the drawing side all read that one plan. swarmCourse.js hands a row out only for a round
// that the run's stamp stages. There are no random draws here: a stage is dealt the same way every time, and
// the run's seed places the ships.
//
// The whole cast is in the schedule and nothing is left for the reinforcement stream (`stream` is empty). A
// fast pilot never waits longer than the gap between two packs, and a slow one gets the next pack on top of
// the last. In rounds after the first the wave owner keeps arrival times at least 80 ticks apart, so two
// groups here share a time or stand further apart than that.
//
// What a package can say beyond the shared row:
//   file   they come one behind the other, a rope's catch apart (from the gatehouse; elsewhere as a knot)
//   door   the hall door they come out of, when the pilot is neither standing in it nor far across the hall
//   guard  the wall whose doorway they are meant to keep. Only a mark until the catch-up rule knows it (S4b)
//   line   said as they land

import { composeEncounter } from '../systems/encounterComposer.js';
import { FOUNDRY_STAGES } from './foundryStages.js';
import { SWARM_ROUND_CLOSERS } from './swarmCourseCast.js';

const S = 60;
/** The door inside the fuel store yard, beside the freight door. Shut in until the fuel wall is down. */
const YARD_DOOR = 'door_pw_s_main';
/** The far side of the Court from the gatehouse, past the presses. */
const EAST_DOOR = 'door_pe_s_wing';
/** Its bow turns gunfire, as it does in today's round 4. */
const PLATED = SWARM_ROUND_CLOSERS[4].weaponDamageMult;

const pack = (atS, enemyId, count, entrance, extra = {}) => ({ atS, enemyId, count, entrance, extra });
const wasps = (atS, count, gate, extra) => pack(atS, 'wasp_swarmer', count, { gate }, extra);
const file = (atS, count) => pack(atS, 'detonator_dart', count, { gate: 'rear' }, { file: true });

const ROWS = {
  // Three stand in the gatehouse, then three more, then four. Ringing the lamp brings all that are owed at once.
  ten_wasps: {
    packs: [
      pack(0, 'wasp_swarmer', 3, { gateIndex: 0 }),
      pack(5, 'wasp_swarmer', 3, { gateIndex: 0, afterOpeningBeat: true }),
      pack(10, 'wasp_swarmer', 4, { gateIndex: 0, afterOpeningBeat: true }),
    ],
    newcomer: 'wasp_swarmer',
    twist: 'Rope a Wasp. Swing it into the next.', question: 'Throw a Wasp at another.', answerVerb: 'throw',
    answer: 'Catch a Wasp and let go mid-swing',
  },
  // The first three are the haul. Then six from each side, timed to meet on him while he gathers it. The Reaver
  // lands while a greedy pilot is still holding on.
  second_helpings: {
    packs: [
      wasps(0, 3, 'front'),
      wasps(3, 6, 'rear', { door: EAST_DOOR }),
      wasps(9, 6, 'front'),
      pack(17, 'reaver_pirate', 1, { gate: 'diagonal_a', staged: true, distance: 230 }, { line: 'And a Reaver.' }),
    ],
    newcomer: 'reaver_pirate',
    twist: 'Catch three. Let go at the Reaver.', question: 'Catch three, then let go.', answerVerb: 'throw',
    answer: 'Let go of three Wasps at the Reaver',
  },
  // One Dart alone, to learn the catch on. Then files of three: rope one and the other two are your danger.
  hot_potato: {
    packs: [
      file(0, 1), file(4, 3), file(9, 3), file(14, 3),
      pack(18, 'reaver_pirate', 1, { gate: 'front', staged: true, distance: 230 }, { line: 'And a Reaver.' }),
      file(22, 3), file(27, 3), file(32, 3),
    ],
    newcomer: 'detonator_dart',
    twist: 'Rope a Dart. Throw it at the wall.', question: 'Throw a Dart at the fuel store.', answerVerb: 'throw',
    answer: 'Throw a Dart at the fuel store wall',
    late: { file: true },
  },
  // Company under the crane, then the doorway fills while the first load is on its way there.
  mind_the_gap: {
    packs: [
      wasps(0, 3, 'front'),
      pack(5, 'load_tug', 1, { gate: 'diagonal_b' }),
      wasps(9, 3, 'rear'),
      wasps(14, 5, 'rear'),
      pack(18, 'bruiser_brawler', 1, { gate: 'diagonal_a', staged: true, distance: 230 },
        { line: 'A Bruiser at the door.', door: YARD_DOOR, guard: 'west_freight', weaponDamageMult: PLATED }),
      wasps(18, 5, 'diagonal_a', { door: YARD_DOOR, guard: 'west_freight' }),
      pack(26, 'load_tug', 1, { gate: 'front' }),
      wasps(32, 5, 'rear'),
    ],
    newcomer: 'bruiser_brawler',
    twist: 'Three straps. Swing the hot load at each.', question: 'Break the three door straps.', answerVerb: 'throw',
    answer: 'Throw the white-hot load at the freight door',
    late: { door: YARD_DOOR, guard: 'west_freight', weaponDamageMult: PLATED },
  },
};

function castRow(stage) {
  const row = ROWS[stage.id];
  if (!row) return null;
  const plan = composeEncounter({
    id: `foundry:${stage.id}`,
    name: stage.name,
    groups: row.packs.map(({ atS, enemyId, count, entrance, extra }) => ({
      cast: [{ enemyId, count, weaponDamageMult: extra.weaponDamageMult }],
      entrance: { ...entrance, atTick: atS * S },
      formation: extra.file ? 'line' : count === 1 ? 'solo' : 'river',
    })),
  });
  return Object.freeze({
    round: stage.round,
    stageId: stage.id,
    closer: null,
    stream: Object.freeze([]),
    packages: Object.freeze(plan.packages.map((pkg, index) => {
      const { line, file: inFile, door, guard } = row.packs[index].extra;
      return Object.freeze({ ...pkg, ...(line && { closerLine: line }), ...(inFile && { file: true }),
        ...(door && { door }), ...(guard && { guard }) });
    })),
    plan,
    newcomer: row.newcomer,
    late: Object.freeze((stage.late?.cast ?? []).map((ship) => Object.freeze({ ...ship, ...row.late }))),
    answer: row.answer ?? null,
    answerVerb: row.answerVerb ?? null,
    question: row.question ?? null,
    twist: row.twist ?? null,
  });
}

/** Stage id to its cast row, for the stages that are written. */
export const FOUNDRY_STAGE_CAST = Object.freeze(Object.fromEntries(
  FOUNDRY_STAGES.map((stage) => [stage.id, castRow(stage)]).filter(([, row]) => row)));

export function foundryStageCastFor(stageId) {
  return FOUNDRY_STAGE_CAST[stageId] ?? null;
}

/**
 * Ringing the gate lamp in stage 1: every ship still owed comes now. `pending` is the wave owner's list of
 * { entry } and `tick` its own clock. Changes the entries and gives how many ships that brought.
 */
export function ringFoundryGate(pending, tick) {
  let brought = 0;
  for (const { entry } of pending) {
    if (!(entry.atTick > tick) && !entry.afterOpeningBeat) continue;
    entry.atTick = Math.min(entry.atTick, tick);
    delete entry.afterOpeningBeat;
    brought += entry.count;
  }
  return brought;
}

/**
 * Has this pilot broken door 1 on an earlier try? Then it is live from stage 1 and the fuel wall is down.
 * Nothing remembers that yet (job L16), so the answer is no.
 */
export function foundryEarlyDoorOpen(_run) {
  return false;
}
