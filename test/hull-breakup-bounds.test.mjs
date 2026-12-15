import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { registerPool, POOL_CAPS } from '../src/core/poolCaps.js';
import { createSimulation } from '../src/core/sim.js';
import { save } from '../src/save/saveSystem.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { livePiecesFit, reserveFracture, noteLethalBlow, restoreCollisionTearOffs, spawnCollisionTearOff, spawnFracturePieces, spawnKillPlates } from '../src/systems/hullFracture.js';
import { mining } from '../src/systems/mining.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';

function harness(seed = 231) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 10;
  state.world.currentSectorId = 'test';
  const bus = createBus();
  const helpers = {};
  Object.create(core).init({ state, bus, helpers });
  const ctx = { state, helpers, bus };
  const aftermath = Object.assign(Object.create(aftermathWrecks), ctx);
  return { ...ctx, aftermath };
}

function source(h, type = 'wreck', data = {}) {
  return h.helpers.spawnEntity({
    type, pos: { x: 80, z: -40 }, vel: { x: 0, z: 0 },
    radius: 14, mass: 800, hull: 100, hullMax: 100, collides: true,
    physicsBody: { shape: 'capsule', dynamic: true, mass: 800, radius: 14 },
    data,
  });
}

function note(entity, count = 2) {
  return {
    victimId: entity.id, pos: entity.pos, vel: entity.vel,
    radius: entity.radius, mass: entity.mass, normal: { x: 1, z: 0 },
    closingSpeed: 50, count, tick: 600,
  };
}

function impact(h, entity, deltaV = 40) {
  h.aftermath._shedChipsFromWreck(entity, true, { normal: { x: 1, z: 0 } },
    entity.physicsBody.mass * deltaV, h.state);
  h.helpers.drainEntitySpawnJobs();
}

test('a loose body gets one physical breakup in its lifetime, including after cooldown', () => {
  const h = harness();
  const wreck = source(h);
  impact(h, wreck, 20);
  assert.equal(h.state.entityList.length, 2, 'first impact creates one physical chip');
  h.state.simTime += 3;
  impact(h, wreck, 20);
  assert.equal(h.state.entityList.length, 2, 'the same body cannot mint another spray');
});

test('physical hull pieces and tear-off descendants cannot recursively shed more bodies', () => {
  for (const spawn of [spawnCollisionTearOff, spawnFracturePieces]) {
    const h = harness();
    const ship = source(h, 'ship');
    const result = spawn(h, note(ship));
    const pieces = Array.isArray(result) ? result : result.pieces;
    assert.equal(pieces.length, 2);
    assert.ok(pieces.every((piece) => Number.isFinite(piece.angVel)), 'finite physical spin');
    assert.ok(pieces.every((piece) => piece.physicsBody.mass >= 2),
      'exercise real descendants above the old recursive admission mass floor');
    const count = h.state.entityList.length;
    for (const piece of pieces) impact(h, piece);
    assert.equal(h.state.entityList.length, count, 'descendant contacts add no physics bodies');
  }
});

test('legacy saved fracture, tear-off, and ship-wreck stamps remain terminal', () => {
  for (const data of [
    { fracturePiece: 'remainder' },
    { collisionTearOff: true },
    { parentType: 'ship' },
    { impactChipCount: 1 },
  ]) {
    const h = harness();
    const fragment = source(h, 'wreck', data);
    impact(h, fragment);
    assert.equal(h.state.entityList.length, 1, JSON.stringify(data));
  }
});

test('a previously chipped ship cannot split into more hull bodies on death', () => {
  const h = harness();
  const ship = source(h, 'ship');
  assert.equal(spawnCollisionTearOff(h, note(ship)).length, 2);
  assert.equal(spawnFracturePieces(h, note(ship)), null);
});

