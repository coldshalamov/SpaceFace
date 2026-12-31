import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { actions } from '../src/systems/actions.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { input } from '../src/systems/input.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { mountedPassageRows } from '../src/world/flightPassageRun.js';
import { passageShotSurface } from '../src/world/passageBank.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

async function mount(t, id, x, z) {
  const flight = [input, actions, physics, combat, tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts];
  const sim = createSimulation({ seed: 42, systems: [...flight, weapons, world], updateOrder: flight });
  const { state, bus, registry } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const site = PASSAGE_BY_SECTOR[id];
  const pos = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), id);
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = id;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const ship = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: pos(x, z),
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = ship.id;
  materializePassage(owner, SECTORS.find(s => s.id === id), active);
  bus.flush();
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  const face = site.bank && state.world.dressing.rows.find(e => e.data.passageBank === site.bank.kind);
  if (site.bank) assert.ok(face && !state.entities.has(face.id));
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  function pirate(x, z) {
    const target = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      team: 1, factionId: 'faction_pirates', rot: site.rot, pos: pos(x, z),
    }));
    target.data.ai = { hostileTeams: [0] };
    return target;
  }
  return { sim, state, bus, registry, site, ship, load, face, pos, pirate };
}

function bankAim({ site, pos, face }) {
  const thickness = face.physicsBody.collisionProxyManifest.primitives[0].r * face.radius;
  return pos(site.bars[site.bank.index][1] + thickness, 0);
}

function beam(room, from, to) {
  const { registry, state, ship } = room;
  const ray = { from: { ...from }, to: { ...to }, dpsThisTick: 10, dmgType: 'energy',
    ownerId: ship.id, weaponId: 'wpn_beam_laser_m' };
  state.combat.beams = [ray];
  registry.get('combat')._applyBeamDamage(state);
  return ray;
}

test('Kepler clips a beam at the actual span and permits a shot below its keel', async t => {
  const room = await mount(t, 'sector_kepler_scar', -80, -54);
  const { sim, state, ship, pos, pirate, bus } = room;
  const target = pirate(-80, 54);
  sim.step();
  const damage = [];
  bus.on('combat:damage', e => damage.push({ ...e }));
  const top = beam(room, ship.pos, pos(-80, 80));
  assert.equal(damage.length, 0, 'the center span must screen the pirate');
  assert.ok(top.blocked);
  assert.ok(Math.hypot(top.to.x - ship.pos.x, top.to.z - ship.pos.z) < 54);
  const plate = beam(room, ship.pos, pos(-255, 20));
  assert.ok(plate.blocked);
  assert.equal(plate.contactId, undefined, 'a reflective plate screens a beam without becoming a target');
  assert.equal(damage.length, 0);
  target.pos.y = -45;
  const low = beam(room, { ...ship.pos, y: -45 }, { ...pos(-80, 80), y: -45 });
  assert.equal(low.contactId, target.id);
  assert.ok(damage.some(e => e.targetId === target.id && e.applied > 0));
  target.pos.y = 0;
  const active = state.world.activeSector;
  state.world.activeSector = null;
  assert.equal(beam(room, ship.pos, pos(-80, 80)).contactId, target.id);
  state.world.activeSector = active;
  state.world.currentSectorId = 'sector_rhea_cinder';
  assert.equal(beam(room, ship.pos, pos(-80, 80)).contactId, target.id);
});

test('a level bolt fired below the Kepler span reaches a low pirate', async t => {
  const room = await mount(t, 'sector_kepler_scar', -80, -54);
  const { sim, state, ship, site, pirate, bus, registry } = room;
  const target = pirate(-80, 54);
  ship.pos.y = target.pos.y = -45;
  const hits = [];
  bus.on('projectile:hit', e => hits.push(e));
  const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  registry.get('weapons')._spawnProjectile(ship, { defId: def.id }, def, site.rot + Math.PI / 2,
    target, false, state, { muzzle: ship.pos });
  sim.runTicks(20);
  assert.deepEqual(hits.map(e => e.targetId), [target.id]);
  assert.ok(hits[0].pos.y < -40);
});

