// Kind rows for the light swarm. A kind is the game's own enemy read once and flattened into numbers, so
// spawning one is a copy. Everything that has a source is read from it; the few numbers with none are in
// CHOSEN, in one place. The spec builders are passed in, so this file stays plain data.
import { ENEMY_BY_ID } from './enemies.js';
import { SHIP_BY_ID } from './ships.js';
import { PACK_ARCHETYPES, SWARM_PACK_ARCHETYPES, SWARM_FIGHT_PAIRS } from './aiBehaviours.js';
import { SWARM_FEEL_PROFILE } from './swarmFeelProfile.js';
import { swarmCharacterFor } from './swarmCharacter.js';
import { SWARM_ROSTER } from './swarmMode.js';
import { SWARM_SPECIALIST_TUNING } from './swarmSpecialists.js';
import { STATUS_DEFS } from './combatDefs.js';
import { threatReward } from '../combat/stuntScoring.js';

export const LIGHT_KIND_IDS = Object.freeze(['wasp_swarmer', 'choir_zealot', 'detonator_dart', 'reaver_pirate',
  'corsair_raider', 'mine_layer_jackal', 'lancer_sniper', 'quiet_ghost', 'load_tug']);

// Today's shape of each attack. A tug never fires: it shoves a load at the pilot, and as a row it is its own load.
const PATTERN = Object.freeze({
  wasp_swarmer: 'GUN', choir_zealot: 'GUN', detonator_dart: 'DETONATE', reaver_pirate: 'GUN', corsair_raider: 'GUN',
  mine_layer_jackal: 'MINES', lancer_sniper: 'SNIPE', quiet_ghost: 'SNIPE', load_tug: 'RAM',
});

/** Numbers the game does not hold in a form a row can use. Every one is a choice for the owner to judge. */
export const LIGHT_CHOSEN = Object.freeze({
  crashSpeed: SWARM_FEEL_PROFILE.contact.impactMinClosing, // wu/s of closing that starts to hurt
  crashHurt: 0.12,   // hull per wu/s above that
  burns: 1,
  drag: 0.4,         // share of speed lost per second with no steering, when the hull has none
  mineLife: 14,      // seconds a dropped mine waits
  pieces: 3,         // wreck pieces a body breaks into
  piece: Object.freeze({ HULL: 12, MASS: 4, RADIUS: 5, LIFE: 6, CRASHHURT: 0.12, BOUNCE: 0.5, DRAG: 0.15, BURNS: 0.5 }),
});
/** Skins are the light hulls' order (render/lightHulls): nine ships, three wreck pieces, then the mine. */
const PIECE_SKINS = 3;

const TICK = 1 / 60;

/**
 * @param {object} io
 * @param {Function} io.makeSpec      makeEnemySpawnSpec
 * @param {Function} io.applyFeel     applySwarmFeelSpec
 * @param {object} io.doctrine        DOCTRINE_TIMINGS from ai/combatDoctrine.js
 * @param {object} io.mine            { triggerRadius, damage, hull, armS } from systems/mines.js
 * @param {Function} io.boltRadius    modelTruthBoltRadius: the radius of a round a hull fires
 * @param {Array<object>} io.statuses STATUS_DEFS from data/combatDefs.js
 * @param {object} io.tug             TUG from ai/kinds/tug.js plus { damage, shoveDv }
 * @returns {{rows: Array<object|null>, meta: Array<object|null>, indexOf: (id: string, swarm: boolean) => number}}
 *   rows[i] is keyed by the layout's K_ names without the prefix; PATTERN is the name after P_.
 */
