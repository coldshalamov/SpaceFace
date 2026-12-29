import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { actions } from '../src/systems/actions.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector, planEncountersDay } from '../src/systems/encounterDirector.js';
import { input } from '../src/systems/input.js';
import { EXPLOSIVE_BLAST_RADIUS, lootShards } from '../src/systems/lootShards.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { isFlungRelease, masslineThrow } from '../src/systems/masslineThrow.js';
import { mines, MINE_HANDLING_FUSE_S } from '../src/systems/mines.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';

const SECTOR = 'sector_pallas_drift';
const SEED = 4242;
const zones = zonesForSector(SECTOR);
const bookings = new Map();
for (let day = 0; day < 60; day++) {
  for (const row of planEncountersDay(SEED, SECTOR, day, zones)) {
    if (!bookings.has(row.shapeId)) bookings.set(row.shapeId, row);
  }
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function segmentGap(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

// Use an ordinary booking with the fire-time gates intact. Keep the squad
// on its starting marks while real bolts, tow lines and loose bodies move.
function flight(t, pos) {
  const order = [input, actions, spawnBudget, encounterDirector, mines, physics, combat,
    tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts, lootShards];
  const sim = createSimulation({ seed: SEED, systems: [...order, weapons], updateOrder: order });
  const { state, bus, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.story.beatIndex = 3;
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = SECTOR;
  const ship = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free',
    pos,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = ship.id;
  const start = async () => {
    bus.flush();
    assert.equal(await solver.prepareBackend(state, {}), true);
    sim.step();
  };
  return { sim, state, bus, registry, ship, start };
}

function stage(t, shapeId, { approach = { x: 420, z: 0 }, obstruction = false } = {}) {
  const row = bookings.get(shapeId);
  assert.ok(row, shapeId + ' has a reachable Pallas booking');
  const anchor = row.zoneCenter;
  const room = flight(t, { x: anchor.x + approach.x, z: anchor.z + approach.z });
  const { sim, state, registry } = room;
  const rock = obstruction && sim.spawn({ type: 'asteroid', radius: 18,
    pos: { x: anchor.x, z: anchor.z - 100 }, hull: 500 });
  const result = registry.get('encounterDirector').requestAuthoredEncounter({
    shapeId, encounterId: row.encounterId, sectorId: SECTOR, anchor,
    zoneType: row.zoneType, zoneRadius: row.zoneRadius,
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const live = state.encounterDirector.live[row.encounterId];
  const get = id => state.entities.get(id);
  const role = name => live.ids.filter(id => live.roles[id] === name).map(get);
  return { ...room, live, get, role, rock };
}

function releaseAt({ sim, state, bus, registry }, load, target = null) {
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const point = { ...load.pos, active: true, screenX: 960, screenY: 320 };
  send({ type: 'pointermove', clientX: 960, clientY: 320 });
  send({ type: 'cursorProjection', ...load.pos, tetherPointer: point });
  sim.step();
  const tapF = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    sim.step();
  };
  const throws = [];
  bus.on('massline:throw', e => throws.push(e.payloadId));
  tapF();
  assert.equal(state.player.tether?.targetId, load.id);
  // Supply a swing's approach velocity through the real impulse owner.
  // F releases it. The mine and cargo systems decide who, if anyone, is hit.
  const fuseAt = load.data.fuseAt;
  if (target) {
    const k = 190 * load.mass / distance(load.pos, target.pos);
    sim.helpers.combatPhysics.applyImpulse({ entityId: load.id, impulse: {
      x: (target.pos.x - load.pos.x) * k, z: (target.pos.z - load.pos.z) * k,
    } });
    sim.step();
  }
  tapF();
  assert.ok(!state.player.tether?.active);
  assert.equal(load.data.fuseAt, fuseAt);
  return throws;
}

test('Mason clears the whole crossing when a rock lies between the old waypoints', t => {
  const { rock, live, role, ship, get } = stage(t, 'mason_cover', { obstruction: true });
  const { waypoints, coverId } = live.data.yard;
  assert.ok(segmentGap(rock.pos, waypoints[0], waypoints[2]) > rock.radius + 22);
  const gun = role('raider')[1];
  assert.ok(segmentGap(get(coverId).pos, gun.pos, ship.pos) < 1);
});

for (const moving of [false, true]) {
  test('a raider bolt physically stops on the Mason’s ' + (moving ? 'moving rib' : 'gantry wreck'), async t => {
    const { state, bus, sim, ship, start, get, live, role, registry } = stage(t, 'mason_cover');
    const { sectionId, coverId } = live.data.yard;
    const shield = get(moving ? sectionId : coverId);
    const gun = role('raider')[moving ? 0 : 1];
    if (moving) {
      ship.pos.x = shield.pos.x + 0.4 * (shield.pos.x - gun.pos.x);
      ship.pos.z = shield.pos.z + 0.4 * (shield.pos.z - gun.pos.z);
    }
    await start();
    const hits = [];
    bus.on('projectile:hit', e => hits.push(e.targetId));
    const angle = Math.atan2(ship.pos.z - gun.pos.z, ship.pos.x - gun.pos.x);
    const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
    registry.get('weapons')._spawnProjectile(gun, { defId: def.id }, def, angle,
      ship, false, state, { muzzle: gun.pos });
    sim.runTicks(96);
    assert.deepEqual(hits, [shield.id]);
    assert.ok(shield.alive && shield.hull > 0, 'cover holds beyond one hit');
  });
}

test('throwing the Mason’s rib into the open flank hurts the raider and leaves an obligation', async t => {
  const room = stage(t, 'mason_cover');
  const { bus, sim, ship, start, get, live, role } = room;
  const shield = get(live.data.yard.sectionId);
  const target = role('raider')[0];
  const extension = 88 / distance(shield.pos, target.pos);
  ship.pos.x = shield.pos.x + (shield.pos.x - target.pos.x) * extension;
  ship.pos.z = shield.pos.z + (shield.pos.z - target.pos.z) * extension;
  await start();
  const hits = [];
  bus.on('combat:damage', e => {
    if (e.targetId === target.id && e.attackerId === ship.id) hits.push(e.applied);
  });
  assert.deepEqual(releaseAt(room, shield, target), [shield.id]);
  sim.runTicks(125);
  assert.equal(live.data.yard.obligation, 'workpiece_diverted');
  assert.ok(hits.some(amount => amount > 0));
});

test('Mine Garden admits a clean return tow and a turn from the rear picket into a live throw', async t => {
  const room = stage(t, 'the_mine_garden', { approach: { x: -120, z: 420 } });
  const { get, live, ship, sim, bus, start, state } = room;
  const { edge, dir, mineIds, podIds, freighterId, layerId } = live.data.garden;
  const local = (f, s) => ({ x: edge.x + dir.x * f - dir.z * s, z: edge.z + dir.z * f + dir.x * s });
  const freighter = get(freighterId), layer = get(layerId);
  const bend = local(244, 0), cast = local(244, 90);
  assert.ok(segmentGap(freighter.pos, ship.pos, edge) > ship.radius + freighter.radius);
  for (const mine of mineIds.map(get)) {
    const clear = (a, b) => segmentGap(mine.pos, a, b) > mine.data.triggerRadius + ship.radius;
    assert.ok(clear(ship.pos, edge) && clear(edge, bend) && clear(bend, cast));
    for (const pod of podIds.map(get)) assert.ok(clear(pod.pos, freighter.pos));
  }
  Object.assign(ship.pos, cast);
  const load = get(mineIds.at(-1));
  assert.ok(segmentGap(load.pos, cast, layer.pos) < 1);
  const snaps = [];
  bus.on('mines:triggered', e => snaps.push({ ...e, at: state.simTime }));
  await start();
  const before = state.simTime;
  const throws = releaseAt(room, load, layer);
  sim.runTicks(72);
  const hits = snaps.filter(e => e.mineId === load.id);
  assert.equal(hits.length, 1);
  const [hit] = hits;
  assert.equal(hit?.targetId, layer.id);
  assert.ok(hit.at - before < MINE_HANDLING_FUSE_S && layer.hull < layer.hullMax);
  assert.deepEqual(throws, [load.id]);
});

test('setting a mine down keeps the old deadline and does not save a pilot inside its blast', async t => {
  const room = flight(t, { x: 0, z: 0 });
  const { sim, registry, bus, ship } = room;
  const mine = registry.get('mines').placeMine({ ownerId: 'pirate', team: 1,
    pos: { x: 65, z: 0 }, armDelayS: 0, triggerRadius: 45 });
  await room.start();
  const hits = [];
  bus.on('mines:triggered', e => hits.push(e));
  assert.deepEqual(releaseAt(room, mine), []);
  assert.ok(Number.isFinite(mine.data.fuseAt) && !mine.data.playerThrown);
  sim.runTicks(100);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].targetId, ship.id);
  assert.equal(hits[0].expired, true);
});

for (const arena of [false, true]) {
  test((arena ? 'an arena mine' : 'a friendly mine') + ' keeps its owner and causes a single hit on a fast cut', async t => {
    const room = flight(t, { x: 0, z: 0 });
    const { sim, registry, bus, ship, state } = room;
    if (arena) state.run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active', wave: 7 };
    const ownerId = arena ? 'survival-arena' : ship.id;
    const enemy = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      team: 1, pos: { x: 210, z: 0 }, factionId: 'faction_reach',
    }));
    const mine = registry.get('mines').placeMine({ ownerId, team: arena ? 1 : ship.team,
      pos: { x: 90, z: 0 }, armDelayS: 0, triggerRadius: 45 });
    await room.start();
    const hits = [], whips = [], damage = [];
    const pilotHealth = ship.hull + ship.shield;
    const targetHealth = enemy.hull + enemy.shield;
    bus.on('mines:triggered', e => hits.push(e));
    bus.on('tether:whipImpact', e => whips.push(e.targetId));
    bus.on('combat:damage', e => damage.push({ source: e.attackerId, target: e.targetId,
      amount: e.applied, cause: e.origin?.kind }));
    const throws = releaseAt(room, mine, enemy);
    sim.runTicks(72);
    assert.deepEqual(hits.map(e => [e.ownerId, e.targetId]), [[ownerId, enemy.id]]);
    assert.equal(damage.length, 1);
    assert.equal(damage[0].source, ship.id);
    assert.equal(damage[0].target, enemy.id);
    assert.equal(damage[0].cause, 'mine');
    assert.ok(damage[0].amount > 0);
    assert.ok(enemy.hull + enemy.shield < targetHealth);
    assert.equal(ship.hull + ship.shield, pilotHealth);
    assert.deepEqual(whips, []);
    assert.deepEqual(throws, [mine.id]);
  });
}

