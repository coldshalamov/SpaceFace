// The Mule's ram blade on real physics: the ordinary boost key, live flight, native contacts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { weapons } from '../src/systems/weapons.js';
import { physics } from '../src/core/physics.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { haul } from '../src/systems/haul.js';
import { combat } from '../src/systems/combat.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec, ships } from '../src/systems/ships.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { starterRamKill } from '../src/data/starterJobs.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';

const speed = body => Math.hypot(body.vel.x, body.vel.z);

/** The pilot in `hull` at the hall's start, nose down +X, with `bodies` placed relative to it. */
async function boot(t, bodies, { hull = 'ship_mule', swarm = true, awake = false } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, ...(awake ? [createTacticalAISystem()] : []), actions, flightV3,
    ...(awake ? [aiPorts] : []), tumbleStates, collisionConsequences, ...(awake ? [weapons] : []), physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, haul] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  if (swarm) {
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  }
  const { start } = swarm ? planFoundryHall({ at: { x: 700, z: -650 } }) : { start: { x: 0, z: 0 } };
  if (swarm) state.player.combatProfile = 'crucible';
  const pilot = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, pos: { ...start }, player: state.player }));
  state.playerId = pilot.id;
  if (swarm) ensureFoundryHall(state);
  const spawned = bodies.map(([kind, x, z, patch]) => {
    if (kind === 'crate') return sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 },
      radius: 7, mass: 10, hull: 200, hullMax: 200, data: { payloadType: 'freight' },
      physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 } });
    if (kind === 'wall' || kind === 'prop') return sim.spawn({ type: kind === 'wall' ? 'asteroid' : 'prop',
      pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 }, radius: patch.radius, mass: patch.mass, collides: true,
      physicsBody: { schemaVersion: 1, mass: patch.mass, radius: patch.radius, dynamic: kind === 'prop' } });
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = { x: 0, z: 0 };
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const feel = swarmFeel(state);
    const body = sim.spawn(Object.assign(feel ? applySwarmFeelSpec(spec, kind, feel) : spec, patch));
    return body;
  });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const struck = [], hits = [], kills = [], dashes = [];
  bus.on('ship:dash', p => dashes.push(p));
  bus.on('blade:struck', p => struck.push({ ...p }));
  bus.on('physics:impact', p => hits.push({ tick: state.tick, a: p.aId, b: p.bId, closing: p.preSolveClosingSpeed }));
  // A dead ship's id goes back into use, so only its first death is the ship's.
  bus.on('entity:killed', p => kills.some(k => k.id === p.id) || kills.push({ id: p.id, tick: state.tick, killerId: p.killerId, payload: p }));
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const down = code => send(flightKeyDownDescriptor(state, { code }, () => null));
  const up = code => send(flightKeyUpDescriptor({ code }));
  const step = () => sim.step(SIM_DT);
  return { sim, state, bus, send, system, pilot, spawned, struck, hits, kills, dashes, down, up, step, start,
    run: (ticks, each) => { for (let i = 0; i < ticks; i++) { step(); each?.(i); } } };
}

/** Three ranks of four Wasps, `gap` apart, the front rank `ahead` of the pilot. */
const pack = (ahead, across = 0, gap = 34) => Array.from({ length: 12 }, (_, i) =>
  ['wasp_swarmer', ahead + Math.floor(i / 4) * gap, across + (i % 4 - 1.5) * gap]);

/** Pairs of pack ships that met each other: each is a ship the blade turned into ammunition. */
const secondHits = h => {
  const ids = new Set(h.spawned.map(b => b.id));
  return new Set(h.hits.filter(x => ids.has(x.a) && ids.has(x.b) && x.closing > 20).map(x => `${x.a}:${x.b}`)).size;
};

/** Run up on W, then boost and hold both for a second and a half, long enough to be through the pack. */
function charge(h, runUp = 40) {
  h.down('KeyW'); h.run(runUp);
  h.down('ShiftLeft');
  let top = 0;
  h.run(90, () => { top = Math.max(top, speed(h.pilot)); });
  h.up('ShiftLeft'); h.up('KeyW');
  return top;
}
const course = body => Math.atan2(body.vel.z, body.vel.x) * 180 / Math.PI;

