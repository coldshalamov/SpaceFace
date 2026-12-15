import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { entityLocalPointToWorld } from '../src/combat/geometry.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences, stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { lootShards, isCivilianManifestPayload } from '../src/systems/lootShards.js';
import { cargo } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { telekinesisBox } from '../src/data/telekinesis.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { PHYSICAL_BREAKUP_LAW, livePiecesFit, reserveFracture, notePendingSlam } from '../src/systems/hullFracture.js';

test('new kills cannot evict the targeted companion shard when the marker ring rotates', t => {
  const manifest = { manifestId: 'cargo:42', lines: [{ commodityId: 'cmdty_ore_iron', qty: 7 }] };
  const { sim, state, parts: [main, shard], pilot } = slam(t, 0, { manifest });
  state.player.targetId = shard.id;
  for (let i = 0; i < 10; i++) {
    state.tick++;
    const next = sim.spawn({ type: 'ship', team: 1, mass: 50, radius: 12,
      pos: { x: 400 + i * 75, z: 20 }, hull: 5, hullMax: 10, data: { defId: 'ship_hauler' } });
    sim.registry.get('combat').kill(next, pilot.id);
    sim.helpers.drainEntitySpawnJobs();
  }
  const markers = sim.registry.get('aftermathWrecks').serialize().bySector[state.world.currentSectorId];
  assert.ok(markers.length < 11 && markers.some(row => row.markerId === main.data.markerId));
  assert.ok(shard.alive);
});

test('an overfull legacy field folds mass and drift into the surviving pieces on load', t => {
  const sim = createSimulation({ seed: 237, systems: [collisionConsequences] });
  t.after(() => sim.dispose());
  const total = PHYSICAL_BREAKUP_LAW.livePieceCap + 2;
  for (let i = 0; i < total; i++) sim.spawn({ type: 'wreck', mass: 2, radius: 3,
    pos: { x: 40 + i * 20, z: 0 }, vel: { x: i, z: -1 }, angVel: -0.25,
    physicsBody: { shape: 'capsule', mass: 2 }, data: { collisionTearOff: true } });
  sim.bus.emit('save:loaded', {});
  const live = sim.state.entityList.filter(e => e.alive);
  assert.equal(live.length, PHYSICAL_BREAKUP_LAW.livePieceCap);
  assert.equal(live.reduce((sum, e) => sum + e.mass, 0), total * 2);
  const momentum = live.reduce((sum, e) => sum + e.mass * e.vel.x
    + (consumePhysicsCommand(e)?.impulses || []).reduce((j, p) => j + p.x, 0), 0);
  assert.equal(momentum, total * (total - 1));
});

