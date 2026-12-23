// The haul on real physics: F on the Rope, a free pilot, the Foundry's floor, real Rapier contacts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { mining } from '../src/systems/mining.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { combat } from '../src/systems/combat.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { consumeBreakup } from '../src/systems/hullFracture.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { HAUL } from '../src/data/haul.js';
import { readHaulHit } from '../src/combat/haulState.js';

async function boot(t, spawn, { ruleset = 'swarm', hall = ruleset === 'swarm' } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const { start } = planFoundryHall({ at: { x: 700, z: -650 } });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  if (hall) ensureFoundryHall(state);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    // What a real round stamps on every body it sends in (waveMaterialization): it hunts the pilot.
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const feel = swarmFeel(state);
    return sim.spawn(feel ? applySwarmFeelSpec(spec, kind, feel) : spec);
  };
  const crate = (x, z, vel) => sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const wreck = (x, z) => sim.spawn({ type: 'wreck', pos: { x: start.x + x, y: -12, z: start.z + z }, vel: { x: 0, z: 0 },
    radius: 10, mass: 16, hull: 1, hullMax: 1, physicsBody: { shape: 'capsule', mass: 16 }, data: { kind: 'wreck' } });
  const bodies = spawn({ enemy, crate, wreck });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  assert.equal(!!system._sg02._floorLaw, hall, hall ? 'flown over the hall floor' : 'flown with no floor');
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  // What the bus really carried. `note` is read inside the kill, as the wreck owners will read it.
  const hits = [], kills = [], pays = [];
  bus.on('physics:impact', p => hits.push({ tick: p.tick, a: p.aId, b: p.bId, closing: p.preSolveClosingSpeed }));
  bus.on('entity:killed', p => {
    const generation = state.entities.get(p.id)?.occupantGeneration;
    kills.push({ id: p.id, tick: state.tick, killerId: p.killerId, generation, note: readHaulHit(state, p.id, generation) });
  });
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') pays.push(p); });
  const met = (a, b) => hits.find(h => (h.a === a.id && h.b === b.id) || (h.a === b.id && h.b === a.id));
  const tap = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  return { state, pilot, step, tap, met, hits, kills, pays, ...bodies };
}

const speed = body => Math.hypot(body.vel.x, body.vel.z);

/** Latch the crate with F, then step until `until` is true. `each` runs after every step. */
function swing(h, until, { limit = 150, each = null } = {}) {
  h.step();
  h.tap(h.core);
  assert.equal(h.state.player.tether.active && h.state.player.tether.targetId, h.core.id, 'F puts the crate on the Rope');
  for (let i = 0; i < limit && !until(); i++) { h.step(); each?.(); }
  assert.ok(until(), 'the swing gets there');
}

test('one pass goes through three Wasps in a line and the crate keeps flying', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasps: [0, 32, 64].map(z => enemy('wasp_swarmer', 170, z)),
  }));
  const trace = [];
  swing(h, () => h.wasps.every(w => !w.alive), { each: () => trace.push(speed(h.core)) });
  const first = trace[h.met(h.core, h.wasps[0]).tick - h.state.tick + trace.length - 2];
  // Six steps past the third break: clear of the step the solver stopped it in, and of its scrap.
  for (let i = 0; i < 6; i++) { h.step(); trace.push(speed(h.core)); }
  t.diagnostic(`into the first ${first.toFixed(1)} WU/s, past the third ${speed(h.core).toFixed(1)} (${(100 * speed(h.core) / first).toFixed(0)}%)`);
  assert.ok(first > 110, `it arrives at the speed it was given (${first})`);
  assert.ok(speed(h.core) >= 0.55 * first, `the crate leaves the third Wasp at ${speed(h.core)} of ${first}`);

  for (const wasp of h.wasps) {
    const kill = h.kills.find(k => k.id === wasp.id);
    assert.equal(kill.note?.coreId, h.core.id, 'the note names the thing on the Rope while the ship dies');
    assert.equal(kill.note.coreGen, h.core.occupantGeneration);
    assert.equal(kill.killerId, h.pilot.id);
  }
  const last = h.kills.find(k => k.id === h.wasps[2].id);
  assert.ok(h.state.tick - last.tick >= 4);
  assert.equal(readHaulHit(h.state, last.id, last.generation), null, 'and is forgotten four ticks later');
  // The break is this contact's own kill, so the room pays and names it as one.
  assert.deepEqual(h.pays.map(p => p.causePhrase), ['Thrown mass', 'Thrown mass', 'Thrown mass']);
  assert.ok(h.pays.every(p => p.roomPay > 1));
});

