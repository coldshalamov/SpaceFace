// scripts/lib/soundBenchScenes.js — the fight scenes scripts/sound-bench.mjs renders.
//
// Each scene is a few ships and rocks plus the events the game emits in that fight, with the payload
// fields the audio handlers read. The live audio system (and the live presentation arbiter, for its
// priority ducks) answers them; nothing here picks a sound. The kill voice arrives the way the
// renderer sends it: audio:cue 'combat.damage.kill' once the fireball starts.

import { presentationOrchestrator } from '../../src/systems/presentationOrchestrator.js';
import { survivalArenaById, survivalArenaSpawn } from '../../src/data/survivalArenas.js';
import { resolveThrowWhoosh } from '../../src/presentation/throwWhoosh.js';
import { masslineTelemetry } from '../../src/systems/masslineTelemetry.js';

const PLAYER = 1;
const PLAYER_GUN = 'wpn_pulse_laser_s';
const ENEMY_GUN = 'wpn_autocannon_s';

function body(env, id, type, x, z, extra = {}) {
  const entity = {
    id, type, alive: true, team: 'reavers', pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    mass: 40, radius: 9, hull: 120, hullMax: 120, shield: 60, shieldMax: 60,
    flags: {}, data: {}, ...extra,
  };
  env.state.entities.set(id, entity);
  env.state.entityList.push(entity);
  return entity;
}

/** The player under throttle, plus the listener wiring every scene shares. */
function world(env, playerExtra = {}) {
  env.state.playerId = PLAYER;
  body(env, PLAYER, 'ship', 0, 0, {
    team: 'player', hull: 220, hullMax: 220, shield: 100, shieldMax: 100, mass: 45,
    vel: { x: 0, z: 60 }, ...playerExtra,
  });
  env.state.input.moveZ = 1;
  presentationOrchestrator.init({ state: env.state, bus: env.bus });
}

/** A ship hunting the player: what the score director counts as a committed hostile. */
function hunter(env, id, x, z, extra = {}) {
  return body(env, id, 'ship', x, z, { data: { combat: { targetId: PLAYER }, ai: { combatant: true } }, ...extra });
}

function every(from, to, step, run) {
  const events = [];
  for (let i = 0; from + i * step <= to + 1e-9; i++) events.push({ at: from + i * step, run: (env) => run(env, i) });
  return events;
}

const at = (time, run) => ({ at: time, run });
const emit = (env, name, payload) => env.bus.emit(name, { tick: env.state.tick, ...payload });

function fire(env, ownerId, weaponId) {
  const owner = env.state.entities.get(ownerId);
  if (!owner.alive) return;
  emit(env, 'combat:fire', {
    ownerId, weaponId, hardpointIdx: 0,
    origin: { x: owner.pos.x, z: owner.pos.z }, dir: { x: 0, z: 1 },
  });
}

/** A damage receipt, layer by layer, in the shape src/combat/damage.js publishes. */
function damage(env, targetId, attackerId, layer, amount, extra = {}) {
  const target = env.state.entities.get(targetId);
  if (!target.alive) return;
  const hullBefore = target.hull;
  if (layer === 'shield') target.shield = Math.max(0, target.shield - amount);
  if (layer === 'hull') target.hull = Math.max(1, target.hull - amount);
  emit(env, 'combat:damage', {
    targetId, attackerId, isPlayer: targetId === PLAYER, dominantLayer: layer,
    shieldDamage: layer === 'shield' ? amount : 0,
    armorDamage: layer === 'armor' ? amount : 0,
    hullDamage: layer === 'hull' ? amount : 0,
    amount, applied: amount, before: { hull: hullBefore }, after: { hull: target.hull },
    pos: { x: target.pos.x, z: target.pos.z },
    weaponId: attackerId === PLAYER ? PLAYER_GUN : ENEMY_GUN,
    ...extra,
  });
}

function shieldGoes(env, targetId, attackerId) {
  const target = env.state.entities.get(targetId);
  target.shield = 0;
  emit(env, 'shieldDown', { combatantId: targetId, pos: { x: target.pos.x, z: target.pos.z } });
  damage(env, targetId, attackerId, 'armor', 14, { brokeShield: true });
}

function kill(env, targetId) {
  const target = env.state.entities.get(targetId);
  target.alive = false;
  target.hull = 0;
  const receipt = {
    id: targetId, killerId: PLAYER, type: target.type, pos: { x: target.pos.x, z: target.pos.z },
    mass: target.mass, victimClass: target.data.shipClass || target.type,
  };
  emit(env, 'entity:killed', receipt);
  emit(env, 'audio:cue', { id: 'combat.damage.kill', kill: receipt, mass: target.mass });
}

