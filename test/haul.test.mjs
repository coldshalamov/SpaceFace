// The haul on real physics: F on the Rope, a free pilot, the Foundry's floor, real Rapier contacts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { consumePhysicsCommand, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { mining } from '../src/systems/mining.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { haul } from '../src/systems/haul.js';
import { combat } from '../src/systems/combat.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { breakupConsumed, consumeBreakup } from '../src/systems/hullFracture.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { HAUL, haulFeltMass, haulSeat, haulTouches, haulWordAt } from '../src/data/haul.js';
import { haulNoHurt, readHaul, readHaulHit } from '../src/combat/haulState.js';
import { entityLocalPointToWorld } from '../src/combat/geometry.js';
import { GRIP_GRACE_TICKS } from '../src/combat/heldBodyGrip.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { getAuthoritativeUpdateOrder } from '../src/runtime/authoritativeSystemManifest.js';
import { systemRunsInMode } from '../src/sim/schedule.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { LAGRANGE_THROAT_RADIUS, lagrangeInnerThroat } from '../src/systems/lagrangeCrucible.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { applyProjectilePhysicalContact } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';

/** `from` starts the pilot that far from the hall's own start; `walls` stands the hall's real plates. */
async function boot(t, spawn, { ruleset = 'swarm', hall = ruleset === 'swarm', walls = false, from = null } = {}) {
  const sim = createSimulation({ seed: 4, systems: [...(walls ? [survivalArena] : []), input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  const plan = hall ? ensureFoundryHall(state) : null;
  if (from) {
    start.x += from.x;
    start.z += from.z;
    Object.assign(pilot.pos, start);
    Object.assign(pilot.prevPos, start);
  }
  if (walls) registry.get('survivalArena')._materializeHall(plan);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }, { type = 'ship', data = {} } = {}) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    spec.type = type;
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 }, data);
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
  const rock = (x, z) => sim.spawn({ type: 'asteroid', pos: { x: start.x + x, z: start.z + z }, vel: { x: 0, z: 0 },
    radius: 9, mass: 30, hull: 40, hullMax: 40, physicsBody: { mass: 30, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  const bodies = spawn({ enemy, crate, wreck, rock });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  assert.equal(!!system._sg02._floorLaw, hall, hall ? 'flown over the hall floor' : 'flown with no floor');
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  // What the bus really carried. `note` is read inside the kill, as the wreck owners will read it.
  const hits = [], kills = [], pays = [], grew = [], dropped = [], settled = [], shed = [], lost = [];
  bus.on('haul:grew', p => grew.push({ ...p, tick: state.tick, mass: state.entities.get(p.coreId).mass }));
  bus.on('haul:dropped', p => dropped.push({ ...p, tick: state.tick }));
  bus.on('wreck:settled', p => settled.push({ ...p, tick: state.tick }));
  bus.on('haul:shed', p => shed.push({ ...p, tick: state.tick }));
  bus.on('haul:lost', p => lost.push({ ...p, tick: state.tick }));
  bus.on('physics:impact', p => hits.push({ tick: p.tick, a: p.aId, b: p.bId, closing: p.preSolveClosingSpeed }));
  bus.on('entity:killed', p => {
    const generation = state.entities.get(p.id)?.occupantGeneration;
    kills.push({ id: p.id, tick: state.tick, killerId: p.killerId, generation, note: readHaulHit(state, p.id, generation) });
  });
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') pays.push(p); });
  const met = (a, b) => hits.find(h => (h.a === a.id && h.b === b.id) || (h.a === b.id && h.b === a.id));
  const press = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  };
  const tap = body => {
    press(body);
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  // The round holds all harm until the pilot's first input, so make one.
  const wake = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    for (let i = 0; i < 3; i++) step();
    send(flightKeyUpDescriptor({ code: 'KeyW' }));
    step();
  };
  const shootDead = (body, damage = 6) => {
    for (let i = 0; i < 40 && body.alive; i++) registry.get('combat').kernel.routeDamage({
      attackerId: pilot.id, targetId: body.id,
      packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { ...body.pos } }),
      origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    });
    assert.equal(body.alive, false, 'the shots kill it');
  };
  const run = (ticks, each = null) => { for (let i = 0; i < ticks; i++) { step(); each?.(); } };
  const native = body => system._sg02.records.get(body.id);
  const body = id => state.entities.get(id);
  const aboard = () => state.haul.ships.map(ship => body(ship.id));
  return { state, bus, system, ctx: registry.ctx, haul: registry.get('haul'), pilot, start, plan, spawn: sim.spawn, step, run, tap, press, wake, shootDead, met, native, body, aboard,
    hits, kills, pays, grew, dropped, settled, shed, lost, ...bodies };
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
  // The haul flies through the loose half without a contact, so look for the two in the same place.
  const inside = [];
  let last = 0;
  swing(h, () => h.wasps.every(w => !w.alive), { each: () => {
    const now = speed(h.core), broke = h.settled[0]?.tick;
    const half = h.settled[0]?.pieceIds.map(h.body).find(piece => piece?.alive && !piece._haul);
    if (half && h.state.tick > broke + HAUL.hitNoteTicks && !h.hits.some(hit => hit.tick >= h.state.tick - 1)
      && Math.hypot(half.pos.x - h.core.pos.x, half.pos.z - h.core.pos.z) < 0.9 * (half.radius + h.core.radius)) {
      inside.push({ after: h.state.tick - broke, from: last, to: now });
    }
    last = now;
  } });
  assert.ok(inside.length > 0, 'it met a half after the note of the break had gone');
  t.diagnostic(`inside a half ${inside[0].after} to ${inside.at(-1).after} ticks after the break, at ${inside[0].from.toFixed(1)} WU/s and ${inside.at(-1).to.toFixed(1)}`);
  for (const { from, to } of inside) assert.ok(to > 0.97 * from, `${from} in, ${to} out`);
});

test('whatever is on the Rope and wherever it is swung, one pass takes all three ships along', async t => {
  for (const kind of ['crate', 'wasp']) for (const hall of [true, false]) for (const plated of [false, true]) {
    const h = await boot(t, ({ enemy, crate }) => ({
      core: kind === 'crate' ? crate(170, -70, { x: 0, z: 120 }) : enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }),
      wasps: wasps(enemy, [0, 32, 64]) }), { hall });
    if (plated) h.wasps.forEach(consumeBreakup);
    swing(h, () => h.state.haul.ships.length === 3);
    assert.deepEqual(h.grew.map(p => p.victimId), h.wasps.map(w => w.id), `${kind}, floor ${hall}, plated ${plated}`);
    assert.ok(speed(h.core) > HAUL.breakSpeed);
  }
});