test('a field of original loose wrecks cannot bypass the shared live-fragment budget', () => {
  const h = harness();
  const wrecks = Array.from({ length: 100 }, (_, i) => {
    const wreck = source(h);
    wreck.pos.x += i * 100;
    return wreck;
  });
  for (const wreck of wrecks) impact(h, wreck);
  const pieces = h.state.entityList.filter((entity) => entity.data?.collisionTearOff);
  assert.ok(pieces.length <= 32, `100 original wrecks produced ${pieces.length} live physics shards`);
  assert.ok(pieces.length > 0, 'hard impacts still produce physical salvage');
});

test('ship tear-offs and lethal hull splits share the loose-wreck budget atomically', () => {
  const h = harness();
  for (let i = 0; i < 15; i++) {
    h.state.tick++;
    const ship = source(h, 'ship');
    assert.equal(spawnFracturePieces(h, note(ship)).pieces.length, 2);
  }
  const ship = source(h, 'ship');
  assert.equal(spawnCollisionTearOff(h, note(ship, 1)).length, 1);
  const doomed = source(h, 'ship');
  const before = h.state.entityList.length;
  assert.equal(spawnFracturePieces(h, note(doomed)), null, 'one remaining slot cannot create half a lethal split');
  assert.equal(h.state.entityList.length, before);
  impact(h, source(h));
  assert.equal(h.state.entityList.filter(e => e.data?.collisionTearOff).length, 1,
    'two requested chips cannot spend the last slot');
  impact(h, source(h), 20);
  assert.equal(h.state.entityList.filter((entity) => entity.data?.fracturePiece || entity.data?.collisionTearOff).length, 32);
  assert.equal(spawnCollisionTearOff(h, note(source(h, 'ship'))), null, 'ship plating cannot bypass loose-wreck saturation');
  doomed.alive = false;
  noteLethalBlow(h.state, doomed.id, { hullBefore: 100, hullMax: 100, rawBlow: 500,
    originKind: 'weapon', tick: h.state.tick });
  const miner = Object.assign(Object.create(mining), h, { registry: { get: () => null },
    _lootToPool: () => ({ cmdty_scrap_metal: 2 }) });
  const wreck = miner._onShipDestroyed({ id: doomed.id, type: 'ship', pos: doomed.pos });
  assert.equal(wreck.type, 'wreck', 'a saturated kill still leaves salvage through the production death owner');
  assert.equal(wreck.data.fracturePiece, undefined);
  assert.equal(wreck.data.salvagePool.cmdty_scrap_metal, 2);
});

test('both siblings and their slots exist before any spawn listener can try the same break', () => {
  const h = harness();
  const ship = source(h, 'ship');
  const seen = [];
  h.bus.on('entity:spawned', ({ entity }) => {
    if (!entity.data?.fracturePiece) return;
    seen.push(h.state.entityList.filter(e => e.data?.fracturePiece).length);
    assert.ok(livePiecesFit(h.state, 30));
    assert.equal(livePiecesFit(h.state, 31), false);
    assert.equal(spawnFracturePieces(h, note(ship)), null);
  });
  assert.equal(spawnFracturePieces(h, note(ship)).pieces.length, 2);
  assert.deepEqual(seen, [2, 2]);
});

test('the native and arena limits refuse a whole group before spending the primary', () => {
  const h = harness();
  const ship = source(h, 'ship');
  const bound = [];
  const opts = { markerId: 'valuable', salvagePool: { cmdty_precious: 9 }, bindAftermath: e => bound.push(e) };
  let occupied = POOL_CAPS.wrecks.cap;
  registerPool('wrecks', { count: () => occupied, evictOldest() { assert.fail('no eviction'); } }, h.state);
  assert.equal(spawnFracturePieces(h, note(ship), opts), null);
  occupied--;
  for (const [count, removals] of [[11, 0], [1, 8]]) {
    const held = reserveFracture(h.state, count, { removals });
    assert.ok(held);
    assert.equal(spawnFracturePieces(h, note(ship), opts), null);
    assert.deepEqual(h.state.entityList, [ship]);
    assert.equal(ship.data.physicalBreakup, undefined);
    assert.equal(bound.length, 0);
    held.cancel();
  }
  const split = spawnFracturePieces(h, note(ship), opts);
  assert.deepEqual(bound, [split.pieces[1]]);
  assert.equal(bound[0].data.salvagePool.cmdty_precious, 9);
});

