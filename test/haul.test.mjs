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
import { mines } from '../src/systems/mines.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { haul } from '../src/systems/haul.js';
import { dyingHull } from '../src/systems/dyingHull.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { lineHeads } from '../src/systems/lineHeads.js';
import { heroBeat } from '../src/systems/heroBeat.js';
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
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { HAUL, haulBurstAim, haulCarry, haulFeltMass, haulKnockTakes, haulLeavesGlass, haulMeets, haulOffGlass, haulSeat, haulTouches, haulWordAt, haulWordFor } from '../src/data/haul.js';
import { haulNoHurt, haulStrengthNow, readHaul, readHaulHit, thrownHaulBrokeWith } from '../src/combat/haulState.js';
import { entityLocalPointToWorld } from '../src/combat/geometry.js';
import { GRIP_GRACE_TICKS } from '../src/combat/heldBodyGrip.js';
import { readRecentImpulseProvenance, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { getAuthoritativeUpdateOrder } from '../src/runtime/authoritativeSystemManifest.js';
import { systemRunsInMode } from '../src/sim/schedule.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { LAGRANGE_THROAT_RADIUS, lagrangeInnerThroat } from '../src/systems/lagrangeCrucible.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { applyProjectilePhysicalContact } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { createFreightTalk } from '../src/ui/freightTalk.js';
import { FREIGHT_SAYINGS } from '../src/data/freightTalk.js';

/** `from` starts the pilot that far from the hall's own start; `walls` stands the hall's real plates; `ship` is what he flies.
 *  `also` is more systems of the live run, for the few tests that ask about them. */
async function boot(t, spawn, { ruleset = 'swarm', hall = ruleset === 'swarm', walls = false, from = null, ship = 'ship_kestrel', also = [] } = {}) {
  const sim = createSimulation({ seed: 4, systems: [...(walls ? [survivalArena] : []), input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul, heroBeat, ...also] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const pilot = sim.spawn(makeShipEntitySpec(ship, { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  const plan = hall ? ensureFoundryHall(state) : null;
  if (from) {
    start.x += from.x;
    start.z += from.z;
    Object.assign(pilot.pos, start);
    Object.assign(pilot.prevPos, start);
  }
  if (walls) registry.get('survivalArena')._materializeHall(plan);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }, { type = 'ship', rot = 0, data = {} } = {}) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    spec.type = type;
    spec.rot = rot;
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
  const rock = (x, z, vel = { x: 0, z: 0 }) => sim.spawn({ type: 'asteroid', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 9, mass: 30, hull: 40, hullMax: 40, physicsBody: { mass: 30, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  const bodies = spawn({ enemy, crate, wreck, rock });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  assert.equal(!!system._sg02._floorLaw, hall, hall ? 'flown over the hall floor' : 'flown with no floor');
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  // What the bus really carried. `note` is read inside the kill, as the wreck owners will read it.
  const hits = [], kills = [], pays = [], grew = [], dropped = [], settled = [], shed = [], lost = [];
  const launched = [], caught = [], bursts = [], beats = [];
  bus.on('haul:launched', p => launched.push({ ...p, tick: state.tick }));
  bus.on('haul:caught', p => caught.push({ ...p, tick: state.tick }));
  bus.on('haul:burst', p => bursts.push({ ...p, tick: state.tick }));
  bus.on('hero:beat', p => beats.push({ ...p, tick: state.tick }));
  bus.on('haul:grew', p => grew.push({ ...p, tick: state.tick, mass: state.entities.get(p.coreId).mass }));
  bus.on('haul:dropped', p => dropped.push({ ...p, tick: state.tick }));
  bus.on('wreck:settled', p => settled.push({ ...p, tick: state.tick }));
  bus.on('haul:shed', p => shed.push({ ...p, tick: state.tick }));
  bus.on('haul:lost', p => lost.push({ ...p, tick: state.tick }));
  bus.on('physics:impact', p => hits.push({ tick: p.tick, a: p.aId, b: p.bId, closing: p.preSolveClosingSpeed }));
  bus.on('entity:killed', p => {
    const generation = state.entities.get(p.id)?.occupantGeneration;
    kills.push({ id: p.id, tick: state.tick, killerId: p.killerId, mass: p.mass, generation, note: readHaulHit(state, p.id, generation) });
  });
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') pays.push(p); });
  const met = (a, b) => hits.find(h => (h.a === a.id && h.b === b.id) || (h.a === b.id && h.b === a.id));
  const press = (body, picked) => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    if (picked) Object.assign(point, { pickId: body.id, pickGeneration: body.occupantGeneration });
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  };
  // One touch of the reel with it: a catch left alone winds itself in (test/rope-swing-length.test.mjs),
  // and these swings are aimed along the line at the length it was caught at.
  const tap = (body, picked = false) => {
    press(body, picked);
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
  };
  /** The Rope breaks: nobody let go. */
  const snap = () => {
    registry.get('combat').kernel.attachments.breakAttachment(state.player.tether.attachmentId, 'overload', 'test_break');
    step();
    assert.equal(state.player.tether.active, false, 'the Rope is gone');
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
  return { state, bus, system, ctx: registry.ctx, haul: registry.get('haul'), pilot, start, plan, spawn: sim.spawn, step, run, tap, press, snap, wake, shootDead, met, native, body, aboard,
    hits, kills, pays, grew, dropped, settled, shed, lost, launched, caught, bursts, beats, ...bodies };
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
  assert.deepEqual(h.pays.map(p => p.causePhrase), ['Wrecking ball', 'Wrecking ball', 'Wrecking ball']);
  assert.ok(h.pays.every(p => p.roomPay > 1));
});

test('a rock is your ball too: a ship it breaks is not the arena\'s, nor the gun\'s that hit it just before', async t => {
  for (const letGo of [false, true]) {
    const h = await boot(t, ({ enemy, rock }) => ({
      core: rock(170, letGo ? -130 : -70, { x: 0, z: 120 }), wasp: enemy('wasp_swarmer', 170, letGo ? 62 : 0) }), { hall: false });
    const shoot = () => recordImpulseProvenance(h.wasp, { actorId: h.pilot.id, weaponId: 'wpn_autocannon_m',
      tag: 'weapon_hit', appliedTick: h.state.tick, deltaV: 1 });
    shoot();
    swing(h, () => (letGo ? h.core.pos.z - h.pilot.pos.z >= -14 : !h.wasp.alive));
    if (letGo) {
      h.tap(h.wasp);
      shoot();
      for (let i = 0; i < 100 && h.wasp.alive; i++) h.step();
    }
    assert.equal(h.wasp.alive, false);
    assert.deepEqual(h.pays.map(p => [p.causePhrase, p.roomPay]), [[letGo ? 'Thrown ball' : 'Wrecking ball', 2.5]]);
  }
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

test('a live Wasp on the Rope goes through four, and the halves it meets late take none of its speed', async t => {
  // A small ship that a haul on the Rope breaks stays whole. A Corsair parts, once two aboard can break it.
  const h = await boot(t, ({ enemy }) => ({
    core: enemy('wasp_swarmer', 170, -70, { x: 0, z: 120 }),
    row: [...wasps(enemy, [0, 32]), ...[72, 112].map(z => enemy('corsair_raider', 170, z))],
  }));
  // The haul flies through the loose half without a contact, so look for the two in the same place.
  const inside = [];
  let last = 0;
  swing(h, () => h.row.every(w => !w.alive), { each: () => {
    const now = speed(h.core), split = h.settled.find(p => p.pieceIds.length === 2), broke = split?.tick;
    const half = split?.pieceIds.map(h.body).find(piece => piece?.alive && !piece._haul);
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
    h.step(); // the speed it keeps comes back on the step after the contact
    assert.ok(speed(h.core) > HAUL.breakSpeed);
  }
});

test('the scrap of a ship you broke is solid to the haul again once it has got clear', async t => {
  for (const [wait, solid] of [[4, false], [HAUL.scrapTicks + 15, true]]) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -110, { x: 0, z: 120 }), wasps: wasps(enemy, [-40, -8]),
      corsair: enemy('corsair_raider', 170, 32) }), { hall: false });
    swing(h, () => h.state.haul.ships.length === 3);
    h.run(wait);
    const half = h.settled.find(p => p.victimId === h.corsair.id).pieceIds.map(h.body).find(piece => piece.alive && !piece._haul);
    // A charge cell from the kills can deflect the returning half before it reaches the crate.
    for (const body of h.state.entityList) if (body.data?.chargeCell) body.alive = false;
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

test('a Wasp, a Dart and a Lancer break on a small haul; a Corsair and a Bruiser are too big for it', async t => {
  for (const [kind, mass, breaks] of [['wasp_swarmer', 16, true], ['detonator_dart', 20, true], ['lancer_sniper', 24, true], ['corsair_raider', 36, false], ['bruiser_brawler', 150, false]]) {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), ship: enemy(kind, 170, 0) }));
    assert.equal(h.ship.mass, mass, `${kind} carries its Swarm mass`);
    assert.equal(h.native(h.ship).spec.mass, mass, `${kind} collides at its Swarm mass`);
    swing(h, () => !!h.met(h.core, h.ship), { limit: 60 });
    assert.ok(h.met(h.core, h.ship).closing > HAUL.breakSpeed);
    assert.equal(h.ship.alive, !breaks, `${kind} ${breaks ? 'breaks' : 'survives'}`);
    const note = readHaulHit(h.state, h.ship.id, h.ship.occupantGeneration) || h.kills.find(k => k.id === h.ship.id)?.note;
    assert.equal(note?.coreId ?? null, breaks ? h.core.id : null);
  }
});

test('the jaw from a real Maw split breaks a Corsair on the Rope and stops short of a Bruiser', async t => {
  const { createProductionCapitalBossEncounters } = await import('../src/systems/capitalBossRuntime.js');
  const { requireCapitalBossEncounter } = await import('../src/data/encounters/capital-boss.js');
  for (const [kind, mass, breaks] of [['corsair_raider', 36, true], ['bruiser_brawler', 150, false]]) {
    const h = await boot(t, ({ enemy }) => ({ ship: enemy(kind, 170, 0) }),
      { also: [createProductionCapitalBossEncounters()] });
    const fightId = 'swarm:w5:iron_maw';
    h.state.run.wave = 5;
    const boss = h.spawn({ type: 'ship', team: 1, pos: { x: h.start.x + 650, z: h.start.z },
      vel: { x: 0, z: 0 }, radius: 28, mass: 420, hull: 680, hullMax: 680, collides: true,
      data: { isCapitalBoss: true, scanLabel: "Dreadnought 'Iron Maw'" } });
    h.ctx.registry.get('capitalBossEncounters').start({
      encounterId: requireCapitalBossEncounter('capital_boss_hulk').id, fightId, bossId: boss.id, targetId: h.pilot.id,
    });
    h.ctx.registry.get('combat').kill(boss, h.pilot.id);
    const fight = h.state.capitalBossEncounters.fights[fightId];
    h.core = h.body(fight.swarmAmmoChunks[0]);
    assert.equal(h.core.data.fractureVisual.partId, 'maw_jaw');
    // Arrange the same incoming swing for both ships before the first physics step.
    h.state.run.wave = 6;
    Object.assign(h.core.pos, { x: h.start.x + 170, z: h.start.z - 46 });
    if (h.core.prevPos) Object.assign(h.core.prevPos, h.core.pos);
    Object.assign(h.core.vel, { x: 0, z: 54 });
    swing(h, () => !!h.met(h.core, h.ship), { limit: 60 });
    assert.equal(h.native(h.core).spec.mass, 40);
    assert.equal(h.ship.mass, mass);
    const { closing } = h.met(h.core, h.ship);
    assert.ok(Math.abs(closing - 50) <= 5, kind + ' closing at ' + closing);
    assert.equal(h.ship.alive, !breaks, kind);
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
    assert.deepEqual(h.pays.map(p => p.causePhrase), ['Thrown ball']);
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

test('a Rope that breaks puts every ship down where it is, each with a body on the next step', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }));
  swing(h, () => h.state.haul.ships.length === 3);
  const ships = h.aboard();
  // The end of a round puts a clock on wrecks. It may not take one off the pile.
  ships[1].data.despawnAt = h.state.simTime + 0.5;
  h.run(60);
  assert.ok(ships.every(ship => ship.alive && ship._haul === 'aboard'));
  const places = ships.map(ship => ({ ...ship.pos })), flying = { ...h.core.vel };
  h.snap();
  assert.deepEqual(h.dropped.map(p => p.count), [3]);
  assert.deepEqual([h.launched.length, h.state.haul.coreId, h.state.haulFlying], [0, null, null], 'nobody threw it');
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
  h.run(HAUL.flightTicks);
  assert.equal(h.bursts.length, 0);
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
  assert.deepEqual(h.launched.map(p => [p.count, p.coreId, p.tick]), [[1, h.core.id, broke]], 'and the ship goes with the crate');
  assert.ok(h.launched[0].speed > HAUL.breakSpeed, 'at the speed the break leaves it');
  h.run(3);
  t.diagnostic(`let go at ${h.launched[0].speed.toFixed(1)}, ${speed(h.core).toFixed(1)} WU/s three ticks later`);
  assert.ok(Math.abs(speed(h.core) - h.launched[0].speed) < 0.02 * h.launched[0].speed);
  const wreck = h.body(h.grew[0].memberId);
  assert.ok(wreck.alive && wreck._haul === 'aboard');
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

  // The Rope breaks and is thrown again at once: what came off stays off for two seconds.
  h.snap();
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
  h.snap();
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

test('the throat takes no ship off a haul that stays outside, and takes it once it is loose', async t => {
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
  h.snap();
  h.run(30, () => h.room._tickToys(SIM_DT, h.state));
  assert.deepEqual(h.swallowed, [h.ship.id], 'the same throat, once the ship is loose');
});

test('a haul fed to the star goes in whole, pays for all of it at once and leaves nothing half held', async t => {
  const h = await shipInAnOpenRoom(t, 'lagrange_crucible');
  const paid = [], at = { x: h.core.pos.x, z: h.core.pos.z };
  h.bus.on('lagrange:fed', p => paid.push(p.count));
  h.room._toys = [{ ...lagrangeInnerThroat(), center: at, pos: at, anvil: at }];
  h.run(30, () => h.room._tickToys(SIM_DT, h.state));
  assert.deepEqual(h.swallowed.sort(), [h.core.id, h.ship.id].sort());
  assert.equal(paid[0], 1, 'the ship aboard is paid as part of it');
  assert.ok(!h.state.haul.ships?.length && h.state.haul.coreId == null, 'the Rope holds no haul');
});

test('the edge of an open room turns loose wrecks back and leaves the ships aboard to the haul', async t => {
  const h = await shipInAnOpenRoom(t, 'cryo_drift');
  const level = ensureSwarmSpaceLevel(h.state);
  level.at = { x: h.ship.pos.x + 5000, z: h.ship.pos.z }; // all of this is outside it now
  while (h.state.tick % 15) h.step();
  h.room._containSpace(h.state, SIM_DT);
  assert.equal(consumePhysicsCommand(h.ship), null, 'no push waits for a body it does not have');
  h.snap();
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
    core: crate(170, -110, { x: 0, z: 120 }), small: wasps(enemy, [-40, -8]), broken: enemy('corsair_raider', 170, 32), shot: enemy('wasp_swarmer', 230, 60),
    drone: enemy('wasp_swarmer', 270, 0, undefined, { type: 'drone' }),
    boss: enemy('wasp_swarmer', 270, 90, undefined, { data: { boss: { id: 'champion' } } }),
    scenery: wreck(210, 110), rock: rock(250, -60) }));
  h.haul.law = { ...HAUL, climbRange: 4000 }; // everything that may stick will
  swing(h, () => !h.broken.alive);
  h.wake();
  for (const ship of [h.shot, h.drone, h.boss]) h.shootDead(ship);
  h.run(90);
  const settled = [...h.small, h.broken, h.shot].map(ship => h.settled.find(p => p.victimId === ship.id));
  const biggest = settled.map(p => p.pieceIds.reduce((a, b) => {
    const mass = id => h.state.haul.ships.find(ship => ship.id === id)?.ownMass ?? h.body(id)?.mass ?? 0;
    return mass(b) > mass(a) ? b : a;
  }));
  assert.deepEqual(h.state.haul.ships.map(ship => ship.id), biggest);
  const loose = h.state.entityList.filter(e => e.alive && !e._haul && (e.type === 'wreck' || e.type === 'asteroid'));
  t.diagnostic(`left lying: ${loose.map(e => `${e.type} ${e.mass.toFixed(1)}${e.data.arenaShardOf ? ' shard' : ''}`).join(', ')}`);
  assert.deepEqual(settled.map(p => p.pieceIds.length), [1, 1, 2, 1], 'the Corsair parts, a small ship leaves one wreck');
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
  for (let i = 0; i <= HAUL.flightTicks && !h.bursts.length; i++) h.step();
  assert.deepEqual(h.bursts.map(p => [p.count, p.reason]), [[1, 'glass']]);
  h.step();
  assert.ok(h.native(h.body(h.grew[0].memberId)));
});

test('the same seed flies the same haul', async t => {
  const fly = async () => {
    const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }));
    swing(h, () => h.state.haul.ships.length === 3);
    h.run(90);
    h.tap(h.core);
    h.run(HAUL.flightTicks + 30);
    assert.equal(h.bursts.length, 1);
    return JSON.stringify([h.grew, h.launched, h.bursts, h.state.entityList.map(e => [e.id, e.pos.x, e.pos.z, e.rot, e.vel.x, e.vel.z, e.mass])]);
  };
  assert.equal(await fly(), await fly());
});