test('the scrap of a ship you broke is solid to the haul again once it has got clear', async t => {
  for (const [wait, solid] of [[4, false], [HAUL.scrapTicks + 15, true]]) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0]) }), { hall: false });
    swing(h, () => h.state.haul.ships.length === 1);
    h.run(wait);
    const half = h.settled[0].pieceIds.map(h.body).find(piece => piece.alive && !piece._haul);
    // Knock it straight back at the crate.
    const x = h.core.pos.x - half.pos.x, z = h.core.pos.z - half.pos.z, d = Math.hypot(x, z);
    queuePhysicsImpulse(half, { x: (h.core.vel.x + 150 * x / d - half.vel.x) * half.mass, y: 0, z: (h.core.vel.z + 150 * z / d - half.vel.z) * half.mass });
    let nearest = Infinity;
    h.run(40, () => { nearest = Math.min(nearest, Math.hypot(h.core.pos.x - half.pos.x, h.core.pos.z - half.pos.z)); });
    t.diagnostic(`knocked back ${wait} ticks later: came within ${nearest.toFixed(1)} WU, ${h.met(h.core, half) ? 'and hit' : 'no contact'}`);
    assert.ok(nearest < h.core.radius + 2 * half.radius);
    assert.equal(!!h.met(h.core, half), solid);
  }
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
  h.step();
  assert.deepEqual(h.grew.map(p => p.victimId), h.wasps.map(w => w.id), 'the one wreck climbs aboard');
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
  // Over the hall floor it flies on level (flyLevelOnRelease), so it meets the far Wasp as it would the
  // near one. test/floor-gravity-1.test.mjs has the near ones.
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

// ---- the ships that stick -----------------------------------------------------------------------

const wasps = (enemy, zs, x = 170) => zs.map(z => enemy('wasp_swarmer', x, z));

/** How far each ship aboard is from the seat it was given, in WU. */
function offSeat(h) {
  return h.state.haul.ships.map(ship => {
    const at = entityLocalPointToWorld(h.core, ship), { pos } = h.body(ship.id);
    assert.equal(pos.y, 0);
    return Math.hypot(pos.x - at.x, pos.z - at.z);
  });
}

/** The haul is one native body: a circle for the core and one for each ship, and no ship has a body. */
function oneBody(h, core = h.core) {
  const record = h.native(core);
  assert.equal(record.colliders.length, 1 + h.state.haul.ships.length, 'one circle each');
  assert.ok(record.colliders.every(collider => collider.shapeType() === 0), 'and they are circles');
  for (const wreck of h.aboard()) {
    assert.equal(h.native(wreck), undefined, 'a ship aboard has no body of its own');
    assert.equal(wreck.physicsBody, false);
    assert.equal(wreck.collides, false);
  }
}

test('three ships you break in one swing climb onto the crate and stay in their seats', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }));
  let line = null;
  swing(h, () => h.state.haul.ships.length === 3, { each: () => {
    line ??= h.state.player.tether.attachmentId;
    assert.equal(h.state.player.tether.attachmentId, line, 'it is the same Rope all the way');
  } });
  h.step(); // the solver takes the new shape on its next step
  assert.ok(line);
  oneBody(h);
  assert.equal(h.core.pos.y, 0);
  assert.equal(h.core.mass, 11.75);

  assert.deepEqual(h.grew.map(p => [p.count, p.word, p.victimId]),
    [[1, '', h.wasps[0].id], [2, '', h.wasps[1].id], [3, 'LITTERING', h.wasps[2].id]]);
  for (const [i, event] of h.grew.entries()) {
    const kill = h.kills.find(k => k.id === h.wasps[i].id);
    assert.ok(event.tick - kill.tick <= 1, 'aboard as it breaks');
    assert.equal(event.memberId, h.state.haul.ships[i].id);
    assert.ok(Math.abs(Math.hypot(event.dirX, event.dirZ) - 1) < 1e-9);
    assert.ok(event.lumpRadius > event.radius + h.core.radius * HAUL.seatGap);
    assert.ok(Object.values(event).every(v => typeof v === 'number' || typeof v === 'string'), 'plain values');
  }

  h.run(HAUL.seatEaseTicks);
  let worst = 0;
  h.run(120, () => { worst = Math.max(worst, ...offSeat(h)); });
  t.diagnostic(`furthest from its seat in 120 ticks of swinging: ${worst.toFixed(3)} WU, turning ${h.core.angVel.toFixed(2)} rad/s`);
  assert.equal(h.state.haul.ships.length, 3);
  assert.ok(worst < 0.5);
  assert.equal(h.state.player.tether.attachmentId, line);
  oneBody(h);
  for (const wreck of h.aboard()) assert.equal(isAttachable(wreck, h.pilot.id, h.state), false, 'F cannot take one off the pile');
});

test('F puts every ship down where it is, each with a body on the next step', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }));
  swing(h, () => h.state.haul.ships.length === 3);
  const ships = h.aboard();
  // The end of a round puts a clock on wrecks. It may not take one off the pile.
  ships[1].data.despawnAt = h.state.simTime + 0.5;
  h.run(60);
  assert.ok(ships.every(ship => ship.alive && ship._haul === 'aboard'));
  const places = ships.map(ship => ({ ...ship.pos })), flying = { ...h.core.vel };
  h.press(h.core);
  h.step();
  assert.equal(h.state.player.tether.active, false, 'F cuts the Rope');
  assert.deepEqual(h.dropped.map(p => p.count), [3]);
  assert.equal(h.state.haul.coreId, null);
  h.step();
  for (const [i, ship] of ships.entries()) {
    assert.equal(ship._haul, null);
    assert.ok(h.native(ship)?.spec.dynamic, 'the solver has it back');
    assert.ok(ship.collides);
    // Two steps of flight from where it sat, and no jump sideways as the body comes back.
    const moved = { x: ship.pos.x - places[i].x, z: ship.pos.z - places[i].z };
    assert.ok(Math.hypot(moved.x, moved.z) < speed(ship) * SIM_DT * 2 + 1.5, `ship ${i} jumped ${JSON.stringify(moved)}`);
  }
  assert.equal(h.core.mass, 10);
  assert.equal(h.native(h.core).spec.mass, 10);
  assert.ok(Math.hypot(h.core.vel.x - flying.x, h.core.vel.z - flying.z) < 0.2 * Math.hypot(flying.x, flying.z), 'the crate flies on');
  h.run(60);
  assert.equal(ships[1].alive, false, 'the clock runs on from where it stopped');
  assert.ok(ships[0].alive && ships[2].alive);
  assert.equal(h.state.haul.ships.length, 0);
});

test('F on the very tick a ship breaks takes that ship along', async t => {
  const ships = ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0]) });
  const dry = await boot(t, ships);
  swing(dry, () => !dry.wasps[0].alive);
  const broke = dry.kills[0].tick;
  const h = await boot(t, ships);
  swing(h, () => h.state.tick === broke - 1);
  h.press(h.core);
  h.step();
  assert.equal(h.wasps[0].alive, false);
  assert.equal(h.state.player.tether.active, false, 'the Rope went on that tick');
  assert.deepEqual(h.grew.map(p => p.count), [1]);
  assert.deepEqual(h.dropped.map(p => p.count), [1]);
  const wreck = h.body(h.grew[0].memberId);
  assert.ok(wreck.physicsBody && wreck.collides && !wreck._haul, 'and its wreck is a loose body again');
  h.run(10);
  assert.ok(wreck.alive && h.native(wreck), 'and the crate that flies on through it does not smash it');
});