test('a queued wreck impact holds capacity until mint, recycle or hard sector exit', () => {
  const h = harness();
  function queue(wreck) {
    h.aftermath._shedChipsFromWreck(wreck, true, { normal: { x: 1, z: 0 } },
      wreck.physicsBody.mass * 40, h.state);
    assert.equal(livePiecesFit(h.state, 31), false);
    assert.equal(h.helpers.pendingEntitySpawnJobs(), 1);
  }
  const spent = source(h, 'wreck', { parentType: 'ship' });
  h.aftermath._shedChipsFromWreck(spent, true, { normal: { x: 1, z: 0 } },
    spent.physicsBody.mass * 40, h.state);
  assert.equal(h.helpers.pendingEntitySpawnJobs(), 0);
  assert.ok(livePiecesFit(h.state, 32), 'a spent wreck cannot block a legitimate split before drain');
  const wreck = source(h);
  queue(wreck);
  h.helpers.removeEntity(wreck.id, { immediate: true });
  const next = source(h);
  assert.equal(next.id, wreck.id);
  h.helpers.drainEntitySpawnJobs();
  assert.equal(next.mass, 800);
  assert.ok(livePiecesFit(h.state, 32));
  queue(next);
  h.bus.emit('sector:exit', {});
  assert.equal(h.helpers.pendingEntitySpawnJobs(), 0);
  assert.ok(livePiecesFit(h.state, 32));
  queue(next);
  h.helpers.drainEntitySpawnJobs();
  assert.ok(livePiecesFit(h.state, 30));
  assert.equal(livePiecesFit(h.state, 31), false);
});

test('Continue re-derives slots from saved physical pieces and discards unsaved promises', t => {
  const sim = createSimulation({ seed: 555, systems: [collisionConsequences, save] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.run = { kind: 'adventure' };
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player })).id;
  const ship = source(sim, 'ship');
  const { pieces } = spawnFracturePieces(sim, note(ship));
  // Select these real pieces for the ordinary persistent-entity save route.
  for (const piece of pieces) piece.flags.persistent = true;
  const saver = sim.registry.get('save');
  const envelope = JSON.parse(JSON.stringify(saver.serialize('fracture')));
  const old = reserveFracture(state, 3);
  assert.ok(old);
  assert.equal(livePiecesFit(state, 28), false);
  assert.ok(saver.loadEnvelope(envelope, 'fracture'));
  const restored = state.entityList.filter(e => e.alive && e.data?.fracturePiece);
  assert.equal(restored.length, 2);
  assert.ok(livePiecesFit(state, 30));
  assert.equal(livePiecesFit(state, 31), false);
  assert.equal(old.commit(helpers, [{}]), null, 'pre-load callbacks cannot mint against a new world');
  helpers.removeEntity(restored[0].id, { immediate: true });
  assert.ok(livePiecesFit(state, 31));
  assert.equal(livePiecesFit(state, 32), false);
});

test('transient plating expires through the normal lifetime owner and frees shared capacity', () => {
  const h = harness();
  const parent = source(h);
  const pieces = spawnCollisionTearOff(h, note(parent));
  assert.ok(pieces.every((piece) => piece.ttl === 60));
  const lifecycle = Object.assign(Object.create(core), { bus: h.bus });
  lifecycle.lifetimeSweep(61, h.state);
  for (const piece of pieces) assert.equal(h.state.entities.has(piece.id), false);
  assert.ok(h.state.entities.has(parent.id), 'durable source wreck remains salvageable');
  const next = source(h);
  assert.equal(spawnCollisionTearOff(h, note(next)).length, 2);
});

