// Runs inside the simulation worker of the real game, called by live-powers.mjs after the Swarm door has passed.
// It puts a few raiders and loose rocks where the next power can reach them, sets the pace of time through the same
// service slow time uses, and notes the step on which the game itself says something happened. The keys and the mouse
// are the page's own. Nothing here fires a power or draws one. `host` is currentWorkerHost(), or any host in a test.
import { MAX_CLOCK_STEPS } from '../../../src/core/clock.js';
import { createTimeEffects } from '../../../src/core/timeEffects.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { wallBoxOf, wallGap } from '../../../src/combat/coverBreak.js';
import { mulberry32 } from '../../../src/core/rng.js';
import { swarmBroodPlan } from '../../../src/data/swarmBrood.js';
import { FOUNDRY_SPILL_CRATE } from '../../../src/data/foundryArenaPlan.js';
import { foundryHallContains, foundryHallOnFreightStrip } from '../../../src/data/foundryHall.js';
import { activeFoundryHall } from '../../../src/systems/foundryHallRuntime.js';
import { Masks } from '../../../src/core/entity.js';
import { FRAMES, POWER_SETS } from './power-sets.mjs';

const CLOCK = 'evidence-powers';
const stages = new WeakMap(); // host -> { seen, bodies, at }
// Steps of game time. The page knows which one it has drawn; the tick counter also runs while the game is held.
const stepOf = state => Math.round(state.simTime * 60);
const sleep = ms => new Promise(done => setTimeout(done, ms));