test('a ship shot dead beside a haul that lies still sticks once it has lain there 20 ticks', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(100, 0, { x: 0, z: 0 }), wasp: enemy('wasp_swarmer', 100, -20) }));
  h.step();
  h.tap(h.core);
  h.wake();
  assert.equal(h.state.player.tether.targetId, h.core.id);
  const gap = Math.hypot(h.core.pos.x - h.wasp.pos.x, h.core.pos.z - h.wasp.pos.z) - h.core.radius - h.wasp.radius;
  t.diagnostic(`gap ${gap.toFixed(2)} WU, the haul moves at ${speed(h.core).toFixed(2)}`);
  assert.ok(gap < 1.5);
  h.shootDead(h.wasp);
  assert.equal(h.settled.length, 0, 'no wreck stands when the kill returns');
  for (let i = 0; i < 30 && !h.settled.length; i++) h.step();
  const wreck = h.body(h.settled[0].pieceIds[0]), stood = h.settled[0].tick;
  h.run(stood + 19 - h.state.tick);
  assert.ok(wreck.alive && !wreck._haul, 'not yet');
  h.run(2); // the shard it threw off pushed it against the crate
  assert.equal(wreck._haul, 'aboard');
  assert.equal(h.grew.length, 1);
  assert.equal(h.grew[0].victimId, null, 'nobody broke it with the haul');
  h.step();
  oneBody(h);

  // Let go and roped again at once: what came off stays off for two seconds.
  h.tap(h.core);
  const left = h.dropped[0].tick;
  h.run(20);
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.tap(h.core);
  assert.equal(h.state.player.tether.targetId, h.core.id);
  h.run(left + HAUL.returnWaitTicks - 1 - h.state.tick);
  assert.ok(wreck.alive && !wreck._haul && h.grew.length === 1);
  h.run(2);
  assert.equal(wreck._haul, 'aboard');
});

test('the wreck that carried a haul sticks to the next one, like the ships it carried', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(100, 60, { x: 0, z: 0 }), wasps: [enemy('wasp_swarmer', 90, -30), enemy('wasp_swarmer', 150, -30)] }));
  h.wake();
  for (const wasp of h.wasps) h.shootDead(wasp);
  h.run(HAUL.looseAgeTicks + 10);
  const [carrier, rider] = h.wasps.map(ship => h.body(h.settled.find(p => p.victimId === ship.id).pieceIds[0]));
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.tap(carrier);
  assert.equal(h.state.haul.coreId, carrier.id, 'a wreck on the Rope carries');
  assert.deepEqual(h.aboard(), [rider]);
  h.run(30);
  h.tap(carrier);
  const left = h.dropped[0].tick;
  assert.ok(!carrier._haul && !rider._haul);

  h.run(HAUL.returnWaitTicks - 20);
  h.tap(h.core);
  assert.equal(h.state.player.tether.targetId, h.core.id);
  h.run(left + HAUL.returnWaitTicks - 1 - h.state.tick);
  assert.ok(carrier.alive && rider.alive);
  assert.equal(h.state.haul.ships.length, 0, 'both stay off for two seconds');
  h.run(2);
  assert.deepEqual(h.state.haul.ships.map(ship => ship.id).sort(), [carrier.id, rider.id].sort());
  h.step();
  oneBody(h);
});

/** One ship aboard a crate that hangs still, and the arena's own code to run against it by hand. */
async function shipInAnOpenRoom(t, arenaId) {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(100, 0, { x: 0, z: 0 }), wasp: enemy('wasp_swarmer', 100, -20) }), { hall: false });
  h.step();
  h.tap(h.core);
  h.wake();
  h.shootDead(h.wasp);
  for (let i = 0; i < 60 && !h.state.haul.ships.length; i++) h.step();
  const [ship] = h.aboard();
  assert.ok(ship, 'the ship is aboard');
  h.run(HAUL.seatEaseTicks);
  h.state.run.arenaId = arenaId;
  const swallowed = [];
  h.bus.on('lagrange:swallowed', p => swallowed.push(p.id));
  const room = Object.assign(Object.create(survivalArena), {
    ctx: h.ctx, state: h.state, bus: h.bus, _toys: [], _installedAt: 0, _deferredFields: null });
  return { ...h, ship, room, swallowed };
}

test('the throat takes no ship off a haul that stays outside, and takes it once F has let it go', async t => {
  const h = await shipInAnOpenRoom(t, 'lagrange_crucible');
  // The ship is just inside the edge and the crate just outside.
  const x = h.ship.pos.x - h.core.pos.x, z = h.ship.pos.z - h.core.pos.z, d = Math.hypot(x, z);
  const inside = LAGRANGE_THROAT_RADIUS - d / 2;
  const at = { x: h.ship.pos.x + x / d * inside, z: h.ship.pos.z + z / d * inside };
  h.room._toys = [{ ...lagrangeInnerThroat(), center: at, pos: at, anvil: at }];
  const reach = body => Math.hypot(body.pos.x - at.x, body.pos.z - at.z) - LAGRANGE_THROAT_RADIUS;
  h.run(30, () => {
    assert.ok(reach(h.ship) < 0 && reach(h.core) > 0, 'one in and one out');
    h.room._tickToys(SIM_DT, h.state);
    assert.equal(h.ship.physicsBody, false, 'it is not given a body of its own');
  });
  assert.ok(h.ship.alive && h.ship._haul === 'aboard');
  assert.deepEqual(h.swallowed, []);
  h.tap(h.core);
  h.run(30, () => h.room._tickToys(SIM_DT, h.state));
  assert.deepEqual(h.swallowed, [h.ship.id], 'the same throat, once the ship is loose');
});

test('the edge of an open room turns loose wrecks back and leaves the ships aboard to the haul', async t => {
  const h = await shipInAnOpenRoom(t, 'cryo_drift');
  const level = ensureSwarmSpaceLevel(h.state);
  level.at = { x: h.ship.pos.x + 5000, z: h.ship.pos.z }; // all of this is outside it now
  while (h.state.tick % 15) h.step();
  h.room._containSpace(h.state, SIM_DT);
  assert.equal(consumePhysicsCommand(h.ship), null, 'no push waits for a body it does not have');
  h.tap(h.core);
  while (h.state.tick % 15) h.step();
  h.room._containSpace(h.state, SIM_DT);
  assert.ok(consumePhysicsCommand(h.ship)?.impulses.length, 'it is turned back once it is loose');
});

test('asking what the Rope holds, every step, does not weigh the haul again', async t => {
  // readHaul adds up what is aboard into a new object. A yes or no needs neither.
  const h = await boot(t, ({ crate }) => ({ core: crate(100, 0, { x: 0, z: 0 }) }));
  h.step();
  h.tap(h.core);
  const now = h.state.haul;
  let weighed = 0;
  Object.defineProperty(h.state, 'haul', { configurable: true, get() { weighed++; return now; } });
  assert.equal(h.haul._ropeCore(h.state)?.id, h.core.id);
  assert.equal(weighed, 0);
  assert.equal(readHaul(h.state, h.core).coreMass, 10);
  assert.ok(weighed > 0, 'which is what this counts');
});

