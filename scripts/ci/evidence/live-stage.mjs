// Runs inside the simulation worker of the real game, called by live-moments.mjs after a door has already passed.
// Each stage puts the game's own bodies in front of the pilot through the game's own owners, so that what the page
// draws has crossed from the worker the way a player's would. Nothing here draws, and no saved run is touched:
// the boot job flies on a throwaway save drawer. `host` is currentWorkerHost(), or any sim host in a test.
import { Masks } from '../../../src/core/entity.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../../src/core/inputCapture.js';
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

/** Keys up and dead in space. The solver reads a new velocity only with a new place, so this is a move to the same
 *  one. Without it the pilot flew on at 200 and every body staged around him was behind the picture. */
function stop(host, pilot) {
  hold(host);
  pilot.vel.x = pilot.vel.z = 0;
  pilot.flags.noInterp = true;
}

/** A pilot's hull with a past: three kills and a scar. */
export function stageMarks(host) {
  const { pilot, spawnEntity, at, system } = bodies(host), combat = system('combat');
  stop(host, pilot);
  // Three real kills, far enough out that only their marks are in the picture.
  const gone = [0, 1, 2].map(i => spawnEntity(raider('wasp_swarmer', 1, at(900 + i * 90, -700))));
  // One hit on bare plating leaves a scar. The pilot is patched up again so that the picture is not a warning screen.
  const { shield, armorHp, hull } = pilot;
  Object.assign(pilot, { shield: 0, armorHp: 0 });
  combat.ensureKernel().routeDamage({ attackerId: gone[0].id, targetId: pilot.id, origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    packet: { channels: { kinetic: pilot.hullMax * 0.12 }, hit: { pos: at(pilot.radius, 0) } } });
  Object.assign(pilot, { shield, armorHp, hull });
  for (const foe of gone) combat.kill(foe, pilot.id);
  return true;
}

/** Laid ordnance, an armoured raider with a charge on it, and a ship with its lamps on. */
export function stageFight(host) {
  const { state, pilot, spawnEntity, placeMine, at } = bodies(host), now = state.simTime;
  stop(host, pilot);
  const foe = spawnEntity({ ...raider('bruiser_brawler', 3, at(52, -22)), rot: Math.PI * 0.8 });
  // Its wing and its way of fighting are given after it appears, as a pack does. Both name it on the target card.
  Object.assign(foe.data.ai, { squadId: 'red-wing', combatDoctrineId: 'escort_screen' });
  Object.assign(foe, { shield: 0, armorHp: foe.armorMax * 0.6 });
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

// ── a kick, a sling and a ram, flown on the pilot's own keys ──

const tricks = new WeakMap(); // host -> { down, seen, load }
const CODES = { W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD', shift: 'ShiftLeft' };

function trickOf(host) {
  let trick = tricks.get(host);
  if (trick) return trick;
  const { state, bus } = host;
  trick = { down: new Set(), seen: {}, load: null };
  const note = (name, pick) => p => { trick.seen[name] ??= { tick: state.tick, ...pick(p) }; };
  bus.on('ship:dash', p => { if (p.shipId === state.playerId) note('kick', q => ({ power: q.power }))(p); });
  bus.on('massline:sling', p => { if (p.shipId === state.playerId) note('sling', q => ({ grade: q.grade, loadDv: Math.round(q.loadDv) }))(p); });
  bus.on('combat:collisionConsequence', p => { if (p.otherId === state.playerId && p.surface === 'craft') note('ram', q => ({ speed: Math.round(q.feelDeltaV) }))(p); });
  bus.on('blade:struck', note('ram', q => ({ speed: Math.round(q.speed) })));
  tricks.set(host, trick);
  return trick;
}

/** The same descriptors the page sends for a real key. Only what changed goes down or comes up. */
function hold(host, ...names) {
  const { down } = trickOf(host), input = host.registry.get('input');
  const want = new Set(names.map(name => CODES[name]));
  for (const code of [...down]) if (!want.has(code)) { input.ingestLaneDomEvent(flightKeyUpDescriptor({ code })); down.delete(code); }
  for (const code of want) if (!down.has(code)) { input.ingestLaneDomEvent(flightKeyDownDescriptor(host.state, { code }, () => null)); down.add(code); }
}

/** F on the load, as if the pointer were on it. */
function tapRope(host) {
  const { state } = host, load = state.entities.get(trickOf(host).load), input = host.registry.get('input');
  const aim = { x: load.pos.x, z: load.pos.z, active: true, screenX: 640, screenY: 360 };
  input.ingestLaneDomEvent({ type: 'cursorProjection', ...aim, tetherPointer: aim });
  input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => aim));
  return () => input.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyF' }));
}

const sleep = ms => new Promise(done => setTimeout(done, ms));
async function stepUntil(host, done, { ticks, ms, wait = sleep }) {
  const { state } = host, from = state.tick, deadline = performance.now() + ms;
  while (!done()) {
    if (state.tick - from >= ticks || performance.now() >= deadline) return false;
    await wait(5);
  }
  return true;
}