test('old saves consolidate excess plating, retain its salvage and preserve cargo and durable hulls', () => {
  const h = harness();
  const addOldChips = () => Array.from({ length: 100 }, () => source(h, 'wreck', {
    collisionTearOff: true, salvagePool: { cmdty_scrap_metal: 1 },
  }));
  const old = addOldChips();
  const durable = source(h, 'wreck', { fracturePiece: 'remainder', salvagePool: { cmdty_precious: 7 } });
  const cargo = source(h, 'wreck', { collisionTearOff: true,
    cargo: { items: { cmdty_ore: 5 } }, salvagePool: { cmdty_scrap_metal: 3 } });
  h.state.player.tether = { active: true, targetId: old[99].id };
  const consequences = Object.create(collisionConsequences);
  consequences.init({ ...h, registry: { get: () => null } });
  try {
    const livePieces = () => h.state.entityList.filter((entity) => entity.alive
      && (entity.data?.collisionTearOff || entity.data?.fracturePiece));
    const scrap = () => livePieces().reduce((sum, entity) => sum + (entity.data.salvagePool?.cmdty_scrap_metal || 0), 0);
    assert.equal(livePieces().length, 32, 'initialization repairs an already inflated save');
    assert.equal(scrap(), 103, 'retired chips transfer their salvage into a retained body');
    assert.equal(durable.alive, true);
    assert.equal(durable.ttl, Infinity, 'durable lethal salvage keeps its lifetime');
    assert.equal(cargo.alive, true);
    assert.deepEqual(cargo.data.cargo.items, { cmdty_ore: 5 });
    assert.equal(old[99].alive, true, 'the player keeps the currently tethered body');
    assert.ok(livePieces().filter((piece) => piece !== durable && piece !== cargo && piece !== old[99])
      .every((piece) => piece.ttl === 60), 'legacy transient chips acquire a finite remaining lifetime');
    addOldChips();
    h.bus.emit('save:loaded', {});
    assert.equal(livePieces().length, 32, 'Continue also repairs the newly restored population');
    assert.equal(scrap(), 203);
  } finally {
    consequences.destroy();
  }
});

test('cleanup preserves authoritative attachment endpoints before player mirrors are adopted', () => {
  const h = harness();
  const chips = Array.from({ length: 40 }, () => source(h, 'wreck', {
    collisionTearOff: true, salvagePool: { cmdty_scrap_metal: 1 },
  }));
  h.state.combat.attachments = { byId: {
    npcTow: { state: 'active', ownerId: chips[38].id, targetId: chips[39].id },
    released: { state: 'broken', ownerId: chips[32].id, targetId: chips[33].id },
  } };
  h.state.player.remoteMassline = { active: true, sourceId: chips[35].id,
    targetId: chips[36].id, caughtId: chips[37].id };
  restoreCollisionTearOffs(h.state);
  for (const i of [35, 36, 37, 38, 39]) assert.equal(chips[i].alive, true, `active endpoint ${i}`);
  assert.equal(chips[32].alive, false, 'a broken attachment does not keep decorative chips alive');
  assert.equal(chips[33].alive, false);
  assert.equal(h.state.entityList.filter((entity) => entity.alive).length, 32);
  assert.equal(h.state.entityList.filter((entity) => entity.alive)
    .reduce((sum, entity) => sum + entity.data.salvagePool.cmdty_scrap_metal, 0), 40);
});