export function buildLightKinds({ makeSpec, applyFeel, doctrine, mine, boltRadius, statuses, tug }) {
  const rows = [null], meta = [null], index = new Map();
  // Speeds given by a hit are impulse over the mass of the hull that usually takes it: the pilot's starter.
  const pilotMass = SHIP_BY_ID.get('ship_hornet').mass;
  for (const swarm of [true, false]) {
    LIGHT_KIND_IDS.forEach((id, order) => {
      const def = ENEMY_BY_ID.get(id);
      const spec = makeSpec(id, 1, { x: 0, z: 0 });
      if (swarm) applyFeel(spec, id, SWARM_FEEL_PROFILE, swarmCharacterFor(id));
      const arch = (swarm && SWARM_PACK_ARCHETYPES[id]) || PACK_ARCHETYPES[id];
      const pattern = PATTERN[id];
      // A main gun only: occasional and defensive mounts are a full ship's trick.
      const gun = (spec.data.weapons || []).find((w) => !w.occasional && !w.defensiveOnly) || null;
      const t = timings(arch, doctrine);
      const speed = arch.speed;
      const radius = spec.radius;
      const detonator = def.detonator || null;
      const row = {
        HULL: spec.hull + (spec.armorHp || 0), SHIELD: spec.shield, SPEED: speed, ACCEL: def.accel, TURN: def.turnRate,
        MASS: spec.mass, RADIUS: radius, RING: arch.ringWU, ORBIT: arch.interest.side, GAP: arch.separationWU / radius,
        PATTERN: pattern,
        RANGE: detonator ? detonator.triggerRange
          : swarm ? SWARM_FIGHT_PAIRS.dive.side
            : arch.ingressWU || (arch.attack === 'gun_hold' ? def.aiDoctrine.preferredRange : doctrine.interceptor.range),
        WINDUP: t.windup, STRIKE: t.strike, RECOVER: t.recover, COOLDOWN: t.cooldown,
        DAMAGE: 0, SHOTSPEED: 0, SHOTLIFE: 0, SHOTS: 0, PUSH: 0, BLAST: 0,
        CRASHSPEED: LIGHT_CHOSEN.crashSpeed, CRASHHURT: LIGHT_CHOSEN.crashHurt, BURNS: LIGHT_CHOSEN.burns,
        PIECES: LIGHT_CHOSEN.pieces, SKIN: order + 1, BOUNCE: SWARM_FEEL_PROFILE.contact.enemyRestitution,
        DASHSPEED: speed * arch.strikeSpeedMult, PIECEKIND: 0, DRAG: spec.drag || LIGHT_CHOSEN.drag, LIFE: 0, WARD: 0,
        SHOTR: 0, MINEKIND: 0, SHOTFIRE: 0, SHOTHEAT: 0,
      };
      if ((pattern === 'GUN' || pattern === 'SNIPE') && gun) {
        row.DAMAGE = gun.dmg;
        row.SHOTSPEED = gun.projSpeed;
        row.SHOTLIFE = gun.range / gun.projSpeed;
        row.SHOTS = pattern === 'SNIPE' ? 1 : Math.max(1, Math.round(gun.rof * t.strike));
        row.PUSH = (gun.impulsePerHit || 0) / pilotMass;
        row.SHOTR = boltRadius({ ...spec, type: 'ship' });
        const fire = burnOf(gun, statuses);
        row.SHOTFIRE = fire.seconds;
        row.SHOTHEAT = fire.heat;
      } else if (id === 'load_tug') {
        // The Tug's own numbers: the warning, how far and how fast it shoves. The row is the load.
        row.RANGE = tug.shoveWU;
        row.WINDUP = tug.windupTicks * TICK;
        row.STRIKE = tug.shoveWU / tug.shoveSpeed;
        row.RECOVER = tug.recoveryTicks * TICK;
        row.DASHSPEED = tug.shoveSpeed;
        row.DAMAGE = tug.damage;
        row.PUSH = tug.shoveDv;
      } else if (pattern === 'DETONATE') {
        row.DAMAGE = detonator.damage;
        row.BLAST = detonator.blastRadius;
        row.PUSH = detonator.impulse / pilotMass;
      } else if (pattern === 'MINES') {
        row.SHOTS = SWARM_SPECIALIST_TUNING.jackal.salvoCount;
        row.DAMAGE = mine.damage;
        row.BLAST = mine.triggerRadius;
      }
      const at = rows.push(row) - 1;
      index.set(`${swarm}:${id}`, at);
      const role = SWARM_ROSTER.find((r) => r.enemyId === id)?.role || 'mass';
      meta.push(Object.freeze({
        id, swarm, role, level: 1, mass: spec.mass, radius,
        threat: threatReward(lightThreatClass(role)),
        factionId: spec.factionId, bountyCr: def.bountyCr || 0, shipClass: def.shipClass || 'fighter',
        lootTableId: id, pattern,
      }));
    });
  }
  // Wreck pieces: loose, harmless until something sends them somewhere. Never an enemy, never paid.
  const pieceKinds = [];
  for (let i = 0; i < PIECE_SKINS; i++) {
    pieceKinds.push(rows.push({ ...LIGHT_CHOSEN.piece, CRASHSPEED: LIGHT_CHOSEN.crashSpeed, PATTERN: 'NONE',
      SKIN: LIGHT_KIND_IDS.length + 1 + i }) - 1);
    meta.push(Object.freeze({ id: 'piece', swarm: true, role: 'none', level: 1, mass: LIGHT_CHOSEN.piece.MASS,
      radius: LIGHT_CHOSEN.piece.RADIUS, threat: threatReward('none'), pattern: 'NONE' }));
  }
  for (const at of index.values()) rows[at].PIECEKIND = pieceKinds[(rows[at].SKIN - 1) % PIECE_SKINS];
  // The Jackal's mine is its own kind, shared by both sets.
  const mineKind = rows.push({
    HULL: mine.hull, MASS: ENEMY_BY_ID.get('mine_layer_jackal').mass / 4, RADIUS: 5, LIFE: LIGHT_CHOSEN.mineLife,
    DAMAGE: mine.damage, BLAST: mine.triggerRadius, RANGE: mine.triggerRadius, WINDUP: mine.armS, COOLDOWN: mine.armS,
    PATTERN: 'NONE', DRAG: 2, SKIN: LIGHT_KIND_IDS.length + PIECE_SKINS + 1,
  }) - 1;
  meta.push(Object.freeze({ id: 'mine', swarm: true, role: 'none', level: 1, mass: 1, radius: 5, threat: threatReward('none'), pattern: 'NONE' }));
  for (const at of index.values()) if (rows[at].PATTERN === 'MINES') rows[at].MINEKIND = mineKind;
  return { rows, meta, indexOf: (id, swarm) => index.get(`${!!swarm}:${id}`) || 0 };
}