const grew = (env, count) => emit(env, 'haul:grew', { count, coreId: 300 });

/** A round as the pit tells it: the haul fills, bursts, and the last ships go. */
function pitRound(arenaId) {
  let count = 0;
  const { sectorId } = survivalArenaSpawn(arenaId);
  return [
    at(0.02, (env) => {
      env.state.run = { ...env.state.run, kind: 'survival', ruleset: 'swarm', arenaId, wave: 2 };
      env.bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
      env.bus.emit('swarm:arenaEntered', { sectorId, arenaId });
      env.bus.emit('swarm:roundSlam', { wave: 2 });
      emit(env, 'run:waveProgress', { wave: 2, remaining: 24, total: 24 });
    }),
    ...[8, 12, 16, 18, 21, 23, 25, 27].map((t) => at(t, (env) => grew(env, ++count))),
    at(20, (env) => emit(env, 'swarm:chain', { chain: 3 })),
    at(34, (env) => {
      emit(env, 'haul:launched', { count: 8, coreId: 300, speed: 200 });
      emit(env, 'haul:burst', { count: 8, struck: 5, x: 40, z: 90 });
    }),
    at(36, (env) => emit(env, 'swarm:chainBroken', { chain: 9 })),
    ...every(50, 62, 1.7, (env, i) => emit(env, 'run:waveProgress', { wave: 2, remaining: 8 - i, total: 24 })),
    at(64, (env) => { emit(env, 'swarm:roundClear', { wave: 2 }); env.bus.emit('audio:cue', { id: 'swarm.clearResolve' }); }),
    at(71, (env) => emit(env, 'run:transitioned', { phase: 'victory' })),
  ];
}

/** The music of one place alone: a whole round in the pit, a quiet road that turns to a fight outside it. */
export function musicScene(place) {
  if (survivalArenaById(place)) {
    return {
      about: 'One round: nothing aboard, eight wrecks one by one, a big release at 34 s, the end winding up from 50 s, won at 64 s, and from 71 s the ending a whole run gets.',
      seconds: 98,
      events: pitRound(place),
    };
  }
  return {
    about: 'Arrival, mining at 14 s, discovery at 27 s, one hunter at 40 s, two at 52 s, clear at 72 s, docked at 84 s, undock at 90 s.',
    seconds: 96,
    prepare: world,
    step(env, t) {
      if (t < (env.data.nextRead || 0)) return;
      env.data.nextRead = t + 0.1;
      env.audio._recomputeMusic(t);
    },
    events: [
      at(0.02, (env) => env.bus.emit('sector:enter', { sectorId: place })),
      at(14, (env) => emit(env, 'mining:start', { minerId: PLAYER, targetId: 201 })),
      at(21, (env) => emit(env, 'mining:stop', { minerId: PLAYER, targetId: 201 })),
      at(27, (env) => emit(env, 'discovery:plateUnlocked', { sectorId: place, poiId: 'bench' })),
      at(40, (env) => hunter(env, 101, 40, 220)),
      at(52, (env) => hunter(env, 102, -160, 240)),
      at(72, (env) => { for (const id of [101, 102]) env.state.entities.get(id).alive = false; }),
      at(84, (env) => { env.state.ui.docked = true; }),
      at(90, (env) => { env.state.ui.docked = false; }),
    ],
  };
}

