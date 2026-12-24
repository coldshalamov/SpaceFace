import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { aftermathForSector, aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { addCargo } from '../src/systems/cargo.js';
import { generateDrillField, tileIndex, EMPTY_TILE } from '../src/systems/drill.js';
import { mining } from '../src/systems/mining.js';

const sectorId = 'sector_helios_prime';
const dt = 1 / 60;

function install(sim, x, powered = true) {
  const { state } = sim;
  const sites = sim.registry.get('asteroidSites');
  const rock = sim.spawn({
    type: 'asteroid', pos: { x, z: -450 }, radius: 40, hull: 1e9, hullMax: 1e9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });
  const field = generateDrillField(rock.id);
  for (const col of [14, 15, 16]) {
    for (const row of [0, 1]) {
      field[col][row] = EMPTY_TILE();
      rock.data.drillCleared.push(tileIndex(col, row));
    }
  }
  state.drill = { active: true, asteroidId: rock.id, field, avatar: { col: 14, row: 0 } };
  const place = (defId, col) => sites.installMachine({
    asteroidId: rock.id, defId, col, row: 1, source: 'player',
  });
  if (powered) {
    const spike = place('sm_massline_core', 14);
    assert.ok(spike.ok, spike.reason);
  }
  const result = place('sm_winch', powered ? 15 : 14);
  assert.ok(result.ok, result.reason);
  assert.equal(place('sm_winch', 16).reason, 'unique');
  state.drill.active = false;
  const site = sites.getSite(result.siteId);
  const hook = state.entityList.find(e => e.data?.yardWinch?.siteId === site.id);
  assert.ok(hook, 'installed a hook on the claim');
  assert.ok(Math.abs(Math.hypot(hook.pos.x - rock.pos.x, hook.pos.z - rock.pos.z) - 70) < 0.001);
  assert.equal(hook.physicsBody.dynamic, false);
  return { site, hook, machineId: result.machineId };
}

async function fixture(t, powered = true) {
  const sim = createSimulation({
    seed: 4242, systems: [aftermathWrecks, mining, asteroidSites, physics],
    updateOrder: [physics, asteroidSites],
  });
  const { state, registry, bus } = sim;
  const sites = registry.get('asteroidSites');
  const motion = registry.get('physics');
  t.after(() => {
    motion._disableSg02DynamicAuthority();
    registry.get('aftermathWrecks').destroy();
    sim.dispose();
  });
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 120, z: -180 },
    radius: 6, mass: 100, hull: 100, data: { combatProfileId: 'combat_profile_standard_ship' } }).id;
  for (const [good, n] of [['cmdty_regocrete', 8], ['cmdty_control_unit', 4], ['cmdty_refined_metals', 4]]) {
    assert.equal(addCargo(state, good, n), n);
  }
  const yard = install(sim, 120, powered);
  const reels = [], takes = [];
  bus.on('yard:winchReel', event => reels.push(event));
  bus.on('yard:winchTook', event => takes.push(event));
  assert.equal(await motion.prepareBackend(state), true);
  sites.update(1, state); // Let the site's power network settle before the load arrives.
  return { sim, state, sites, motion, reels, takes, ...yard };
}

function outside(hook, distance, lateral = 0) {
  const c = Math.cos(hook.rot), s = Math.sin(hook.rot);
  return { x: hook.pos.x + c * distance - s * lateral, z: hook.pos.z + s * distance + c * lateral };
}

function drift(body, hook) {
  // This track misses the hook by 60 wu without the reel.
  const start = outside(hook, 160, 60);
  body.pos.set(start.x, 0, start.z);
  body.vel.set(-50 * Math.cos(hook.rot), 0, -50 * Math.sin(hook.rot));
}

function mineChunk(sim) {
  let coreId;
  const off = sim.bus.on('asteroid:chunked', e => { if (e.bulkCore) coreId = e.chunkId; });
  const parent = sim.spawn({
    type: 'asteroid', pos: { x: 800, z: -450 }, radius: 10, mass: 120, hull: 320, hullMax: 320,
    data: { typeId: 'ast_metallic', yieldU: 26, oreHP: 320, oreHPMax: 320 },
  });
  sim.registry.get('mining').applyMining(parent.id, 2000, 1);
  off();
  const chunk = sim.state.entities.get(coreId);
  assert.equal(chunk?.data.bulkMassU, 22);
  return chunk;
}