test('Lockjaw only checks its mounted pieces, clips deck fire and leaves a submerged beam clear', async t => {
  const vault = VAULT_BY_SECTOR.sector_pallas_drift;
  const x = vault.offset - 85;
  const room = await mount(t, vault.sectorId, x, -150);
  const { sim, state, pos, site } = room;
  sim.step();
  const pieces = mountedPassageRows(state);
  assert.equal(pieces.length, site.bars.length + vault.bars.length);
  const table = state.world.dressing.byId;
  let reads = 0;
  const get = table.get.bind(table);
  table.get = id => { reads++; return get(id); };
  const far = beam(room, pos(2500, 2500), pos(2600, 2600));
  assert.ok(!far.blocked);
  assert.equal(reads, 0, 'distant fire does not fetch a single passage piece');
  const from = pos(x, -150), to = pos(x, -32);
  const top = beam(room, from, to);
  assert.ok(top.blocked);
  assert.ok(reads <= pieces.length, 'each ray visits at most its mounted set');
  assert.ok(Math.hypot(top.to.x - from.x, top.to.z - from.z) < 64);
  const low = beam(room, { ...from, y: -45 }, { ...to, y: -45 });
  assert.equal(low.to.y, -45);
  assert.ok(!low.blocked);
  assert.equal(low.to.x, to.x);
  assert.equal(low.to.z, to.z);
});

test('Kepler redirects the fitted pulse behind solid cover on the same live bolt', async t => {
  const room = await mount(t, 'sector_kepler_scar', -80, -54);
  const { sim, state, bus, registry, ship, face, pirate } = room;
  const target = pirate(-80, 54);
  const gun = registry.get('weapons');
  const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const slot = { defId: def.id, slotIndex: 0 };
  const hits = [], damage = [], bounces = [];
  bus.on('projectile:hit', e => hits.push(e));
  bus.on('combat:damage', e => damage.push({ ...e }));
  bus.on('projectile:bounced', e => bounces.push(e));
  function fire(point) {
    const dir = Math.atan2(point.z - ship.pos.z, point.x - ship.pos.x);
    const spec = gun._attackSpecFor(slot, def, state, ship);
    gun._emitProjectileVolley(ship, slot, def, dir, null, false, state, spec, ship.pos);
    sim.runTicks(49);
  }
  const aim = bankAim(room);
  fire(aim);
  assert.equal(hits[0]?.targetId, face.id);
  assert.equal(hits[0]?.attackContinued, undefined);
  ship.data.fittings.push('mod_bank_shot');
  fire(target.pos);
  assert.equal(hits[1]?.targetId, state.world.activeSector.dressing[0].id);
  assert.equal(damage.length, 0);
  fire(aim);
  assert.deepEqual(hits.slice(2).map(e => e.targetId), [face.id, target.id]);
  assert.equal(hits[2].projectileId, hits[3].projectileId);
  assert.equal(hits[2].receipt.material, 'plate');
  assert.equal(hits[2].attackContinued, true);
  assert.equal(bounces.length, 1);
  assert.equal(bounces[0].targetId, face.id);
  assert.equal(projectBridgeEvent('projectile:bounced', bounces[0]).dropped, false);
  assert.ok(damage.some(e => e.targetId === target.id && e.attackerId === ship.id && e.applied > 0));
  assert.equal(passageShotSurface(state, hits[2]), null, 'a past receipt cannot bank again');
});

test('Kepler lets a gunner save an uncompiled bullet once, using only the live plate and receipt', async t => {
  const room = await mount(t, 'sector_kepler_scar', -80, -54);
  const { sim, state, bus, registry, ship, face, pirate } = room;
  const target = pirate(-80, 54);
  const gun = registry.get('weapons');
  const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  state.player.pilot = { nodes: ['gunner_ricochet'] };
  const aim = bankAim(room);
  const hits = [];
  bus.on('projectile:hit', e => {
    hits.push(e);
    if (e.targetId !== face.id) return;
    assert.equal(passageShotSurface(state, e)?.id, face.id);
    assert.equal(passageShotSurface(state, { ...e, receipt: { ...e.receipt } }), null);
    assert.equal(passageShotSurface(state, { ...e, projectileId: -1 }), null);
    const active = state.world.activeSector;
    state.world.activeSector = null;
    assert.equal(passageShotSurface(state, e), null);
    state.world.activeSector = active;
  });
  const dir = Math.atan2(aim.z - ship.pos.z, aim.x - ship.pos.x);
  gun._spawnProjectile(ship, { defId: def.id }, def, dir, null, false, state, { muzzle: ship.pos });
  sim.runTicks(53);
  assert.deepEqual(hits.map(e => e.targetId), [face.id, target.id]);
  assert.equal(hits[0].projectileId, hits[1].projectileId);
  const speed = e => Math.hypot(e.projectileVelocity.x, e.projectileVelocity.z);
  assert.ok(Math.abs(speed(hits[1]) / speed(hits[0]) - 0.8) < 0.01);
});