export const SCENES = {
  bed_no_shots: () => ({
    about: 'The fight scenes with nothing fired: two hunters, engine and fight music. Compare a fight against this to see what it adds and what it ducks.',
    seconds: 13,
    prepare(env) {
      world(env);
      hunter(env, 101, 40, 220, { mass: 220, radius: 18 });
      hunter(env, 102, -160, 240);
    },
    events: [],
  }),

  bed_calm: () => ({
    about: 'Flying under throttle with nobody hunting you: engine, the place\'s own air and the calm music. What the game sounds like between fights.',
    seconds: 20,
    prepare(env) {
      world(env);
      body(env, 201, 'asteroid', 90, 160, { team: null, mass: 140, radius: 16 });
    },
    events: [],
  }),

  bed_spin: () => ({
    about: 'Helios score alone. Same loaded line throughout. Start spinning at 4 s, crest at 10 s, ease off, accelerate in reverse from 13 s, release at 17 s.',
    seconds: 21, place: 'sector_helios_prime', musicOnly: true, engine: false, settle: false, frames: false,
    prepare(env) {
      world(env, { vel: { x: 0, z: 0 } });
      body(env, 201, 'asteroid', 100, 0, { team: null, mass: 140, radius: 16 });
      env.data.line = Object.create(masslineTelemetry);
      env.data.line.init(env);
      env.state.player.tether = { active: true, phase: 'loaded', targetId: 201, restLength: 100, load: 0.8, strain: 0.45 };
    },
    step(env, t) {
      // Feed the real telemetry reader a circular trajectory. Keep load and radius fixed.
      const omega = t < 10 ? Math.max(0, (t - 4) * 0.5) : t < 17 ? 13 - t : 0;
      const dt = t - (env.data.last || 0);
      const angle = (env.data.angle || 0) + omega * dt;
      env.data.last = t;
      env.data.angle = angle;
      const rock = env.state.entities.get(201);
      rock.pos.x = Math.cos(angle) * 100;
      rock.pos.z = Math.sin(angle) * 100;
      rock.vel.x = -omega * rock.pos.z;
      rock.vel.z = omega * rock.pos.x;
      env.data.line.update(dt, env.state);
      if (t >= (env.data.nextRead || 0)) {
        env.data.nextRead = t + 0.1;
        env.audio?._recomputeMusic(t);
      }
    },
    events: [
      at(0.02, (env) => env.bus.emit('sector:enter', { sectorId: 'sector_helios_prime' })),
      at(17, (env) => {
        env.state.player.tether.active = false;
        emit(env, 'tether:released', { targetId: 201 });
      }),
    ],
  }),

  fight_heavy_kill: () => ({
    about: 'Under throttle with two hunters on you and the fight music in: your pulse laser strips a heavy ship (shield, then armor, then hull) while it shoots back, and it dies at 9 s.',
    seconds: 13,
    prepare(env) {
      world(env);
      hunter(env, 101, 40, 220, { mass: 220, radius: 18 });
      hunter(env, 102, -160, 240);
    },
    events: [
      ...every(3, 8.82, 0.22, (env) => fire(env, PLAYER, PLAYER_GUN)),
      ...every(3.08, 4.6, 0.22, (env) => damage(env, 101, PLAYER, 'shield', 7)),
      at(4.82, (env) => shieldGoes(env, 101, PLAYER)),
      ...every(5.04, 6.6, 0.22, (env) => damage(env, 101, PLAYER, 'armor', 9)),
      ...every(6.82, 8.8, 0.22, (env) => damage(env, 101, PLAYER, 'hull', 11)),
      ...every(3.3, 8.4, 0.45, (env, i) => fire(env, i % 2 ? 102 : 101, ENEMY_GUN)),
      at(3.9, (env) => damage(env, PLAYER, 101, 'shield', 9)),
      at(5.7, (env) => damage(env, PLAYER, 102, 'shield', 9)),
      at(7.5, (env) => damage(env, PLAYER, 101, 'shield', 12)),
      at(9.0, (env) => kill(env, 101)),
    ],
  }),

  fight_rope_throw: () => ({
    about: 'Rope a rock at 2 s, reel and wind it up, let go at the crest at 6 s; it hits a hunter at 6.75 s and kills it.',
    seconds: 11, place: 'sector_helios_prime',
    prepare(env) {
      world(env);
      body(env, 201, 'asteroid', 70, 110, { team: null, mass: 140, radius: 16 });
      hunter(env, 102, -120, 320);
      hunter(env, 103, 200, 300);
      env.data.line = Object.create(masslineTelemetry);
      env.data.line.init(env);
    },
    step(env, t) {
      const tether = env.state.player.tether;
      if (!tether || !tether.active) return;
      const load = Math.min(1, 0.12 + ((t - 2) / 4) * 0.93);
      tether.load = load;
      tether.strain = load;
      tether.phase = load > 0.82 ? 'overload' : 'loaded';
      const rock = env.state.entities.get(201);
      const angle = (t - 2) * (t - 2) * 0.55;
      rock.pos.x = Math.cos(angle) * 130;
      rock.pos.z = Math.sin(angle) * 130;
      rock.vel.x = -rock.pos.z * (t - 2) * 1.1;
      rock.vel.z = 60 + rock.pos.x * (t - 2) * 1.1;
      env.data.line.update(0.016, env.state);
    },
    events: [
      at(0.02, (env) => env.bus.emit('sector:enter', { sectorId: 'sector_helios_prime' })),
      at(2.0, (env) => {
        env.state.player.tether = {
          ...env.state.player.tether, active: true, phase: 'capture', targetId: 201, load: 0.12, strain: 0.12,
        };
        emit(env, 'tether:attached', { actorId: PLAYER, targetId: 201 });
        emit(env, 'tether:latched', { sourceId: PLAYER, targetId: 201, massRatio: 140 / 45 });
      }),
      ...every(2.6, 3.8, 0.2, (env, i) => emit(env, 'tether:reel', {
        actorId: PLAYER, targetId: 201, before: 180 - i * 8, after: 172 - i * 8, reelSpeed: 40,
      })),
      ...every(2.3, 5.9, 0.2, (env) => emit(env, 'tether:strain', { ratio: env.state.player.tether.strain })),
      at(6.0, (env) => {
        const rock = env.state.entities.get(201);
        env.state.player.tether = { ...env.state.player.tether, active: false, phase: 'slack', load: 0, strain: 0 };
        emit(env, 'tether:cut', { targetId: 201, slingshot: true, launchDv: 70 });
        emit(env, 'tether:released', { targetId: 201 });
        emit(env, 'tether:releaseRated', {
          targetId: 201, sourceId: PLAYER, deliberate: true, classification: 'razor', releaseScore: 0.92,
          releasedAtApex: true, load: 0.95, strain: 0.95, tonnageU: rock.mass, playerSpeed: 60,
          radialSpeed: 8, tangentialSpeed: 190, distance: 130, restLength: 130,
        });
        const whoosh = resolveThrowWhoosh({ strain: 0.95, load: 0.95 });
        emit(env, 'audio:cue', { id: 'massline.throw', position: { ...rock.pos }, gain: whoosh.gain, rate: whoosh.rate });
      }),
      at(6.75, (env) => {
        const rock = env.state.entities.get(201);
        const target = env.state.entities.get(102);
        rock.pos.x = target.pos.x;
        rock.pos.z = target.pos.z - 24;
        emit(env, 'physics:impact', {
          aId: 201, bId: 102, pos: { x: target.pos.x, z: target.pos.z - 9 }, dp: 5200, impulse: 5200,
          massA: rock.mass, massB: target.mass, typeA: 'asteroid', typeB: 'ship',
          preSolveClosingSpeed: 190, closingSpeed: 190, hullDamage: 120,
        });
        damage(env, 102, PLAYER, 'hull', 119, { weaponId: undefined });
      }),
      at(6.85, (env) => kill(env, 102)),
      ...every(3.4, 9.4, 1.1, (env) => fire(env, 103, ENEMY_GUN)),
    ],
  }),

  fight_hull_breach: () => ({
    about: 'Shields gone, three hunters firing, your hull falls from half through the breach (34%) and the low-hull alarm (20%) while you shoot back.',
    seconds: 13,
    prepare(env) {
      world(env, { hull: 110, shield: 8 });
      hunter(env, 101, 60, 200);
      hunter(env, 102, -150, 190);
      hunter(env, 103, 180, -90);
    },
    events: [
      at(2.6, (env) => shieldGoes(env, PLAYER, 101)),
      ...every(2.2, 11.6, 0.34, (env, i) => fire(env, 101 + (i % 3), ENEMY_GUN)),
      ...every(3.2, 9.6, 0.8, (env, i) => damage(env, PLAYER, 101 + (i % 3), 'hull', 10)),
      ...every(3.0, 11.0, 0.4, (env) => fire(env, PLAYER, PLAYER_GUN)),
      // Offset from the hits you take: the same instant would squelch your own hit on a timing no fight has.
      ...every(3.6, 11.0, 0.8, (env) => damage(env, 101, PLAYER, 'shield', 6)),
    ],
  }),

  fight_haul_round: () => ({
    about: 'A Foundry round with everything on: eight wrecks land one by one, guns going, a big burst at 34 s, the last ships from 50 s, won at 64 s.',
    seconds: 72,
    prepare(env) {
      world(env);
      hunter(env, 101, 60, 200, { mass: 220, radius: 18, shield: 9000, shieldMax: 9000 });
      hunter(env, 102, -150, 190);
    },
    events: [
      ...pitRound('helios_core'),
      ...every(3, 62, 0.44, (env) => fire(env, PLAYER, PLAYER_GUN)),
      ...every(3.3, 62, 0.9, (env, i) => fire(env, 101 + (i % 2), ENEMY_GUN)),
      ...every(4, 60, 1.3, (env) => damage(env, 101, PLAYER, 'shield', 7)),
    ],
  }),
};