test('the live Swarm run carries the haul, after the solver and the Rope, and Adventure does not', () => {
  assert.ok(systemRunsInMode('haul', 'swarm') && systemRunsInMode('haul', 'flight'));
  for (const nodeSafeOnly of [false, true]) {
    const order = getAuthoritativeUpdateOrder('production', { nodeSafeOnly });
    assert.ok(order.indexOf('haul') > order.indexOf('physics') && order.indexOf('haul') > order.indexOf('tetherGameplay'));
  }
});

test('outside Swarm the same ships stick, and no word is said', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32, 64]) }), { ruleset: null });
  swing(h, () => h.grew.length === 3);
  assert.deepEqual(h.grew.map(p => p.word), ['', '', '']);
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
const PACK = { 1: [[170, -60]], 2: [[157, -60], [183, -60]], 3: [[157, -60], [183, -60], [170, -34]], 5: [[157, -60], [183, -60], [157, -34], [183, -34], [170, -8]], 7: [[157, -60], [183, -60], [157, -34], [183, -34], [170, -8], [157, 18], [183, 18]] };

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

test('a wall met at 100 takes the outermost ship of five off, and at 80 none', async t => {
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
    const off = all.slice(0, 1), kept = all.slice(1);
    assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.tick]), [[1, 'wall', hit.tick]]);
    assert.deepEqual(ids(h.aboard()), ids(kept), 'the other four stay');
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
  const h = await load(t, 3, {}, ({ enemy }) => ({ thing: enemy('bruiser_brawler', 170, 75) }));
  const line = h.state.player.tether.attachmentId, ships = h.aboard();
  drive(h, 0, 120);
  meet(h, h.thing);
  assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.lumpRadius]), [[3, 'ship', h.core.radius]]);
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

test('a wall takes one ship for every three aboard, so it never strips a small haul; a boss still takes three', () => {
  assert.deepEqual([1, 2, 3, 5, 6, 8, 9, 40].map(count => haulKnockTakes('wall', count)), [0, 0, 1, 1, 2, 2, 3, 3]);
  for (const cause of ['machine', 'boss', 'ship']) assert.equal(haulKnockTakes(cause, 2), HAUL.knockCount);
});