test('only the biggest piece of a hostile ship ever sticks', async t => {
  const h = await boot(t, ({ enemy, crate, wreck, rock }) => ({
    core: crate(170, -70, { x: 0, z: 120 }), broken: enemy('wasp_swarmer', 170, 0), shot: enemy('wasp_swarmer', 230, 60),
    drone: enemy('wasp_swarmer', 270, 0, undefined, { type: 'drone' }),
    boss: enemy('wasp_swarmer', 270, 90, undefined, { data: { boss: { id: 'champion' } } }),
    scenery: wreck(210, 110), rock: rock(250, -60) }));
  h.haul.law = { ...HAUL, climbRange: 4000 }; // everything that may stick will
  swing(h, () => !h.broken.alive);
  h.wake();
  for (const ship of [h.shot, h.drone, h.boss]) h.shootDead(ship);
  h.run(90);
  const [broken, shot] = [h.broken, h.shot].map(ship => h.settled.find(p => p.victimId === ship.id));
  const biggest = [broken, shot].map(p => p.pieceIds.reduce((a, b) => {
    const mass = id => h.state.haul.ships.find(ship => ship.id === id)?.ownMass ?? h.body(id)?.mass ?? 0;
    return mass(b) > mass(a) ? b : a;
  }));
  assert.deepEqual(h.state.haul.ships.map(ship => ship.id), biggest);
  const loose = h.state.entityList.filter(e => e.alive && !e._haul && (e.type === 'wreck' || e.type === 'asteroid'));
  t.diagnostic(`left lying: ${loose.map(e => `${e.type} ${e.mass.toFixed(1)}${e.data.arenaShardOf ? ' shard' : ''}`).join(', ')}`);
  assert.equal(broken.pieceIds.length, 2);
  assert.ok(loose.some(e => e.data.arenaShardOf), 'the shard of the shot one is still out there');
  assert.ok(loose.includes(h.scenery) && loose.includes(h.rock));
  for (const ship of [h.drone, h.boss]) for (const p of h.settled.filter(row => row.victimId === ship.id)) {
    assert.ok(p.pieceIds.every(id => !h.body(id)?._haul));
  }
});

test('a wreck out of reach stays put, and one within the climb range walks aboard', async t => {
  for (const climbRange of [0, 60]) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(100, 0, { x: 0, z: 0 }), wasp: enemy('wasp_swarmer', 100, 64) }));
    h.haul.law = { ...HAUL, climbRange };
    h.step();
    h.tap(h.core);
    h.wake();
    h.shootDead(h.wasp);
    for (let i = 0; i < 30 && !h.settled.length; i++) h.step();
    const wreck = h.body(h.settled[0].pieceIds[0]);
    h.run(19);
    const gap = Math.hypot(h.core.pos.x - wreck.pos.x, h.core.pos.z - wreck.pos.z) - h.core.radius - wreck.radius;
    t.diagnostic(`${gap.toFixed(1)} WU away with a reach of ${climbRange}`);
    assert.ok(gap > 40 && gap < 60);
    h.run(2);
    if (climbRange === 0) {
      h.run(40);
      assert.ok(!wreck._haul && h.grew.length === 0);
      continue;
    }
    assert.equal(wreck._haul, 'aboard');
    h.run(HAUL.seatEaseTicks);
    assert.ok(offSeat(h)[0] < 1e-6, 'on its seat six ticks later');
  }
});

test('eight ships aboard is a full haul, and the crate gets heavier up to six', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -110, { x: 0, z: 120 }), wasps: [158, 182].flatMap(x => wasps(enemy, [-40, -14, 12, 38, 64], x)), last: enemy('wasp_swarmer', 260, -60) }));
  h.wake();
  for (const wasp of h.wasps) h.shootDead(wasp);
  h.run(4);
  h.tap(h.core);
  assert.equal(h.state.player.tether.targetId, h.core.id);
  assert.equal(h.core.mass, 10);
  h.run(110);
  // One more dies well off to the side. Even within reach there is no room for it.
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.shootDead(h.last);
  h.run(HAUL.looseAgeTicks + 10);
  const spare = h.body(h.settled.find(p => p.victimId === h.last.id).pieceIds[0]);
  assert.ok(spare.alive && !spare._haul, 'the ninth does not stick');
  t.diagnostic(`aboard ${h.state.haul.ships.length} of ${h.settled.length}: ${h.grew.map(p => `${p.count}@${p.tick}=${p.mass.toFixed(2)}`).join(' ')}`);
  assert.equal(h.state.haul.ships.length, HAUL.cap);
  assert.deepEqual(h.grew.map(p => p.count), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([3, 6, 8].map(n => h.grew[n - 1].mass), [11.75, 13.5, 13.5]);
  assert.deepEqual(h.grew.filter(p => p.word).map(p => [p.count, p.word]), [[3, 'LITTERING'], [5, 'LARCENY'], [8, 'PIRACY']]);
  oneBody(h);
  assert.ok(Math.max(...offSeat(h)) < 1e-6);
  // With room again it climbs on, so it was the full haul that kept it off.
  h.aboard()[0].alive = false;
  h.run(2);
  assert.equal(spare._haul, 'aboard');
  assert.equal(h.state.haul.ships.length, HAUL.cap);
});

test('two Wasps aboard make a crate that breaks a Corsair', async t => {
  // A bare crate bounces off one: see the Corsair above.
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32]), corsair: enemy('corsair_raider', 170, 72) }));
  swing(h, () => !!h.met(h.core, h.corsair));
  assert.equal(h.corsair.alive, false);
  assert.deepEqual(h.grew.map(p => p.victimId), [...h.wasps, h.corsair].map(ship => ship.id));
});

test('a live Wasp on the Rope that is shot dead keeps its two ships on its wreck', async t => {
  const h = await boot(t, ({ enemy }) => ({ core: enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32]) }));
  swing(h, () => h.state.haul.ships.length === 2);
  const ships = h.aboard();
  h.run(75); // the grip shields a ship just caught
  assert.equal(h.native(h.core).colliders.filter(collider => collider.shapeType() === 0).length, 3);
  const were = ships.map(ship => ({ ...ship.pos }));
  h.shootDead(h.core, 200);
  h.step();
  const wreck = h.body(h.state.player.tether.targetId);
  assert.equal(wreck.type, 'wreck');
  assert.equal(h.state.haul.coreId, wreck.id);
  assert.deepEqual(h.aboard(), ships);
  for (const [i, ship] of ships.entries()) assert.ok(Math.hypot(ship.pos.x - were[i].x, ship.pos.z - were[i].z) < 12, 'nobody jumps');
  assert.equal(h.dropped.length, 0);
  h.step();
  oneBody(h, wreck);
  h.run(60);
  assert.deepEqual(h.aboard(), ships);
  h.core = wreck;
  assert.ok(Math.max(...offSeat(h)) < 1e-6);
});

test('the end of a run and a new room put the haul down', async t => {
  for (const event of ['run:ended', 'sector:enter', 'run:started', 'game:new']) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0]) }));
    swing(h, () => h.state.haul.ships.length === 1);
    const [ship] = h.aboard();
    h.bus.emit(event, {});
    assert.equal(h.state.haul.coreId, null, event);
    assert.ok(ship.physicsBody && ship.collides && !ship._haul && !h.core._haul);
    assert.deepEqual(h.dropped.map(p => p.count), [1]);
  }
});

test('with no hall floor a broken ship climbs aboard the same way', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0]) }), { hall: false });
  swing(h, () => h.state.haul.ships.length === 1);
  h.run(120);
  oneBody(h);
  assert.ok(offSeat(h)[0] < 1e-6);
  h.press(h.core);
  h.step();
  h.step();
  assert.ok(h.native(h.body(h.grew[0].memberId)));
});