function winchLane(sites, site, machineId) {
  const rt = sites._runtime(site);
  const lane = rt.laneCompByMachine[machineId];
  return { cap: rt.capacity[lane], store: rt.stores[lane] };
}

function reelTicks(state, sites, motion, n) {
  for (let i = 0; i < n; i++) {
    state.tick++;
    state.simTime += dt;
    sites.update(dt, state);
    motion.update(dt, state);
  }
}

test('a drifting mined chunk reels into the powered lane at full mass with a single receipt', async t => {
  const { sim, state, sites, motion, site, hook, machineId, reels, takes } = await fixture(t);
  const chunk = mineChunk(sim);
  drift(chunk, hook);
  let pointed = false;
  for (let i = 0; i < 600; i++) {
    state.tick++;
    state.simTime += dt;
    sites.update(dt, state);
    const target = hook.data.yardWinch;
    if (target.reelTargetId === chunk.id) {
      pointed = true;
      assert.equal(target.reelX, chunk.pos.x);
      assert.equal(target.reelZ, chunk.pos.z);
      assert.equal(chunk.data.yardReel.machineId, machineId);
    }
    motion.update(dt, state);
  }
  assert.ok(pointed && state.entities.get(chunk.id) !== chunk);
  assert.equal(site.laneStores[0].store.cmdty_ore_iron, 22);
  assert.equal(site.survey.receipt.producerId, machineId);
  assert.equal(site.ledger[0].text, 'Hook took 22 Iron Ore.');
  assert.deepEqual(reels.map(e => e.on), [true, false]);
  assert.deepEqual(takes, [{ siteId: site.id, machineId, goodId: 'cmdty_ore_iron', qty: 22,
    bearing: hook.rot, loadId: chunk.id, position: { x: hook.pos.x, z: hook.pos.z } }]);
  assert.equal(hook.data.yardWinch.reelTargetId, null);
});

test('on the scheduled physics path a raider wreck retires its marker while still live', async t => {
  const { sim, state, site, hook, takes } = await fixture(t);
  // The kill sheds a separate 35% shard. Only the remaining 55.9 t reach the hook.
  const victim = sim.spawn({ type: 'ship', team: 1, factionId: 'faction_reach', pos: outside(hook, 160),
    mass: 86, radius: 8, hull: 100, data: { defId: 'ship_corsair', shipClass: 'corsair_raider' } });
  victim.alive = false;
  sim.bus.emit('entity:killed', { id: victim.id, killerId: state.playerId, type: 'ship',
    victimClass: 'corsair_raider', factionId: victim.factionId, pos: { x: victim.pos.x, z: victim.pos.z }, sectorId });
  sim.step(dt); // The lifetime sweep materializes the kill's deferred wreck.
  const wreck = state.entityList.find(e => e.type === 'wreck' && e.data?.provenance?.markerId);
  assert.ok(wreck, 'the kill produced a marker-backed wreck');
  assert.ok(Math.abs(wreck.physicsBody.mass - 55.9) < 0.001);
  const markerId = wreck.data.provenance.markerId;
  const marked = () => aftermathForSector(state, sectorId).some(m => m.markerId === markerId);
  assert.ok(marked());
  const completions = [];
  sim.bus.on('salvage:completed', e => completions.push({
    source: e.source, markerId: e.markerId, loot: e.loot,
    live: state.entities.get(e.wreckId) === wreck && wreck.alive,
  }));
  drift(wreck, hook);
  sim.runTicks(600, dt);
  assert.deepEqual(completions, [{ source: 'yard:winch', markerId, loot: {}, live: true }]);
  assert.ok(!marked() && state.entities.get(wreck.id) !== wreck);
  assert.equal(site.laneStores[0].store.cmdty_scrap_metal, 14);
  assert.equal(site.ledger[0].text, 'Hook took 14 Scrap Metal.');
  assert.equal(takes.length, 1);
});

