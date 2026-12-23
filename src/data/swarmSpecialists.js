// Swarm-only counterplay tuning. Timings are 60 Hz simulation ticks.
// S7 — a dangerous ability needs its tell in front by at least 0.6 s (36 fixed ticks). The
// specialist windups sit at exactly that floor; adventure doctrines keep their own beat.
export const SWARM_SPECIALIST_TUNING = Object.freeze({
  warden: Object.freeze({ linkRange: 300, linkMaxEnergy: 92, redirectFraction: 0.4,
    windupTicks: 36, activeTicks: 180, recoveryTicks: 90 }),
  jackal: Object.freeze({ windupTicks: 36, activeTicks: 70, recoveryTicks: 45,
    salvoCount: 3, salvoSpacingTicks: 18, salvoSpacingWU: 34, mineCap: 3, cooldownTicks: 360,
    armDelayTicks: 90, lifetimeTicks: 720, triggerRadius: 52, blastDamage: 34, mineHull: 24 }),
  anchor: Object.freeze({ windupTicks: 36, activeTicks: 180, recoveryTicks: 75,
    recoveryMaxTicks: 200, interruptDisplacement: 36, activeRadius: 220, activeStrength: 88 }),
});

export const SWARM_SPECIALIST_BRIEFS = Object.freeze({
  warden_escort: Object.freeze({
    name: 'Warden Escort',
    threat: 'A nearby ally is marked by a finite guard link; the warden can screen shots when it crosses their line.',
    counter: 'Shoot the warden, shove it out of range, or circle wide enough to keep it off the shot line.',
  }),
  mine_layer_jackal: Object.freeze({
    name: 'Mine-Layer Jackal',
    threat: 'After its wake flare, it lays three shootable mines along one side of the approach.',
    counter: 'Use the open flank, shoot the mines, or throw a mine back into the pack.',
  }),
  field_anchor_controller: Object.freeze({
    name: 'Anchor Controller',
    threat: 'A field spool precedes one short snare cycle; its field drops while the hull recovers.',
    counter: 'Displace the hull during its spool or active field, then attack while the field is down or stay outside the ring.',
  }),
  load_tug: Object.freeze({ name: 'Tug', threat: 'It hides behind a loose rock or wreck, then shoves it at you.', counter: 'Rope its load: the Tug lets go, and the load is yours to throw back.' }),
  stamp: Object.freeze({ name: 'Stamp', threat: 'It stamps one ship VALID; that ship\'s guns hit twice as hard for ten seconds.', counter: 'Rope the Stamp and it stamps you instead.' }),
  scale: Object.freeze({ name: 'Scale', threat: 'It hangs ballast on a packmate, making it too heavy to throw.', counter: 'Hold the Scale and it gains weight; throw it when it is heavy.' }),
  welder: Object.freeze({ name: 'Welder', threat: 'It repairs the most damaged ship near it.', counter: 'Kill the medic first, or rope it and it repairs you.' }),
});

export function isSwarmSpecialistRun(state) {
  const run = state?.run;
  return run?.kind === 'survival' && run.ruleset === 'swarm'
    && run.phase !== 'inactive' && run.phase !== 'ended';
}

export function swarmSpecialistKind(enemyId) {
  if (enemyId === 'warden_escort') return 'warden';
  if (enemyId === 'mine_layer_jackal') return 'jackal';
  if (enemyId === 'field_anchor_controller') return 'anchor';
  if (enemyId === 'load_tug') return 'tug';
  if (enemyId === 'stamp' || enemyId === 'scale' || enemyId === 'welder') return enemyId;
  return null;
}

const BRIEF_KEY_BY_KIND = Object.freeze({ warden: 'warden_escort', jackal: 'mine_layer_jackal', anchor: 'field_anchor_controller', tug: 'load_tug', stamp: 'stamp', scale: 'scale', welder: 'welder' });

export function swarmSpecialistBriefForEnemy(enemyId) {
  const key = BRIEF_KEY_BY_KIND[swarmSpecialistKind(enemyId)] || null;
  return key ? SWARM_SPECIALIST_BRIEFS[key] : null;
}

/** Freeze a mine-lane at the wake cue so later drops do not track a moving target. */
export function swarmMineWakeSalvoLayout(entity, count = SWARM_SPECIALIST_TUNING.jackal.salvoCount) {
  if (!entity?.pos || !Number.isInteger(count) || count <= 0) return [];
  const vx = Number.isFinite(entity.vel?.x) ? entity.vel.x : 0;
  const vz = Number.isFinite(entity.vel?.z) ? entity.vel.z : 0;
  const speed = Math.hypot(vx, vz);
  const dx = speed > 1 ? vx / speed : Math.cos(Number.isFinite(entity.rot) ? entity.rot : 0);
  const dz = speed > 1 ? vz / speed : Math.sin(Number.isFinite(entity.rot) ? entity.rot : 0);
  const side = -dz * (String(entity.id).length % 2 ? 1 : -1);
  const sideZ = dx * (String(entity.id).length % 2 ? 1 : -1);
  const standoff = Math.max(8, Number.isFinite(entity.radius) ? entity.radius + 10 : 18);
  const spacing = SWARM_SPECIALIST_TUNING.jackal.salvoSpacingWU;
  return Array.from({ length: count }, (_, index) => ({
    x: entity.pos.x - dx * (standoff + index * spacing) + side * 28,
    z: entity.pos.z - dz * (standoff + index * spacing) + sideZ * 28,
  }));
}
