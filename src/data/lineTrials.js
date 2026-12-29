// Line Trials — swing-only timed courses on the race board.
//
// A trial flies its level's authored circuit as a solo time trial (the level's
// practice contract), so gates, timing, ghosts and the medal record all run
// through the same launch and record path as every other circuit. A trial's
// medal times ARE its course's medal times: that is what lets
// awardCourseMedal / readRacingCareer save a trial medal unchanged.
//
// What makes a trial a trial is the anchors: Pin posts planted just inside
// the sharp turns. Plant a Pin at an anchor, swing the turn on the Line, and
// release into the next leg instead of braking around it. The gold pace on
// these laps is not reachable by thrusting and braking through every turn —
// it is reachable by swinging them. Anchor points sit 240 WU inside the gate
// on the corner bisector, inside the Pin's 416 WU reach from the racing line.
import { courseForLevel, practiceContractForLevel, raceLevelById } from './raceLevels.js';
import { round2 } from '../core/math.js';

const ANCHOR_OFFSET_WU = 240;
// Keep the entire centre of the target available for a free Pin cast.
export const LINE_TRIAL_PIN_RADIUS_WU = 11;

function anchorForGate(gates, gateIndex) {
  const gate = gates[gateIndex];
  const prev = gates[gateIndex - 1];
  const next = gates[gateIndex + 1];
  const ux = prev.x - gate.x, uz = prev.z - gate.z;
  const vx = next.x - gate.x, vz = next.z - gate.z;
  const ul = Math.hypot(ux, uz) || 1, vl = Math.hypot(vx, vz) || 1;
  // Inside of the corner: the bisector of the vectors back to the previous
  // gate and on to the next one. A post planted there lets the ship pivot
  // around the apex and slingshot out instead of bleeding speed on brakes.
  let bx = ux / ul + vx / vl, bz = uz / ul + vz / vl;
  const bl = Math.hypot(bx, bz);
  if (!(bl > 1e-6)) return null;
  bx /= bl; bz /= bl;
  return Object.freeze({
    gateIndex,
    x: round2(gate.x + bx * ANCHOR_OFFSET_WU),
    z: round2(gate.z + bz * ANCHOR_OFFSET_WU),
  });
}

function legLengthsWU(gates) {
  const legs = [];
  for (let i = 0; i + 1 < gates.length; i++) {
    legs.push(round2(Math.hypot(gates[i + 1].x - gates[i].x, gates[i + 1].z - gates[i].z)));
  }
  return Object.freeze(legs);
}

const TRIAL_SPECS = Object.freeze([
  Object.freeze({
    id: 'trial_haumea_long_swing',
    levelId: 'level_haumea_fissure',
    name: 'Haumea Long Swing',
    blurb: 'Dense ice through the north arc. The three long turns are swung, not braked: plant a Pin inside each one and ride the Line around the fissure.',
    anchorGateIndexes: Object.freeze([5, 6, 8]),
  }),
  Object.freeze({
    id: 'trial_kepler_scar_line',
    levelId: 'level_kepler_scar',
    name: 'Kepler Scar Line',
    blurb: 'Debris on the north arc, glow on the descent. Swing the three scar turns on the Line and carry the speed down the long west legs.',
    anchorGateIndexes: Object.freeze([4, 5, 6]),
  }),
  Object.freeze({
    id: 'trial_vesta_furnace_swing',
    levelId: 'level_vesta_furnace',
    name: 'Vesta Furnace Swing',
    blurb: 'Foundry windows on the same clock. The furnace turns are long, hot and wide — a swung turn keeps the pace the medal times ask for.',
    anchorGateIndexes: Object.freeze([4, 8, 9]),
  }),
]);

function buildTrial(spec) {
  const level = raceLevelById(spec.levelId);
  const course = level && courseForLevel(spec.levelId);
  if (!level || !course) return null;
  const contract = practiceContractForLevel(spec.levelId);
  const anchors = spec.anchorGateIndexes
    .map((gateIndex) => anchorForGate(course.gates, gateIndex))
    .filter(Boolean);
  return Object.freeze({
    id: spec.id,
    name: spec.name,
    blurb: spec.blurb,
    levelId: spec.levelId,
    sectorId: level.sectorId,
    courseId: course.courseId,
    courseName: course.courseName,
    // The practice contract flies this course as a solo time trial — the
    // trial's launch, timing and medal record are the ordinary circuit path.
    contractId: contract ? contract.id : null,
    gates: course.gates,
    gateRadiusWU: course.gateRadiusWU,
    courseLengthWU: course.courseLengthWU,
    legLengthsWU: legLengthsWU(course.gates),
    medalTimes: course.medalTimes,
    anchors: Object.freeze(anchors),
  });
}

export const LINE_TRIALS = Object.freeze(TRIAL_SPECS.map(buildTrial).filter(Boolean));

const TRIAL_BY_ID = new Map(LINE_TRIALS.map((trial) => [trial.id, trial]));
const TRIAL_BY_CONTRACT = new Map(LINE_TRIALS.map((trial) => [trial.contractId, trial]));

export function lineTrialById(id) {
  return TRIAL_BY_ID.get(id) || null;
}

// The board launches these trials as ordinary solo practice. Cup heats,
// adventure jobs and other contracts can reuse the circuit without the marks.
// Coordinates stay local to the course, just like its checkpoint apertures.
export function lineTrialPinForGate(params, gateIndex) {
  const trial = TRIAL_BY_CONTRACT.get(params?.racingContractId);
  if (!trial || params.raceMode !== 'time-trial' || params.adventureSpeedId
    || params.courseSectorId !== trial.sectorId || params.courseId !== trial.courseId
    || params.levelId !== trial.levelId) return null;
  for (const anchor of trial.anchors) if (anchor.gateIndex === gateIndex) return anchor;
  return null;
}

/**
 * Best medal a Line Trial time earns, under the same strict-beat rule as the
 * circuit medal record: strictly under gold is Gold, strictly under silver
 * is Silver, strictly under bronze is Bronze, anything slower is none.
 * Accepts a trial object or a trial id.
 */
export function medalForLineTrialTime(trialOrId, elapsedS) {
  const trial = typeof trialOrId === 'string' ? lineTrialById(trialOrId) : trialOrId;
  if (!trial || !trial.medalTimes || !Number.isFinite(elapsedS) || elapsedS <= 0) return null;
  const times = trial.medalTimes;
  if (elapsedS < times.gold) return 'Gold';
  if (elapsedS < times.silver) return 'Silver';
  if (elapsedS < times.bronze) return 'Bronze';
  return null;
}