test('roping a load interrupts the drum; dismantling after release frees it and removes the hook', async t => {
  const { sim, state, sites, site, hook, machineId, reels, takes } = await fixture(t);
  const chunk = mineChunk(sim);
  const pos = outside(hook, 120);
  chunk.pos.set(pos.x, 0, pos.z);
  chunk.vel.set(0, 0, 0);
  sim.runTicks(6);
  assert.equal(hook.data.yardWinch.reelTargetId, chunk.id);
  assert.ok(!JSON.stringify(chunk.data).includes('yardReel'));
  ensureCombatState(state);
  const rope = createAttachmentService({ state, catalog: createCombatCatalog(), helpers: sim.helpers, bus: sim.bus });
  const line = rope.create({ defId: 'attachment_massline', ownerId: state.playerId, targetId: chunk.id });
  assert.ok(line.ok, line.reason);
  sim.runTicks(6);
  assert.equal(chunk.data.yardReel, undefined);
  assert.equal(hook.data.yardWinch.reelTargetId, null);
  rope.breakAttachment(line.attachment.id);
  sim.runTicks(6);
  assert.equal(hook.data.yardWinch.reelTargetId, chunk.id);
  const result = sites.removeMachine(site.id, machineId);
  assert.ok(result.ok, result.reason);
  assert.ok(!state.entities.has(hook.id) && chunk.alive);
  assert.equal(chunk.data.yardReel, undefined);
  assert.equal(sites._yardReels.has(machineId), false);
  assert.deepEqual(reels.map(e => e.on), [true, false, true, false]);
  assert.equal(takes.length, 0);
});

test('an unpowered Winch leaves the load alone', async t => {
  const { sim, hook, site, sites, machineId, reels } = await fixture(t, false);
  assert.equal(sites.projection(site.id).machines.find(m => m.id === machineId).status.state, 'no-power');
  const chunk = mineChunk(sim);
  drift(chunk, hook);
  sim.runTicks(120);
  assert.ok(chunk.alive && !chunk.data.yardReel);
  assert.equal(reels.length, 0);
});

test('the hook ignores fast passes, reels at most two and drops a vanished load', async t => {
  const { sim, sites, state, hook, reels } = await fixture(t);
  const [far, near, fast] = [mineChunk(sim), mineChunk(sim), mineChunk(sim)];
  for (const [body, distance] of [[far, 120], [near, 75], [fast, 45]]) {
    body.pos.set(hook.pos.x + distance, 0, hook.pos.z);
    body.vel.set(body === fast ? 221 : 0, 0, 0);
  }
  const scan = () => { state.tick += 6; sites.update(dt, state); };
  scan();
  assert.equal(hook.data.yardWinch.reelTargetId, near.id);
  scan();
  assert.ok(far.data.yardReel && !fast.data.yardReel);
  fast.vel.set(0, 0, 0);
  scan();
  assert.ok(!fast.data.yardReel);
  sim.helpers.removeEntity(near.id, { immediate: true });
  scan();
  assert.equal(near.data.yardReel, undefined);
  assert.equal(hook.data.yardWinch.reelTargetId, far.id);
  assert.deepEqual(reels.map(e => e.on), [true]);
});

test('two claims with the same local machine number keep independent hooks on re-entry and dismantle', async t => {
  const { sim, state, sites, site, hook, machineId } = await fixture(t);
  const other = install(sim, 1450);
  assert.equal(machineId, other.machineId);
  assert.notEqual(hook.id, other.hook.id);
  sim.bus.emit('sector:exit', { sectorId });
  for (const body of [hook, other.hook]) sim.helpers.removeEntity(body.id, { immediate: true });
  sim.bus.emit('sector:enter', { sectorId });
  sim.bus.emit('sector:enter', { sectorId });
  const hooks = () => state.entityList.filter(e => e.data?.yardWinch);
  assert.equal(hooks().length, 2);
  assert.ok(sites.removeMachine(other.site.id, machineId).ok);
  assert.deepEqual(hooks().map(e => e.data.siteId), [site.id]);
});