test('attached plating survives its TTL and resumes normal expiry after release', () => {
  const h = harness();
  const parent = source(h);
  const [piece] = spawnCollisionTearOff(h, note(parent, 1));
  const cargoChip = source(h, 'wreck', { collisionTearOff: true, cargo: { cmdty_ore: 5 } });
  h.state.combat.attachments = { byId: { cargoTow: {
    state: 'active', ownerId: parent.id, targetId: cargoChip.id,
  }, tow: {
    state: 'active', ownerId: parent.id, targetId: piece.id,
  } } };
  const consequences = Object.create(collisionConsequences);
  consequences.init({ ...h, registry: { get: () => null } });
  const lifecycle = Object.assign(Object.create(core), { bus: h.bus });
  try {
    for (let i = 0; i < 65; i++) {
      h.state.tick++;
      h.state.simTime++;
      consequences.update(1, h.state);
      lifecycle.lifetimeSweep(1, h.state);
    }
    assert.equal(h.state.entities.has(piece.id), true, 'an attached chip must not vanish during a tow');
    assert.equal(cargoChip.ttl, Infinity, 'holding cargo cannot turn its durable lifetime into transient plating');
    h.state.combat.attachments.byId.tow.state = 'broken';
    h.state.combat.attachments.byId.cargoTow.state = 'broken';
    consequences.update(1, h.state);
    lifecycle.lifetimeSweep(61, h.state);
    assert.equal(h.state.entities.has(piece.id), false, 'released transient salvage still expires');
    assert.equal(h.state.entities.has(cargoChip.id), true, 'durable cargo remains after release');
  } finally {
    consequences.destroy();
  }
});

test('new hull pieces and tear-offs start clear of their siblings and surviving parent in Rapier', async () => {
  for (const spawn of [spawnFracturePieces, spawnCollisionTearOff]) {
    const h = harness();
    const ship = source(h, 'ship');
    const result = spawn(h, note(ship));
    const pieces = Array.isArray(result) ? result : result.pieces;
    const bodies = Array.isArray(result) ? [ship, ...pieces] : pieces;
    const owner = await createSg02DynamicBodyOwner({ fixedDt: 1 / 60 });
    try {
      owner.syncFromEntities(bodies);
      let contacts = 0;
      owner.world.forEachCollider((a) => {
        owner.world.forEachCollider((b) => {
          if (a.handle < b.handle && a.contactCollider(b, 0)) contacts++;
        });
      });
      assert.equal(contacts, 0, `${spawn.name}: born interpenetrating`);
    } finally {
      owner.dispose();
    }
  }
});

// SIM-15B: spawnKillPlates reserves its fracture budget before the seam lookup;
// a lookup that finds no seam (or fails) and a mint that fails must both hand
// the reservation back, leaving the ledger's free budget unchanged.
test('kill plates return their fracture budget when the seam lookup or the mint fails', () => {
  const h = harness();
  const ship = source(h, 'ship');
  const remainder = source(h, 'wreck');
  assert.ok(livePiecesFit(h.state, 32), 'full piece budget free at baseline');
  const realRng = h.state.rng;
  h.state.rng = () => { throw new Error('seam draw failed'); };
  assert.throws(() => spawnKillPlates(h, note(ship), { count: 2, remainder }), /seam draw failed/);
  h.state.rng = realRng;
  assert.ok(livePiecesFit(h.state, 32), 'a failed seam lookup returns the reserved plate budget');
  assert.equal(h.state.entityList.length, 2, 'no plates minted on seam failure');
  const realBatch = h.helpers.spawnEntityBatch;
  h.helpers.spawnEntityBatch = () => null;
  assert.equal(spawnKillPlates(h, note(ship), { count: 2, remainder }), null);
  h.helpers.spawnEntityBatch = realBatch;
  assert.ok(livePiecesFit(h.state, 32), 'a failed mint returns the reserved plate budget');
  const plates = spawnKillPlates(h, note(ship), { count: 2, remainder });
  assert.equal(plates.length, 2, 'a good call still mints its plates');
  assert.ok(livePiecesFit(h.state, 30));
  assert.equal(livePiecesFit(h.state, 31), false, 'minted plates occupy exactly their two slots');
});