/** Straight and level at cruise in open space, tank full. */
export function readyKick(host) {
  const { pilot } = bodies(host), trick = trickOf(host), v = (pilot.maxSpeed || 100) * 0.9;
  trick.seen = {};
  Object.assign(pilot.vel, { x: Math.cos(pilot.rot) * v, z: Math.sin(pilot.rot) * v });
  if (pilot.boost) pilot.boost.energy = pilot.boost.max ?? pilot.boost.energy;
  hold(host, 'W');
  return true;
}

/** D and Shift, together. */
export function kick(host) { hold(host, 'W', 'D', 'shift'); return true; }

/** A heavy load on the line, swung until it is going round properly. The swing goes on while the page gets ready. */
export async function windSling(host, options) {
  const { state, pilot, spawnEntity, at } = bodies(host), trick = trickOf(host), mass = 150, radius = 14;
  trick.seen = {};
  hold(host);
  const nose = pilot.rot - Math.PI / 2;
  pilot.vel.x = pilot.vel.z = 0;
  trick.load = spawnEntity({ type: 'asteroid', pos: at(Math.cos(nose) * 95, Math.sin(nose) * 95), vel: { x: 0, z: 0 }, radius, mass, hull: 1e5, hullMax: 1e5,
    collides: true, physicsBody: { schemaVersion: 1, mass, radius, inertiaY: radius * radius * 0.5 * mass, material: 'rock', dynamic: true, ccd: true, revision: 0 },
    data: { typeId: 'ast_ice', materialId: 'ice' } }).id;
  const roped = () => state.player.tether?.active === true && state.player.tether.targetId === trick.load;
  const went = tick => () => state.tick > tick;
  await stepUntil(host, went(state.tick + 2), { ticks: 6, ms: 3000, ...options });
  const up = tapRope(host);
  await stepUntil(host, roped, { ticks: 30, ms: 4000, ...options });
  up();
  if (!roped()) throw Error('the line did not take the load');
  hold(host, 'W', 'D');
  const load = state.entities.get(trick.load), bearing = () => Math.atan2(pilot.pos.z - load.pos.z, pilot.pos.x - load.pos.x);
  let last = bearing(), swept = 0, tick = state.tick;
  const round = () => {
    if (state.tick === tick) return false;
    tick = state.tick;
    const now = bearing();
    swept += Math.abs(Math.atan2(Math.sin(now - last), Math.cos(now - last)));
    last = now;
    return swept > 2.5 * Math.PI;
  };
  if (!await stepUntil(host, round, { ticks: 600, ms: 14_000, ...options })) throw Error(`only ${swept.toFixed(1)} rad round`);
  return { roped: roped() };
}

/** F and Shift in the same step: dead on time. */
export function letSling(host) { tapRope(host); hold(host, 'W', 'shift'); return true; }

/** Into an Atlas at the top of its run, with the way ahead clear. */
export async function runUpAtlas(host, options) {
  const { state, pilot, system } = bodies(host), trick = trickOf(host);
  trick.seen = {};
  hold(host);
  // A sling that was never let go leaves its rock on the line, and the Atlas would tow it through the row.
  const roped = () => state.player.tether?.active === true;
  if (roped() && state.entities.get(trick.load)) {
    const up = tapRope(host);
    await stepUntil(host, () => !roped(), { ticks: 30, ms: 2000, ...options });
    up();
  }
  if (pilot.data.defId !== 'ship_atlas') system('ships').buyShip({ defId: 'ship_atlas', setActive: true, grant: true });
  if (pilot.data.defId !== 'ship_atlas') throw Error('no Atlas');
  hold(host, 'W', 'shift');
  const from = state.tick;
  // A full tank for the whole run: what is being photographed is the ram, not the fuel.
  await stepUntil(host, () => { if (pilot.boost) pilot.boost.energy = pilot.boost.max ?? pilot.boost.energy; return state.tick - from >= 260; },
    { ticks: 260, ms: 14_000, ...options });
  return { speed: Math.round(Math.hypot(pilot.vel.x, pilot.vel.z)) };
}

/** Three raiders in a row across its bow, close enough that none has time to move out of the way. */
export function setRow(host) {
  const { pilot, spawnEntity, at } = bodies(host), v = Math.hypot(pilot.vel.x, pilot.vel.z) || 1, dx = pilot.vel.x / v, dz = pilot.vel.z / v;
  const ids = [0, 1, 2].map(i => {
    const ahead = pilot.radius + 70 + i * 55, off = i % 2 ? 4 : -4;
    const spec = makeEnemySpawnSpec('reaver_pirate', 1, at(dx * ahead - dz * off, dz * ahead + dx * off));
    spec.rot = Math.atan2(-dz, -dx);
    Object.assign(spec.data, { ai: null, weapons: [] });
    return spawnEntity(spec).id;
  });
  return { ids };
}

export function handsOff(host) { hold(host); return true; }

/** What the worker has seen happen, and how many steps ago. */
export function readTrick(host) {
  const { state } = host, pilot = state.entities.get(state.playerId), { seen } = trickOf(host);
  return { tick: state.tick, speed: Math.round(Math.hypot(pilot?.vel.x || 0, pilot?.vel.z || 0)), ...structuredClone(seen) };
}