test('only explicitly tetherable, armed, unspent mines count as ammunition at release speed', () => {
  const data = { armed: true, masslineTetherable: true };
  const charge = { type: 'mine', hull: 5, alive: true, data, vel: { x: 25, z: 0 } };
  assert.equal(isFlungRelease({}, charge), true);
  for (const delta of [{ alive: false }, { hull: 0 }, { vel: { x: 24, z: 0 } },
    { data: { armed: true } }, { data: { ...data, triggered: true } },
    { data: { ...data, armed: false } }, { data: { ...data, masslineTetherable: false } }]) {
    assert.equal(isFlungRelease({}, { ...charge, ...delta }), false);
  }
});

test('The Long Tail leaves a crossing between moving clusters and one fuel cell to throw at the leader', async t => {
  const room = stage(t, 'volatile_tail');
  const { role, state, ship, live, start, sim, bus } = room;
  const [tender] = role('hauler'), [leader, ...wing] = role('raider');
  const dir = live.data.tailDir;
  const behind = e => (tender.pos.x - e.pos.x) * dir.x + (tender.pos.z - e.pos.z) * dir.z;
  const pods = state.entityList.filter(e => e.data?.commodityId === 'cmdty_fuel_cells' && e.type === 'payload')
    .sort((a, b) => behind(a) - behind(b));
  assert.equal(pods.length, 5);
  assert.ok(behind(pods[2]) - behind(pods[1]) > 80);
  const load = pods.at(-1);
  const gap = distance(leader.pos, load.pos);
  assert.ok(gap > leader.radius + load.radius && gap < EXPLOSIVE_BLAST_RADIUS);
  assert.ok(wing.every(e => distance(e.pos, load.pos) > EXPLOSIVE_BLAST_RADIUS));
  const k = (behind(load) - 123) / (behind(leader) - behind(load));
  ship.pos.x = load.pos.x + k * (load.pos.x - leader.pos.x);
  ship.pos.z = load.pos.z + k * (load.pos.z - leader.pos.z);
  await start();
  const slams = [], hull = tender.hull;
  const velocity = { x: leader.vel.x, z: leader.vel.z };
  bus.on('cargo:volatileSlam', e => slams.push(e));
  const throws = releaseAt(room, load, leader);
  sim.runTicks(30);
  assert.deepEqual(throws, [load.id]);
  assert.ok(slams.some(e => e.podId === load.id && e.thrownFuse && e.appliedImpulse > 0));
  assert.ok(distance(leader.vel, velocity) > 0.1);
  assert.equal(tender.hull, hull);
});

