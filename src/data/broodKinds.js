// The Brood as kind rows for the battle table. Every family and strain number is read from the Brood's own data
// (swarmBrood.js, swarmBroodLate.js, swarmMachine.js); the numbers that live in no data file are in BROOD_CHOSEN.
import * as base from './swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES, SWARM_BROOD_STRAINS } from './swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from './swarmMachine.js';

export const BROOD_FAMILIES = Object.freeze([...base.SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES, ...SWARM_MACHINE_FAMILIES]);

export const BROOD_CHOSEN = Object.freeze({
  // How fast the old engine really brought a body in (measured: its forces and drag, not the authored speed, set it).
  flockSpeed: 16, trailSpeed: 40, salvageSpeed: 23,
  spitterSpeed: 24,    // a spitter stops for every warning and nothing limits them, so it flies in faster between
  topMult: 2.4,        // engine: a body's speed limit is this times its authored speed, never past BROOD_MAX_SPEED
  accel: 30,
  squadAccel: 600,     // the old squad spring was stiff: a member snaps to its seat
  ring: 24,            // the old flock stopped seeking this far out
  latchRing: 8, coilRing: 10,
  orbit: 0.2,
  latchStart: 24,      // a clamp lunges from here (the old one clamped on touch at 14)
  lungeS: 0.5,
  holdS: 1e9,          // a leech stays until scraped or killed
  sawTopMult: 1.6,     // engine: a saw is held between its bounce speed and 96
  crashSpeed: 90, crashHurt: 0.12, burns: 1, bounce: 0.3,
  shotRadius: 4,
  remainHull: 12, remainDrag: 0.15, remainBounce: 0.5,
  remainLifeS: 45,     // systems/combat.js BROOD_REMAINS_LIFETIME_S
  motherPull: 0.7,     // share of her authored speed that brings her in as fast as before
  arrivalS: 1.25,      // engine BROOD_ATTACK_ARRIVAL_S: nothing attacks sooner
  wrapHoldS: 2.4,      // engine: how long an eel rides once wrapped
  wrapRestS: 3,        // ... and its rest afterwards
  salvageRestS: 1.5,   // engine: a welder's pause between jobs
  splitYoung: 3,       // engine releaseSplit: three mites
  firstSpreadS: 0.5,   // first attacks spread over this, so a wave does not warn on one step
  wedgeWait: 2,        // earliest dive of a squad member (engine: peel 2 to 4 s after the squad forms)
  skinFirst: 14,       // after the light ships, pieces and the mine (data/lightKinds.js)
  remainSkin: 11,      // a remain row is drawn as a wreck lump
  tendrilMass: 8,
});

/** 1 << cause for every cause a kill law refuses (layout C_*: shot 1, blast 2, crash 3, fire 4, zone 5, rope 6, self 7). */
const MASS_ONLY = (1 << 1) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7);
const BLAST_ONLY = (1 << 1) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6);
export const BROOD_BITS = Object.freeze({ DIVE: 1, ROOTED: 2, TRAILS: 4, BURROWS: 8, BRITTLE: 16, COILS: 32,
  BROOD: 64, PAYFUSE: 128, REMAIN: 256, SQUAD: 512, CHAIN: 1024 });

/** The flock's moods, to be written into settings f[F_<name>] each step; `aggressionS` is bt_anger's time. */
export const BROOD_SETTINGS = Object.freeze({
  MOODR: base.BROOD_CASCADE_RADIUS, PANICMASS: base.BROOD_PANIC_KILL_MASS,
  PANICMIN: base.BROOD_PANIC_SCATTER_MIN_S, PANICMAX: base.BROOD_PANIC_SCATTER_MAX_S,
  REFORM: base.BROOD_PANIC_REFORM_S, GRIEFS: base.BROOD_GRIEF_S, GRIEFRING: base.BROOD_GRIEF_RING,
  KNOTR: base.BROOD_PANIC_KNOT_RADIUS,
  PANICA: base.BROOD_PANIC_SCATTER_ACCEL, KNOTA: base.BROOD_PANIC_REFORM_ACCEL,
  AGGRA: base.BROOD_AGGRESSION_ACCEL, GRIEFA: base.BROOD_GRIEF_ACCEL,
});
export const BROOD_AGGRESSION = Object.freeze({ radius: base.BROOD_CASCADE_RADIUS, seconds: base.BROOD_AGGRESSION_S });