// What the game announces when a power really happens. The first of each after a stage is the one that counts.
const WATCH = {
  // Shove with nobody near is a Shove all the same. The game calls it a miss.
  'presentation:powerOutcome': p => (p.accepted || (p.power === 'shove' && p.result === 'miss')) && p.power,
  'massSeed:stakeCast': () => 'pin:cast', 'massSeed:staked': () => 'pin:held',
  'charge:stuck': () => 'bomb:stuck', 'charge:detonated': () => 'bomb:blast', 'bombs:detonated': () => 'bomb:blast',
  'fields:plowCaptured': () => 'rig:scooped', 'tether:latched': () => 'rope:latched', 'tether:released': () => 'rope:freed',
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

/**
 * The widest open floor within reach of the pilot, far from the round that is being fought. Inside the hall: on 1 January
 * 2027 each scene moved further out until it stood over nothing, and the light ships stopped at the wall.
 */
export function openGround(host) {
  const { state } = host, pilot = pilotOf(host);
  const solid = state.entityList.filter(e => e !== pilot && e.alive && !['projectile', 'pickup', 'ship', 'drone', 'fx'].includes(e.type));
  const foes = state.entityList.filter(e => e.type === 'ship' && e.alive && e !== pilot);
  const hall = activeFoundryHall(state);
  let best = null;
  for (let x = -2400; x <= 2400; x += 80) for (let z = -2400; z <= 2400; z += 80) {
    const at = { x: pilot.pos.x + x, z: pilot.pos.z + z };
    if (hall && (!foundryHallContains(hall, at.x, at.z, 0, 400) || foundryHallOnFreightStrip(hall, at.z, 200))) continue;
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

/** The light ships a round sends, by the game's own plan for it, standing in rings from just off the hull to off the glass. */
function layCrowd(host, round, at) {
  const rows = host.runtime.getHelpers().broodRows, kinds = swarmBroodPlan(round, mulberry32(round)).flatMap(row => Array(row.count).fill(row.id));
  if (!rows) throw Error('no light ships in this host');
  // Seats go round by the golden angle, so a kind is never all on one side.
  return kinds.map((id, i) => {
    const turn = i * 2.39996, out = 95 + 165 * Math.sqrt(i / kinds.length), spot = at([Math.cos(turn) * out, Math.sin(turn) * out * 0.8]);
    return rows.spawn(id, spot.x, spot.z, null);
  }).filter(Boolean).length;
}

/**
 * Clear the last scene and lay the next one round a whole pilot, at rest or already flying at `set.speed` of full speed.
 * `right` is the way the glass's right edge lies in the world, and the nose points that way. With `move`, the pilot is
 * first set down on open floor.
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
  // The round's own light ships would drift into a scene that is about something else.
  helpers.broodRows?.clear();
  if (move) {
    const spot = openGround(host);
    host.registry.get('world').relocatePlayerInSector({ x: spot.x, z: spot.z, heading: Math.atan2(right.z, right.x) });
    stage.at = spot;
  }
  const way = (pilot.maxSpeed || 0) * (set.speed || 0);
  Object.assign(pilot.vel, { x: right.x * way, z: right.z * way });
  pilot.angVel = 0;
  pilot.rot = pilot.prevRot = Math.atan2(right.z, right.x);
  Object.assign(pilot, { shield: pilot.shieldMax, armorHp: pilot.armorMax, hull: pilot.hullMax });
  const at = ([r, d]) => ({ x: pilot.pos.x + right.x * r - right.z * d, z: pilot.pos.z + right.z * r + right.x * d });
  const foes = set.foes.map(seat => {
    const spec = makeEnemySpawnSpec(seat[2] ?? 'wasp_swarmer', 1, at(seat));
    spec.rot = Math.atan2(pilot.pos.z - spec.pos.z, pilot.pos.x - spec.pos.x);
    // The round's own kind of raider, after the pilot, with its guns cold unless shots are part of the picture.
    spec.data.ai.huntPlayer = true;
    if (!set.hot) spec.data.weapons = [];
    return helpers.spawnEntity(spec).id;
  });
  const rocks = set.rocks.map(seat => {
    const [, , radius, mass] = seat;
    return helpers.spawnEntity({ type: 'asteroid', pos: at(seat), vel: { x: 0, z: 0 }, radius, mass, hull: 900, hullMax: 900, collides: true,
      physicsBody: { schemaVersion: 1, mass, radius, inertiaY: radius * radius * 0.5 * mass, material: 'rock', dynamic: true, ccd: true, revision: 0 },
      data: { typeId: 'ast_ice', materialId: 'ice' } }).id;
  });
  // The Foundry's own spilled crate, as survivalArena.js stands it on the floor of round 1.
  const crates = (set.crates || []).map(seat => {
    const { mass, radius, material, propRole } = FOUNDRY_SPILL_CRATE;
    return helpers.spawnEntity({ type: 'prop', pos: at(seat), vel: { x: 0, z: 0 }, angVel: 0, radius, mass, hull: 1e5, hullMax: 1e5, collides: true,
      collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE | Masks.DRONE | Masks.PAYLOAD,
      physicsBody: { schemaVersion: 1, radius, mass, inertiaY: Math.round(mass * radius * radius * 0.4), dynamic: true, ccd: false, material: 'station', revision: 0 },
      data: { roomToyId: 'evidence-crate', roomKind: 'crate', roomDynamic: true, dockable: false, masslineTetherable: true, majorDebris: true,
        combatProfileId: 'combat_profile_tether_anchor', propRole, surfaceMaterial: material } }).id;
  });
  const crowd = set.crowd ? layCrowd(host, set.crowd, at) : 0;
  stage.bodies = [...foes, ...rocks, ...crates];
  stage.seen = {};
  return { step: stepOf(state), foes, rocks, crates, crowd, pilot: { x: pilot.pos.x, z: pilot.pos.z }, room: Math.round(stage.at?.room ?? 0) };
}

// Between two frames the world all but stands still. Not quite: a page whose clock has stopped draws no progress at all.
const HELD = 0.0005;
/** The worker reads its own pace when a command comes in, and the page may be a second away from sending one. */
const readClock = (steps = 0) => self.onmessage({ data: { kind: 'clockCommand', commands: [], steps } });

/**
 * `per` steps of the simulation for each frame the page says it has drawn, and then a halt until the
 * next. A picture can catch up with a quarter of a second of game time at most, so at a steady slow pace a software frame
 * falls behind and then leaps: on 1 January 2027 the first picture after F was 33 steps late. This way each frame shows
 * the newest step, and frames lie evenly however long they take to draw. The steps are asked for by number, because a
 * timer on a busy machine halted six steps late. On a starved one a few can still slip
 * in before the halt, so 12 a frame at most: the quarter of a second is 15.
 */
export function march(host, { per }) {
  const { state } = host, stage = stageOf(host), time = createTimeEffects(state);
  if (stage.march) { stage.march.per = per; return true; }
  const row = stage.march = { per, from: stepOf(state), to: 0, going: false };
  const drawn = new BroadcastChannel(FRAMES), look = new MessageChannel();
  const go = () => {
    row.going = true;
    row.to = stepOf(state) + row.per;
    // Held, not full speed: the steps are asked for by number below, and a live scale would let
    // the worker's own timer add steps of its own between frames.
    time.set(CLOCK, { scale: HELD });
    for (let left = row.per; left > 0; left -= MAX_CLOCK_STEPS) readClock(Math.min(left, MAX_CLOCK_STEPS));
    look.port2.postMessage(0);
  };
  // Asked again after every task of the worker until the steps are done.
  look.port1.onmessage = () => {
    if (!row.going) return;
    if (stepOf(state) < row.to) return void look.port2.postMessage(0);
    row.going = false;
    time.set(CLOCK, { scale: HELD });
    // Unlike a command, this also drops what the clock owes for the time the last turn took: three steps on a laptop.
    self.onmessage({ data: { kind: 'clockControl', active: true } });
    drawn.postMessage({ steps: stepOf(state) - row.from });
    row.from = stepOf(state);
  };
  drawn.onmessage = () => { if (!row.going) go(); };
  row.stop = () => {
    row.going = false;
    look.port1.close();
    drawn.postMessage({ done: true });
    drawn.close();
    stage.march = null;
  };
  go();
  return true;
}

/** How fast wall time feeds the simulation. Nothing at all gives the clock back. */
export function pace(host, { scale = null } = {}) {
  const held = stageOf(host).march;
  held?.stop();
  const time = createTimeEffects(host.state);
  if (scale == null) time.clear(CLOCK);
  else time.set(CLOCK, { scale });
  if (held) readClock(); // the next tick, which would read it, is half a minute off
  return true;
}

/** Before a press: what was announced up to now belongs to something else. */
export function forget(host) { stageOf(host).seen = {}; return true; }

/** Wait for the game to say `event`. What it said since the last forget() or setPower() counts. */
export async function follow(host, { event, ms = 8500 }, { wait = sleep } = {}) {
  const { state } = host, { seen } = stageOf(host), deadline = performance.now() + ms;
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
    ...(host.runtime.getHelpers().broodRows?.count() && { lightShips: host.runtime.getHelpers().broodRows.count() }),
    hull: Math.round(100 * (state.entities.get(state.playerId)?.hull ?? 0) / (state.entities.get(state.playerId)?.hullMax || 1)),
    held: state.player.tether?.active === true, lock: bodies.includes(state.player.targetId) };
}

/** Everything staged goes, the clock comes back. */
export function strikePowers(host) {
  const { state } = host, stage = stageOf(host), helpers = host.runtime.getHelpers();
  for (const id of stage.bodies) if (state.entities.get(id)) helpers.removeEntity(id, { immediate: true });
  stage.bodies = [];
  helpers.broodRows?.clear();
  return pace(host);
}
