// Runs inside the simulation worker of the real game, called by live-powers.mjs after the Swarm door has passed.
// It puts a few raiders and loose rocks where the next power can reach them, sets the pace of time through the same
// service slow time uses, and notes the step on which the game itself says something happened. The keys and the mouse
// are the page's own. Nothing here fires a power or draws one. `host` is currentWorkerHost(), or any host in a test.
import { createTimeEffects } from '../../../src/core/timeEffects.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { wallBoxOf, wallGap } from '../../../src/combat/coverBreak.js';

const CLOCK = 'evidence-powers';
const stages = new WeakMap(); // host -> { seen, bodies, at }
const sleep = ms => new Promise(done => setTimeout(done, ms));

// What the game announces when a power really happens. The first of each after a stage is the one that counts.
const WATCH = {
  'presentation:powerOutcome': p => p.accepted && p.power,
  'massSeed:stakeCast': () => 'pin:cast', 'massSeed:staked': () => 'pin:held',
  'charge:stuck': () => 'bomb:stuck', 'charge:detonated': () => 'bomb:blast', 'bombs:detonated': () => 'bomb:blast',
  'fields:plowCaptured': () => 'rig:scooped', 'tether:latched': () => 'rope:latched',
  'telekinesis:cast': () => 'telekinesis:thrown',
};

function stageOf(host) {
  let stage = stages.get(host);
  if (stage) return stage;
  stage = { seen: {}, bodies: [], at: null };
  for (const [event, name] of Object.entries(WATCH)) host.bus.on(event, p => {
    const key = name(p);
    if (key) stage.seen[key] ??= host.state.tick;
  });
  stages.set(host, stage);
  return stage;
}

const pilotOf = host => {
  const pilot = host.state.entities.get(host.state.playerId);
  if (!pilot?.alive) throw Error('the pilot is down');
  return pilot;
};

/** The widest open floor within reach of the pilot, far from the round that is being fought. */
export function openGround(host) {
  const { state } = host, pilot = pilotOf(host);
  const solid = state.entityList.filter(e => e !== pilot && e.alive && !['projectile', 'pickup', 'ship', 'drone', 'fx'].includes(e.type));
  const foes = state.entityList.filter(e => e.type === 'ship' && e.alive && e !== pilot);
  let best = null;
  for (let x = -2400; x <= 2400; x += 80) for (let z = -2400; z <= 2400; z += 80) {
    const at = { x: pilot.pos.x + x, z: pilot.pos.z + z };
    let room = 420;
    for (const e of solid) {
      const box = wallBoxOf(e);
      room = Math.min(room, box ? wallGap(e, box, at.x, at.z) : Math.hypot(e.pos.x - at.x, e.pos.z - at.z) - (e.radius || 0));
      if (best && room < best.room - 60) break;
    }
    let clear = 1600;
    for (const e of foes) clear = Math.min(clear, Math.hypot(e.pos.x - at.x, e.pos.z - at.z));
    const worth = room + clear * 0.1 - Math.hypot(x, z) * 0.02;
    if (!best || worth > best.worth) best = { ...at, room, clear, worth };
  }
  return best;
}

// Right is +x and down the screen is +z in the overhead view. A raider is [x, z], a rock [x, z, radius, mass].
const SETS = {
  swarm: { foes: [[190, -95]], rocks: [[-170, 70, 16, 60]] },
  rope: { foes: [[250, 90]], rocks: [[150, -80, 16, 60], [-190, 60, 12, 30]] },
  pull: { foes: [[95, -125], [265, -60], [235, 75]], rocks: [[80, 25, 12, 30], [200, -165, 13, 30], [290, 20, 10, 20]] },
  shove: { foes: [[95, -50], [-70, -95], [-105, 45]], rocks: [[75, 75, 12, 30], [5, -115, 10, 20], [-20, 110, 13, 30]] },
  pin: { foes: [[210, -60], [150, 115]], rocks: [[-120, -80, 13, 30]] },
  bomb: { foes: [[115, -95], [170, -30]], rocks: [[125, -50, 14, 30], [190, -95, 11, 20]] },
  telekinesis: { foes: [[110, -105], [175, -120]], rocks: [[130, -60, 13, 30], [205, -75, 10, 20], [-190, 20, 14, 40]] },
  // Ahead of the bow, whichever way it points.
  plow: { ahead: true, foes: [[330, 75]], rocks: [[95, -20, 11, 20], [125, 22, 12, 24], [165, -8, 10, 18], [205, 30, 12, 24], [235, -28, 11, 20]] },
  load: { ahead: true, foes: [[260, -70]], rocks: [[135, 0, 16, 60]] },
};