for (const swarm of [true, false]) {
  for (const [gap, across] of [[34, 0], [34, 8], [34, 17], [26, 0], [26, 6], [26, 13]]) {
    test(`${swarm ? 'Swarm' : 'Adventure'}: one charge parts a pack of twelve, ${gap} apart, ${across} off centre`, async t => {
      const ranks = pack(260, across, gap), h = await boot(t, ranks, { swarm });
      const top = charge(h);
      const kept = speed(h.pilot);
      h.run(120);
      // Out of the pack: dead, or flung well clear of its place in it.
      const gone = h.spawned.filter((b, i) => !b.alive
        || Math.hypot(b.pos.x - h.start.x - ranks[i][1], b.pos.z - h.start.z - ranks[i][2]) > 60).length;
      const thrown = h.struck.filter(p => !p.stopped).length, second = secondHits(h);
      t.diagnostic(`thrown ${thrown}, second hits ${second}, out of the pack ${gone}, speed ${Math.round(top)} to ${Math.round(kept)}`);
      assert.ok(thrown >= 2, 'the blade throws ships');
      assert.ok(second >= 1, 'a thrown ship meets another');
      // Down between two files the wedge opens both; straight down one file it clears that file.
      assert.ok(gone >= (across ? 3 : 5), 'the pack is parted');
      assert.ok(h.kills.every(k => k.killerId === h.pilot.id), 'every one of them is the pilot\'s');
      assert.ok(kept > top * 0.75, 'the hull goes through and keeps most of its speed');
    });
  }
}

test('the centre of the blade sends a ship straight on, alive, as the pilot\'s throw', async t => {
  const h = await boot(t, [['wasp_swarmer', 260, 0]]);
  const [wasp] = h.spawned;
  h.down('KeyW'); h.run(40); h.down('ShiftLeft');
  while (!h.struck.length && h.state.tick < 200) h.step();
  h.step();
  assert.deepEqual(h.struck.map(p => [p.side, p.stopped]), [[0, false]]);
  assert.ok(wasp.alive && wasp.hull > 0, 'it is ammunition, not wreckage');
  assert.ok(Math.abs(course(wasp)) < 6, `straight ahead, not ${course(wasp)}`);
  assert.ok(speed(wasp) > speed(h.pilot), 'and faster than the hull that threw it');
  const left = wasp.data.thrownByPlayerUntil - h.state.simTime;
  assert.ok(left > 3.8 && left <= 4, `four seconds of credit, not ${left}`);
});

for (const side of [-1, 1]) {
  test(`the ${side < 0 ? 'left' : 'right'} cheek peels a ship outward`, async t => {
    const h = await boot(t, [['wasp_swarmer', 260, side * 12]]);
    const [wasp] = h.spawned;
    h.down('KeyW'); h.run(40); h.down('ShiftLeft');
    while (!h.struck.length && h.state.tick < 200) h.step();
    h.step();
    assert.equal(h.struck[0]?.side, side);
    const angle = course(wasp) * side;
    assert.ok(angle > 10 && angle < 40, `outward, up to 35 degrees, not ${angle}`);
  });
}

test('a ship over one and a half times the Mule stops the charge and spends it', async t => {
  const h = await boot(t, [['bruiser_brawler', 260, 0], ['wasp_swarmer', 240, 40], ['wasp_swarmer', 330, 0]]);
  const [heavy] = h.spawned;
  assert.ok(heavy.physicsBody.mass > 1.5 * h.pilot.data.derived.operationalMass);
  h.down('KeyW'); h.run(40); h.down('ShiftLeft');
  while (!h.struck.length && h.state.tick < 200) h.step();
  h.up('ShiftLeft'); h.up('KeyW');
  h.run(2);
  assert.deepEqual(h.struck.map(p => [p.targetId, p.stopped]), [[heavy.id, true]]);
  assert.ok(h.pilot.vel.x < 60, `stopped dead, not still at ${h.pilot.vel.x}`);
  assert.ok(!(heavy.data.thrownByPlayerUntil > 0), 'and the heavy ship is nobody\'s ammunition');
  h.run(60);
  assert.equal(h.struck.length, 1, 'the charge is gone');
});