test('the same seed flies the same haul', async t => {
  const fly = async () => {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }));
    swing(h, () => h.state.haul.ships.length === 3);
    h.run(90);
    h.tap(h.core);
    h.run(60);
    return JSON.stringify([h.grew, h.dropped, h.state.entityList.map(e => [e.id, e.pos.x, e.pos.z, e.rot, e.vel.x, e.vel.z, e.mass])]);
  };
  assert.equal(await fly(), await fly());
});

test('the live Swarm run carries the haul, after the solver and the Rope, and Adventure does not', () => {
  assert.ok(systemRunsInMode('haul', 'swarm') && !systemRunsInMode('haul', 'flight'));
  for (const nodeSafeOnly of [false, true]) {
    const order = getAuthoritativeUpdateOrder('production', { nodeSafeOnly });
    assert.ok(order.indexOf('haul') > order.indexOf('physics') && order.indexOf('haul') > order.indexOf('tetherGameplay'));
  }
});

test('outside Swarm nothing sticks', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0]) }), { ruleset: null });
  h.haul.law = { ...HAUL, climbRange: 4000 };
  swing(h, () => !!h.met(h.core, h.wasps[0]), { limit: 60 });
  h.wake();
  if (h.wasps[0].alive) h.shootDead(h.wasps[0]);
  h.run(60);
  assert.ok(h.state.entityList.some(e => e.alive && e.type === 'wreck'), 'a wreck lies there');
  assert.equal(h.grew.length, 0);
  assert.equal(h.state.haul.coreId, null);
});

test('the seat rules', () => {
  // The first ship sits on the side it hit; one that hits the same side finds the nearest gap beside it.
  const first = haulSeat({ angle: 0, radius: 12, coreRadius: 7, seats: [] });
  assert.deepEqual([first.x, first.z, first.distance], [0.8 * 19, 0, 0.8 * 19]);
  const seats = [{ ...first, radius: 12 }];
  while (seats.length < HAUL.cap) seats.push({ ...haulSeat({ angle: 0, radius: 12, coreRadius: 7, seats }), radius: 12 });
  for (const [i, a] of seats.entries()) {
    assert.ok(Math.hypot(a.x, a.z) >= 0.8 * 19 - 1e-6);
    for (const b of seats.slice(0, i)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.8 * 24 - 1e-6);
  }
  assert.deepEqual([0, 3, 6, 9].map(n => haulFeltMass(10, 18, n)), [10, 11.75, 13.5, 13.5]);
  assert.equal(haulFeltMass(60, 18, 6), 60, 'a heavy core gets no heavier');
  assert.deepEqual([2, 3, 4, 5, 8, 12].map(haulWordAt), ['', 'LITTERING', '', 'LARCENY', 'PIRACY', 'ACT OF GOD']);
  assert.ok(haulTouches({ gap: 2, closing: 0, dt: SIM_DT }) && !haulTouches({ gap: 2.1, closing: 0, dt: SIM_DT }));
  assert.ok(haulTouches({ gap: 3.9, closing: 120, dt: SIM_DT }) && haulTouches({ gap: 55, closing: 0, dt: SIM_DT, climbRange: 60 }));
});

// ---- what knocks ships off, and what stops on them ----------------------------------------------

// The hall's gatehouse wall lies straight across the haul's way, 100 WU past the pilot.
const BY_THE_WALL = { walls: true, from: { x: -530, z: -190 } };
const PACK = { 3: [[157, -60], [183, -60], [170, -34]], 5: [[157, -60], [183, -60], [157, -34], [183, -34], [170, -8]] };

/** A swing through `count` Wasps that stand in the crate's way: each one breaks on it and climbs on. */
async function load(t, count, { wave = 1, ...where } = {}, more = () => ({})) {
  const h = await boot(t, ({ enemy, crate, ...spawn }) => ({ core: crate(170, -110, { x: 0, z: 120 }),
    wasps: PACK[count].map(([x, z]) => enemy('wasp_swarmer', x, z)), ...more({ enemy, crate, ...spawn }) }), where);
  h.state.run.wave = wave;
  swing(h, () => h.state.haul.ships.length === count);
  assert.deepEqual(h.grew.map(p => p.victimId).sort(), h.wasps.map(ship => ship.id).sort(), 'broken on the haul');
  h.run(HAUL.seatEaseTicks);
  return h;
}

/** Send the haul off at exactly this velocity, whatever it weighs. */
function drive(h, x, z) {
  const { mass } = h.core.physicsBody;
  queuePhysicsImpulse(h.core, { x: (x - h.core.vel.x) * mass, y: 0, z: (z - h.core.vel.z) * mass });
}

/** Send it straight at `body`. */
function driveAt(h, body, speed) {
  const x = body.pos.x - h.core.pos.x, z = body.pos.z - h.core.pos.z, d = Math.hypot(x, z);
  drive(h, speed * x / d, speed * z / d);
}

/** Step until the haul has met `other`, or without one a wall, and return that contact. */
function meet(h, other = null, limit = 120) {
  const from = h.state.tick;
  const is = id => (other ? id === other.id : h.body(id)?.type === 'station');
  const found = () => h.hits.find(hit => hit.tick > from
    && ((hit.a === h.core.id && is(hit.b)) || (hit.b === h.core.id && is(hit.a))));
  for (let i = 0; i < limit && !found(); i++) h.step();
  assert.ok(found(), 'the haul gets there');
  return found();
}
const seatOut = ship => Math.hypot(ship.x, ship.z);
const ids = ships => ships.map(ship => ship.id).sort();
const lies = ship => ship.alive && !ship._haul && !!ship.physicsBody && ship.collides;

/** The ships aboard in the order a knock takes them: furthest out first, the newest of two alike. */
const outermost = h => h.state.haul.ships.map((ship, i) => ({ ship, i }))
  .sort((a, b) => (Math.abs(seatOut(b.ship) - seatOut(a.ship)) > 1e-6 ? seatOut(b.ship) - seatOut(a.ship) : b.i - a.i))
  .map(row => h.body(row.ship.id));

test('a wall met at 100 takes the three outermost ships off, and at 80 none', async t => {
  for (const speedIn of [80, 100]) {
    const h = await load(t, 5, BY_THE_WALL, ({ enemy }) => ({ bruiser: enemy('bruiser_brawler', 240, 62) }));
    const all = outermost(h);
    drive(h, 0, speedIn);
    const hit = meet(h);
    assert.ok(Math.abs(hit.closing - speedIn) < 1, `${hit.closing} WU/s in`);
    if (speedIn === 80) {
      h.run(30);
      assert.deepEqual([h.shed.length, h.state.haul.ships.length], [0, 5]);
      continue;
    }
    const off = all.slice(0, 3), kept = all.slice(3);
    assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.tick]), [[3, 'wall', hit.tick]]);
    assert.deepEqual(ids(h.aboard()), ids(kept), 'the two nearest stay');
    assert.ok(off.every(lies));
    assert.ok(Math.abs(h.shed[0].z - h.start.z - 100) < 3 && Math.abs(h.shed[0].x - h.core.pos.x) < 40, 'told where it hit');
    assert.ok(Math.abs(h.shed[0].lumpRadius - Math.max(...h.state.haul.ships.map(ship => seatOut(ship) + ship.radius))) < 1e-9);
    assert.ok(off.every(ship => ship.data.lastThrowerId === h.pilot.id), 'still the pilot who threw them');
    h.step();
    oneBody(h);

    // What came off lies between the haul and the wall, so the next big thing it meets is the Bruiser.
    drive(h, 150, 0);
    const again = meet(h, h.bruiser);
    t.diagnostic(`met again ${again.tick - hit.tick} ticks later at ${again.closing.toFixed(1)}`);
    assert.ok(again.closing > HAUL.knockSpeed && again.tick - hit.tick < HAUL.knockWaitTicks / 2);
    h.run(HAUL.knockWaitTicks);
    assert.equal(h.shed.length, 1, 'it takes nothing more so soon after');
    assert.ok(off.every(lies), 'and what came off lies there whole');
  }
});