function slam(t, side, { anchor = null, count = 0, heading = 0, manifest = null } = {}) {
  const sim = createSimulation({ seed: 154, systems: [collisionConsequences, combat, tetherGameplay, ...(manifest ? [aftermathWrecks, lootShards, cargo, telekinesis] : []), mining] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  if (manifest) state.world = { ...state.world, currentSectorId: 'sector_ceres_belt' };
  const dynamic = (mass, radius, material = 'ship') => ({ schemaVersion: 1, mass, radius,
    inertiaY: mass * radius * radius / 2, material, dynamic: true, ccd: true, revision: 0 });
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: -90, z: 0 }, radius: 11, mass: 40,
    hull: 140, hullMax: 140, physicsBody: dynamic(40, 11), data: { defId: 'ship_kestrel' } });
  state.playerId = pilot.id;
  const hull = sim.spawn({ type: 'ship', team: manifest ? 0 : 1, pos: { x: 0, z: 0 }, mass: 45, radius: 14,
    vel: { x: -8, z: 2 }, rot: heading, angVel: -0.35, hull: 1, hullMax: 12, shield: 0, armorHp: 0, physicsBody: dynamic(45, 14),
    data: { ...(manifest ? { cargoManifest: manifest } : {}), defId: 'ship_hauler', shipClass: 'hauler', combatProfileId: 'combat_profile_standard_ship' } });
  const ball = sim.spawn({ type: 'payload', pos: { x: -20, z: 0 }, mass: 400, radius: 10,
    vel: { x: 42, z: 0 }, hull: 200, hullMax: 200, physicsBody: dynamic(400, 10, 'payload'), data: { payloadType: 'wrecking_ball' } });
  for (let i = 0; i < count; i++) sim.spawn({ type: 'wreck', pos: { x: 300 + i * 30, z: 0 },
    mass: 5, radius: 4, data: { fracturePiece: 'seam' } });
  const kernel = sim.registry.get('combat').kernel;
  const rope = sim.registry.get('tetherGameplay');
  const events = [], handles = [];
  for (const name of ['hull:fractured', 'entity:killed', 'tether:rebound', 'tether:latched', 'tether:broken', 'freight:custodyChanged']) {
    bus.on(name, payload => events.push({ name, payload }));
  }
  let line;
  if (anchor) {
    helpers.combatPhysics = {
      createAttachment(spec) { handles.push(spec); return { id: handles.length }; },
      cutAttachment() { return true; }, getAttachmentTelemetry() { return null; },
    };
    const result = kernel.attachments.create({ defId: 'tether_standard', ownerId: pilot.id,
      targetId: hull.id, targetWorld: anchor });
    assert.ok(result.ok, result.reason);
    line = result.attachment;
    rope._adoptExisting(kernel.attachments, state);
    rope._mirror(state, hull.id, 0.25, line.restLength, 'taut');
  }
  kernel.prePhysics(1 / 60);
  const impact = entityLocalPointToWorld(hull, { x: 0, z: side * 12 });
  if (anchor || manifest) {
    // A held hull's own whip is recoil-protected. Kill it with an external
    // blow in the same tick as the pending slam, while it is still on line.
    if (side) notePendingSlam(state, hull, { tick: state.tick, closingSpeed: 40, contact: impact });
    sim.registry.get('combat').kill(hull, pilot.id);
  } else bus.emit('physics:impact', { consequenceKernelVersion: 1, tick: state.tick,
    aId: ball.id, bId: hull.id, causalActorId: pilot.id, impulse: 5000, dp: 5000,
    preSolveClosingSpeed: 40, pos: impact, normal: { x: 1, z: 0 } });
  sim.bus.flush();
  sim.registry.get('collisionConsequences').update(1 / 60, state);
  helpers.drainEntitySpawnJobs?.();
  const parts = state.entityList.filter(e => e.type === 'wreck' && e.pos.x < 150 && e.alive);
  return { hull, line, handles, parts, events, state, pilot, kernel, sim };
}

test('a severed sealed rack and the remaining spine release only the original lots, once', t => {
  const manifest = { manifestId: 'cargo:17', lines: [
    { lotId: 'outside', commodityId: 'cmdty_ore_iron', qty: 10 },
    { lotId: 'inside', commodityId: 'cmdty_medical', qty: 4 },
  ] };
  const { sim, state, parts: [main, rack], pilot, events } = slam(t, 1, { manifest });
  assert.deepEqual(events.filter(e => e.name === 'freight:custodyChanged')
    .map(e => [e.payload.lotId, e.payload.holderId]), [['outside', rack.id], ['inside', main.id]]);
  assert.equal(state.entityList.some(isCivilianManifestPayload), false);
  assert.equal(main.data.salvagePool.cmdty_ore_iron, undefined);
  assert.equal(rack.data.salvagePool.cmdty_ore_iron, 10);
  assert.equal(main.data.salvagePool.cmdty_medical, 4);
  const cutter = sim.registry.get('mining');
  for (const part of [rack, rack, main, main]) cutter._drainWreck(pilot, part, 100, 7);
  const recovered = state.entityList.filter(e => e.type === 'pickup' && e.data.richLotSource)
    .map(e => [e.data.richLotSource.lotId, e.data.commodityId, e.data.amount]);
  assert.deepEqual(recovered, [['outside', 'cmdty_ore_iron', 10], ['inside', 'cmdty_medical', 4]]);
  for (const e of state.entityList) {
    if (e.type === 'pickup' && e.data.richLotSource) cutter._collectPickupViaEvent(e, pilot);
  }
  assert.deepEqual(state.player.cargo.richLots.map(l => [l.lotId, l.commodityId, l.qty]), recovered);
});