test('scraping along a wall keeps the charge; running into one spends it', async t => {
  const wall = { radius: 80, mass: 1e6 };
  const mule = SHIP_BY_ID.get('ship_mule');
  const edge = mule.collisionRadius * mule.signature.blade.halfWidth;
  const graze = await boot(t, [['wall', 230, wall.radius + edge - 0.5, wall], ['wasp_swarmer', 330, 0]], { swarm: false });
  charge(graze);
  const [side, wasp] = graze.spawned;
  const scrape = graze.hits.find(x => [x.a, x.b].includes(side.id) && [x.a, x.b].includes(graze.pilot.id));
  assert.ok(scrape && scrape.closing < mule.signature.blade.minClosing, 'the cheek contacts the wall at grazing speed');
  assert.deepEqual(graze.struck.map(p => [p.targetId, p.stopped]), [[wasp.id, false]]);
  const front = await boot(t, [['wall', 300, 0, wall]], { swarm: false });
  charge(front);
  assert.deepEqual(front.struck.map(p => p.stopped), [true]);
});

test('ramming a file of ships on boost costs speed and never earns it: Shift up, and the Mule is back at cruise', async t => {
  const h = await boot(t, [800, 900, 1000, 1100].map(x => ['wasp_swarmer', x, 0]), { swarm: false });
  for (const wasp of h.spawned) wasp.data.ai = null; // they hold their line
  h.down('KeyW'); h.run(210);
  const cruise = speed(h.pilot);
  h.down('ShiftLeft');
  let top = 0;
  h.run(180, () => { top = Math.max(top, speed(h.pilot)); });
  h.up('ShiftLeft'); h.run(180);
  t.diagnostic(`threw ${h.struck.length}; cruise ${cruise.toFixed(0)}, top ${top.toFixed(0)}, after ${speed(h.pilot).toFixed(0)}`);
  assert.ok(h.struck.filter(p => !p.stopped).length >= 2, 'he went through ships');
  assert.ok(top < cruise * 1.82, `boost keeps its ceiling: ${top} from ${cruise}`);
  assert.ok(Math.abs(speed(h.pilot) - cruise) < 0.05 * cruise, `${speed(h.pilot)}, and he cruises at ${cruise}`);
});

test('bouncing off a rock on boost earns nothing either', async t => {
  const h = await boot(t, [['wall', 1500, 85, { radius: 120, mass: 1e6 }]], { hull: 'ship_kestrel', swarm: false }); // 45 degrees
  h.down('KeyW'); h.run(180);
  h.down('ShiftLeft');
  while (!h.hits.length && h.state.tick < 600) h.step();
  assert.ok(h.hits.length, 'he hits it');
  h.run(60); h.up('ShiftLeft'); h.run(180);
  assert.ok(speed(h.pilot) < 1.05 * 195, `back at cruise, not ${speed(h.pilot)}`);
});

test('a loose drum is thrown, not a wall', async t => {
  const h = await boot(t, [['prop', 260, 0, { radius: 7, mass: 9 }]], { swarm: false });
  charge(h);
  assert.deepEqual(h.struck.map(p => p.stopped), [false]);
});

test('a tall loose drum on the Foundry deck meets the cheek tip, not the narrower truck behind it', async t => {
  const h = await boot(t, [['prop', 260, 27.5, { radius: 20, mass: 9 }]]);
  charge(h);
  assert.equal(h.struck[0]?.targetId, h.spawned[0].id);
});

test('Snowplow does not kill the ship the blade is throwing', async t => {
  const h = await boot(t, [['wasp_swarmer', 260, 0]]);
  h.state.run.pilot = { ...h.state.run.pilot, nodes: [...(h.state.run.pilot?.nodes || []), 'juggernaut_snowplough'] };
  h.down('KeyW'); h.run(40); h.down('ShiftLeft');
  while (!h.struck.length && h.state.tick < 200) h.step();
  h.step();
  assert.ok(h.struck.length === 1 && h.spawned[0].alive && speed(h.spawned[0]) > speed(h.pilot));
});