test('a chunk the lane cannot hold stays intact until the whole load fits', async t => {
  const { sim, state, sites, motion, site, hook, machineId, takes } = await fixture(t);
  const { cap, store } = winchLane(sites, site, machineId);
  assert.ok(Number.isInteger(cap) && cap > 22, `lane capacity ${cap}`);
  const chunk = mineChunk(sim);
  // Full lane: nothing deposited, nothing destroyed, no receipt.
  store.cmdty_scrap_metal = cap;
  drift(chunk, hook);
  reelTicks(state, sites, motion, 700);
  assert.ok(state.entities.get(chunk.id) === chunk && chunk.alive, 'full lane left the chunk intact');
  assert.equal(chunk.data.bulkMassU, 22);
  assert.equal(store.cmdty_scrap_metal, cap);
  assert.equal(store.cmdty_ore_iron, undefined);
  assert.equal(hook.data.yardWinch.reelTargetId, chunk.id);
  assert.equal(takes.length, 0);
  assert.ok(!site.ledger.some(e => e.text.startsWith('Hook took')));
  // Partial fit (room for 3 of 22): still intact, still no receipt.
  store.cmdty_scrap_metal = cap - 3;
  reelTicks(state, sites, motion, 180);
  assert.ok(state.entities.get(chunk.id) === chunk && chunk.alive, 'partial fit left the chunk intact');
  assert.equal(chunk.data.bulkMassU, 22);
  assert.equal(store.cmdty_scrap_metal, cap - 3);
  assert.equal(store.cmdty_ore_iron, undefined);
  assert.equal(takes.length, 0);
  // Exact fit: the whole load lands and is receipted once, for what was deposited.
  store.cmdty_scrap_metal = cap - 22;
  reelTicks(state, sites, motion, 180);
  assert.ok(state.entities.get(chunk.id) !== chunk, 'exact fit delivered the chunk');
  assert.equal(store.cmdty_ore_iron, 22);
  assert.equal(store.cmdty_scrap_metal, cap - 22);
  assert.deepEqual(takes.map(e => [e.goodId, e.qty]), [['cmdty_ore_iron', 22]]);
  assert.ok(site.ledger.some(e => e.text === 'Hook took 22 Iron Ore.'));
  assert.equal(site.survey.receipt.producerId, machineId);
});

test('a wreck the lane cannot hold keeps its marker until the whole load fits', async t => {
  const { sim, state, sites, site, hook, machineId, takes } = await fixture(t);
  const { cap, store } = winchLane(sites, site, machineId);
  assert.ok(Number.isInteger(cap) && cap > 14, `lane capacity ${cap}`);
  const victim = sim.spawn({ type: 'ship', team: 1, factionId: 'faction_reach', pos: outside(hook, 160),
    mass: 86, radius: 8, hull: 100, data: { defId: 'ship_corsair', shipClass: 'corsair_raider' } });
  victim.alive = false;
  sim.bus.emit('entity:killed', { id: victim.id, killerId: state.playerId, type: 'ship',
    victimClass: 'corsair_raider', factionId: victim.factionId, pos: { x: victim.pos.x, z: victim.pos.z }, sectorId });
  sim.step(dt);
  const wreck = state.entityList.find(e => e.type === 'wreck' && e.data?.provenance?.markerId);
  assert.ok(wreck, 'the kill produced a marker-backed wreck');
  const markerId = wreck.data.provenance.markerId;
  const marked = () => aftermathForSector(state, sectorId).some(m => m.markerId === markerId);
  assert.ok(marked());
  const completions = [];
  sim.bus.on('salvage:completed', e => completions.push(e.markerId));
  // Full lane: the wreck and its durable marker both survive; no salvage completion.
  store.cmdty_scrap_metal = cap;
  drift(wreck, hook);
  sim.runTicks(700, dt);
  assert.ok(state.entities.get(wreck.id) === wreck && wreck.alive, 'full lane left the wreck intact');
  assert.ok(marked(), 'full lane kept the wreck marker');
  assert.deepEqual(completions, []);
  assert.equal(store.cmdty_scrap_metal, cap);
  assert.equal(takes.length, 0);
  // Partial fit (room for 3 of 14): marker still held, nothing receipted.
  store.cmdty_scrap_metal = cap - 3;
  sim.runTicks(180, dt);
  assert.ok(state.entities.get(wreck.id) === wreck && wreck.alive, 'partial fit left the wreck intact');
  assert.ok(marked(), 'partial fit kept the wreck marker');
  assert.deepEqual(completions, []);
  assert.equal(store.cmdty_scrap_metal, cap - 3);
  assert.equal(takes.length, 0);
  // Exact fit: marker retires and exactly the deposited scrap is receipted.
  store.cmdty_scrap_metal = cap - 14;
  sim.runTicks(180, dt);
  assert.ok(!marked() && state.entities.get(wreck.id) !== wreck, 'exact fit delivered the wreck');
  assert.deepEqual(completions, [markerId]);
  assert.equal(store.cmdty_scrap_metal, cap);
  assert.deepEqual(takes.map(e => [e.goodId, e.qty]), [['cmdty_scrap_metal', 14]]);
});