/** Clear the last scene and lay the next one round a pilot at rest, whole and with every cooldown over. */
export function setPower(host, { name, move = false }) {
  const { state } = host, stage = stageOf(host), pilot = pilotOf(host);
  const helpers = host.runtime.getHelpers(), set = SETS[name];
  for (const id of stage.bodies) if (state.entities.get(id)) helpers.removeEntity(id, { immediate: true });
  if (move) {
    const spot = openGround(host);
    host.registry.get('world').relocatePlayerInSector({ x: spot.x, z: spot.z, heading: 0 });
    stage.at = spot;
  }
  pilot.vel.x = pilot.vel.z = 0;
  Object.assign(pilot, { shield: pilot.shieldMax, armorHp: pilot.armorMax, hull: pilot.hullMax });
  const c = set.ahead ? Math.cos(pilot.rot) : 1, s = set.ahead ? Math.sin(pilot.rot) : 0;
  const at = ([x, z]) => ({ x: pilot.pos.x + x * c - z * s, z: pilot.pos.z + x * s + z * c });
  const foes = set.foes.map(seat => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, at(seat));
    spec.rot = Math.atan2(pilot.pos.z - spec.pos.z, pilot.pos.x - spec.pos.x);
    // Nobody at the stick and guns cold, so that what moves it is the power.
    Object.assign(spec.data, { ai: null, weapons: [] });
    return helpers.spawnEntity(spec).id;
  });
  const rocks = set.rocks.map(seat => {
    const [, , radius, mass] = seat;
    return helpers.spawnEntity({ type: 'asteroid', pos: at(seat), vel: { x: 0, z: 0 }, radius, mass, hull: 900, hullMax: 900, collides: true,
      physicsBody: { schemaVersion: 1, mass, radius, inertiaY: radius * radius * 0.5 * mass, material: 'rock', dynamic: true, ccd: true, revision: 0 },
      data: { typeId: 'ast_ice', materialId: 'ice' } }).id;
  });
  stage.bodies = [...foes, ...rocks];
  stage.seen = {};
  const point = id => { const { x, z } = state.entities.get(id).pos; return { x, z }; };
  return { foes: foes.map(point), rocks: rocks.map(point), pilot: { x: pilot.pos.x, z: pilot.pos.z }, room: Math.round(stage.at?.room ?? 0) };
}

/** How fast wall time feeds the simulation. Nothing at all gives the clock back. */
export function pace(host, { scale = null } = {}) {
  const time = createTimeEffects(host.state);
  if (scale == null) time.clear(CLOCK);
  else time.set(CLOCK, { scale });
  return true;
}

/**
 * Wait for the game to say `event` happened after this call (or, with `keep`, since the stage was set), then let it run
 * past the last of `steps`, slowly enough that a picture is drawn every few steps. `slow` holds until the first of them,
 * `scale` takes it from there.
 */
export async function follow(host, { event, steps, slow, scale, keep = false, ms = 7000 }, { wait = sleep } = {}) {
  const { state } = host, stage = stageOf(host), deadline = performance.now() + ms;
  if (!keep) stage.seen = {};
  const { seen } = stage;
  const until = async done => {
    while (!done()) {
      if (performance.now() >= deadline) return false;
      await wait(5);
    }
    return true;
  };
  if (slow) pace(host, { scale: slow });
  if (!await until(() => seen[event] != null)) return { missed: event, seen: { ...seen }, tick: state.tick };
  const from = seen[event];
  await until(() => state.tick >= from + steps[0]);
  if (scale) pace(host, { scale });
  await until(() => state.tick >= from + steps.at(-1) + 1);
  if (slow) pace(host, { scale: slow });
  return { from, tick: state.tick };
}

/** What became of the staged bodies, to print beside the picture. */
export function readPower(host) {
  const { state } = host, { seen, bodies } = stageOf(host);
  const live = bodies.map(id => state.entities.get(id)).filter(e => e?.alive);
  return { tick: state.tick, seen: { ...seen }, alive: live.length, of: bodies.length,
    fastest: Math.round(Math.max(0, ...live.map(e => Math.hypot(e.vel.x, e.vel.z)))),
    held: state.player.tether?.active === true, lock: bodies.includes(state.player.targetId) };
}

/** Everything staged goes, the clock comes back. */
export function strikePowers(host) {
  const { state } = host, stage = stageOf(host), helpers = host.runtime.getHelpers();
  for (const id of stage.bodies) if (state.entities.get(id)) helpers.removeEntity(id, { immediate: true });
  stage.bodies = [];
  return pace(host);
}