test('the knock that takes the last ship leaves the crate as it was, still on the Rope', async t => {
  const h = await load(t, 3, BY_THE_WALL);
  const line = h.state.player.tether.attachmentId, ships = h.aboard();
  drive(h, 0, 100);
  meet(h);
  assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.lumpRadius]), [[3, 'wall', h.core.radius]]);
  assert.equal(h.state.haul.coreId, null);
  h.run(HAUL.partTicks);
  assert.equal(h.dropped.length, 0, 'nobody let go');
  assert.ok(ships.every(lies));
  assert.deepEqual([h.core.mass, h.native(h.core).spec.mass, h.native(h.core).colliders.length], [10, 10, 1]);
  assert.ok(h.state.player.tether.active && h.state.player.tether.attachmentId === line);
  // Its own body carries ships again once their wait is over.
  h.run(HAUL.returnWaitTicks);
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.run(2);
  assert.equal(h.state.haul.ships.length, 3);
  h.step();
  oneBody(h);
});

test('a Bruiser or a boss met at over 100 knocks three off, and a loose rock none', async t => {
  const things = {
    ship: ({ enemy }) => enemy('bruiser_brawler', 170, 75),
    boss: ({ enemy }) => enemy('wasp_swarmer', 170, 75, undefined, { data: { boss: { id: 'champion' } } }),
    none: ({ rock }) => rock(170, 75),
  };
  for (const [cause, put] of Object.entries(things)) {
    // A loose rock in the hall lies on the deck, under the haul. With no floor the two are level.
    const h = await load(t, 5, { hall: cause !== 'none' }, spawn => ({ thing: put(spawn) }));
    if (cause === 'boss') h.thing.hull = h.thing.hullMax = 5000; // as light as any Wasp, and it lives
    const off = outermost(h).slice(0, 3);
    drive(h, 0, 120);
    const hit = meet(h, h.thing);
    t.diagnostic(`${h.thing.type} of ${h.thing.mass}: ${hit.closing.toFixed(1)} WU/s in, out at ${speed(h.core).toFixed(1)}`);
    assert.ok(hit.closing > 100);
    h.run(3);
    assert.deepEqual(h.shed.map(p => [p.count, p.cause]), cause === 'none' ? [] : [[3, cause]]);
    assert.equal(h.state.haul.ships.length, cause === 'none' ? 5 : 2);
    if (cause === 'none') continue;
    h.run(HAUL.partTicks);
    assert.ok(off.every(lies), 'and the three lie there whole');
  }
});

/** The start press over the haul, one tick before its stroke, worked by the arena's own code. */
function startPress(h) {
  const toys = planFoundryToys({ phase: 'idle', at: h.plan.at, lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4, hall: h.plan });
  const ram = toys.find(toy => toy.ram === true);
  const room = Object.assign(Object.create(survivalArena), { ctx: h.ctx, state: h.state, bus: h.bus, _toys: [ram], _installedAt: 0,
    _deferredFields: [], _hall: { hall: h.plan, machineStartedAt: h.state.simTime - ram.firstWarningDelayS - ram.cycle.warningS + SIM_DT } });
  // The room runs before the solver, as it does in the live order.
  return { ram, strokeTicks: Math.round(ram.cycle.surgeS / SIM_DT), stroke: () => { room._tickToys(SIM_DT, h.state); h.step(); } };
}

/** A wreck, or a living Wasp, on the Rope that has broken `count` more, brought to a stop. */
async function stillHaul(t, count, { wave = 1, alive = false, ...where } = {}, more = () => ({})) {
  const h = await boot(t, spawn => ({ core: alive ? spawn.enemy('wasp_swarmer', 170, -110) : spawn.wreck(170, -110),
    wasps: PACK[5].slice(0, count).map(([x, z]) => spawn.enemy('wasp_swarmer', count === 1 ? 170 : x, z)), ...more(spawn) }), where);
  h.state.run.wave = wave;
  h.wake();
  h.tap(h.core);
  assert.equal(h.state.player.tether.targetId, h.core.id);
  for (let i = 0; i < 200 && h.state.haul.ships.length < count; i++) {
    if (speed(h.core) < 110) drive(h, 170 + h.start.x - h.core.pos.x, 120);
    h.step();
  }
  assert.deepEqual(h.grew.map(p => p.victimId).sort(), ids(h.wasps), 'broken on the haul');
  h.run(HAUL.seatEaseTicks);
  drive(h, 0, 0);
  if (alive) h.run(GRIP_GRACE_TICKS); // the grip shields a ship just caught
  h.step();
  return h;
}

test('held under the start press a haul loses three on the stroke, and the press spares what carries it', async t => {
  for (const [count, alive, z, wave] of [[5, false, 200, 2], [1, true, 230, 3]]) {
    const h = await stillHaul(t, count, { wave, alive, from: { x: -170, z } });
    const { ram, stroke, strokeTicks } = startPress(h);
    assert.ok(Math.hypot(h.core.pos.x - ram.anvil.x, h.core.pos.z - ram.anvil.z) < 10, 'it hangs over the anvil');
    recordImpulseProvenance(h.core, PULLED(h));
    const line = h.state.player.tether.attachmentId, all = outermost(h);
    for (let i = 0; i < strokeTicks + 10; i++) stroke();
    t.diagnostic(`a stroke of ${strokeTicks} ticks: ${JSON.stringify(h.shed)}`);
    assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.x, p.z]), [[Math.min(count, 3), 'machine', ram.anvil.x, ram.anvil.z]]);
    assert.deepEqual(ids(h.aboard()), ids(all.slice(3)));
    if (wave === 3) {
      assert.equal(h.lost.length, 1, 'from round 3 a machine takes them for good too');
      assert.ok(!all[0].alive);
    } else assert.ok(all.slice(0, 3).every(lies));
    assert.ok(h.core.alive);
    assert.ok(h.state.player.tether.active && h.state.player.tether.attachmentId === line, 'and it never left the Rope');
  }
});
// The press only bites a ship the pilot has moved, and a haul that hangs still was moved a while ago.
const PULLED = h => ({ actorId: h.pilot.id, tag: 'massline_whip', appliedTick: h.state.tick, magnitude: 900 });

test('the same stroke still flattens a Wasp with nothing aboard and breaks a wreck that is no haul', async t => {
  const wasp = await stillHaul(t, 0, { alive: true, from: { x: -170, z: 280 } });
  recordImpulseProvenance(wasp.core, PULLED(wasp));
  const wreck = await boot(t, spawn => ({ core: spawn.wreck(170, -110) }), { from: { x: -170, z: 280 } });
  wreck.wake();
  for (const h of [wasp, wreck]) {
    const { ram, stroke, strokeTicks } = startPress(h);
    assert.ok(Math.hypot(h.core.pos.x - ram.anvil.x, h.core.pos.z - ram.anvil.z) < 10);
    assert.equal(breakupConsumed(h.core), false);
    for (let i = 0; i < strokeTicks; i++) stroke();
  }
  assert.equal(wasp.core.alive, false);
  assert.equal(breakupConsumed(wreck.core), true);
  assert.ok(Math.abs(wreck.core.pos.x - wreck.start.x - 170) > 5, 'and thrown aside');
});

