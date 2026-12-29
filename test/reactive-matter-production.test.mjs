import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { reserveFracture, livePiecesFit } from '../src/systems/hullFracture.js';
import { physics } from '../src/core/physics.js';
import { reactiveMatter, installReactiveEntity } from '../src/systems/reactiveMatter.js';
import { consumeAnchoredPhysicsImpulse, consumePhysicsCommand, resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';

function fixture(systems = [reactiveMatter], sectorId = 'sector_helios_prime') {
  const sim = createSimulation({ seed: 19, systems });
  sim.state.mode = 'flight'; sim.state.world.currentSectorId = sectorId;
  sim.state.run = { kind: 'adventure' };
  const player = sim.spawn({ type: 'ship', isPlayer: true, mass: 16, radius: 3,
    pos: { x: -100, z: -100 }, vel: { x: 0, z: 0 }, collides: true,
    physicsBody: { shape: 'ball', mass: 16, radius: 3, dynamic: true }, data: {} });
  sim.state.playerId = player.id;
  return { sim, state: sim.state, player, system: sim.registry.get('reactiveMatter') };
}

test('Adventure habitat uses real numeric entities and one equal/opposite anchored crane recoil', () => {
  const f = fixture();
  f.sim.runTicks(1);
  const owned = f.state.entityList.filter((e) => e.data?.persistenceOwner === 'reactiveMatter');
  assert.equal(owned.length, 5);
  assert.ok(owned.every((e) => Number.isSafeInteger(e.id)));
  const crate = owned.find((e) => e.data.reactiveMatter.modelId === 'ferro_crate');
  const crane = owned.find((e) => e.data.reactiveMachine);
  const impulse = consumePhysicsCommand(crate).impulses.reduce((sum, row) => sum + row.x, 0);
  const recoil = consumeAnchoredPhysicsImpulse(crane);
  assert.ok(impulse > 0 && recoil.x < 0);
  assert.ok(Math.abs(impulse + recoil.x * resolvePhysicsBodySpec(crane).mass) < 1e-8);
  assert.equal(Object.hasOwn(f.state, 'physicsOwner'), false);
  assert.equal(Object.hasOwn(f.state, 'fieldsKernel'), false);
  assert.ok(crane.data.placeId && crate.data.authoredPayloadAssetId);
  f.sim.dispose();
});

test('Continue carries one undelivered magnet pull to the same pair, even across a second save', t => {
  const a = fixture(), b = fixture();
  t.after(() => { a.sim.dispose(); b.sim.dispose(); });
  a.sim.runTicks(1);
  const take = f => {
    const bodies = f.state.entityList.filter(e => e.alive !== false && e.data?.persistenceOwner === 'reactiveMatter');
    const crate = bodies.find(e => e.data.reactiveMatter.modelId === 'ferro_crate');
    const crane = bodies.find(e => e.data.reactiveMachine);
    return [consumePhysicsCommand(crate)?.impulses.map(({ x, z }) => [x, z]), consumeAnchoredPhysicsImpulse(crane)];
  };
  const saved = structuredClone(a.system.serialize());
  const original = take(a);
  assert.equal(original[0].length, 1);
  assert.ok(original[1].x < 0);
  b.system.deserialize(saved);
  b.system.deserialize(structuredClone(b.system.serialize()));
  b.system._place();
  b.sim.bus.emit('save:loaded', {});
  b.sim.bus.emit('save:loaded', {});
  const resaved = b.system.serialize();
  assert.deepEqual(resaved.pendingFerro, saved.pendingFerro);
  assert.deepEqual(take(b), original);
  b.system.deserialize(resaved);
  b.system._place();
  b.sim.bus.emit('save:loaded', {});
  assert.deepEqual(take(b), original);
  assert.deepEqual(take(b), [undefined, null]);
  const spent = a.system.serialize();
  b.system.deserialize(spent);
  b.system._place();
  b.sim.bus.emit('save:loaded', {});
  assert.deepEqual(take(b), [undefined, null], 'consumed pulls stay consumed');
});

test('a saved pull excludes late arrivals, duplicate entries and invalid timing', t => {
  const a = fixture(), b = fixture();
  t.after(() => { a.sim.dispose(); b.sim.dispose(); });
  a.sim.runTicks(1);
  const crane = a.state.entityList.find(e => e.data?.reactiveMachine);
  const late = { key: 'late', modelId: 'ferro_crate', x: crane.pos.x + 3, z: crane.pos.z };
  installReactiveEntity(a.state, late, a.sim.helpers);
  const saved = a.system.serialize();
  assert.ok(saved.bodies.some(row => row.id === late.key));
  const { pairs } = saved.pendingFerro;
  assert.equal(pairs.length, 1);
  pairs.push({ ...pairs[0] });
  b.system.deserialize(saved);
  b.system._place();
  const added = installReactiveEntity(b.state, late, b.sim.helpers);
  b.sim.bus.emit('save:loaded', {});
  assert.equal(consumePhysicsCommand(added), null);
  const original = b.state.entityList.find(e => e.data?.reactiveMatter?.key === pairs[0].bodyId);
  assert.equal(consumePhysicsCommand(original).impulses.length, 1);
  for (const pendingFerro of [undefined, { dt: 1e9, pairs }, { dt: saved.pendingFerro.dt, pairs: [{ bodyId: 1, anchorId: 2 }] }]) {
    b.system.deserialize({ ...saved, pendingFerro });
    b.system._place();
    b.sim.bus.emit('save:loaded', {});
    assert.equal(b.system.serialize().pendingFerro, undefined);
  }
});

test('a saved demo tape never commands the real Adventure player', () => {
  const f = fixture();
  f.state.reactiveMatterDemo = { tape: [{ from: 0, to: 100, thrust: 1, heading: 0, brake: 1 }] };
  f.sim.runTicks(1);
  assert.equal(consumePhysicsCommand(f.player)?.impulses.length || 0, 0);
  assert.deepEqual([f.player.vel.x, f.player.vel.z], [0, 0]);
  f.sim.dispose();
});

test('the production physics impact bus spends a canister once without a native owner on GameState', async (t) => {
  const f = fixture([physics, reactiveMatter], 'sector_reactive_fixture');
  f.player.pos.set(-8, 0, 0); f.player.vel.set(120, 0, 0);
  const can = installReactiveEntity(f.state, { key: 'can', modelId: 'volatile_canister', x: 0, z: 0 }, f.sim.helpers);
  const receipts = [];
  f.sim.bus.on('physics:impact', (p) => receipts.push({ aId: p.aId, bId: p.bId, speed: p.preSolveClosingSpeed }));
  const owner = f.sim.registry.get('physics');
  assert.equal(await owner.prepareBackend(f.state), true);
  f.sim.runTicks(12);
  assert.ok(receipts.some((r) => (r.aId === can.id || r.bId === can.id) && r.speed >= 48),
    JSON.stringify({ receipts, player: f.player.pos, can: can.pos, native: !!owner._sg02 }));
  assert.equal(f.state.reactiveMatterWorld.bodies.get('can').phase, 'spent');
  assert.equal(f.state.reactiveMatterWorld.reactionLog.filter((r) => r.kind === 'volatile-spent').length, 1);
  assert.equal(Object.hasOwn(f.state, 'physicsOwner'), false);
  owner.destroy?.(); f.system.destroy(); f.sim.dispose();
});

test('derived shard mass and spent custody survive the production save/return path', () => {
  const f = fixture([reactiveMatter], 'sector_ceres_belt');
  const key = 'reactive:sector_ceres_belt:gate';
  const gate = installReactiveEntity(f.state, { key, modelId: 'cryo_gate', x: 100, z: 200 }, f.sim.helpers);
  gate.heat = 100;
  f.sim.runTicks(1);
  const saved = f.system.serialize();
  const shards = saved.bodies.filter((b) => b.parentId === key);
  assert.equal(shards.length, 2);
  assert.deepEqual(shards.map((b) => b.mass), [20, 20]);
  f.system.deserialize(saved);
  f.sim.runTicks(1);
  for (const shard of shards) {
    const live = f.state.entityList.find((e) => e.alive && e.data?.reactiveMatter?.key === shard.id);
    assert.ok(live);
    assert.equal(live.mass, 20);
    assert.equal(resolvePhysicsBodySpec(live).mass, 20);
  }
  assert.equal(f.state.reactiveMatterWorld.terminal.get(key), 'fractured');
  f.sim.dispose();
});

test('a keyed body replaced under the same key syncs the live pose and leaves other bodies untouched', () => {
  const f = fixture();
  f.sim.runTicks(1);
  const key = 'replacement-crate';
  const first = installReactiveEntity(f.state, { key, modelId: 'ferro_crate', x: 10, z: 20 }, f.sim.helpers);
  f.system.update(1 / 60, f.state);
  f.sim.helpers.removeEntity(first.id);
  const live = installReactiveEntity(f.state, { key, modelId: 'ferro_crate', x: 500, z: -300 }, f.sim.helpers);
  const world = f.state.reactiveMatterWorld;
  const others = new Map([...world.bodies]
    .filter(([k]) => k !== key).map(([k, b]) => [k, [b.x, b.z]]));
  let decoyTouches = 0;
  const decoy = f.sim.spawn({ type: 'asteroid', pos: { x: 40, z: 60 }, data: {} });
  const data = decoy.data;
  Object.defineProperty(decoy, 'data', { configurable: true, get() { decoyTouches++; return data; } });
  f.system.update(1 / 60, f.state);
  assert.equal(decoyTouches, 0);
  assert.deepEqual([world.bodies.get(key).x, world.bodies.get(key).z], [live.pos.x, live.pos.z]);
  assert.deepEqual(new Map([...world.bodies]
    .filter(([k]) => k !== key).map(([k, b]) => [k, [b.x, b.z]])), others);
  Object.defineProperty(decoy, 'data', { value: data, writable: true });
  f.sim.dispose();
});

test('hull traffic cannot push a real material hit out of the contact queue', t => {
  const { sim, state, player } = fixture([reactiveMatter], 'sector_reactive_fixture');
  t.after(() => sim.dispose());
  const can = installReactiveEntity(state, { key: 'can', modelId: 'volatile_canister', x: 10 }, sim.helpers);
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 30, z: 0 } });
  const hit = target => sim.bus.emit('physics:impact', {
    aId: player.id, bId: target.id, tick: state.tick, preSolveClosingSpeed: 80,
  });
  hit(can);
  for (let i = 0; i < 150; i++) hit(rock);
  sim.runTicks(1);
  assert.equal(state.reactiveMatterWorld.bodies.get('can').phase, 'spent');
});