test('a straight run arms the production plow without spending boost', async t => {
  const h = await boot(t, [['wasp_swarmer', 465, 0]], { swarm: false });
  let teeth = 0;
  h.bus.on('hull:trick', p => { if (p.trick === 'plate' && p.fresh) teeth++; });
  h.down('KeyW');
  h.run(60);
  assert.ok(speed(h.pilot) < 110 && teeth === 0, 'the laden nose takes time to get moving');
  while (!h.struck.length && h.state.tick < 360) h.step();
  assert.equal(teeth, 1);
  assert.equal(h.dashes.length, 0);
  assert.equal(h.struck[0]?.targetId, h.spawned[0].id);
  assert.equal(h.struck[0]?.stopped, false);
  assert.ok(h.struck[0]?.speed > 200);
});

test('a slow Mule pushes, a boosted Hitch carries through the pack on its own bow', async t => {
  const slow = await boot(t, [['wasp_swarmer', 60, 0]]);
  slow.down('KeyW'); slow.run(90);
  assert.ok(slow.hits.some(x => x.a === slow.pilot.id || x.b === slow.pilot.id), 'it does touch');
  assert.equal(slow.struck.length, 0);
  const hitch = await boot(t, pack(260), { hull: 'ship_kestrel' });
  const edge = [];
  hitch.bus.on('hull:trick', p => { if (p.trick === 'bow') edge.push(p); });
  charge(hitch);
  assert.ok(hitch.dashes.length && edge.some(p => p.fresh), 'earned bow lights along the flight path');
  assert.equal(hitch.hits.length, 0, 'the narrow Hitch fits exactly between columns');
  assert.equal(hitch.struck.length, 0, 'the edge never pulls a near miss into the lane');
  const direct = await boot(t, pack(260, 17), { hull: 'ship_kestrel' });
  charge(direct);
  assert.ok(direct.struck.filter(p => !p.stopped && p.speed > 90).length >= 2);
  assert.ok(direct.struck.every(p => direct.hits.some(h => h.a === p.targetId || h.b === p.targetId)));
});

for (const loaded of [true, false]) test(loaded
  ? 'a taut tow and manual cut launch the Hitch through a fighter without boost'
  : 'coasting into the same fighter after a slack cut earns no bow', async t => {
  const h = await boot(t, [['crate', -40, 0], ['wasp_swarmer', 265, 0]], { hull: 'ship_kestrel' });
  const [crate, wasp] = h.spawned;
  const point = { ...crate.pos, active: true, screenX: 750, screenY: 320 };
  const press = () => {
    h.send(flightKeyDownDescriptor(h.state, { code: 'KeyF' }, () => point)); h.step();
    h.up('KeyF'); h.step();
  };
  h.step();
  h.send({ type: 'cursorProjection', ...point, tetherPointer: point });
  press();
  assert.equal(h.state.player.tether.targetId, crate.id);
  let cut;
  h.bus.on('tether:cut', payload => { cut = payload; });
  h.down('KeyW');
  // The crate pulls taut during acceleration and coasts up to us at cruise.
  // Only the earlier cut has something left in the rope.
  const gap = loaded ? 135 : 72;
  while (wasp.pos.x - h.pilot.pos.x > gap && h.state.tick < 240) h.step();
  assert.equal(h.state.player.tether.phase, loaded ? 'loaded' : 'slack');
  press();
  h.run(54);
  t.diagnostic(JSON.stringify({ kick: cut?.launchDv, closing: h.hits.at(-1)?.closing, throw: h.struck[0]?.speed }));
  assert.ok(h.hits.some(hit => hit.a === wasp.id || hit.b === wasp.id));
  if (loaded) assert.ok(cut?.launchDv >= 8 && cut.launchDv <= 16);
  else assert.equal(cut?.launchDv, 0);
  assert.equal(h.dashes.length, 0);
  assert.equal(h.struck[0]?.targetId, loaded ? wasp.id : undefined);
});