test('a scrape along a wall leaves a haul of two whole, and says nothing', async t => {
  const h = await load(t, 3, BY_THE_WALL);
  const kept = outermost(h).slice(1);
  drive(h, 0, 100);
  meet(h);
  assert.deepEqual(h.shed.map(p => p.count), [1]);
  assert.deepEqual(ids(h.aboard()), ids(kept));
  h.run(HAUL.knockWaitTicks + 1);
  drive(h, 0, -60);
  h.run(20);
  drive(h, 0, 130);
  meet(h);
  h.run(3);
  assert.equal(h.shed.length, 1, 'nothing told');
  assert.deepEqual(ids(h.aboard()), ids(kept), 'both still aboard');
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

/** A wreck, or a living Wasp (or the kind that `alive` names), on the Rope that has broken `count` more, brought to a stop. */
async function stillHaul(t, count, { wave = 1, alive = false, pack = PACK[5], ...where } = {}, more = () => ({})) {
  const h = await boot(t, spawn => ({ core: alive ? spawn.enemy(alive === true ? 'wasp_swarmer' : alive, 170, -110) : spawn.wreck(170, -110),
    wasps: pack.slice(0, count).map(([x, z]) => spawn.enemy('wasp_swarmer', count === 1 ? 170 : x, z)), ...more(spawn) }), where);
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

test('ships that come off together do not break each other, although their seats overlap', async t => {
  for (const flying of [0, 150]) {
    const h = await load(t, 5);
    const ships = h.aboard();
    drive(h, 0, flying);
    h.step();
    h.snap();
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

  // The same shot reaches the pilot once the haul is gone.
  beyond.alive = false;
  h.snap();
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
  h.snap();
  for (const body of [h.core, ship]) hurt(h, body, true);
  assert.ok(!h.core.alive && !ship.alive, 'loose, each is one point of hull again');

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
    const all = outermost(h), off = all.slice(0, 1), kept = all.slice(1);
    drive(h, 0, 100);
    const hit = meet(h);
    assert.equal(h.shed[0].count, 1);
    const heard = listenForPay(h);
    h.run(HAUL.lostTicks - 1);
    assert.ok(off.every(lies), 'they hang there a moment either way');
    assert.equal(h.lost.length, 0);
    h.step();
    assert.deepEqual(ids(h.aboard()), ids(kept), 'and the other four stay aboard');
    if (wave === 3) {
      assert.ok(off.every(ship => !ship.alive));
      assert.deepEqual(h.lost.map(p => p.tick), [hit.tick + HAUL.lostTicks]);
      for (const ship of off) assert.ok(h.lost.some(p => Math.hypot(p.x - ship.pos.x, p.z - ship.pos.z) < 1 && p.radius === ship.radius));
      h.run(60);
      assert.equal(h.lost.length, 1);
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
  const [off] = outermost(h);
  drive(h, 0, 100);
  const hit = meet(h);
  h.run(5);
  hurt(h, off, true);
  assert.equal(off.alive, false);
  h.step();
  assert.deepEqual(h.lost.map(p => p.tick), [h.state.tick]);
  h.run(HAUL.lostTicks + 10);
  assert.deepEqual(h.lost.map(p => p.tick - hit.tick), [6]);

  const free = await load(t, 5, { wave: 3 });
  const ships = free.aboard();
  drive(free, 0, 0);
  free.step();
  free.tap(free.core);
  free.run(HAUL.flightTicks + HAUL.lostTicks + 10);
  assert.deepEqual([free.launched.length, free.bursts.length, free.lost.length], [1, 1, 0]);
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
  for (const [speedIn, aside] of [[140, 0], [160, 0], [160, 8]]) {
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
    assert.ok(h.core.alive && ships.every(lies), `incoming ${speedIn}, offset ${aside}, hit again after ${again.tick - hit.tick} ticks`);
    assert.equal(h.lost.length, 0);
    assert.deepEqual(spared, Array(4).fill([true, false]), 'it is that one ship that cannot hurt them');
    assert.equal(h.state.tick, hit.tick + HAUL.partTicks);
    for (const body of ships) {
      assert.ok(haulNoHurt(h.state, body, h.reaver), 'protected through the final contact step');
      assert.ok(!haulNoHurt(h.state, body, h.bystander), 'the next enemy can still break it');
    }
    h.step();
    assert.ok(ships.every(ship => !haulNoHurt(h.state, ship, h.reaver)), 'protection ends the very next step');
  }
});

/**
 * Wall Splat: what the pilot has knocked dies on a wall. The knock is a Concussion round on the Wasp he
 * holds; weapons.js, which these tests do not run whole, delivers it.
 */
function readyToSplat(h) {
  h.state.run.pilot = { points: {}, nodes: ['bruiser_wall_splat'], banked: 0, offer: null };
  h.core.hull = h.core.hullMax; // breaking the others has worn it down, and the round hurts too
  const { impulsePerHit } = WEAPONS.find(weapon => weapon.id === 'wpn_concussion_cannon_m');
  const stop = h.bus.on('projectile:hit', p => applyProjectilePhysicalContact(h.ctx, { ...p, impulse: { magnitude: impulsePerHit } }));
  assert.deepEqual(shoot(h, h.pilot, h.pilot.pos, h.core.pos), [h.core.id]);
  stop();
}

test('a wall that kills the ship on the Rope still takes one of five, off the wreck the Rope keeps', async t => {
  const h = await stillHaul(t, 5, { ...BY_THE_WALL, wave: 3, alive: true });
  assert.equal(h.shed.length, 0);
  readyToSplat(h);
  const all = h.aboard(), line = h.state.player.tether.attachmentId;
  // They hang from the wreck by the time the wall takes one, so who is furthest out is settled then.
  let off = null;
  const { _shed } = h.haul;
  h.haul._shed = state => { [off] = outermost(h); _shed.call(h.haul, state); };
  assert.ok(h.core.alive && all.length === 5);
  drive(h, 0, 120);
  const hit = meet(h);
  t.diagnostic(`${hit.closing.toFixed(1)} WU/s in`);
  assert.equal(h.core.alive, false, 'the wall kills it');
  const core = h.body(h.state.player.tether.targetId);
  assert.ok(core.type === 'wreck' && core.alive && h.state.player.tether.attachmentId === line, 'the Rope keeps its wreck');
  assert.equal(h.state.haul.coreId, core.id);
  assert.deepEqual(h.shed.map(p => [p.count, p.cause, p.tick]), [[1, 'wall', hit.tick]]);
  h.run(HAUL.lostTicks);
  assert.equal(h.lost.length, 1, 'and in round 3 it is gone');
  const kept = all.filter(ship => ship !== off);
  assert.ok(!off.alive && kept.every(ship => ship.alive) && kept.length === 4);
  assert.deepEqual(ids(h.aboard()), ids(kept));
  h.step();
  oneBody(h, core);
});

// ---- letting go -------------------------------------------------------------------------------------

/** Send the haul off at this velocity and let go of it with F, once it has that speed. */
function letGo(h, x, z) {
  drive(h, x, z);
  h.step();
  const ships = h.aboard(), before = h.launched.length;
  h.tap(h.core);
  assert.equal(h.launched.length, before + 1, 'F throws it');
  return ships;
}

/** Step until the haul in the air has burst, and return what was told. */
function burst(h, each = null) {
  const before = h.bursts.length;
  for (let i = 0; i < HAUL.flightTicks + 5 && h.bursts.length === before; i++) { h.step(); each?.(); }
  assert.equal(h.bursts.length, before + 1, 'it bursts');
  return h.bursts.at(-1);
}

const past = (h, body = h.core) => ({ x: body.pos.x - h.pilot.pos.x, z: body.pos.z - h.pilot.pos.z });

test('F throws all three as one body, at the speed they had and with their true weight', async t => {
  const h = await load(t, 3);
  const ships = h.aboard(), felt = h.core.mass;
  const own = 10 + h.state.haul.ships.reduce((sum, ship) => sum + ship.body.mass, 0);
  let was = 0;
  h.run(20, () => { was = speed(h.core); });
  h.press(h.core);
  h.step();
  assert.equal(h.state.player.tether.active, false);
  assert.deepEqual(h.launched.map(p => [p.count, p.coreId, p.coreGeneration]), [[3, h.core.id, h.core.occupantGeneration]]);
  const [launch] = h.launched;
  t.diagnostic(`${was.toFixed(2)} WU/s on the Rope, ${launch.speed.toFixed(2)} let go; it weighed ${felt} and weighs ${h.core.mass.toFixed(2)}`);
  assert.ok(Math.abs(launch.speed - was) < 0.01 * was);
  assert.ok(launch.radius > h.core.radius && Math.hypot(launch.x - h.core.pos.x, launch.z - h.core.pos.z) < 1e-9);
  assert.equal(h.state.haul.coreId, null, 'nothing is on the Rope');
  assert.equal(h.dropped.length, 0);
  assert.ok(Math.abs(h.core.mass - own) < 1e-9 && h.core.mass > 2 * felt);
  h.step();
  assert.ok(Math.abs(speed(h.core) - was) < 0.01 * was, `and it flies at ${speed(h.core)}`);
  const record = h.native(h.core);
  assert.deepEqual([record.spec.mass, record.colliders.length], [h.core.mass, 4], 'one body, with everyone in it');
  assert.ok(ships.every(ship => ship._haul === 'aboard' && ship.physicsBody === false));
  const { count, held, livingMass } = readHaul(h.state, h.core);
  assert.deepEqual([count, held], [3, false]);
  assert.ok(livingMass > 0);
  assert.equal(JSON.stringify(h.state).includes('haulFlying'), false, 'never saved or sent');
});

test('the pilot gets the same launch whatever hangs on the crate', async t => {
  // Both let go in the same place at the same speed: a heavier haul has slowed the pilot on the way there.
  const both = h => [h.pilot, h.core];
  let same = null;
  const launch = (h, reach) => {
    drive(h, 0, 0);
    queuePhysicsImpulse(h.pilot, { x: -h.pilot.vel.x * h.pilot.mass, y: 0, z: -h.pilot.vel.z * h.pilot.mass });
    h.run(2);
    const { x, z } = past(h), d = Math.hypot(x, z);
    // Straight across the line, so that it is taut.
    queuePhysicsImpulse(h.pilot, { x: (-z / d * 180 - x / d * 60) * h.pilot.mass, y: 0, z: (x / d * 180 - z / d * 60) * h.pilot.mass });
    for (let i = 0; i < 90 && h.state.player.tether.phase !== 'loaded'; i++) h.step();
    if (same) both(h).forEach((body, i) => { Object.assign(body.pos, same[i].pos); Object.assign(body.prevPos, same[i].pos); Object.assign(body.vel, same[i].vel); });
    else same = both(h).map(body => ({ pos: { ...body.pos }, vel: { ...body.vel } }));
    const cuts = [];
    h.bus.on('tether:cut', p => cuts.push(p.launchDv));
    const was = speed(h.pilot);
    h.tap(h.core);
    h.run(8); // the launch is spread over eight steps
    t.diagnostic(`${reach}: ${d.toFixed(1)} WU of line, ${was.toFixed(1)} WU/s, launched by ${cuts[0]?.toFixed(2)} to ${speed(h.pilot).toFixed(1)}`);
    assert.equal(cuts.length, 1);
    return { dv: cuts[0], now: speed(h.pilot) };
  };
  const loaded = await load(t, 3);
  const at = past(loaded);
  const bare = await boot(t, ({ crate }) => ({ core: crate(at.x, at.z, { x: 0, z: 0 }) }));
  bare.step();
  bare.tap(bare.core);
  const [a, b] = [launch(loaded, 'three aboard'), launch(bare, 'a bare crate')];
  // A quarter of the full launch: neither has swung.
  assert.ok(a.dv > 20 / 4 && a.dv <= 130 / 4);
  // The taut line still hauls in the step F is pressed, and it hauls a little harder on the heavier end.
  assert.ok(Math.abs(a.dv - b.dv) < 0.06 * b.dv, `${a.dv} against ${b.dv}`);
  assert.ok(Math.abs(a.now - b.now) < 0.08 * b.now, `${a.now} against ${b.now}`);
  assert.equal(loaded.launched.length, 1);
  assert.equal(bare.launched.length + bare.dropped.length, 0, 'a bare crate is no haul');
});

test('a haul sweeps armed mines with its outer wrecks and its thrown crate without losing ships', async t => {
  const h = await load(t, 5, { wave: 8, also: [mines] });
  const owner = h.ctx.registry.get('mines');
  const strikes = [], blasts = [];
  h.bus.on('mines:struck', p => strikes.push(p));
  h.bus.on('mines:detonated', p => blasts.push(p));
  const place = body => owner.placeMine({ pos: body.pos, ownerId: 'survival-arena', team: 1, armDelayS: 0 });
  drive(h, 0, 150);
  h.step();
  const seats = h.aboard();
  const laid = seats.slice(0, 3).map(w => place(w)).map(m => [m.id, m.occupantGeneration]);
  assert.ok(laid.every(([, gen]) => Number.isSafeInteger(gen)));
  h.step();
  assert.deepEqual(strikes.map(p => p.custody), ['line', 'line', 'line']);
  assert.ok(strikes.every(p => seats.some(w => w.id === p.bodyId)));
  const lives = events => events.map(p => [p.mineId, p.mineGeneration]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(lives(strikes), laid.sort((a, b) => a[0] - b[0]));
  assert.deepEqual(lives(blasts), lives(strikes));
  assert.deepEqual(ids(h.aboard()), ids(seats));
  letGo(h, 0, 150);
  place(h.core);
  h.step();
  assert.equal(strikes[3]?.bodyId, h.core.id);
  assert.equal(strikes[3].custody, 'throw');
  assert.deepEqual(blasts.map(p => p.damage), [0, 0, 0, 0]);
  assert.equal(h.state.haulFlying.ships.length, 5);
});

test('a dead Bruiser stuck to a thrown crate breaks a live Bruiser', async t => {
  const h = await boot(t, ({ crate, enemy }) => ({
    core: crate(130, 0, { x: 0, z: 0 }),
    first: enemy('bruiser_brawler', 130, -32),
    next: enemy('bruiser_brawler', 130, 95),
  }));
  h.state.run.wave = 6;
  h.wake();
  h.tap(h.core);
  h.shootDead(h.first, 100);
  for (let i = 0; i < 90 && !h.aboard().length; i++) h.step();
  assert.equal(h.aboard().length, 1);
  const [wreck] = h.aboard();
  assert.ok(haulStrengthNow(h.state, { coreMass: wreck.mass, livingMass: 0, held: false }) < h.next.mass,
    'that same wreck as the bare core would be too light');
  assert.ok(haulStrengthNow(h.state, readHaul(h.state, h.core)) < h.next.mass);
  let bowled = false;
  h.bus.on('entity:killed', e => {
    if (e.id === h.next.id) bowled = thrownHaulBrokeWith(h.state, h.next, 'bruiser_brawler');
  });
  driveAt(h, h.next, 180);
  h.step();
  h.tap(h.core);
  meet(h, h.next);
  h.run(3);
  assert.equal(h.next.alive, false);
  assert.ok(bowled, 'the kill knows which hull was aboard the thrown crate');
  assert.equal(h.kills.find(k => k.id === h.next.id)?.killerId, h.pilot.id);
});

test('three let go break a Reaver that the same three on the Rope do not', async t => {
  for (const thrown of [false, true]) {
    const h = await load(t, 3, {}, ({ enemy }) => ({ reaver: enemy('reaver_pirate', 170, 90) }));
    assert.equal(h.reaver.mass, 60);
    drive(h, 0, 150);
    if (thrown) { h.step(); h.tap(h.core); }
    const hit = meet(h, h.reaver);
    t.diagnostic(`${thrown ? 'thrown' : 'held'} into a Reaver at ${hit.closing.toFixed(1)} WU/s: ${h.reaver.alive ? 'it lives' : 'it breaks'}`);
    h.run(3);
    assert.equal(h.reaver.alive, !thrown);
    if (!thrown) continue;
    assert.equal(h.bursts.length, 0, 'what it can break does not burst it');
    assert.equal(h.kills.find(k => k.id === h.reaver.id).killerId, h.pilot.id);
    assert.equal(h.pays.at(-1).causePhrase, 'Thrown ball');
    assert.equal(h.state.haulFlying.ships.length, 3);
    assert.ok(speed(h.core) > 0.8 * hit.closing, 'and it flies on');
  }
});

test('a throw that hits pays the square of the dead ships aboard, each ship once in a run', async t => {
  // The crate and its dead ships, let go into a live Reaver.
  const thrown = async count => {
    const h = await load(t, count, {}, ({ enemy }) => ({ reaver: enemy('reaver_pirate', 170, 90) }));
    h.paid = [];
    h.bus.on('run:awardRequested', p => { if (p.reason === 'swarm:haul') h.paid.push([p.credits, p.score, p.wave]); });
    letGo(h, 0, 150);
    burst(h);
    h.run(HAUL.landTicks + 2);
    return h;
  };
  assert.deepEqual((await thrown(2)).paid, [], 'two are not worth a prize');
  assert.deepEqual((await thrown(5)).paid, [[75, 750, 1]]);
  const h = await thrown(3);
  assert.deepEqual(h.paid, [[27, 270, 1]], 'and it is told once, however many it hits');
  // The same three again pay nothing. With two new ones only the two count, which is too few.
  const { _spray: spray } = h.haul, keys = [...h.haul._paid];
  assert.equal(keys.length, 3);
  h.haul._pay(keys, 0, 0);
  h.haul._pay([...keys, '9001:1', '9002:1'], 0, 0);
  assert.equal(h.paid.length, 1);
  h.haul._pay([...keys, '9001:1', '9002:1', '9003:1'], 0, 0);
  assert.deepEqual(h.paid[1], [27, 270, 1], 'two that were too few are still good for a bigger throw');
  assert.equal(spray, null);
});

test('a throw that hits nobody pays nothing, and neither does a Rope that breaks', async t => {
  const h = await load(t, 3, BY_THE_WALL), paid = [];
  h.bus.on('haul:paid', p => paid.push(p));
  letGo(h, 0, 200);
  burst(h);
  h.run(HAUL.landTicks + 2);
  assert.deepEqual(paid, [], 'on a wall');
  // A ship of that burst that breaks somebody in time makes it a hit after all.
  const late = await load(t, 3, { ...BY_THE_WALL });
  late.bus.on('haul:paid', p => paid.push(p.count));
  letGo(late, 0, 200);
  burst(late);
  const ship = [...late.haul._spray.ships][0];
  late.bus.emit('entity:killed', { id: late.pilot.id, targetHostileToPlayer: true, impactorId: ship[0], impactorGeneration: ship[1] });
  assert.deepEqual(paid, [3]);
  const cut = await load(t, 3, {}, ({ enemy }) => ({ reaver: enemy('reaver_pirate', 170, 90) }));
  cut.bus.on('haul:paid', p => paid.push(p));
  drive(cut, 0, 150);
  cut.step();
  cut.snap();
  cut.run(90);
  assert.deepEqual(paid, [3]);
});

test('three let go into a wall at 200 burst on it once, and carry on into it', async t => {
  const h = await load(t, 3, BY_THE_WALL);
  const best = h.state.haul.best, ships = letGo(h, 0, 200);
  const flies = [];
  const p = burst(h, () => { if (!h.bursts.length) flies.push(Math.max(...[h.core, ...ships].map(body => Math.abs(body.pos.y)))); });
  assert.deepEqual([p.reason, p.count, p.word, p.onBoss, p.struck, p.coreId], ['wall', 3, 'LITTERING', false, 0, h.core.id]);
  assert.ok(Math.abs(p.speed - 200) < 4 && Math.abs(p.z - h.start.z - 100) < 3, 'told where it hit and how hard');
  const into = ships.map(ship => ship.vel.z);
  t.diagnostic(`burst at ${p.speed.toFixed(1)} WU/s; the ships go into the wall at ${into.map(v => v.toFixed(0)).join(', ')}, the crate comes off it at ${h.core.vel.z.toFixed(1)}`);
  assert.ok(into.every(v => v >= 0.6 * p.speed), 'each keeps at least 60% of its speed into the wall');
  for (const ship of ships) {
    const { actorId, weaponId, tag, appliedTick } = readRecentImpulseProvenance(ship, h.state.tick);
    assert.deepEqual([ship.data.lastThrowerId, actorId, weaponId, tag, appliedTick], [h.pilot.id, h.pilot.id, 'massline', 'massline_whip', p.tick]);
  }
  assert.ok(flies.length > 5 && Math.max(...flies) === 0, 'level all the way');
  assert.equal(h.core.mass, 10);
  assert.equal(h.state.haulFlying, null);
  assert.equal(h.state.haul.best, Math.max(best, 3));
  const own = { ...h.core.vel };
  h.step();
  assert.ok(ships.every(ship => h.native(ship)?.spec.dynamic));
  assert.ok(Math.hypot(h.core.vel.x - own.x, h.core.vel.z - own.z) < 0.1 * p.speed, 'the crate keeps what the solver gave it');
  const back = ships.map(() => 0);
  h.run(HAUL.partTicks - 1, () => ships.forEach((ship, i) => { back[i] = Math.min(back[i], ship.vel.z); }));
  t.diagnostic(`and the wall throws the ships back at ${back.map(v => v.toFixed(0)).join(', ')}`);
  assert.ok(ships.every(ship => ship.alive), 'a spray of ships, not of splinters');
  h.run(HAUL.flightTicks);
  assert.equal(h.bursts.length, 1, 'once');
  assert.equal(h.beats.filter(beat => beat.cause === 'haulBurst').length, 0, 'it struck nobody');
});

test('with nothing in the way it bursts at the edge of the picture, and never later than 150 ticks', async t => {
  for (const [x, z, reason, out] of [[1, 0, 'glass', 300], [-1, 0, 'glass', 300], [0, 1, 'glass', 190], [0, -1, 'glass', 190], [0.7, 0.7, 'glass', null], [0.05, 0, 'time', null]]) {
    const h = await load(t, 3, { hall: false });
    // The pilot stands still right behind it, so that the way out is the one named.
    const d = Math.hypot(x, z), behind = { x: h.core.pos.x - 60 * x / d, z: h.core.pos.z - 60 * z / d };
    for (const at of [h.pilot.pos, h.pilot.prevPos]) Object.assign(at, behind);
    h.pilot.vel.x = h.pilot.vel.z = 0;
    drive(h, 0, 0);
    h.step();
    const ships = letGo(h, 400 * x, 400 * z);
    let last = null;
    const p = burst(h, () => {
      const at = past(h);
      if (!h.bursts.length) { last = at; assert.ok(!haulOffGlass(at.x, at.z)); }
      assert.ok([h.core, ...ships].every(body => body.pos.y === 0), 'level all the way');
    });
    const at = past(h);
    t.diagnostic(`let go toward ${x},${z}: ${p.reason} after ${p.tick - h.launched[0].tick} ticks at ${at.x.toFixed(0)},${at.z.toFixed(0)} from the pilot`);
    assert.deepEqual([p.reason, p.count, p.struck], [reason, 3, 0]);
    assert.ok(p.tick - h.launched[0].tick <= HAUL.flightTicks);
    if (reason === 'glass') assert.ok(haulOffGlass(at.x, at.z) && !haulOffGlass(last.x, last.z), 'on the first step past it');
    else assert.equal(p.tick - h.launched[0].tick, HAUL.flightTicks);
    if (out) assert.ok(Math.abs(Math.hypot(at.x, at.z) - out) < 15);
    assert.equal(h.beats.length, 0, 'nobody was hit');
    // Every ship leaves along its own seat, on top of the speed they had together.
    for (const ship of ships) {
      const seat = { x: ship.pos.x - h.core.pos.x, z: ship.pos.z - h.core.pos.z }, far = Math.hypot(seat.x, seat.z);
      assert.ok(Math.abs((ship.vel.x - h.core.vel.x) * seat.x / far + (ship.vel.z - h.core.vel.z) * seat.z / far - HAUL.burstPush) < 1);
    }
  }
});

test('let go beyond the edge of the picture and on its way in, it flies in and through', async t => {
  // From where the pilot is, the way it is thrown, and where it must not burst.
  for (const [from, v, crosses] of [[[0, -210], [0, 200], true], [[310, 0], [-200, 0], true], [[0, -200], [200, 0], false]]) {
    const h = await load(t, 3, { hall: false });
    for (const at of [h.pilot.pos, h.pilot.prevPos]) Object.assign(at, { x: h.core.pos.x - from[0], z: h.core.pos.z - from[1] });
    h.pilot.vel.x = h.pilot.vel.z = 0;
    // Enough line for where he now stands, or it snatches him along.
    const { attachmentId } = h.state.player.tether;
    assert.ok(h.system._sg02.setAttachmentReel({ attachmentId, restLength: 330 }));
    drive(h, 0, 0);
    h.step();
    letGo(h, ...v);
    for (let i = 0; i < HAUL.flightTicks && !h.bursts.length; i++) h.step();
    const [p] = h.bursts, flew = p.tick - h.launched[0].tick, at = past(h);
    t.diagnostic(`from ${from} at ${v}: ${p.reason} after ${flew} ticks at ${at.x.toFixed(0)},${at.z.toFixed(0)}`);
    assert.equal(p.reason, flew === HAUL.flightTicks ? 'time' : 'glass');
    if (crosses) assert.ok(flew > 90, 'it had its flight');
    else assert.ok(flew < 5, 'on its way out it is over at once');
  }
});

test('the ships of a burst fly on level, and come down when they are slow', async t => {
  const h = await load(t, 3);
  const ships = letGo(h, 0, 0);
  burst(h);
  // One of them comes the pilot's way and would break on him.
  for (const at of [h.pilot.pos, h.pilot.prevPos]) at.x -= 400;
  const flown = ships.map(() => 0);
  h.run(200, () => ships.forEach((ship, i) => { if (ship.pos.y === 0) flown[i]++; }));
  t.diagnostic(`level for ${flown.join(', ')} ticks, then at ${ships.map(ship => ship.pos.y.toFixed(1)).join(', ')}`);
  assert.ok(flown.every(ticks => ticks >= 60), 'they do not sink or skid');
  assert.ok(ships.every(ship => lies(ship) && ship.pos.y < -5), 'and they do come down');
});

test('a ship of the burst that comes back at the pilot breaks on him and costs him nothing', async t => {
  const h = await load(t, 3);
  const ships = letGo(h, 0, 0);
  const { tick } = burst(h);
  // Line up a real return. The burst bearing varies with the loose wrecks left by prior kills.
  const incoming = ships.reduce((a, b) => a.vel.x < b.vel.x ? a : b);
  const ahead = 90 / speed(incoming);
  for (const pos of [h.pilot.pos, h.pilot.prevPos]) {
    pos.x = incoming.pos.x + incoming.vel.x * ahead;
    pos.z = incoming.pos.z + incoming.vel.z * ahead;
  }
  const whole = h.pilot.hull + h.pilot.shield;
  let low = whole;
  h.run(200, () => { low = Math.min(low, h.pilot.hull + h.pilot.shield); });
  const hit = h.hits.find(c => c.tick > tick && [c.a, c.b].includes(h.pilot.id) && ships.some(ship => [c.a, c.b].includes(ship.id)));
  t.diagnostic(`met at ${hit?.closing.toFixed(1)} WU/s`);
  assert.ok(hit?.closing > HAUL.breakSpeed);
  assert.equal(low, whole);
});

test('a throw flies on through a repair pickup after a kill', async t => {
  const h = await load(t, 3, { hall: false }, ({ enemy }) => ({ mark: enemy('wasp_swarmer', 230, 70) }));
  h.shootDead(h.mark);
  const drop = h.spawn({ type: 'pickup', pos: { ...h.mark.pos }, vel: { x: 0, z: 0 },
    radius: 2.2, mass: 0.1, collides: true, data: { kind: 'repair', swarmRepair: true, amount: 1 } });
  h.run(3);
  driveAt(h, drop, 200);
  h.step();
  h.tap(h.core);
  const hit = meet(h, drop), before = h.launched[0].speed;
  h.run(4);
  t.diagnostic(`crossed at ${hit.closing.toFixed(1)} WU/s, ${before.toFixed(1)} before and ${speed(h.core).toFixed(1)} after`);
  assert.ok(hit.closing > HAUL.burstMinClosing);
  assert.equal(h.bursts.length, 0);
  assert.ok(speed(h.core) > 0.98 * before);
});

test('under the start press it bursts on the stroke, and what carried it is spared', async t => {
  const h = await stillHaul(t, 3, { wave: 2, from: { x: -170, z: 215 } });
  const { ram, stroke } = startPress(h);
  assert.ok(Math.hypot(h.core.pos.x - ram.anvil.x, h.core.pos.z - ram.anvil.z) < 10, 'it hangs over the anvil');
  const ships = h.aboard();
  h.tap(h.core);
  assert.equal(h.launched.length, 1);
  recordImpulseProvenance(h.core, PULLED(h));
  for (let i = 0; i < 10 && !h.bursts.length; i++) stroke();
  const [p] = h.bursts;
  assert.deepEqual([p?.reason, p?.count, p?.x, p?.z], ['machine', 3, ram.anvil.x, ram.anvil.z]);
  assert.ok(h.core.alive);
  assert.ok(ships.every(ship => !ship._haul));
  assert.equal(h.shed.length, 0);
});

test('what carried a throw into the press lives through the whole stroke, with scrap flung onto it', async t => {
  for (const [count, z] of [[3, 215], [5, 200]]) {
    const h = await stillHaul(t, count, { wave: 2, from: { x: -170, z } });
    const { ram, stroke, strokeTicks } = startPress(h);
    // From beside the jaw, faster than the jaw itself drags in what lies loose in its bed.
    const dx = ram.anvil.x - ram.pos.x, dz = ram.anvil.z - ram.pos.z, d = Math.hypot(dx, dz);
    const fling = () => h.spawn({ type: 'wreck', pos: { x: h.core.pos.x - 40 * dz / d, z: h.core.pos.z + 40 * dx / d },
      vel: { x: 110 * dz / d, z: -110 * dx / d }, radius: 10, mass: 16, hull: 1, hullMax: 1, physicsBody: { shape: 'capsule', mass: 16 }, data: { kind: 'wreck' } });
    h.tap(h.core);
    recordImpulseProvenance(h.core, PULLED(h));
    let scrap = null;
    for (let i = 0; i < strokeTicks; i++) {
      stroke();
      if (h.bursts.length) scrap ??= fling();
      assert.ok(h.core.alive, `alive ${i + 1} ticks into the stroke`);
    }
    t.diagnostic(`${count} aboard: scrap met it at ${h.met(h.core, scrap)?.closing.toFixed(1)} WU/s`);
    assert.deepEqual([h.bursts.length, h.bursts[0].reason], [1, 'machine']);
    assert.ok(h.met(h.core, scrap)?.closing > 60, 'the scrap did reach it');
    h.run(HAUL.partTicks);
    assert.ok(h.core.alive);
    const late = fling();
    h.run(30);
    assert.ok(h.met(h.core, late) && !h.core.alive, 'and once its time apart is over the same scrap breaks it');
  }
});

test('a boss is what a throw bursts on, whatever it weighs', async t => {
  const h = await load(t, 3, {}, ({ enemy }) => ({ boss: enemy('wasp_swarmer', 170, 75, undefined, { data: { boss: { id: 'champion' } } }) }));
  h.boss.hull = h.boss.hullMax = 5000; // as light as any Wasp, and it lives
  drive(h, 0, 150);
  h.step();
  h.tap(h.core);
  const from = h.beats.length;
  const hit = meet(h, h.boss);
  const [p] = h.bursts;
  t.diagnostic(`at ${hit.closing.toFixed(1)} WU/s the boss loses ${(5000 - h.boss.hull).toFixed(0)}`);
  assert.deepEqual([p?.reason, p?.onBoss, p?.struck, p?.count, p?.tick], ['boss', true, 1, 3, hit.tick]);
  assert.ok(h.boss.alive);
  assert.deepEqual(h.beats.slice(from).map(beat => [beat.cause, beat.tick]), [['haulBurst', hit.tick]]);
});

test('caught in flight, everyone is still aboard and swings on', async t => {
  const h = await load(t, 3);
  const ships = letGo(h, 60, 60), was = h.core.mass;
  h.run(5);
  assert.equal(h.caught.length, 0);
  // A loose shard may overlap the flying crate. Send the view's selected body as a real F press does.
  h.tap(h.core, true);
  assert.equal(h.state.player.tether.targetId, h.core.id, 'F catches it');
  assert.deepEqual(h.caught.map(p => [p.count, p.coreId]), [[3, h.core.id]]);
  assert.deepEqual([h.state.haulFlying, h.state.haul.coreId], [null, h.core.id]);
  assert.deepEqual(h.aboard(), ships);
  assert.equal(h.core.mass, 11.75);
  assert.ok(was > h.core.mass, 'at the weight the pilot can swing');
  h.step();
  oneBody(h);
  h.run(HAUL.flightTicks + 10);
  assert.deepEqual([h.bursts.length, h.dropped.length, h.state.haul.ships.length], [0, 0, 3], 'and it is no longer in the air');
  // And it can be thrown again, with the crate still weighing what it did.
  h.tap(h.core);
  assert.deepEqual(h.launched.map(p => p.count), [3, 3]);
  assert.ok(Math.abs(h.core.mass - was) < 1e-9);
  burst(h);
  assert.equal(h.core.mass, 10);
});

test('left to itself the winch brings in what you catch, through the death of a ship and with a whole haul aboard', async t => {
  const wound = h => Math.abs(h.state.player.tether.restLength - HAUL.swingLength) < 1e-3;
  const ship = await boot(t, ({ enemy }) => ({ core: enemy('wasp_swarmer', 330, 0) }));
  ship.step();
  ship.press(ship.core);
  ship.run(GRIP_GRACE_TICKS + 2);
  const line = ship.state.player.tether.attachmentId;
  assert.ok(ship.state.player.tether.restLength > 1.5 * HAUL.swingLength, 'still coming in');
  ship.shootDead(ship.core, 200);
  ship.run(120);
  const wreck = ship.body(ship.state.player.tether.targetId);
  assert.deepEqual([wreck.type, ship.state.player.tether.attachmentId], ['wreck', line], 'the same Rope holds its wreck');
  assert.ok(wound(ship), `${ship.state.player.tether.restLength}`);

  // In the air it weighs far more than two pilots; caught, it weighs what the pilot can swing.
  const h = await load(t, 3);
  letGo(h, 90, 90);
  h.run(20);
  assert.ok(h.core.mass > HAUL.swingMassRatio * h.pilot.mass);
  h.press(h.core);
  h.step();
  assert.equal(h.caught.length, 1);
  assert.ok(h.state.player.tether.restLength > HAUL.swingLength + 20, `caught at ${h.state.player.tether.restLength}`);
  h.run(120);
  assert.ok(wound(h), `${h.state.player.tether.restLength}`);
  assert.equal(h.aboard().length, 3);
});

test('a second throw bursts the first', async t => {
  const h = await load(t, 3, {}, ({ enemy, crate }) => ({ other: crate(60, 60, { x: 0, z: 0 }), shot: enemy('wasp_swarmer', 60, 80) }));
  h.wake();
  h.shootDead(h.shot);
  h.run(HAUL.looseAgeTicks);
  const first = letGo(h, 40, 0);
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.tap(h.other);
  assert.equal(h.state.player.tether.targetId, h.other.id);
  h.step();
  const second = h.aboard();
  assert.ok(second.length > 0 && !second.some(ship => first.includes(ship)));
  assert.equal(h.bursts.length, 0);
  h.press(h.other);
  h.step();
  assert.deepEqual(h.bursts.map(p => [p.reason, p.count, p.coreId]), [['again', 3, h.core.id]]);
  assert.deepEqual(h.launched.map(p => p.coreId), [h.core.id, h.other.id]);
  assert.equal(h.state.haulFlying.coreId, h.other.id);
});

test('three that break one Wasp on the way and then burst hold the world once, on a wall or at the edge', async t => {
  for (const [where, reason] of [[BY_THE_WALL, 'wall'], [{ hall: false }, 'glass']]) {
    const h = await load(t, 3, where, ({ enemy }) => ({ last: enemy('wasp_swarmer', 170, 55) }));
    const from = h.beats.length;
    driveAt(h, h.last, 260);
    h.step();
    h.tap(h.core);
    const p = burst(h);
    const beats = h.beats.slice(from);
    t.diagnostic(`${reason}: struck ${p.struck}, beats ${JSON.stringify(beats.map(beat => [beat.cause, beat.tick]))}, burst on ${p.tick}`);
    assert.equal(h.last.alive, false, 'it broke one on the way');
    assert.deepEqual([p.reason, p.count, p.struck], [reason, 3, 1]);
    assert.deepEqual(beats.map(beat => [beat.cause, beat.tick]), [['haulBurst', p.tick]]);
    assert.ok(Math.hypot(beats[0].pos.x - p.x, beats[0].pos.z - p.z) < 1e-9);
  }
});

test('a haul held for ten seconds still throws ships that kill, and the kill is the pilot\'s', async t => {
  // It goes past the Wasp: it bursts there for him, or with that looking ahead switched off, on the wall behind him.
  for (const [law, reason] of [[HAUL, 'near'], [{ ...HAUL, fuseFrom: Infinity }, 'wall']]) {
    const h = await load(t, 3, BY_THE_WALL, ({ enemy }) => ({ stander: enemy('wasp_swarmer', 234, 84) }));
    h.haul.law = law;
    h.run(600, () => { if (h.state.tick % 10 === 0) drive(h, 0, 0); });
    assert.equal(h.state.haul.ships.length, 3);
    const ships = letGo(h, 0, 200);
    const p = burst(h);
    assert.equal(p.reason, reason);
    assert.ok(!h.hits.some(c => c.tick <= p.tick && [c.a, c.b].includes(h.stander.id)), 'the haul itself never touched it');
    h.run(40);
    const hit = h.hits.find(c => c.tick >= p.tick && [c.a, c.b].includes(h.stander.id) && ships.some(ship => [c.a, c.b].includes(ship.id)));
    const kill = h.kills.find(k => k.id === h.stander.id);
    t.diagnostic(`${p.reason}; a ship meets the Wasp at ${hit?.closing.toFixed(1)} WU/s, killer ${kill?.killerId}`);
    assert.ok(hit?.closing >= 60);
    assert.equal(kill?.killerId, h.pilot.id);
    assert.equal(h.pays.at(-1).causePhrase, 'Thrown ball', 'what the burst flung is still what he let go');
  }
});

test('once it has broken a ship it bursts when it falls below the break speed, and not before', async t => {
  const start = async () => {
    const h = await load(t, 3, { hall: false }, ({ enemy }) => ({ last: enemy('wasp_swarmer', 170, 60) }));
    driveAt(h, h.last, 200);
    h.step();
    h.tap(h.core);
    for (let i = 0; i < 60 && h.last.alive; i++) h.step();
    assert.equal(h.last.alive, false);
    h.run(2);
    assert.equal(h.bursts.length, 0, 'it is still fast');
    return h;
  };
  const slowTo = (h, speedNow) => { const v = speed(h.core); drive(h, h.core.vel.x / v * speedNow, h.core.vel.z / v * speedNow); };

  for (const breakSpeed of [HAUL.breakSpeed, 30]) {
    const below = await start();
    below.haul.law = { ...HAUL, breakSpeed };
    slowTo(below, breakSpeed - 0.5);
    below.run(2);
    t.diagnostic(`${speed(below.core).toFixed(2)} WU/s under a limit of ${breakSpeed}: ${JSON.stringify(below.bursts.map(p => [p.reason, p.struck]))}`);
    assert.deepEqual(below.bursts.map(p => [p.reason, p.struck, p.count]), [['slow', 1, 3]]);
    assert.ok(Math.abs(below.bursts[0].speed - breakSpeed) < 1);
    below.run(HAUL.flightTicks);
    assert.deepEqual([below.launched.length, below.bursts.length], [1, 1]);

    // At exactly the limit it flies on. The limit moves to the speed, or a rounding would decide this.
    const level = await start();
    slowTo(level, breakSpeed);
    level.haul.law = { ...HAUL, breakSpeed: 1 };
    level.run(2);
    level.haul.law = { ...HAUL, breakSpeed: speed(level.core) };
    level.step();
    assert.equal(level.bursts.length, 0, 'equal is not below');
  }

  // A throw that has met nothing is as slow, and flies on to an ordinary end.
  const miss = await load(t, 3, { hall: false });
  const ships = letGo(miss, 20, 0);
  const p = burst(miss, () => { if (!miss.bursts.length) assert.ok(ships.every(ship => ship._haul === 'aboard')); });
  assert.deepEqual([p.reason, p.struck, p.tick - miss.launched[0].tick], ['time', 0, HAUL.flightTicks]);
  assert.deepEqual([miss.launched.length, miss.beats.length], [1, 0]);
});

test('a wall met on the very step it falls below the break speed is what it bursts on', async t => {
  // The limit rises past the speed it has on one chosen step, so that both are true of that step.
  const fly = async (crossing, breakSpeed) => {
    const h = await load(t, 3, BY_THE_WALL, ({ enemy }) => ({ last: enemy('wasp_swarmer', 170, 45) }));
    driveAt(h, h.last, 200);
    h.step();
    h.tap(h.core);
    for (let i = 0; i < 60 && h.last.alive; i++) h.step();
    assert.equal(h.last.alive, false);
    h.run(2);
    h.haul.law = { ...HAUL, breakSpeed: 1 };
    drive(h, 0, 60);
    const met = () => h.hits.find(c => c.tick === h.state.tick && [c.a, c.b].includes(h.core.id) && h.body(c.a === h.core.id ? c.b : c.a)?.type === 'station');
    for (let i = 0; i < 120 && !h.bursts.length; i++) {
      if (h.state.tick === crossing - 1) h.haul.law = { ...HAUL, breakSpeed };
      h.step();
      if (met()) break;
    }
    h.run(HAUL.flightTicks);
    assert.deepEqual([h.launched.length, h.bursts.length], [1, 1]);
    return h.bursts[0];
  };
  const wall = await fly(Infinity, 1);
  assert.deepEqual([wall.reason, wall.struck], ['wall', 1]);
  const both = await fly(wall.tick, 70);
  assert.deepEqual([both.reason, both.struck, both.tick], ['wall', 1, wall.tick]);
  assert.ok(Math.abs(both.speed - 60) < 3, `with the speed it met it at (${both.speed})`);
  assert.deepEqual([(await fly(wall.tick - 1, 70)).reason], ['slow'], 'a step earlier there is no wall yet');
});

test('a living Wasp that carries the throw and dies in flight bursts it, and leaves its own small wreck', async t => {
  const h = await stillHaul(t, 3, { alive: true, hall: false });
  const own = h.state.haul.coreMass, ships = h.aboard();
  h.tap(h.core);
  h.run(5);
  const lump = h.core.mass;
  assert.ok(lump > 2 * own);
  h.shootDead(h.core, 200);
  h.step();
  assert.deepEqual(h.bursts.map(p => [p.reason, p.count, p.coreId]), [['core', 3, h.core.id]]);
  assert.ok(ships.every(ship => ship.alive && !ship._haul));
  for (let i = 0; i < 30 && !h.settled.some(p => p.victimId === h.core.id); i++) h.step();
  const settled = h.settled.find(p => p.victimId === h.core.id);
  const pieces = settled.pieceIds.map(h.body);
  const total = pieces.reduce((sum, piece) => sum + piece.mass, 0);
  t.diagnostic(`the lump weighed ${lump.toFixed(1)}, the Wasp ${own}; its wreck weighs ${total.toFixed(1)} in ${pieces.length}`);
  assert.ok(settled.mass === own && total <= own + 1e-6 && total > 0.3 * own);
  for (const piece of pieces) assert.ok(piece.physicsBody.mass <= own);
});

test('a ship that dies carrying a throw leaves its own weight and no more, counting every piece', async t => {
  // Shot down it leaves a wreck and a shard, broken on a wall two halves, and frozen six shards.
  for (const [end, pieces] of [['shot', 2], ['splat', 2], ['frozen', 6]]) for (const count of [3, 5]) {
    const h = await stillHaul(t, count, { alive: true, ...BY_THE_WALL });
    const own = h.state.haul.coreMass, born = [];
    if (end !== 'shot') { readyToSplat(h); h.step(); }
    if (end === 'frozen') telekinesis._freezeThrown(h.state, h.core, h.ctx.registry.get('combat').kernel);
    letGo(h, 0, 150);
    assert.ok(h.state.haulFlying && h.core.mass > 2 * own);
    h.bus.on('entity:spawned', p => { if (p.entity.type === 'wreck') born.push(p.entity); });
    if (end === 'shot') h.shootDead(h.core);
    else meet(h);
    h.run(3);
    assert.equal(h.core.alive, false);
    const weights = born.map(piece => piece.mass), total = weights.reduce((sum, mass) => sum + mass, 0);
    t.diagnostic(`${count} aboard, ${end}: ${weights.map(mass => mass.toFixed(2)).join(' + ')} of ${own}`);
    assert.ok(born.length === pieces && Math.abs(total - own) < 1e-6, `${total} of ${own}`);
    assert.ok(born.every(piece => Math.abs(piece.physicsBody.mass - piece.mass) < 1e-9));
    assert.equal(h.kills.find(k => k.id === h.core.id).mass, own, 'and it is told as big as it was');
  }
});

test('a ship killed on the Rope leaves its own weight and no more, whatever the pilot flies', async t => {
  // A heavy pilot's haul weighs more on the line than the ship that carries it. The Hitch adds nothing to it.
  const wrong = [];
  let halved = 0;
  for (const ship of ['ship_kestrel', 'ship_ironback', 'ship_saucer']) for (const end of ['shot', 'splat', 'frozen', 'blown in two']) {
    const h = await stillHaul(t, 3, { alive: end === 'blown in two' ? 'reaver_pirate' : true, ship, ...BY_THE_WALL });
    const own = h.state.haul.coreMass, felt = h.core.mass, born = [], told = [];
    assert.ok(ship === 'ship_kestrel' ? felt === own : felt > own + 1, `${ship} feels ${felt} of ${own}`);
    if (end === 'splat' || end === 'frozen') { readyToSplat(h); h.step(); }
    if (end === 'frozen') telekinesis._freezeThrown(h.state, h.core, h.ctx.registry.get('combat').kernel);
    // Weighed as it is born, and again once the Rope has the piece it keeps.
    h.bus.on('entity:spawned', ({ entity }) => { if (entity.type === 'wreck') { born.push(entity); told.push(entity.mass); } });
    if (end === 'shot') h.shootDead(h.core);
    else if (end === 'blown in two') { h.core.angVel = 2; h.shootDead(h.core, 2000); }
    else { drive(h, 0, 150); meet(h); }
    h.run(3);
    assert.equal(h.core.alive, false);
    const kept = h.body(h.state.haul.coreId);
    assert.ok(born.includes(kept), 'the Rope keeps a piece, and the ships on it');
    const weights = born.map(piece => (piece === kept ? h.state.haul.coreMass : piece.mass));
    const total = weights.reduce((sum, mass) => sum + mass, 0);
    const fastest = Math.max(...born.map(speed));
    t.diagnostic(`${ship}, ${end}: ${weights.map(mass => mass.toFixed(2)).join(' + ')} of ${own}, felt ${felt.toFixed(1)}, up to ${fastest.toFixed(0)} WU/s`);
    if (end === 'blown in two' && born.length === 2) halved++; // one whole wreck when the pilot is in the way
    assert.equal(h.kills.find(k => k.id === h.core.id).mass, own, `${ship}, ${end}: told as big as it was`);
    // The halves turn with the spin of the ship they were, not of everything that hung on it.
    if ((end === 'blown in two' && fastest > 40) || Math.abs(total - own) > 1e-6 || told.some((mass, i) => mass !== weights[i])) wrong.push([ship, end, told, weights, fastest]);
  }
  assert.deepEqual(wrong, []);
  assert.ok(halved >= 2);
});

test('the wreck of a big ship on the Rope sheds pieces of its own size when it ruptures', async t => {
  for (const ship of ['ship_kestrel', 'ship_ironback', 'ship_saucer']) {
    const h = await stillHaul(t, 3, { alive: 'reaver_pirate', hall: false, ship, also: [dyingHull] });
    const own = h.state.haul.coreMass, shed = [];
    h.bus.on('collision:tearOff', p => shed.push(...p.pieceIds.map(h.body)));
    h.shootDead(h.core, 30);
    h.step();
    const wreck = h.body(h.state.haul.coreId), felt = wreck.mass;
    assert.ok(wreck.type === 'wreck' && h.state.haul.coreMass === own);
    for (let i = 0; i < 300 && !shed.length; i++) h.step();
    h.step();
    const total = shed.reduce((sum, piece) => sum + piece.mass, h.state.haul.coreMass);
    t.diagnostic(`${ship}: ${shed.map(piece => piece.mass.toFixed(2)).join(' + ')} off ${own}, felt ${felt.toFixed(1)}`);
    assert.ok(shed.length > 0 && h.state.haul.coreId === wreck.id && h.state.haul.ships.length === 3);
    assert.ok(Math.abs(total - own) < 1e-6 && shed.every(piece => piece.mass <= 0.12 * own), `${total} of ${own}`);
  }
});

test('a rock that breaks on the Rope with ships aboard breaks into its own weight of rock', async t => {
  const h = await boot(t, ({ enemy, rock }) => ({ core: rock(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32]) }), { ship: 'ship_ironback' });
  swing(h, () => h.state.haul.ships.length === 2);
  const own = h.state.haul.coreMass, felt = h.core.mass, ships = h.aboard(), born = [];
  assert.ok(felt > 1.3 * own, `${felt} of ${own}`);
  h.bus.on('asteroid:chunked', p => born.push(h.body(p.chunkId)));
  h.ctx.registry.get('mining')._fractureAsteroid(h.core, { id: 'ast_common_rock' }, h.pilot);
  h.step();
  assert.deepEqual(ids(h.aboard()), ids(ships), 'the Rope keeps a chunk, and the ships on it');
  const weights = born.map(chunk => (chunk.id === h.state.haul.coreId ? h.state.haul.coreMass : chunk.mass));
  t.diagnostic(`${weights.map(mass => mass.toFixed(2)).join(' + ')} of ${own}, felt ${felt.toFixed(1)}`);
  assert.ok(born.length > 1 && Math.abs(weights.reduce((sum, mass) => sum + mass, 0) - own) < 1e-6);
});

test('a rock with ships aboard that the Breaker head splits on a slam splits into rock, not into the whole haul', async t => {
  const h = await boot(t, ({ enemy, rock }) => ({ core: rock(170, -70, { x: 0, z: 120 }), wasps: wasps(enemy, [0, 32]),
    bruiser: enemy('bruiser_brawler', 170, 150) }), { hall: false, ship: 'ship_saucer', also: [lineHeads] });
  h.pilot.data.lineHeadId = 'head_breaker';
  const splits = [];
  h.bus.on('lineHead:breakerSplit', p => splits.push({ ...p, own: h.state.haul.coreMass, felt: h.core.mass, weights: p.pieceIds.map(id => h.body(id).mass) }));
  swing(h, () => h.state.haul.ships.length === 2);
  h.run(HAUL.seatEaseTicks);
  driveAt(h, h.bruiser, 160);
  for (let i = 0; i < 90 && !splits.length; i++) h.step();
  assert.equal(splits.length, 1, 'the slam splits it');
  const [{ own, felt, weights }] = splits, total = weights.reduce((sum, mass) => sum + mass, 0);
  t.diagnostic(`${weights.map(mass => mass.toFixed(1)).join(' + ')} of ${own}, felt ${felt.toFixed(1)}`);
  // Each chunk is its share give or take two fifths.
  assert.ok(felt > 2 * own && total <= 1.4 * own + 1e-6 && total >= 0.6 * own - 1e-6, `${total} of ${own}`);
});

test('a small ship still goes off as it dies when it carries a haul, and a bigger one still does not', async t => {
  const fly = async (what, { kind = 'wasp_swarmer', ship = 'ship_kestrel', count = 3, thrown = false }) => {
    // Leave the third Wasp outside the first pair's cookoffs so the haul itself breaks all three.
    const pack = [[157, -60], [183, -60], [170, 45]];
    const h = count ? await stillHaul(t, count, { alive: true, hall: false, ship, pack, also: [impulseCharges] })
      : await boot(t, ({ enemy }) => ({ core: enemy(kind, 170, -110) }), { hall: false, ship, also: [impulseCharges] });
    if (!count) h.wake();
    if (thrown) { h.tap(h.core); h.run(5); }
    assert.equal(!!h.state.haulFlying, thrown);
    const went = [];
    h.bus.on('charge:detonated', p => { if (p.trigger === 'light_cookoff') went.push(p); });
    const other = h.spawn(makeEnemySpawnSpec('reaver_pirate', 1, { x: h.core.pos.x + 30, z: h.core.pos.z }));
    const before = other.hull + other.shield, weighs = h.core.mass;
    h.shootDead(h.core, 200);
    h.run(2);
    t.diagnostic(`${what}: weighing ${weighs.toFixed(1)}, ${went.length} blast, ${(before - other.hull - other.shield).toFixed(1)} off the Reaver beside it`);
    assert.ok(went.every(p => p.hostId === h.core.id && p.hits.includes(other.id)));
    return { weighs, went: went.length, hurt: other.hull + other.shield < before };
  };
  const bare = await fly('a Wasp by itself', { count: 0 });
  assert.deepEqual([bare.went, bare.hurt], [1, true]);
  for (const [what, where] of [['one that carries a throw', { thrown: true }], ['one on the Rope of an Ironback', { ship: 'ship_ironback' }]]) {
    const { weighs, went, hurt } = await fly(what, where);
    assert.ok(weighs > 32 && went === 1 && hurt, `${what}: ${went}`);
  }
  assert.equal((await fly('a Bruiser by itself', { kind: 'bruiser_brawler', count: 0 })).went, 0);
});

test('the ships of a burst come through the wreckage the lump was flying in', async t => {
  for (const [kind, count, speedIn] of [['reaver_pirate', 3, 220], ['wasp_swarmer', 3, 110], ['reaver_pirate', 5, 110]]) {
    const h = await load(t, count, { hall: false }, ({ enemy }) => ({ row: [70, 110, 150].map(z => enemy(kind, 170, z)) }));
    drive(h, 170 + h.start.x - h.core.pos.x, speedIn);
    h.step();
    const ships = h.aboard();
    h.tap(h.core);
    const p = burst(h);
    assert.deepEqual([p.struck, p.count], [3, count]);
    const scrap = h.state.entityList.filter(e => e.alive && e._haulScrap?.coreId === h.core.id && !ships.includes(e));
    const inside = ships.filter(ship => scrap.some(e => Math.hypot(e.pos.x - ship.pos.x, e.pos.z - ship.pos.z) < 0.8 * (e.radius + ship.radius)));
    t.diagnostic(`${count} through three of ${kind} at ${speedIn}: ${inside.length} burst inside a piece`);
    assert.ok(inside.length > 0, 'the wreckage is right there');
    h.run(10);
    assert.ok(ships.every(lies), `${ships.filter(ship => ship.alive).length} of ${count} are whole ten ticks on`);
  }
});

test('a ship of a burst still breaks on wreckage its own haul did not leave', async t => {
  const h = await load(t, 3, { hall: false });
  const ships = letGo(h, 20, 0);
  burst(h);
  h.run(HAUL.partTicks);
  // Some headings can cross the old debris during separation. Aim the new wreck at a clear flight.
  const ship = ships.find(lies);
  assert.ok(ship, 'a burst member reaches open space');
  const v = speed(ship), at = { x: ship.pos.x + 60 * ship.vel.x / v, z: ship.pos.z + 60 * ship.vel.z / v };
  const scrap = h.spawn({ type: 'wreck', pos: at, vel: { x: 0, z: 0 }, radius: 10, mass: 16, hull: 1, hullMax: 1,
    physicsBody: { shape: 'capsule', mass: 16 }, data: { kind: 'wreck' } });
  assert.ok(lies(ship));
  h.run(60);
  t.diagnostic(`met at ${h.met(ship, scrap)?.closing.toFixed(1)} WU/s`);
  assert.ok(h.met(ship, scrap), 'it flies into it');
  assert.equal(ship.alive, false);
});

test('the end of the run or the room ends a throw in the air with no burst', async t => {
  for (const event of ['run:ended', 'sector:enter', 'run:started', 'game:new']) {
    const h = await load(t, 3);
    const ships = letGo(h, 40, 0);
    h.bus.emit(event, {});
    assert.equal(h.state.haulFlying, null, event);
    assert.ok(ships.every(ship => ship.physicsBody && ship.collides && !ship._haul) && !h.core._haul);
    assert.equal(h.core.mass, 10);
    h.run(3);
    assert.deepEqual([h.dropped.map(p => [p.count, p.coreId]), h.bursts.length], [[[3, h.core.id]], 0]);
  }
});

test('a new round leaves the haul on the Rope; a new room takes it off and throws nothing', async t => {
  const h = await load(t, 3);
  const ships = h.aboard();
  const rated = [];
  h.bus.on('tether:releaseRated', p => rated.push(p));
  h.bus.emit('run:wavePlanned', { wave: 2 });
  h.step();
  assert.deepEqual([h.state.player.tether.active, h.aboard(), rated.length], [true, ships, 0]);
  h.state.run.arenaId = 'cryo_drift';
  h.bus.emit('run:wavePlanned', { wave: 3 });
  h.step();
  assert.equal(h.state.player.tether.active, false);
  assert.deepEqual(rated.map(p => p.roundCut), [true]);
  assert.deepEqual([h.dropped.map(p => p.count), h.launched.length], [[3], 0]);
  assert.ok(ships.every(ship => !ship._haul));
});

test('a throw into a loose pack goes off in the middle of it, and its ships go for them', async t => {
  // Three Wasps abreast with room between them, and a throw of three straight up through the gap.
  const pack = ({ enemy }) => ({ pack: [[120, 70], [228, 80], [215, 120]].map(([x, z]) => enemy('wasp_swarmer', x, z)) });
  const h = await load(t, 3, { hall: false }, pack);
  const landed = [], from = h.beats.length;
  h.bus.on('haul:landed', p => landed.push({ ...p, tick: h.state.tick }));
  drive(h, 170 + h.start.x - h.core.pos.x, 180);
  h.step();
  h.tap(h.core);
  const p = burst(h);
  assert.deepEqual([p.reason, p.count, p.struck], ['near', 3, 0], 'the lump itself passes between them');
  assert.equal(landed.length, 0, 'nothing is hit yet');
  assert.ok(p.tick - h.launched[0].tick >= HAUL.fuseTicks, 'it is seen to fly first');
  assert.ok(p.z - h.start.z < 80, 'before it is past them');
  h.run(60);
  t.diagnostic(`burst at ${(p.x - h.start.x).toFixed(0)},${(p.z - h.start.z).toFixed(0)}: ${h.pack.filter(w => !w.alive).length} of 3 broken`);
  assert.ok(h.pack.filter(w => !w.alive).length >= 2, 'one ship each');
  for (const wasp of h.pack.filter(w => !w.alive)) assert.equal(h.kills.find(k => k.id === wasp.id).killerId, h.pilot.id);
  const first = h.kills.find(k => h.pack.some(w => w.id === k.id)).tick;
  assert.deepEqual(landed.map(l => [l.tick, l.count, l.word, l.struck, l.coreId]), [[first, 3, 'LITTERING', 1, h.core.id]], 'told once, on the first hit');
  assert.deepEqual(h.beats.slice(from).map(b => b.cause), ['haulBurst'], 'and that is when the world holds its breath');
});

test('a throw that would go by somebody bursts for him, however close it would pass', async t => {
  // It used to take the pile for a disc: anyone within its reach was left for it to run into, and it flew past him.
  for (const [off, reason] of [[-48, 'near'], [-42, 'near'], [-36, 'near'], [36, 'near'], [42, 'near'], [48, 'near'], [-12, 'glass'], [0, 'glass'], [12, 'glass']]) {
    const h = await load(t, 3, { hall: false }, ({ enemy }) => ({ foe: enemy('wasp_swarmer', 170 + off, 70) }));
    drive(h, 170 + h.start.x - h.core.pos.x, 180);
    h.step();
    h.tap(h.core);
    const p = burst(h);
    assert.deepEqual([p.reason, p.struck], [reason, reason === 'near' ? 0 : 1], `${off} off its line`);
    h.run(60);
    assert.equal(h.kills.find(k => k.id === h.foe.id)?.killerId, h.pilot.id, `${off} off its line, and it still dies`);
  }
});

test('a throw that would run into somebody never goes off early beside him, whichever way he faces', async t => {
  const boss = { boss: 'dreadnought_boss' }, turned = Math.PI / 2;
  // A hull is long and narrow: from the side these throws hit it, and end on they go by. The last two throws spin.
  for (const [kind, off, hits, { rot = 0, z = 70, spin = 0, round = false, data } = {}] of [
    ['bruiser_brawler', -44, true], ['bruiser_brawler', 44, true], ['bruiser_brawler', -44, false, { rot: turned }], ['bruiser_brawler', 44, false, { rot: turned }],
    ['reaver_pirate', -32, true], ['reaver_pirate', 32, true], ['reaver_pirate', -32, false, { rot: turned }], ['reaver_pirate', 32, false, { rot: turned }],
    ['corsair_raider', -32, true], ['corsair_raider', 32, true],
    ['dreadnought_boss', -60, true, { z: 110, data: boss }], ['dreadnought_boss', 60, true, { z: 110, data: boss }],
    ['dreadnought_boss', -60, false, { z: 110, data: boss, rot: turned }], ['dreadnought_boss', 60, false, { z: 110, data: boss, rot: turned }],
    // The Kraken has no measured hull: it is a ball.
    ['enemy_iron_kraken', 0, true, { round: true }], ['enemy_iron_kraken', 44, true, { round: true }], ['enemy_iron_kraken', 66, false, { round: true }],
    ['reaver_pirate', 28, false, { spin: 1.3 }], ['reaver_pirate', -32, false, { spin: -1.3 }],
  ]) {
    // The same throw twice: as it is, and with that looking ahead switched off, which is what the solver makes of it.
    const fly = async law => {
      const h = await load(t, 3, { hall: false }, ({ enemy }) => ({ foe: enemy(kind, 170 + off, z, undefined, { rot, data }) }));
      const left = () => (h.foe.alive ? h.foe.hull + (h.foe.shield || 0) + (h.foe.armorHp || 0) : 0);
      assert.equal(resolveCollisionProxyManifest(h.foe) === null, round, kind);
      h.haul.law = law;
      drive(h, 170 + h.start.x - h.core.pos.x, 180);
      h.step();
      h.tap(h.core);
      if (spin) h.native(h.core).body.setAngvel({ x: 0, y: -spin, z: 0 }, true);
      const was = left(), { reason, tick } = burst(h);
      const touched = h.hits.some(c => c.tick > h.launched[0].tick && c.tick <= tick && [c.a, c.b].includes(h.core.id) && [c.a, c.b].includes(h.foe.id));
      h.run(90);
      return { reason, touched, cost: was - left() };
    };
    const now = await fly(HAUL), blind = await fly({ ...HAUL, fuseFrom: Infinity });
    const what = `${kind} ${off} off its line, facing ${rot.toFixed(1)}, spin ${spin}`;
    t.diagnostic(`${what}: ${now.reason}, ${now.cost.toFixed(1)} off him; blind ${blind.reason}, ${blind.cost.toFixed(1)}`);
    assert.equal(blind.touched, hits, what);
    assert.deepEqual([now.touched, now.reason === 'near'], [hits, !hits], what);
    assert.ok(now.cost >= blind.cost, what);
  }
});

test('where a ship of the burst goes', () => {
  assert.equal(haulMeets(100, 0, -50, 0, 20), 1.6);
  assert.equal(haulMeets(100, 0, 50, 0, 20), Infinity, 'it is going away');
  assert.equal(haulMeets(100, 30, -50, 0, 20), Infinity, 'it goes by');
  const straight = haulBurstAim(75, 0, 0, 0, 1, 0);
  assert.deepEqual(straight, { x: 1, z: 0, t: 0.5 });
  const lead = haulBurstAim(90, 0, 0, 60, 1, 0);
  assert.ok(Math.abs(Math.hypot(lead.x, lead.z) - 1) < 1e-9 && lead.z > 0, 'it leads what is moving');
  assert.ok(Math.abs(lead.x * HAUL.burstAimPush * lead.t - 90) < 1e-9 && Math.abs((lead.z * HAUL.burstAimPush - 60) * lead.t) < 1e-9);
  assert.equal(haulBurstAim(-75, 0, 0, 0, 1, 0), null, 'never back across the haul');
  assert.equal(haulBurstAim(150 * HAUL.burstAimS + 10, 0, 0, 0, 1, 0), null, 'nor at what is too far');
});

test('the numbers of a throw', () => {
  assert.deepEqual([0, 2, 3, 4, 5, 7, 8, 11, 12, 20].map(haulWordFor),
    ['', '', 'LITTERING', 'LITTERING', 'LARCENY', 'LARCENY', 'PIRACY', 'PIRACY', 'ACT OF GOD', 'ACT OF GOD']);
  assert.ok(haulOffGlass(300, 0) && haulOffGlass(0, -190) && haulOffGlass(-300, 0));
  assert.ok(!haulOffGlass(299, 0) && !haulOffGlass(0, 189) && haulOffGlass(220, 140) && !haulOffGlass(200, 130));
  assert.ok(haulLeavesGlass(310, 0, 1, 0) && !haulLeavesGlass(310, 0, -1, 0) && !haulLeavesGlass(290, 0, 1, 0));
  // Nearer the pilot by the metre, and yet on its way out over the top.
  assert.ok(haulLeavesGlass(250, -150, -100, -100));
});

// ---- the pilots aboard ----------------------------------------------------------------------------

test('the pilots aboard talk about what the real haul does to them: caught, knocked off, let go', async t => {
  const pack = ({ enemy, crate }) => ({ core: crate(170, -110, { x: 0, z: 120 }),
    wasps: PACK[3].map(([x, z]) => enemy('wasp_swarmer', x, z)) });
  const node = () => ({ style: {}, setAttribute() {}, appendChild(c) { c.parentNode = this; }, remove() {} });
  const matches = (moment, text) => FREIGHT_SAYINGS[moment].flat().some(line =>
    line.split('{them}').every(part => text.includes(part)));
  for (const [end, how] of [['shaken', h => { drive(h, 0, 100); meet(h); }], ['letGo', h => h.tap(h.core)]]) {
    const h = await boot(t, pack, BY_THE_WALL);
    const said = [];
    const createElement = () => ({
      ...node(),
      set textContent(text) { if (this.className === 'sf-freight__line') said.push(text); },
    });
    const talk = createFreightTalk({ bus: h.bus, state: h.state, helpers: { worldToScreen: () => ({ x: 400, y: 300 }) } });
    const layer = { ...node(), ownerDocument: { createElement } };
    swing(h, () => h.state.haul.ships.length === 3, { each: () => talk.update(false, layer) });
    assert.equal(said.length, 1);
    assert.ok(matches('first', said[0]), 'the first one caught speaks');
    h.run(75, () => talk.update(false, layer));
    how(h);
    talk.update(false, layer);
    assert.ok(matches(end, said.at(-1)));
    talk.destroy();
  }
});

test('haulCarry: the heavier the throw, the less one ship costs it', () => {
  assert.equal(haulCarry(26, 16), 0.85, 'a crate of 10 and one Wasp of 16 sit on the floor');
  assert.equal(Math.round(haulCarry(74, 16) * 1000) / 1000, 0.893, 'the crate and four');
  assert.equal(Math.round(haulCarry(122, 16) * 1000) / 1000, 0.93, 'the crate and seven');
});

test('let go, a heavier haul plows further through the same five', async t => {
  const row = ({ enemy }) => ({ foes: [100, 180, 260, 340, 420].map(z => enemy('wasp_swarmer', 170, z)) });
  const run = async count => {
    const h = await load(t, count, {}, row);
    letGo(h, 0, 300);
    // The pilot keeps pace beside the flight, so the glass goes with him and only the clock ends it.
    const chase = () => {
      const m = h.pilot.physicsBody?.mass || h.pilot.mass;
      queuePhysicsImpulse(h.pilot, { x: (h.core.vel.x - h.pilot.vel.x) * m, y: 0, z: (h.core.vel.z - h.pilot.vel.z) * m });
    };
    let after = null;
    for (let i = 0; i < 160 && after === null; i++) {
      chase(); h.step();
      if (h.foes.every(foe => !foe.alive)) { chase(); h.step(); chase(); h.step(); after = speed(h.core); }
    }
    assert.ok(after !== null, 'all five break before the flight ends');
    for (let i = 0; i < 200 && h.bursts.length === 0; i++) { chase(); h.step(); }
    return { after, launch: h.launched[0].speed, bursts: h.bursts.length, dead: h.foes.filter(foe => !foe.alive).length };
  };
  const light = await run(1), heavy = await run(7);
  t.diagnostic(`one aboard: ${light.launch.toFixed(1)} let go, ${light.after.toFixed(1)} past the fifth; seven aboard: ${heavy.launch.toFixed(1)}, ${heavy.after.toFixed(1)}`);
  assert.equal(light.dead, 5);
  assert.equal(heavy.dead, 5);
  assert.ok(Math.abs(light.launch - heavy.launch) < 0.03 * heavy.launch, 'let go at the same speed');
  assert.ok(heavy.after > light.after, `the heavier haul is faster past the fifth (${heavy.after} against ${light.after})`);
  assert.equal(light.bursts, 1, 'one burst for the light one');
  assert.equal(heavy.bursts, 1, 'one burst for the heavy one');
});