const EMPTY = Object.freeze({
  HULL: 1, SHIELD: 0, SPEED: 0, ACCEL: 0, TURN: 0, MASS: 1, RADIUS: 1, RING: 0, ORBIT: 0, GAP: 1, PATTERN: 'NONE',
  RANGE: 0, WINDUP: 0, STRIKE: 0, RECOVER: 0, COOLDOWN: 0, DAMAGE: 0, SHOTSPEED: 0, SHOTLIFE: 0, SHOTS: 0, PUSH: 0, BLAST: 0,
  CRASHSPEED: 0, CRASHHURT: 0, BURNS: 0, PIECES: 0, SKIN: 0, BOUNCE: 0, DASHSPEED: 0, PIECEKIND: 0, DRAG: 0, LIFE: 0, WARD: 0,
  SHOTR: 0, MINEKIND: 0, SHOTFIRE: 0, SHOTHEAT: 0, BITS: 0, FIRST: 0, SPREAD: 0, CANCEL: 0, HOLD: 0, SCRAPE: 0, SLOWR: 0,
  SLOW: 0, BURSTR: 0, BURSTDV: 0, SHARD: 0, DEATHDMG: 0, YOUNG: 0, YOUNGKIND: 0, BUDGET: 0, EVERY: 0, SWELL: 0, SLAM: 0,
  REMAIN: 0, POOL: 0, POOLHURT: 0, POOLR: 0, CATCH: 0, LINK: 0, REFORM: 0, RALLY: 0, GLUE: 0, MOODTOP: 0,
});