test('the next live cell clears the tender’s hull and leaves the hold only once', async t => {
  const { role, state, sim, start } = stage(t, 'volatile_tail');
  const [tender] = role('hauler');
  const quantity = () => tender.data.cargo.cmdty_fuel_cells;
  const before = quantity();
  const pods = () => state.entityList.filter(e => e.type === 'payload' && e.data?.ownerId === tender.id);
  const initial = new Set(pods().map(e => e.id));
  await start();
  sim.runTicks(125);
  const drops = pods().filter(e => !initial.has(e.id));
  assert.equal(drops.length, 1);
  assert.ok(distance(drops[0].pos, tender.pos) > drops[0].radius + tender.radius);
  assert.equal(before - quantity(), drops[0].data.amount);
  assert.equal(tender.data.cargoManifest.totalQty, quantity());
});

test('arriving on any side of the chase leaves room to choose an approach', t => {
  for (const [x, z] of [[0, 0], [270, 0], [-270, 0], [0, 350], [0, -350]]) {
    const { ship, state, role } = stage(t, 'volatile_tail', { approach: { x, z } });
    const [tender] = role('hauler');
    assert.ok(distance(tender.pos, ship.pos) <= 341);
    for (const e of [...role('raider'), ...state.entityList.filter(b => b.data?.ownerId === tender.id)]) {
      assert.ok(distance(e.pos, ship.pos) > e.radius + ship.radius + 32);
    }
  }
});
