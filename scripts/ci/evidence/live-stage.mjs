// Runs inside the simulation worker of the real game, called by live-moments.mjs after a door has already passed.
// Each stage puts the game's own bodies in front of the pilot through the game's own owners, so that what the page
// draws has crossed from the worker the way a player's would. Nothing here draws, and no saved run is touched:
// the boot job flies on a throwaway save drawer. `host` is currentWorkerHost(), or any sim host in a test.
import { Masks } from '../../../src/core/entity.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../../../src/systems/shipSpec.js';
import { BOMB_DRIFT, bombDef } from '../../../src/data/bombs.js';
import { adaptBombProjectileProxy, BOMB_PROXY_RADIUS, BOMB_VISUAL_RADIUS } from '../../../src/systems/bombs.js';
import { isHostileToPlayer } from '../../../src/systems/scannerReadModel.js';

// Every raider here has been sent after the pilot. Without a reason to fight, a raider is nobody's enemy.
const raider = (...spec) => {
  const row = makeEnemySpawnSpec(...spec);
  row.data.ai.huntPlayer = true;
  return row;
};
const placed = new WeakMap(); // host -> ids of the last staged fight

function bodies(host) {
  const { state } = host;
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.alive) throw Error('the pilot is down');
  const { spawnEntity, placeMine } = host.runtime.getHelpers();
  const at = (x, z) => ({ x: pilot.pos.x + x, z: pilot.pos.z + z });
  return { state, pilot, spawnEntity, placeMine, at, system: name => host.registry.get(name) };
}

/** Laid ordnance, an armoured raider with a charge on it, a ship with its lamps on, and a pilot's hull with a past. */
export function stageFight(host) {
  const { state, pilot, spawnEntity, placeMine, at, system } = bodies(host);
  const combat = system('combat'), now = state.simTime;
  pilot.vel.x = pilot.vel.z = 0;
  // Three real kills, far enough out that only their marks are in the picture.
  for (let i = 0; i < 3; i++) {
    combat.kill(spawnEntity(raider('wasp_swarmer', 1, at(900 + i * 90, -700))), pilot.id);
  }
  const foe = spawnEntity({ ...raider('bruiser_brawler', 3, at(52, -22)), rot: Math.PI * 0.8 });
  // Its wing and its way of fighting are given after it appears, as a pack does. Both name it on the target card.
  Object.assign(foe.data.ai, { squadId: 'red-wing', combatDoctrineId: 'escort_screen' });
  Object.assign(foe, { shield: 0, armorHp: foe.armorMax * 0.6 });
  // One hit on bare plating leaves a scar. The pilot is patched up again so that the picture is not a warning screen.
  const { shield, armorHp, hull } = pilot;
  Object.assign(pilot, { shield: 0, armorHp: 0 });
  combat.ensureKernel().routeDamage({ attackerId: foe.id, targetId: pilot.id, origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    packet: { channels: { kinetic: pilot.hullMax * 0.12 }, hit: { pos: at(pilot.radius, 0) } } });
  Object.assign(pilot, { shield, armorHp, hull });
  // A charge thrown at the raider sticks by itself on the next step.
  const charge = spawnEntity({ type: 'charge', pos: at(52 - foe.radius, -22), vel: { x: 0, z: 0 }, radius: 1.2, mass: 0.5,
    collides: false, physicsBody: false, team: pilot.team, ownerId: pilot.id,
    data: { kind: 'impulse_charge', chargeId: 'charge_standard', ownerId: pilot.id, hostId: null, localOffset: null, localRot: null,
      armed: false, radiusScale: 1, strengthScale: 1, aftDrop: false, propulsionImpulseMult: 1, spawnedAt: now, spawnPos: at(0, 0) } });
  // Laid a second ago, so armed: one still drifting, one for primeBomb().
  const lay = pos => {
    const def = bombDef('bomb_frag');
    const bomb = spawnEntity({ type: 'bomb', pos, vel: { x: 0, z: 0 }, radius: BOMB_PROXY_RADIUS, mass: 2, collides: true, physicsBody: false,
      collisionMask: Masks.PROJECTILE, team: pilot.team, ownerId: pilot.id,
      data: { kind: 'bomb', bombId: def.id, ownerId: pilot.id, phase: 'drift', armed: true, radiusScale: 1, strengthScale: 1,
        spawnedAt: now - 1, armedAt: now - 1 + BOMB_DRIFT.armS, detonateAt: now - 1 + def.fuzeS, fieldStartedAt: 0, fieldEndsAt: 0,
        nextFieldTick: 0, triggered: false, spinRadS: 0, sectorId: state.world?.currentSectorId || null, visualRadius: BOMB_VISUAL_RADIUS, retired: false } });
    adaptBombProjectileProxy(bomb);
    return bomb;
  };
  const bomb = lay(at(-34, -30)), primed = lay(at(-34, 24));
  const mine = placeMine({ ownerId: pilot.id, pos: at(-66, -4), vel: { x: 0, z: 0 }, armDelayS: 0, telegraph: false });
  const hauler = spawnEntity(makeShipEntitySpec('ship_mule', { team: 2, factionId: 'faction_mts', pos: at(44, 34), rot: Math.PI }));
  Object.assign(hauler.data, { lampsFlashing: true, lampFlashUntil: now + 60 });
  const ids = { foe: foe.id, charge: charge.id, bomb: bomb.id, primed: primed.id, mine: mine?.id, hauler: hauler.id };
  placed.set(host, ids);
  return { ids, hostile: isHostileToPlayer(foe, pilot.team, state), haulerHostile: isHostileToPlayer(hauler, pilot.team, state) };
}