/** What a family does beyond flying, read from its own flags. */
function familyRow(def) {
  const C = BROOD_CHOSEN, B = BROOD_BITS;
  const row = {
    ...EMPTY,
    HULL: def.hull, MASS: def.mass, RADIUS: def.radius, TURN: def.turn, ACCEL: C.accel,
    SPEED: def.trails ? C.trailSpeed : C.flockSpeed,
    RING: C.ring, ORBIT: C.orbit, GAP: base.BROOD_SEP_RADIUS / (2 * def.radius), DRAG: base.BROOD_DRAG_PER_S,
    CRASHSPEED: C.crashSpeed, CRASHHURT: C.crashHurt, BURNS: C.burns, BOUNCE: C.bounce,
    BITS: B.DIVE | B.BRITTLE | B.BROOD,
    SLAM: def.speed * base.BROOD_TERRAIN_SLAM_FACTOR,
    // A mother walks at the pilot whatever the flock feels.
    MOODTOP: def.births ? 0 : Math.min(base.BROOD_MAX_SPEED, def.speed * C.topMult),
  };
  const first = () => { row.FIRST = C.arrivalS; row.SPREAD = C.firstSpreadS; };
  if (def.massOnly) row.WARD = MASS_ONLY;
  if (def.blastOnly) row.WARD = BLAST_ONLY;
  if (def.trails) row.BITS |= B.TRAILS;
  if (def.hazard && def.slowRadius) { row.SLOWR = def.slowRadius; row.SLOW = def.slowAccel; }
  if (def.burstRadius && def.burstDv) { row.BURSTR = def.burstRadius; row.BURSTDV = def.burstDv; }
  if (def.shardRadius) row.SHARD = def.shardRadius;
  if (def.swells) row.SWELL = def.swellS;
  if (def.splits) row.YOUNG = C.splitYoung;
  if (def.births) { row.BUDGET = def.birthBudget; row.EVERY = def.birthEveryS; row.SPEED = def.speed * C.motherPull; }
  if (def.primeRange) {
    Object.assign(row, { PATTERN: 'DETONATE', RANGE: def.primeRange, CANCEL: def.primeRange, WINDUP: def.primeS, DASHSPEED: row.SPEED });
    row.BITS |= B.PAYFUSE;
  }
  if (def.burrows) Object.assign(row, { RANGE: def.burstRange, WINDUP: def.windupS, SPEED: def.speed, BITS: row.BITS | B.BURROWS });
  if (def.wrapRange) {
    Object.assign(row, { PATTERN: 'LATCH', RANGE: def.wrapRange, CANCEL: def.wrapRange, WINDUP: def.wrapS, HOLD: C.wrapHoldS,
      COOLDOWN: C.wrapRestS, PUSH: base.BROOD_LEECHER_BRAKE_ACCEL, SHOTS: 3, SCRAPE: base.BROOD_SHED_SPEED, RING: C.coilRing });
    row.BITS |= B.COILS;
    first();
  }
  if (def.id === 'spitter') {
    Object.assign(row, { PATTERN: 'SPIT', RANGE: base.BROOD_SPITTER_LOB_RANGE, WINDUP: base.BROOD_SPITTER_WINDUP_S,
      COOLDOWN: base.BROOD_SPITTER_COOLDOWN_S, SHOTSPEED: base.BROOD_SPITTER_LOB_SPEED, SHOTS: 1, SHOTR: C.shotRadius,
      BLAST: base.BROOD_SPITTER_SPLASH_RADIUS, DAMAGE: base.BROOD_SPITTER_SPLASH_DAMAGE, POOL: base.BROOD_SPITTER_POOL_TTL_S,
      POOLHURT: base.BROOD_SPITTER_POOL_DPS * 0.5, POOLR: base.BROOD_SPITTER_POOL_RADIUS });
    first();
    // Spread a wave's lobs over a whole cycle: thrown together their pools lie on top of each other and bite once.
    row.SPEED = C.spitterSpeed;
    row.SPREAD = base.BROOD_SPITTER_WINDUP_S + base.BROOD_SPITTER_COOLDOWN_S;
  }
  if (def.id === 'charger') {
    Object.assign(row, { PATTERN: 'RAM', RANGE: base.BROOD_CHARGER_RANGE, WINDUP: base.BROOD_CHARGER_WINDUP_S,
      STRIKE: base.BROOD_CHARGER_DASH_MAX_S, RECOVER: base.BROOD_CHARGER_RECOVER_S, DASHSPEED: base.BROOD_CHARGER_DASH_SPEED,
      DAMAGE: base.BROOD_CHARGER_SLAM_DAMAGE, PUSH: base.BROOD_CHARGER_SHOVE_DV });
    first();
  }
  if (def.id === 'leecher') {
    Object.assign(row, { PATTERN: 'LATCH', RANGE: C.latchStart, STRIKE: C.lungeS, HOLD: C.holdS, RECOVER: base.BROOD_CHARGER_RECOVER_S,
      PUSH: base.BROOD_LEECHER_BRAKE_ACCEL, SHOTS: 3, SCRAPE: base.BROOD_SHED_SPEED, RING: C.latchRing });
  }
  if (def.formation) {
    Object.assign(row, { PATTERN: 'RAM', SPEED: Math.min(base.BROOD_MAX_SPEED, def.speed * C.topMult) / 1.8, RANGE: def.dashRange, WINDUP: def.dashWindupS, STRIKE: def.dashMaxS,
      RECOVER: def.dashRecoverS, DASHSPEED: def.dashSpeed, DAMAGE: def.dashDamage, PUSH: base.BROOD_CHARGER_SHOVE_DV,
      // One of a squad of six peels each peelEveryS; with no squad clock each member rests six of them.
      COOLDOWN: def.peelEveryS * def.squadSize, FIRST: C.wedgeWait, SPREAD: def.peelEveryS * def.squadSize,
      BITS: B.SQUAD | B.BRITTLE | B.BROOD, ACCEL: C.squadAccel });
  }
  if (def.bounces) {
    Object.assign(row, { PATTERN: 'SAW', SPEED: def.bounceSpeed, DASHSPEED: def.bounceSpeed * C.sawTopMult, RANGE: def.bounceBounds,
      DAMAGE: def.contactDamage, COOLDOWN: def.contactCooldownS, BOUNCE: 1, DRAG: 0, SLAM: 0, BITS: B.BRITTLE | B.BROOD });
  }
  if (def.repairs || def.assembles) {
    const range = def.repairs ? def.repairRange : def.assembleRange;
    Object.assign(row, { PATTERN: 'SALVAGE', SPEED: C.salvageSpeed, RANGE: range, CANCEL: range * (def.repairs ? 2.5 : 1.5),
      WINDUP: def.repairs ? def.repairS : def.assembleS, SHOTS: def.repairs ? 1 : def.assembleDebrisMin,
      BUDGET: def.repairs ? def.repairBudget : def.assembleBudget, COOLDOWN: C.salvageRestS, BITS: B.BRITTLE | B.BROOD });
    first();
  }
  if (def.rooted) Object.assign(row, { SPEED: 0, SLAM: 0, DRAG: 0, BITS: B.ROOTED | B.BRITTLE | B.BROOD });
  if (def.magnets) row.CATCH = def.magnetRadius;
  if (def.beam) {
    Object.assign(row, { PATTERN: 'BEAM', RANGE: def.beamRange, PUSH: def.beamArc, WINDUP: def.beamWindupS, STRIKE: def.beamSweepS,
      DAMAGE: def.beamDamage, COOLDOWN: def.beamCooldownS, BLAST: def.beamWidth,
      // A turret arms as soon as the pilot is in reach: no arrival wait, only the spread.
      FIRST: 1 / 60, SPREAD: C.firstSpreadS });
  }
  if (def.linkShield) {
    Object.assign(row, { SPEED: def.speed, LINK: def.linkRange, REFORM: def.linkReformS, PUSH: base.BROOD_FILAMENT_FLINCH_DV,
      BITS: B.BRITTLE | B.BROOD });
  }
  return row;
}