test('with no hall floor one pass still breaks three, and nothing unseen slows the crate', async t => {
  // Lagrange Rift and Cryo Graveyard have no floor. There a dead wreck half's body goes back to the
  // physics owner's pool, and it used to go on pushing the crate with no contact to show for it.
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasps: [0, 32, 64].map(z => enemy('wasp_swarmer', 170, z)),
  }), { hall: false });
  let last = 0;
  swing(h, () => h.wasps.every(w => !w.alive), { each: () => {
    const now = speed(h.core);
    const touched = h.hits.some(hit => hit.tick === h.state.tick && (hit.a === h.core.id || hit.b === h.core.id));
    if (!touched) assert.ok(now > last - 2, `tick ${h.state.tick}: ${last.toFixed(1)} to ${now.toFixed(1)} WU/s with nothing touching it`);
    last = now;
  } });
  for (const wasp of h.wasps) assert.equal(h.kills.find(k => k.id === wasp.id).note?.coreId, h.core.id);
});

test('a live Wasp on the Rope breaks the ships it is swung through', async t => {
  const h = await boot(t, ({ enemy }) => ({
    core: enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }),
    wasps: [0, 32].map(z => enemy('wasp_swarmer', 170, z)),
  }));
  swing(h, () => h.wasps.every(w => !w.alive));
  for (const wasp of h.wasps) assert.equal(h.kills.find(k => k.id === wasp.id).note?.coreId, h.core.id);
  for (let i = 0; i < 6; i++) h.step();
  assert.equal(h.core.alive, true, 'the one on the Rope is still yours to swing');
  t.diagnostic(`${h.met(h.core, h.wasps[0]).closing.toFixed(1)} WU/s in, ${speed(h.core).toFixed(1)} past the second`);
  assert.ok(speed(h.core) > HAUL.breakSpeed);
});

test('a live Wasp on the Rope goes through three, and the halves it meets late take none of its speed', async t => {
  const h = await boot(t, ({ enemy }) => ({
    core: enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }),
    wasps: [0, 32, 64].map(z => enemy('wasp_swarmer', 170, z)),
  }));
  const wrecks = new Map(), trace = new Map();
  swing(h, () => h.wasps.every(w => !w.alive), { each: () => {
    trace.set(h.state.tick, speed(h.core));
    for (const e of h.state.entities.values()) if (e.type === 'wreck') wrecks.set(e.id, e);
  } });
  // The heavy half of the first ship drifts ahead, so the haul reaches it well after the break.
  const broke = h.kills.find(k => k.id === h.wasps[0].id).tick;
  const late = h.hits.find(hit => hit.tick > broke + HAUL.hitNoteTicks && hit.tick <= broke + HAUL.scrapTicks
    && (wrecks.has(hit.a) || wrecks.has(hit.b)) && (hit.a === h.core.id || hit.b === h.core.id));
  assert.ok(late, 'it met a half after the note of the break had gone');
  const [before, after] = [trace.get(late.tick - 1), trace.get(late.tick + 1)];
  t.diagnostic(`${late.tick - broke} ticks after the break: ${before.toFixed(1)} WU/s in, ${after.toFixed(1)} two steps on`);
  assert.ok(after > 0.97 * before, `${before} in, ${after} out`);
});

