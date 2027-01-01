// Runs inside the simulation worker of the real game, called by live-powers.mjs after the Swarm door has passed.
// It puts a few raiders and loose rocks where the next power can reach them, sets the pace of time through the same
// service slow time uses, and notes the step on which the game itself says something happened. The keys and the mouse
// are the page's own. Nothing here fires a power or draws one. `host` is currentWorkerHost(), or any host in a test.
import { createTimeEffects } from '../../../src/core/timeEffects.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { wallBoxOf, wallGap } from '../../../src/combat/coverBreak.js';
import { POWER_SETS } from './power-sets.mjs';

const CLOCK = 'evidence-powers';
const stages = new WeakMap(); // host -> { seen, bodies, at }
// Steps of game time. The page knows which one it has drawn; the tick counter also runs while the game is held.
const stepOf = state => Math.round(state.simTime * 60);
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
    if (key) stage.seen[key] ??= stepOf(host.state);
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

/**
 * Clear the last scene and lay the next one round a pilot at rest, whole. `right` is the way the glass's right edge lies
 * in the world, and the nose points that way. With `move`, the pilot is first set down on open floor.
 */
export function setPower(host, { name, right, move = false }) {
  const { state } = host, stage = stageOf(host), pilot = pilotOf(host);
  const helpers = host.runtime.getHelpers(), set = POWER_SETS[name];
  for (const id of stage.bodies) if (state.entities.get(id)) helpers.removeEntity(id, { immediate: true });
  // A rock about to crack is remembered by its number alone. The next Bomb can be given that number, and crack instead.
  const cracks = state.materialReactions || [];
  for (let i = cracks.length; i--;) if (stage.bodies.includes(cracks[i].id)) cracks.splice(i, 1);
  // A Pull well outlives its pictures by two seconds, and would reach into the next ones.
  host.registry.get('fields')._clearAll('cleared', 'evidence');
  if (move) {
    const spot = openGround(host);
    host.registry.get('world').relocatePlayerInSector({ x: spot.x, z: spot.z, heading: Math.atan2(right.z, right.x) });
    stage.at = spot;
  }
  pilot.vel.x = pilot.vel.z = pilot.angVel = 0;
  pilot.rot = pilot.prevRot = Math.atan2(right.z, right.x);
  Object.assign(pilot, { shield: pilot.shieldMax, armorHp: pilot.armorMax, hull: pilot.hullMax });
  const at = ([r, d]) => ({ x: pilot.pos.x + right.x * r - right.z * d, z: pilot.pos.z + right.z * r + right.x * d });
  const foes = set.foes.map(seat => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, at(seat));
    spec.rot = Math.atan2(pilot.pos.z - spec.pos.z, pilot.pos.x - spec.pos.x);
    // The round's own kind of raider, after the pilot, with its guns cold: a shot is not what is being photographed.
    spec.data.ai.huntPlayer = true;
    spec.data.weapons = [];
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
  return { step: stepOf(state), foes, rocks, pilot: { x: pilot.pos.x, z: pilot.pos.z }, room: Math.round(stage.at?.room ?? 0) };
}

/** How fast wall time feeds the simulation. Nothing at all gives the clock back. */
export function pace(host, { scale = null } = {}) {
  const time = createTimeEffects(host.state);
  if (scale == null) time.clear(CLOCK);
  else time.set(CLOCK, { scale });
  return true;
}

/** Wait for the game to say `event` happened after this call or, with `keep`, since the scene was laid. */
export async function follow(host, { event, keep = false, ms = 7000 }, { wait = sleep } = {}) {
  const { state } = host, stage = stageOf(host), deadline = performance.now() + ms;
  if (!keep) stage.seen = {};
  const { seen } = stage;
  while (seen[event] == null) {
    if (performance.now() >= deadline) return { missed: event, seen: { ...seen }, step: stepOf(state) };
    await wait(5);
  }
  return { from: seen[event], step: stepOf(state) };
}

/** What became of the staged bodies, to print beside the picture. */
export function readPower(host) {
  const { state } = host, { seen, bodies } = stageOf(host);
  const live = bodies.map(id => state.entities.get(id)).filter(e => e?.alive);
  return { step: stepOf(state), phase: state.run?.phase, seen: { ...seen }, alive: live.length, of: bodies.length,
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