/**
 * @param {object} [io]
 * @param {number} [io.first] the table row the first of these lands on (after the light kinds)
 * @returns {{rows: object[], meta: object[], indexOf: (id: string) => number}} rows in the shape of lightKinds';
 *   ids are family ids and 'mite:<strain>'. rows[i] belongs at table row first + i; 0 from indexOf = unknown.
 */
export function buildBroodKinds({ first = 1 } = {}) {
  const rows = [], meta = [], index = new Map();
  const add = (id, row, info) => {
    const at = first + rows.length;
    rows.push(row);
    meta.push(Object.freeze({ id, swarm: true, role: 'brood', level: 1, mass: row.MASS, radius: row.RADIUS,
      threat: Object.freeze({ credits: 0, baseScore: 0 }), factionId: null, bountyCr: 0, shipClass: 'brood',
      lootTableId: id, pattern: row.PATTERN, ...info }));
    index.set(id, at);
    return at;
  };
  const pay = (def) => ({ threat: Object.freeze({ credits: def.credits, baseScore: def.score }) });
  BROOD_FAMILIES.forEach((def, at) => add(def.id, { ...familyRow(def), SKIN: BROOD_CHOSEN.skinFirst + at }, pay(def)));
  const row = (id) => rows[index.get(id) - first];
  for (const strain of SWARM_BROOD_STRAINS) {
    const def = BROOD_FAMILIES.find((f) => f.id === strain.familyId);
    const marked = { ...row(def.id) };
    if (strain.massOnly) marked.WARD = MASS_ONLY;
    if (strain.blastRadius) Object.assign(marked, { BURSTR: strain.blastRadius, BURSTDV: strain.shoveDv, DEATHDMG: strain.blastDamage });
    if (strain.commandRadius) marked.RALLY = strain.commandRadius;
    marked.SKIN = BROOD_CHOSEN.skinFirst + rows.length;
    add(`${def.id}:${strain.id}`, marked, pay(def));
  }
  // One link of the Tendril: placed behind its lead by the table until it breaks off.
  add('tendril', { ...EMPTY, HULL: base.TENDRIL_SEG_HULL, MASS: BROOD_CHOSEN.tendrilMass, RADIUS: base.TENDRIL_SEG_RADIUS,
    CRASHSPEED: BROOD_CHOSEN.crashSpeed, CRASHHURT: BROOD_CHOSEN.crashHurt, BURNS: BROOD_CHOSEN.burns, SLAM: 0.01,
    BITS: BROOD_BITS.BRITTLE | BROOD_BITS.CHAIN, SKIN: BROOD_CHOSEN.skinFirst + rows.length },
  pay(BROOD_FAMILIES.find((f) => f.id === base.TENDRIL_SEG_PAY_FAMILY)));
  // What the dead leave: loose, throwable, and welded back by salvagers.
  for (const def of BROOD_FAMILIES) {
    const rem = def.remains;
    if (!rem) continue;
    const C = BROOD_CHOSEN;
    row(def.id).REMAIN = add(`remain:${rem.kind}`, {
      ...EMPTY, HULL: C.remainHull, MASS: rem.mass, RADIUS: rem.radius, LIFE: C.remainLifeS, DRAG: C.remainDrag,
      BOUNCE: C.remainBounce, CRASHSPEED: C.crashSpeed, CRASHHURT: C.crashHurt, BURNS: C.burns,
      BITS: BROOD_BITS.REMAIN, SHARD: rem.splashRadius || 0, GLUE: rem.glueS || 0, SKIN: C.remainSkin,
    }, { role: 'none' });
  }
  for (const def of BROOD_FAMILIES) {
    if (def.splits || def.births) row(def.id).YOUNGKIND = index.get('mite');
    const yields = def.repairYieldId || def.assembleYieldId;
    if (yields) row(def.id).MINEKIND = index.get(yields);
  }
  for (const strain of SWARM_BROOD_STRAINS) row(`${strain.familyId}:${strain.id}`).REMAIN = row(strain.familyId).REMAIN;
  return { rows, meta, indexOf: (id) => index.get(id) || 0 };
}