test('ships that had already lost a plate leave one wreck after the kill, and that does not stop the haul either', async t => {
  const h = await boot(t, ({ enemy }) => ({
    core: enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }),
    wasps: [0, 32, 64].map(z => enemy('wasp_swarmer', 170, z)),
  }), { hall: false });
  h.wasps.forEach(consumeBreakup); // what tearing a plate off does: the hull cannot split again
  const wrecks = new Set();
  swing(h, () => h.wasps.every(w => !w.alive), { each: () => {
    for (const e of h.state.entities.values()) if (e.type === 'wreck' && e.mass > 1) wrecks.add(e);
  } });
  assert.ok(wrecks.size > 0 && [...wrecks].every(w => !w.data.fracturePiece), 'none of them split');
});

test('two Wasps side by side, met one tick apart, both break', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasps: [enemy('wasp_swarmer', 157, 0), enemy('wasp_swarmer', 183, 2)],
  }));
  swing(h, () => h.wasps.every(w => !w.alive), { limit: 60 });
  const [a, b] = h.wasps.map(w => h.met(h.core, w).tick);
  assert.equal(b - a, 1, `met on ticks ${a} and ${b}`);
  assert.ok(h.wasps.every(w => h.kills.find(k => k.id === w.id).note?.coreId === h.core.id));
});

test('a Lancer breaks on a small haul; a Corsair and a Bruiser are too big for it', async t => {
  for (const [kind, mass, breaks] of [['lancer_sniper', 24, true], ['corsair_raider', 36, false], ['bruiser_brawler', 150, false]]) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), ship: enemy(kind, 170, 0) }));
    assert.equal(h.ship.mass, mass, `${kind} carries its Swarm mass`);
    swing(h, () => !!h.met(h.core, h.ship), { limit: 60 });
    assert.ok(h.met(h.core, h.ship).closing > HAUL.breakSpeed);
    assert.equal(h.ship.alive, !breaks, `${kind} ${breaks ? 'breaks' : 'survives'}`);
    const note = readHaulHit(h.state, h.ship.id, h.ship.occupantGeneration) || h.kills.find(k => k.id === h.ship.id)?.note;
    assert.equal(note?.coreId ?? null, breaks ? h.core.id : null);
  }
});

test('below the break speed nothing is noted and no speed is given back', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -40, { x: 0, z: HAUL.breakSpeed - 2.9 }), wasp: enemy('wasp_swarmer', 170, 0) }));
  swing(h, () => !!h.met(h.core, h.wasp));
  const hit = h.met(h.core, h.wasp);
  assert.ok(Math.abs(hit.closing - (HAUL.breakSpeed - 5)) < 1, `closing ${hit.closing}`);
  assert.equal(readHaulHit(h.state, h.wasp.id, h.wasp.occupantGeneration), null);
  const after = speed(h.core);
  h.step(); h.step();
  assert.ok(speed(h.core) <= after + 1, `the crate stays at ${after}, not ${speed(h.core)}`);
  assert.ok(speed(h.core) < 0.6 * hit.closing);
});

test('loose wreckage stops a haul that has broken nothing', async t => {
  const h = await boot(t, ({ crate, wreck }) => ({ core: crate(170, -70, { x: 0, z: 120 }), scrap: wreck(170, -36) }));
  swing(h, () => !!h.met(h.core, h.scrap), { limit: 60 });
  const after = speed(h.core);
  h.step(); h.step();
  t.diagnostic(`${h.met(h.core, h.scrap).closing.toFixed(1)} WU/s in, ${speed(h.core).toFixed(1)} out`);
  assert.ok(speed(h.core) <= after + 1, `the crate stays at ${after}, not ${speed(h.core)}`);
  assert.ok(after < 0.7 * h.met(h.core, h.scrap).closing, `the wreck took its share: ${after}`);
});