test('a tap of Shift into a Wasp that is flying and shooting kills it with the bow and costs the Hitch no hull', async t => {
  const h = await boot(t, [['wasp_swarmer', 300, 6]], { hull: 'ship_kestrel', awake: true });
  const [wasp] = h.spawned, { id } = wasp, before = h.pilot.hull;
  h.down('KeyW');
  while (wasp.pos.x - h.pilot.pos.x > 130 && h.state.tick < 200) h.step();
  assert.ok(speed(wasp) > 5, 'it is awake');
  h.down('ShiftLeft'); h.run(5); h.up('ShiftLeft');
  while (!h.kills.length && h.state.tick < 300) h.step();
  t.diagnostic(`struck ${h.struck.length}, ${Math.round(speed(h.pilot))} after, hull ${before} to ${h.pilot.hull}`);
  assert.equal(h.struck[0]?.targetId, id);
  assert.deepEqual([h.kills[0]?.id, h.kills[0]?.killerId], [id, h.pilot.id]);
  assert.equal(h.pilot.hull, before);
  assert.ok(speed(h.pilot) > 150, 'and he is still moving');
});

test('a ship broken on the side of a kicking hull is the pilot\'s, though its shot hit him just before', async t => {
  const h = await boot(t, [['wasp_swarmer', 0, 90, { hull: 1 }]]);
  h.down('KeyD'); h.down('ShiftLeft'); h.run(5); h.up('ShiftLeft');
  h.run(60, () => { if (!h.hits.length) recordImpulseProvenance(h.pilot, { actorId: h.spawned[0].id,
    weaponId: 'wpn_pulse_laser_s', tag: 'craft', appliedTick: h.state.tick, magnitude: 40 }); });
  assert.equal(h.struck.length, 0, 'the blade had no part in it');
  assert.deepEqual(h.kills.map(k => k.killerId), [h.pilot.id]);
});

for (const [keys, at] of [[['KeyD'], [0, 70]], [['KeyS'], [-70, 0]]]) {
  test(`${keys[0]} and Shift throw the Mule at a ship without swinging the blade on its nose`, async t => {
    const h = await boot(t, [['wasp_swarmer', ...at]]);
    h.down(keys[0]); h.down('ShiftLeft'); h.run(5); h.up('ShiftLeft'); h.run(60);
    assert.ok(h.dashes.length === 1 && h.hits.some(x => x.a === h.pilot.id || x.b === h.pilot.id), 'it kicked, and it hit');
    assert.equal(h.struck.length, 0);
  });
}

test('a missed charge leaves the Mule far past the pack with nothing in hand', async t => {
  const h = await boot(t, pack(260, 70, 26));
  charge(h);
  assert.equal(h.struck.length, 0);
  assert.ok(h.pilot.pos.x - h.spawned[11].pos.x > 100, 'it overshoots');
  h.down('ShiftLeft'); h.run(60); h.up('ShiftLeft');
  assert.equal(h.dashes.length, 1, 'no second charge yet');
  assert.ok(h.spawned.every(b => b.alive));
});

test('the crate on the Rope trails through the charge and the blade leaves it alone', async t => {
  const h = await boot(t, [['crate', -40, 0], ...pack(260)]);
  const [crate] = h.spawned;
  const point = { ...crate.pos, active: true, screenX: 750, screenY: 320 };
  h.step();
  h.send({ type: 'cursorProjection', ...point, tetherPointer: point });
  h.send(flightKeyDownDescriptor(h.state, { code: 'KeyF' }, () => point)); h.step();
  h.up('KeyF'); h.step();
  assert.equal(h.state.player.tether.active && h.state.player.tether.targetId, crate.id);
  charge(h);
  assert.equal(h.state.player.tether.targetId, crate.id, 'still on the line');
  assert.ok(crate.pos.x < h.pilot.pos.x && speed(crate) > 100, 'and coming along behind');
  assert.ok(h.struck.length >= 2 && h.struck.every(p => p.targetId !== crate.id));
});