/** The last moment before a laid bomb goes off, through the bomb owner's own warning. */
export function primeBomb(host) {
  const { state, system } = bodies(host);
  const bomb = state.entities.get(placed.get(host)?.primed);
  return !!bomb?.alive && system('bombs')._prime(bomb, 'fuze', state.simTime);
}

/** What the worker holds, to print beside the picture: a field the page lost shows as a difference between the two. */
export function readFight(host) {
  const { state } = host, ids = placed.get(host) || {};
  const read = id => state.entities.get(ids[id]);
  const hull = state.entities.get(state.playerId)?.data?.livingHull;
  return { bomb: read('bomb')?.data.phase, primed: read('primed')?.data.phase, mineArmed: read('mine')?.data.armed === true,
    chargeOn: read('charge')?.data.hostId === ids.foe, chargeArmed: read('charge')?.data.armed === true,
    kills: hull?.killTally ?? 0, scars: hull?.scars?.length ?? 0 };
}

/** The pilot is killed by whoever is nearest, through the combat owner. Staged ordnance goes first, unexploded. */
export function killPilot(host) {
  const { state, pilot, system } = bodies(host);
  const ids = placed.get(host) || {};
  for (const id of [ids.charge, ids.bomb, ids.primed, ids.mine]) {
    const body = state.entities.get(id);
    if (body) body.alive = false;
  }
  let killer = null, nearest = Infinity;
  for (const e of state.entityList) {
    if (e?.type !== 'ship' || !e.alive || e === pilot || !isHostileToPlayer(e, pilot.team, state)) continue;
    const gap = Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    if (gap < nearest) { nearest = gap; killer = e; }
  }
  system('combat').kill(pilot, killer?.id ?? null);
  return { down: pilot.alive === false };
}

/**
 * What the first ram and the first kills cost, timed inside the worker while its own clock steps the world
 * between awaits. The first time code runs the engine still has to compile it, so the first ram and the first
 * kills are often the dearest steps in the run and later ones show the warmed cost. `step` is the median quiet
 * step and `quietWorst` its worst; `ram1` and `ram2` are the worst step while a staged raider rams the pilot
 * ('no contact' when no impact named the raider); each `killN` is the kill call plus the worst step after it,
 * because a kill is written partly in the call and partly in the steps that follow. Every number is
 * milliseconds, rounded to one decimal. A software-rendered GitHub machine shares its processors with the
 * picture, so compare kill1 with kill2, kill4 and quietWorst, never with a frame.
 */
export async function timeKills(host, { wait = ms => new Promise(done => setTimeout(done, ms)) } = {}) {
  const { state, pilot, spawnEntity, at, system } = bodies(host);
  const combat = system('combat');
  const killsBefore = pilot.data?.livingHull?.killTally ?? 0;
  const round = value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : value;
  const steps = fromMs => host.liveStep.diagnostics({ fromMs, toMs: performance.now() });
  const advance = async n => {
    const tick0 = state.tick, deadline = performance.now() + 2500;
    while (state.tick - tick0 < n) {
      if (performance.now() >= deadline) throw Error('the simulation did not step');
      await wait(5);
    }
  };
  const from = performance.now();
  await advance(30);
  const quiet = steps(from);
  const step = round(quiet.completeStepMsP50), quietWorst = round(quiet.completeStepMsMax);
  const ram = async () => {
    // West of the pilot, eastbound nose-first into it on top of the pilot's own velocity.
    const spec = raider('bruiser_brawler', 3, at(0, 0));
    spec.pos = at(-(pilot.radius + spec.radius + 6), 0);
    spec.vel = { x: pilot.vel.x + 90, z: pilot.vel.z };
    const foe = spawnEntity(spec);
    const { shield, armorHp, hull } = pilot;
    let contact = false;
    const off = host.bus.on('physics:impact', payload => {
      if (payload?.aId === foe.id || payload?.bId === foe.id) contact = true;
    });
    try {
      const ramFrom = performance.now();
      await advance(20);
      return contact ? round(steps(ramFrom).completeStepMsMax) : 'no contact';
    } finally {
      off();
      host.runtime.getHelpers().removeEntity(foe.id, { immediate: true });
      // The pictures after this reading need a pilot who is still alive.
      if (pilot.alive) Object.assign(pilot, { shield, armorHp, hull });
    }
  };
  const ram1 = await ram(), ram2 = await ram();
  const kills = [];
  for (let i = 0; i < 4; i++) {
    const foe = spawnEntity(raider('wasp_swarmer', 1, at(260, -200)));
    await advance(6);
    const t = performance.now();
    combat.kill(foe, pilot.id);
    const call = performance.now() - t;
    await advance(8);
    kills.push(`${round(call)}+${round(steps(t).completeStepMsMax)}`);
  }
  return { killsBefore, step, quietWorst, ram1, ram2, kill1: kills[0], kill2: kills[1], kill4: kills[3] };
}