test('Continue restores the remaining cut, seam, mass and uncut inventory without recreating the rack', async t => {
  const { save } = await import('../src/save/saveSystem.js');
  const manifest = { manifestId: 'cargo:21', ownerName: 'Milk Run', lines: [
    { lotId: 'outer', commodityId: 'cmdty_ore_iron', qty: 10 },
    { lotId: 'inner', commodityId: 'cmdty_scrap_metal', qty: 10 },
  ] };
  const { sim, state, parts: [main, rack], pilot } = slam(t, -1, { manifest });
  const cutter = sim.registry.get('mining');
  cutter._drainWreck(pilot, main, 18, 2);
  const after = sim.registry.get('aftermathWrecks');
  const rows = save._serializeEntities.call({ state }).persistent;
  assert.equal(rows.find(e => e.data.fracturePiece === 'seam').data.salvageLots[0].lotId, 'outer');
  assert.equal(rack.data.ownerName, 'Milk Run');
  const serialized = structuredClone(after.serialize());
  const marker = serialized.bySector[state.world.currentSectorId][0];
  assert.ok(marker.salvageLots[0].qty > 0 && marker.salvageLots[0].qty < 10);
  after.deserialize(serialized);
  main.alive = false;
  after._spawnForSector(main.homeSectorId);
  const restored = state.entityList.find(e => e.alive && e.data?.markerId === main.data.markerId);
  assert.equal(restored.mass, main.mass);
  assert.equal(restored.data.fractureSeamId, main.data.fractureSeamId);
  assert.deepEqual(restored.data.salvageLots, marker.salvageLots);
  assert.equal(state.entityList.filter(e => e.alive && e.data?.salvageLots?.[0]?.lotId === 'outer').length, 1);
});

test('ordinary spill and salvage share one cargo pool, with signed spin and mass carried by both bodies', t => {
  const manifest = { manifestId: 'cargo:41', lines: [{ commodityId: 'cmdty_medical', qty: 12 }] };
  const { state, hull, parts: [main, shard] } = slam(t, 0, { manifest });
  const pod = state.entityList.find(isCivilianManifestPayload);
  assert.equal(pod.data.salvagePool.cmdty_medical + main.data.salvagePool.cmdty_medical, 12);
  assert.equal(main.mass + shard.mass, hull.mass);
  assert.equal(shard.angVel, hull.angVel);
  const recoil = consumePhysicsCommand(main).impulses;
  for (const axis of ['x', 'z']) {
    const total = main.vel[axis] * main.mass + shard.vel[axis] * shard.mass + recoil.reduce((sum, p) => sum + p[axis], 0);
    assert.ok(Math.abs(total - hull.vel[axis] * hull.mass) < 1e-6);
  }
});

test('mirrored live contacts sever opposite outriggers, even with the prow rotated', t => {
  for (const side of [-1, 1]) {
    const { hull, parts, events } = slam(t, side, { heading: Math.PI / 2 });
    assert.equal(hull.alive, false);
    assert.equal(events.filter(e => e.name === 'entity:killed').length, 1);
    assert.equal(events.filter(e => e.name === 'hull:fractured').length, 1);
    const [main, wing] = parts;
    assert.equal(main.data.fracturePiece, 'remainder');
    assert.ok(main.mass > wing.mass);
    assert.equal(main.mass + wing.mass, hull.mass);
    assert.equal(wing.data.fractureSeamId, side < 0 ? 'medium_port_outrigger' : 'medium_starboard_outrigger');
    assert.equal(Math.sign(wing.pos.x), -side);
    assert.equal(wing.angVel, hull.angVel);
  }
});