// Give the load a repeatable incoming velocity. The real F release owns
// throw credit. Native contacts, carry spend and the exit are unassisted.
function pushTank({ sim, site, load }) {
  const impulse = -190 * load.mass;
  sim.helpers.combatPhysics.applyImpulse({ entityId: load.id, impulse: { x: impulse * site.cos, z: impulse * site.sin } });
  sim.step();
}

function releaseTank(room) {
  const { sim, state, bus, registry, load } = room;
  const shots = [];
  bus.on('massline:throw', e => shots.push(e));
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
  tapF();
  assert.equal(state.player.tether.targetId, load.id);
  pushTank(room);
  tapF();
  assert.deepEqual(shots.map(e => e.payloadId), [load.id]);
}

test('Rhea returns the released quench tank through the chute into a pirate', async t => {
  const room = await mount(t, 'sector_rhea_cinder', -67, 26);
  const { sim, bus, ship, load, face, pirate, registry, state } = room;
  const banks = [], damage = [];
  bus.on('combat:wallBank', e => banks.push(e));
  bus.on('combat:damage', e => damage.push({ ...e }));
  const target = pirate(-50, 94);
  releaseTank(room);
  registry.get('collisionConsequences')._onImpact({
    consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
    aId: face.id, bId: load.id, bGeneration: load.occupantGeneration,
    contactAdmitted: true, normal: { x: 1, z: 0 }, impulse: 100, preSolveClosingSpeed: 100,
  });
  assert.equal(banks.length, 0, 'a copied hit shape cannot launch the tank');
  sim.runTicks(112);
  assert.equal(banks.length, 1);
  assert.equal(banks[0].entityId, load.id);
  assert.equal(banks[0].surfaceId, face.id);
  assert.ok(banks[0].bounceSpeed > 0 && banks[0].bounceSpeed <= 120);
  assert.equal(projectBridgeEvent('combat:wallBank', banks[0]).dropped, false);
  assert.ok(damage.some(e => e.targetId === target.id && e.impactorId === load.id
    && e.attackerId === ship.id && e.applied > 0 && e.origin.kind === 'collision'));
});

test('Rhea leaves an unthrown quench tank to the ordinary solver', async t => {
  const room = await mount(t, 'sector_rhea_cinder', -67, 26);
  const { sim, bus, load, face } = room;
  const banks = [];
  let struck = false;
  bus.on('combat:wallBank', e => banks.push(e));
  bus.on('physics:impact', e => {
    if ([e.aId, e.bId].includes(face.id) && [e.aId, e.bId].includes(load.id)) struck = true;
  });
  sim.runTicks(3);
  pushTank(room);
  sim.runTicks(34);
  assert.equal(struck, true);
  assert.equal(banks.length, 0);
  assert.ok(Math.hypot(load.vel.x, load.vel.z) < 90);
});

test('Rhea preserves the faster fitted Bounce without stacking another impulse', async t => {
  const room = await mount(t, 'sector_rhea_cinder', -67, 26);
  const { sim, bus, ship, load, face } = room;
  ship.data.fittings.push('mod_bank_shot');
  let solved;
  bus.on('physics:impact', e => {
    if ([e.aId, e.bId].includes(face.id) && [e.aId, e.bId].includes(load.id)) {
      solved = Math.hypot(load.vel.x, load.vel.z);
    }
  });
  releaseTank(room);
  assert.equal(load.carry.bounce, 1);
  sim.runTicks(30);
  assert.equal(load.carry.bounce, 0);
  assert.ok(solved > 105, 'the fitted rebound beats the returning rail at this speed');
  assert.ok(Math.hypot(load.vel.x, load.vel.z) <= solved + 1);
});