test('buying into the Mule bolts the blade on, and leaving it takes the blade off', async () => {
  const sim = createSimulation({ seed: 47, systems: [ships] });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const { state, bus } = sim;
    state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }, { defId: 'ship_mule', fittings: [] }];
    state.player.activeShipIndex = 0;
    Object.assign(state.ui, { docked: true, dockedStationId: 'station_helios' });
    const body = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
    state.playerId = body.id;
    // The bow edge of the live colliders, a third of the hull off the centre line: only a blade is there.
    const cheek = () => {
      owner.syncFromEntities(state.entityList);
      owner.step(SIM_DT);
      const at = { x: body.pos.x + 0.62 * body.radius, y: 0, z: body.pos.z + 0.48 * body.radius };
      return owner.records.get(body.id).colliders.some(part => part.projectPoint(at, true).isInside);
    };
    assert.equal(cheek(), false);
    bus.emit('ui:setActiveShip', { index: 1 });
    assert.equal(cheek(), true);
    bus.emit('ui:setActiveShip', { index: 0 });
    assert.equal(cheek(), false);
  } finally { owner.dispose?.(); sim.dispose(); }
});

test('the pad, the phone, the ear and the clock all tell a throw from a stop', async () => {
  const { HAPTIC_VERB_PULSES } = await import('../src/systems/gamepad.js');
  const { bladeVoice } = await import('../src/audio/feelVerbCues.js');
  assert.ok(HAPTIC_VERB_PULSES['blade:stopped'].ms > HAPTIC_VERB_PULSES['blade:struck'].ms);
  const first = bladeVoice({ stopped: false, count: 1 }), third = bladeVoice({ stopped: false, count: 3 });
  const stop = bladeVoice({ stopped: true, count: 2 });
  assert.ok(third.layers[0].rate > first.layers[0].rate, 'the clang climbs through the pack');
  assert.ok(first.caption && stop.caption && first.caption !== stop.caption);
  assert.ok(!stop.layers.some(layer => layer.recipe === first.layers[0].recipe), 'a stop does not ring');

  const { registerTimeBeats } = await import('../src/render/timeBeats.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const holds = [], bus = createBus();
  const state = { settings: { video: {}, accessibility: {} }, render: {} };
  const off = registerTimeBeats({ state, bus, timeEffects: { holdFor: (_, row) => holds.push(row.holdMs), clear() {} } });
  for (const count of [1, 2, 3]) bus.emit('blade:struck', { stopped: false, count, impactNormal: { x: -1, z: 0 } });
  bus.emit('blade:struck', { stopped: true, count: 3, impactNormal: { x: -1, z: 0 } });
  assert.equal(holds.length, 2, 'one hitch as it bites, one when it is stopped');
  assert.ok(holds[1] > holds[0]);
  state.settings.video.motionReduce = true;
  bus.emit('blade:struck', { stopped: true, count: 1, impactNormal: { x: -1, z: 0 } });
  assert.equal(holds.length, 2, 'reduced motion keeps the world still');
  off();
});

test('the ram jobs pay for what the bow really does: a ship shot first, and ships the blade threw', async t => {
  const shiv = await boot(t, [['wasp_swarmer', 260, 0]], { swarm: false, hull: 'ship_wasp' });
  shiv.pilot.data.derived.ramDamageDealtMult = 1.8;
  shiv.down('KeyW'); shiv.run(20); shiv.down('ShiftLeft');
  // The Concussion Cannon's own mark, fresh on him right up to the meeting.
  shiv.run(100, () => { if (!shiv.hits.length) recordImpulseProvenance(shiv.spawned[0], { actorId: shiv.pilot.id,
    weaponId: 'wpn_concussion_cannon_s', tag: 'concussion_slug_s', appliedTick: shiv.state.tick, magnitude: 1100 }); });
  assert.equal(shiv.kills.length, 1);
  assert.ok(starterRamKill(shiv.kills[0].payload), 'spinning him first does not cost the pilot the ram');

  const mule = await boot(t, pack(260, 8), { swarm: false });
  mule.pilot.data.derived.ramDamageDealtMult = 1.8;
  charge(mule); mule.run(240);
  const ships = mule.kills.filter(k => k.payload.type === 'ship' && k.killerId === mule.pilot.id);
  assert.ok(ships.length >= 2, `the charge breaks ships: ${ships.length}`);
  assert.deepEqual(ships.filter(k => !starterRamKill(k.payload, mule.pilot.id))
    .map(k => k.payload.presentation?.impactLink?.tag), [], 'and every one of them counts');
});