test('ships let go together do not break each other, although their seats overlap', async t => {
  for (const flying of [0, 150]) {
    const h = await load(t, 5);
    const ships = h.aboard();
    drive(h, 0, flying);
    h.step();
    h.tap(h.core);
    assert.deepEqual(h.dropped.map(p => p.count), [5]);
    h.run(30);
    const lot = [h.core, ...ships].map(body => body.id);
    const between = h.hits.filter(hit => hit.tick >= h.dropped[0].tick && lot.includes(hit.a) && lot.includes(hit.b));
    t.diagnostic(`let go at ${flying}: ${between.length} contacts between them, the hardest at ${Math.max(...between.map(hit => hit.closing)).toFixed(1)}`);
    assert.ok(between.length > 0, 'they do touch');
    assert.ok(ships.every(lies));
  }
});

/** Fire one round from `from` through `through`, as a gun of `owner` does. Returns what it struck. */
function shoot(h, owner, from, through) {
  const x = through.x - from.x, z = through.z - from.z, d = Math.hypot(x, z);
  const struck = [];
  const off = h.bus.on('projectile:hit', p => struck.push(p.targetId));
  const round = h.spawn({ type: 'projectile', team: owner.team, ownerId: owner.id, radius: 1, ttl: 5, collides: true,
    pos: { x: from.x, z: from.z }, vel: { x: 600 * x / d, z: 600 * z / d }, data: { kind: 'bullet', damage: 12, damageType: 'kinetic' } });
  for (let i = 0; i < 60 && round.alive; i++) h.step();
  off();
  return struck;
}

/** The point on the ship aboard furthest from the core, a little inside its hull, and a place `far` behind it. */
function behindTheShip(h, far) {
  const [ship] = h.aboard();
  const out = Math.hypot(ship.pos.x - h.core.pos.x, ship.pos.z - h.core.pos.z), k = 1 + 0.4 * ship.radius / out;
  const mark = { x: h.core.pos.x + k * (ship.pos.x - h.core.pos.x), z: h.core.pos.z + k * (ship.pos.z - h.core.pos.z) };
  const x = mark.x - h.pilot.pos.x, z = mark.z - h.pilot.pos.z, d = Math.hypot(x, z);
  const clear = Math.abs((h.core.pos.x - h.pilot.pos.x) * z - (h.core.pos.z - h.pilot.pos.z) * x) / d;
  assert.ok(clear > h.core.radius + 1, `the line from the pilot misses the core (${clear})`);
  return { ship, mark, muzzle: { x: mark.x + far * x / d, z: mark.z + far * z / d } };
}

test('ten shots at the pilot stop on the ship that hangs in between, and the pilot shoots through it', async t => {
  let kit = null;
  const h = await stillHaul(t, 1, {}, spawn => { kit = spawn; return { gunner: spawn.enemy('reaver_pirate', 460, 220) }; });
  const { ship, mark, muzzle } = behindTheShip(h, 90);
  const { hull, shield } = h.pilot;
  for (let i = 0; i < 10; i++) assert.deepEqual(shoot(h, h.gunner, muzzle, h.pilot.pos), [h.core.id], 'it stops on the haul');
  assert.deepEqual([h.pilot.hull, h.pilot.shield], [hull, shield]);
  assert.ok(h.core.alive && ship.alive && ship._haul === 'aboard');
  assert.equal(h.shed.length, 0, 'and none of it comes off');

  // The pilot's own go through the pile, by way of the ship and by way of the core.
  const beyond = kit.enemy('reaver_pirate', muzzle.x - h.start.x, muzzle.z - h.start.z);
  h.step();
  for (const through of [mark, h.core.pos]) {
    const x = through.x - h.pilot.pos.x, z = through.z - h.pilot.pos.z;
    const nose = { x: h.pilot.pos.x, z: h.pilot.pos.z };
    const struck = shoot(h, h.pilot, nose, { x: nose.x + x, z: nose.z + z });
    assert.deepEqual(struck, through === mark ? [beyond.id] : []);
  }

  // The same shot reaches the pilot once the haul is let go.
  beyond.alive = false;
  h.tap(h.core);
  h.step();
  assert.deepEqual(shoot(h, h.gunner, muzzle, h.pilot.pos), [h.pilot.id]);
  assert.ok(h.pilot.shield + h.pilot.hull < shield + hull, 'and it hurts');
});

/** Harm sent as a blast sends it, or with `structural` as everything that breaks wrecks sends it. */
function hurt(h, body, structural) {
  const packet = scalarHitToDamagePacket({ damage: 50, damageType: 'kinetic', pos: { ...body.pos } });
  if (structural) packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true, structuralHull: true };
  h.ctx.registry.get('combat').kernel.routeDamage({ attackerId: null, targetId: body.id, packet, origin: { kind: 'explosion', id: 'bomb' } });
}

test('nothing else that hurts a wreck breaks one in a haul, and a living Wasp on the Rope is still shot', async t => {
  const h = await stillHaul(t, 1);
  const [ship] = h.aboard();
  for (const body of [h.core, ship]) for (const structural of [false, true]) hurt(h, body, structural);
  assert.ok(h.core.alive && ship.alive);
  h.tap(h.core);
  for (const body of [h.core, ship]) hurt(h, body, true);
  assert.ok(!h.core.alive && !ship.alive, 'let go, each is one point of hull again');

  const w = await stillHaul(t, 1, { alive: true });
  const { mark } = behindTheShip(w, 90);
  const left = () => w.core.hull + w.core.shield;
  const before = left();
  assert.deepEqual(shoot(w, w.pilot, w.pilot.pos, mark), [], 'past the core the pilot hits nothing');
  assert.equal(left(), before);
  assert.deepEqual(shoot(w, w.pilot, w.pilot.pos, w.core.pos), [w.core.id]);
  assert.ok(left() < before);
});

/** Listen to everything a kill can pay: score and stakes, a drop with anything in it, a named killer. */
function listenForPay(h) {
  const heard = [];
  h.bus.on('run:awardRequested', p => heard.push(p));
  h.bus.on('loot:drop', p => { if (p.credits > 0 || p.items?.length) heard.push(p); });
  h.bus.on('entity:killed', p => { if (p.killerId != null) heard.push(p); });
  return heard;
}

/** Fly the haul back at `ship`, slowly, until it is aboard again. Returns the tick it stuck. */
function fetch(h, ship) {
  for (let i = 0; i < 240 && ship._haul !== 'aboard'; i++) {
    if (i % 5 === 0) driveAt(h, ship, 45);
    h.step();
  }
  assert.equal(ship._haul, 'aboard', 'it sticks again');
  return h.state.tick;
}