test('a live socket keeps the same line and world anchor through the split, then releases normally', t => {
  for (const anchor of [{ x: 0, z: 0 }, { x: -6, z: 11 }]) {
    const { parts, events, state, handles, line, pilot, kernel } = slam(t, 1, { anchor });
    const held = anchor.z ? parts[1] : parts[0];
    assert.ok(held);
    assert.equal(line.targetId, held.id);
    assert.equal(line.targetGeneration, held.occupantGeneration);
    assert.equal(state.player.tether.targetId, held.id);
    assert.equal(state.player.tether.attachmentId, line.id);
    assert.equal(events.filter(e => e.name === 'tether:rebound').length, 1);
    assert.ok(!events.some(e => e.name === 'tether:latched' || e.name === 'tether:broken'));
    assert.equal(handles[0].attachmentId, handles[1].attachmentId);
    const world = entityLocalPointToWorld(held, line.targetAnchorLocal);
    assert.ok(Math.hypot(world.x - anchor.x, world.z - anchor.z) < 1e-7);
    assert.ok(kernel.attachments.cut(line.id, pilot.id, 'tether_cut').ok);
    assert.ok(consumePhysicsCommand(held).impulses.length > 0);
  }
});

test('a short starboard lug stays on the rotated wing even when the spine is closer', t => {
  const anchor = { x: -1, z: 0 };
  const { hull, parts: [main, wing], line } = slam(t, 1, { heading: Math.PI / 2, anchor });
  const distance = e => Math.hypot(e.pos.x - anchor.x, e.pos.z - anchor.z);
  assert.ok(distance(main) < distance(wing));
  assert.equal(line.targetId, wing.id);
  conserved(hull, [main, wing].map(piece => {
    const vel = { x: piece.vel.x, z: piece.vel.z };
    for (const j of consumePhysicsCommand(piece).impulses) {
      vel.x += j.x / piece.mass;
      vel.z += j.z / piece.mass;
    }
    return { ...piece, vel };
  }));
  const world = entityLocalPointToWorld(wing, line.targetAnchorLocal);
  assert.ok(Math.hypot(world.x - anchor.x, world.z - anchor.z) < 1e-7);
});

test('when the pair cannot fit, the primary still carries the complete hull and no stray plate', t => {
  for (const remaining of [0, 1]) {
    const count = PHYSICAL_BREAKUP_LAW.livePieceCap - remaining;
    const { parts, state, hull } = slam(t, 1, { count });
    assert.equal(parts.length, 1);
    assert.equal(parts[0].mass, hull.mass);
    assert.deepEqual(parts[0].vel, hull.vel);
    assert.equal(parts[0].angVel, hull.angVel);
    assert.equal(livePiecesFit(state, remaining + 1), false);
    assert.equal(state.entityList.filter(e => e.alive && e.data?.fracturePiece).length, count);
  }
});