test('a full ledger defers the intact canister and gate with all their salvage', t => {
  const f = fixture([reactiveMatter], 'sector_reactive_fixture');
  t.after(() => f.sim.dispose());
  const can = installReactiveEntity(f.state, { key: 'can', modelId: 'volatile_canister', x: 50 }, f.sim.helpers);
  const gate = installReactiveEntity(f.state, { key: 'gate', modelId: 'cryo_gate', x: 200 }, f.sim.helpers);
  const blocked = reserveFracture(f.state, 12);
  for (const target of [can, gate]) f.sim.bus.emit('physics:impact', {
    aId: f.player.id, bId: target.id, tick: f.state.tick, preSolveClosingSpeed: 80, normal: { x: 0, z: 1 },
  });
  f.system.update(1 / 60, f.state);
  const world = f.state.reactiveMatterWorld;
  assert.equal(world.terminal.size, 0);
  assert.equal(world.salvage.size, 0);
  assert.ok(can.collides && gate.collides);
  blocked.cancel();
  f.sim.runTicks(1);
  assert.equal(world.terminal.get('can'), 'spent');
  assert.equal(world.terminal.get('gate'), 'fractured');
  assert.equal(world.salvage.size, 5);
  assert.ok(livePiecesFit(f.state, 27) && !livePiecesFit(f.state, 28));
});