test('from round 3 what the wall takes is gone for good, and pays nothing; before it, it can be picked up', async t => {
  for (const wave of [2, 3]) {
    const h = await load(t, 5, { ...BY_THE_WALL, wave });
    const all = outermost(h), off = all.slice(0, 3), kept = all.slice(3);
    drive(h, 0, 100);
    const hit = meet(h);
    assert.equal(h.shed[0].count, 3);
    const heard = listenForPay(h);
    h.run(HAUL.lostTicks - 1);
    assert.ok(off.every(lies), 'they hang there a moment either way');
    assert.equal(h.lost.length, 0);
    h.step();
    assert.deepEqual(ids(h.aboard()), ids(kept), 'and the two nearest stay aboard');
    if (wave === 3) {
      assert.ok(off.every(ship => !ship.alive));
      assert.deepEqual(h.lost.map(p => p.tick), Array(3).fill(hit.tick + HAUL.lostTicks));
      for (const ship of off) assert.ok(h.lost.some(p => Math.hypot(p.x - ship.pos.x, p.z - ship.pos.z) < 1 && p.radius === ship.radius));
      h.run(60);
      assert.equal(h.lost.length, 3);
      assert.deepEqual(heard, [], 'no Scrap, no score, no kill');
      assert.deepEqual(ids(h.aboard()), ids(kept));
      continue;
    }
    h.run(20);
    assert.ok(off.every(lies));
    const back = fetch(h, off[0]);
    t.diagnostic(`round 2: picked up again ${back - hit.tick} ticks after the wall`);
    assert.ok(back - hit.tick >= HAUL.returnWaitTicks);
    assert.equal(h.lost.length, 0);
  }
});

test('one that something else breaks first is told as lost once, and F in round 3 loses none', async t => {
  const h = await load(t, 5, { ...BY_THE_WALL, wave: 3 });
  const off = outermost(h).slice(0, 3);
  drive(h, 0, 100);
  const hit = meet(h);
  h.run(5);
  hurt(h, off[1], true);
  assert.equal(off[1].alive, false);
  h.step();
  assert.deepEqual(h.lost.map(p => p.tick), [h.state.tick]);
  h.run(HAUL.lostTicks + 10);
  assert.deepEqual(h.lost.map(p => p.tick - hit.tick), [6, HAUL.lostTicks, HAUL.lostTicks]);

  const free = await load(t, 5, { wave: 3 });
  const ships = free.aboard();
  drive(free, 0, 0);
  free.step();
  free.tap(free.core);
  free.run(HAUL.lostTicks + 10);
  assert.equal(free.lost.length, 0);
  assert.ok(ships.every(lies));
});

test('in round 3 a haul of three that bounces off a Reaver scatters, and can be gathered up again', async t => {
  const h = await load(t, 3, { wave: 3 }, ({ enemy }) => ({ reaver: enemy('reaver_pirate', 170, 90) }));
  const ships = h.aboard();
  drive(h, 0, 120);
  const hit = meet(h, h.reaver);
  t.diagnostic(`a Reaver of ${h.reaver.mass} met at ${hit.closing.toFixed(1)} WU/s`);
  assert.deepEqual(h.shed.map(p => [p.count, p.cause]), [[3, 'ship']]);
  h.run(HAUL.lostTicks + 10);
  assert.ok(ships.every(lies));
  assert.equal(h.lost.length, 0);
  assert.ok(h.reaver.alive, 'it was too big to break');
  // Bring the crate back over them, as the pilot would.
  h.reaver.alive = false;
  h.run(HAUL.returnWaitTicks - (h.state.tick - hit.tick) - 1);
  assert.equal(h.state.haul.ships.length, 0);
  const back = fetch(h, ships[0]);
  t.diagnostic(`picked up again ${back - hit.tick} ticks after the Reaver`);
});

test('a ship knocked off by a Reaver does not break on that same Reaver a moment later', async t => {
  // With a wreck on the Rope the shoved Reaver is still among what came off. Each of these three meets it again.
  for (const [speedIn, aside] of [[100, 8], [120, -8], [140, 0]]) {
    const h = await stillHaul(t, 3, { wave: 3 }, ({ enemy }) => ({
      reaver: enemy('reaver_pirate', 170 + aside, 110), bystander: enemy('reaver_pirate', 420, 300) }));
    const ships = h.aboard();
    drive(h, 0, speedIn);
    const hit = meet(h, h.reaver);
    assert.deepEqual(h.shed.map(p => [p.count, p.cause]), [[3, 'ship']]);
    const spared = [h.core, ...ships].map(body => [h.reaver, h.bystander].map(ship => haulNoHurt(h.state, body, ship)));
    h.run(HAUL.partTicks);
    const again = h.hits.find(c => c.tick > hit.tick && [c.a, c.b].includes(h.reaver.id) && ships.some(ship => [c.a, c.b].includes(ship.id)));
    t.diagnostic(`in at ${hit.closing.toFixed(1)}, met again ${again?.tick - hit.tick} ticks later at ${again?.closing.toFixed(1)}`);
    assert.ok(again?.closing > 30, 'fast enough to break a wreck');
    assert.ok(h.core.alive && ships.every(lies));
    assert.equal(h.lost.length, 0);
    assert.deepEqual(spared, Array(4).fill([true, false]), 'it is that one ship that cannot hurt them');
    assert.ok(!haulNoHurt(h.state, ships[0], h.reaver), 'and not for longer');
  }
});

test('a wall that kills the ship on the Rope still takes three, off the wreck the Rope keeps', async t => {
  const h = await stillHaul(t, 5, { ...BY_THE_WALL, wave: 3, alive: true });
  assert.equal(h.shed.length, 0);
  // Wall Splat: what the pilot has knocked dies on a wall. The knock is a Concussion round on the Wasp he
  // holds; weapons.js, which these tests do not run whole, delivers it.
  h.state.run.pilot = { points: {}, nodes: ['bruiser_wall_splat'], banked: 0, offer: null };
  h.core.hull = h.core.hullMax; // breaking five has worn it down, and the round hurts too
  const { impulsePerHit } = WEAPONS.find(weapon => weapon.id === 'wpn_concussion_cannon_m');
  const stop = h.bus.on('projectile:hit', p => applyProjectilePhysicalContact(h.ctx, { ...p, impulse: { magnitude: impulsePerHit } }));
  assert.deepEqual(shoot(h, h.pilot, h.pilot.pos, h.core.pos), [h.core.id]);
  stop();
  const all = outermost(h), off = all.slice(0, 3), kept = all.slice(3), line = h.state.player.tether.attachmentId;
  assert.ok(h.core.alive && all.length === 5);
  drive(h, 0, 120);
  const hit = meet(h);
  t.diagnostic(`${hit.closing.toFixed(1)} WU/s in`);
  assert.equal(h.core.alive, false, 'the wall kills it');
  const core = h.body(h.state.player.tether.targetId);
  assert.ok(core.type === 'wreck' && core.alive && h.state.player.tether.attachmentId === line, 'the Rope keeps its wreck');
  assert.equal(h.state.haul.coreId, core.id);
  assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.tick]), [[3, 'wall', hit.tick]]);
  h.run(HAUL.lostTicks);
  assert.equal(h.lost.length, 3, 'and in round 3 they are gone');
  assert.ok(off.every(ship => !ship.alive) && kept.every(ship => ship.alive));
  assert.deepEqual(ids(h.aboard()), ids(kept));
  h.step();
  oneBody(h, core);
});