/** The fire a gun's rounds or a damage packet start, from the statuses carried. No light kind's gun burns today. */
export function burnOf(source, statuses = STATUS_DEFS) {
  for (const s of source?.statuses || []) {
    const def = statuses.find((d) => d.id === s.id);
    const thermal = def?.periodic?.packet?.channels?.thermal;
    if (!(thermal > 0)) continue;
    return { seconds: (s.durationTicks || def.durationTicks) * TICK,
      heat: thermal * (s.stacks || 1) / (def.periodic.everyTicks * TICK) };
  }
  return { seconds: 0, heat: 0 };
}

// Same sorting as a ship's (combat/stuntScoring.js admitStuntThreat), so a row is worth what the hull is.
export function lightThreatClass(role) {
  if (role === 'elite') return 'elite';
  return ['skirmisher', 'specialist', 'support', 'disruptor', 'reach', 'anchor'].includes(role) ? 'skirmisher' : 'fodder';
}

/** A pack row carries its own clock; a doctrine-flown kind takes its doctrine's. */
function timings(arch, doctrine) {
  if (arch.windupTicks) {
    return { windup: arch.windupTicks * TICK, strike: arch.strikeMinTicks * TICK,
      recover: arch.recoverTicks * TICK, cooldown: arch.cooldownTicks * TICK };
  }
  const d = arch.doctrineId === 'ranged_disengager' || arch.doctrineId === 'ranged_stalker' ? doctrine.ranged
    : arch.doctrineId === 'mine_layer_wake' ? doctrine.mine : doctrine.interceptor;
  return { windup: doctrine.tell * TICK, strike: d.strikeTicks * TICK, recover: d.recoverTicks * TICK,
    cooldown: d.cooldownTicks * TICK };
}

// ---- how many light enemies a Swarm round brings (the one place to tune it) ----------------
export const LIGHT_WAVE_FIRST = 60;
export const LIGHT_WAVE_FULL = 500;
export const LIGHT_WAVE_FULL_AT = 20;
/** Arrival: arcs of this many, this many ticks apart, spread over this angle. Chosen. */
export const LIGHT_ARC = Object.freeze({ size: 24, gapTicks: 30, spreadRad: Math.PI / 3, depthWu: 90 });

export function waveLightCount(wave) {
  const w = Math.max(1, Math.trunc(wave) || 1);
  if (w >= LIGHT_WAVE_FULL_AT) return LIGHT_WAVE_FULL;
  return Math.round(LIGHT_WAVE_FIRST + (LIGHT_WAVE_FULL - LIGHT_WAVE_FIRST) * (w - 1) / (LIGHT_WAVE_FULL_AT - 1));
}