test('a haul that has just broken a ship is still stopped by wreckage it did not make', async t => {
  const h = await boot(t, ({ enemy, crate, wreck }) => ({
    core: crate(170, -70, { x: 0, z: 120 }), wasp: enemy('wasp_swarmer', 170, 0), scrap: wreck(170, 34) }), { hall: false });
  swing(h, () => !!h.met(h.core, h.scrap), { limit: 60 });
  assert.equal(h.wasp.alive, false);
  const hit = h.met(h.core, h.scrap);
  assert.ok(hit.tick - h.kills.find(k => k.id === h.wasp.id).tick <= HAUL.scrapTicks, 'and met it soon after');
  h.step(); h.step();
  t.diagnostic(`${hit.closing.toFixed(1)} WU/s in, ${speed(h.core).toFixed(1)} out`);
  assert.ok(speed(h.core) < 0.7 * hit.closing, `the wreck took its share: ${speed(h.core)} of ${hit.closing}`);
});

test('let go with F it still breaks a Wasp, 30 ticks later and where a full throw lands', async t => {
  // Over the hall floor a fast cut lofts the body above the ships near you and lands it far out, so
  // 30 ticks after the cut is flown without the floor and the landing with it.
  for (const { hall, wasp, after } of [
    { hall: false, wasp: 62, after: [28, 34] },
    { hall: true, wasp: 154, after: [70, 89] },
  ]) {
    const h = await boot(t, ({ enemy, crate }) => ({
      core: crate(170, -130, { x: 0, z: 120 }), wasp: enemy('wasp_swarmer', 170, wasp) }), { hall });
    swing(h, () => h.core.pos.z - h.pilot.pos.z >= -14);
    h.tap(h.wasp);
    const cut = h.state.tick - 1;
    assert.equal(h.state.player.tether.active, false, 'F cuts the Rope');
    for (let i = 0; i < 100 && h.wasp.alive; i++) h.step();
    const kill = h.kills.find(k => k.id === h.wasp.id);
    assert.ok(kill, `the Wasp breaks (met ${JSON.stringify(h.met(h.core, h.wasp))}, cut on ${cut})`);
    assert.ok(kill.tick - cut >= after[0] && kill.tick - cut <= after[1], `${kill.tick - cut} ticks after the cut`);
    assert.equal(kill.note?.coreId, h.core.id, 'and it is the body let go that broke it');
    for (let i = 0; i < 4; i++) h.step();
    const { closing } = h.met(h.core, h.wasp);
    t.diagnostic(`${kill.tick - cut} ticks after the cut: ${closing.toFixed(1)} WU/s in, ${speed(h.core).toFixed(1)} out`);
    assert.ok(speed(h.core) > HAUL.breakSpeed, `it flies on fast enough to break another (${speed(h.core)})`);
  }
});

test('your own haul costs you nothing', async t => {
  const h = await boot(t, ({ crate }) => ({ core: crate(100, 0, { x: -120, z: 0 }) }));
  const { hull, shield } = h.pilot;
  swing(h, () => !!h.met(h.core, h.pilot), { limit: 90 });
  assert.ok(h.met(h.core, h.pilot).closing > HAUL.breakSpeed);
  for (let i = 0; i < 10; i++) h.step();
  assert.equal(h.pilot.hull, hull);
  assert.ok(h.pilot.shield >= shield);
});

test('outside Swarm the same swing notes nothing and gives no speed back', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }), wasp: enemy('wasp_swarmer', 170, 0) }), { ruleset: null });
  swing(h, () => !!h.met(h.core, h.wasp), { limit: 60 });
  const { closing } = h.met(h.core, h.wasp);
  assert.ok(closing > HAUL.breakSpeed);
  assert.equal(readHaulHit(h.state, h.wasp.id, h.wasp.occupantGeneration), null);
  assert.ok(h.kills.every(k => k.note === null));
  h.step(); h.step();
  assert.ok(speed(h.core) < 0.6 * closing, `the crate is down to ${speed(h.core)}`);
});