function conserved(source, parts) {
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} vs ${b}`);
  const sum = fn => parts.reduce((v, p) => v + fn(p), 0);
  close(sum(p => p.mass), source.mass);
  for (const k of ['x', 'z']) {
    close(sum(p => p.mass * (p.pos[k] - source.pos[k])), 0);
    close(sum(p => p.mass * p.vel[k]), source.mass * source.vel[k]);
  }
  close(sum(p => p.physicsBody.inertiaY * p.angVel + p.mass * (
    (p.pos.x - source.pos.x) * (p.vel.z - source.vel.z) - (p.pos.z - source.pos.z) * (p.vel.x - source.vel.x)
  )), source.physicsBody.inertiaY * source.angVel);
}

test('the final beam cut waits for every chunk and keeps the rock motion and throw credit', t => {
  const sim = createSimulation({ seed: 71, systems: [mining] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, mass: 40, radius: 10 });
  state.playerId = pilot.id;
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 100, z: 10 }, vel: { x: -8, z: 3 }, angVel: 0.42,
    radius: 30, mass: 500, physicsBody: { mass: 500, radius: 30, inertiaY: 210000 }, hull: 1, hullMax: 50,
    data: { typeId: 'ast_metallic', oreHP: 1, oreHPMax: 50, yieldU: 40 } });
  stampPlayerThrow(state, rock);
  const cut = () => sim.registry.get('mining').applyMining(rock.id, 4000, 1 / 60, pilot.id);
  const full = reserveFracture(state, 11);
  assert.equal(cut(), 0);
  assert.ok(rock.alive && rock.hull === 1 && rock.data.oreHP === 1);
  const chunks = () => state.entityList.filter(e => e.data?.isChunk);
  assert.equal(chunks().length, 0);
  full.cancel();
  const observed = [];
  sim.bus.on('entity:spawned', ({ entity }) => {
    if (entity.data?.isChunk) observed.push([rock.alive, chunks().length]);
  });
  cut();
  const parts = chunks();
  assert.ok(parts.length >= 2 && parts.length <= 3);
  assert.deepEqual(observed, parts.map(() => [false, parts.length]));
  conserved(rock, parts);
  assert.ok(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap),
    'floating mining chunks consume no durable fracture slots');
  assert.equal(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap + 1), false);
  for (const part of parts) {
    assert.equal(part.data.lastThrowerId, pilot.id);
    assert.equal(part.carry.expiresTick, rock.carry.expiresTick);
  }
});

test('mining keeps working with more than 32 pieces of loose ore in flight', t => {
  const sim = createSimulation({ seed: 73, systems: [mining] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, mass: 40, radius: 10 });
  state.playerId = pilot.id;
  const cutter = sim.registry.get('mining');
  for (let i = 0; i < 18; i++) {
    state.tick++;
    const rock = sim.spawn({
      type: 'asteroid', pos: { x: 100 + i * 100, z: 0 }, radius: 30, mass: 500,
      hull: 1, hullMax: 50,
      data: { typeId: 'ast_metallic', oreHP: 1, oreHPMax: 50, yieldU: 40 },
    });
    cutter.applyMining(rock.id, 4000, 1 / 60, pilot.id);
    assert.equal(rock.alive, false, 'rock ' + (i + 1) + ' must still break');
  }
  const floating = state.entityList.filter(e => e.alive && e.data?.isChunk);
  assert.ok(floating.length > PHYSICAL_BREAKUP_LAW.livePieceCap);
  assert.ok(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap));
});

test('a shattered orbit rack saves the sealed shipment on exactly one lasting chip', async t => {
  const { save } = await import('../src/save/saveSystem.js');
  const manifest = { manifestId: 'cargo:orbital', ownerName: 'Ore Run', lines: [
    { lotId: 'ore', commodityId: 'cmdty_ore_iron', qty: 7 },
  ] };
  const { sim, state, parts: [, rack], pilot } = slam(t, 1, { manifest });
  const tk = sim.registry.get('telekinesis');
  tk.update(1 / 60, state);
  tk._catchBox(state, state.player.telekinesis, telekinesisBox({ x: -45, z: -45 }, { x: 45, z: 45 }));
  assert.equal(rack.data.orbitHeld, true);
  state.tick++;
  const block = reserveFracture(state, 10);
  sim.registry.get('combat').kill(rack, pilot.id);
  assert.ok(rack.alive && rack.data.orbitHeld);
  block.cancel();
  sim.registry.get('combat').kill(rack, pilot.id);
  assert.equal(rack.alive, false);
  const rows = save._serializeEntities.call({ state }).persistent.filter(e => e.data?.manifestId === manifest.manifestId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.salvageLots[0].qty, 7);
  assert.equal(rows[0].data.ownerName, manifest.ownerName);
  assert.equal(rows[0].homeSectorId, rack.homeSectorId);
  assert.ok(!(rows[0].ttl > 0));
});
