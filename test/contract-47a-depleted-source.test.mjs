import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';
import { createGameState } from '../src/core/gameState.js';
import { missions } from '../src/systems/missions.js';

test('a new 47-A fix skips beam-locked and depleted bodies without moving an old binding', () => {
  const state = createGameState(47);
  state.world.currentSectorId = 'sector_helios_prime';
  state.playerId = 1;
  state.entities.set(1, { id: 1, pos: { x: 0, z: 0 } });
  const rock = (id, x, data) => ({ id, type: 'asteroid', alive: true, pos: { x, z: 0 },
    data: { fieldId: 'field', asteroidSlotId: String(id), ...data } });
  const anchored = rock(2, 1, { siteAnchored: true });
  const dormant = rock(3, 2, { respawnAt: 100 });
  const depleted = rock(4, 3, { depleted: true });
  const destroyed = rock(5, 4, { destroyed: true });
  const empty = rock(6, 5, { oreHP: 0 });
  const mineable = rock(7, 10, { oreHP: 1 });
  state.entityList.push(anchored, dormant, depleted, destroyed, empty, mineable);
  const owner = Object.create(missions);
  owner.state = state;
  owner.bus = { emit() {} };
  const mission = { id: '47', storyTag: 'campaign47a:b0:recovery',
    destSectorId: 'sector_helios_prime', params: {} };
  assert.equal(owner._resolveContract47aSampleSource(mission), mineable);
  assert.equal(mission.params.sampleSource.slotId, '7');
  mission.params.sampleSource = { sectorId: 'sector_helios_prime', fieldId: 'field', slotId: '2' };
  mission.params.samplePos = { ...anchored.pos };
  assert.equal(owner._resolveContract47aSampleSource(mission), anchored,
    'existing binding is not silently replaced without owner-proven depletion');
  delete mission.params.sampleSource;
  assert.equal(owner._resolveContract47aSampleSource(mission).type, 'sample_site',
    'legacy saved fix is retained when its original site is no longer eligible');
});

// ad61020c66 made the sample a physical tow beside the marked rock: ambient depletion
// of the rock's slot can neither grant nor block the sample — latching the body can.
function boundRock(state, binding) {
  return state.entityList.find((e) => e && e.type === 'asteroid' && e.data?.fieldId === binding.fieldId
    && e.data?.asteroidSlotId === binding.slotId);
}

test('an ambient-depleted 47-A slot grants nothing; the sample still needs the player tow', async () => {
  const host = createSimHost();
  try {
    const main = createGameState(4242), domains = new Map(Object.entries(main));
    const apply = reply => {
      for (const update of structuredClone(reply).domainUpdates || []) {
        const segs = update.segs.length === 1 && update.segs[0].includes('.') ? update.segs[0].split('.') : update.segs;
        applyDomainPathUpdate(domains, { ...update, segs }, new Set());
        main[segs[0]] = domains.get(segs[0]);
      }
    };
    apply(await host.init({ profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) }));
    const { state, registry, runtime, bus } = host.host;
    state.mode = 'flight';
    registry.get('world').enterSector('sector_helios_prime');
    const player = runtime.spawn({ type: 'ship', isPlayer: true, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, collides: false, physicsBody: false,
      data: { defId: 'ship_kestrel', fittings: [], intent: {}, ai: {} } });
    state.playerId = player.id;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
    const missions = registry.get('missions');
    missions._installContract47aColdStart();
    const mission = state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery');
    const source = missions._resolveContract47aSampleSource(mission);
    const original = structuredClone(mission.params.sampleSource);
    assert.ok(original.resourceSlotId);
    apply(await host.tick({ tick: 1, steps: 0, commands: [] }));
    const npc = runtime.spawn({ type: 'ship', pos: { ...source.pos }, vel: { x: 0, z: 0 },
      collides: false, physicsBody: false, data: {} });
    const mining = registry.get('mining');
    const rock = boundRock(state, original);
    assert.ok(rock, 'the bound field rock is live in the sector');
    mining.applyMining(rock.id, (rock.data.oreHPMax || 100) * 3, 1, npc.id);
    assert.equal(rock.alive, false, 'ambient mining depletes the marked rock');
    assert.equal(mission.params.sampleRecovered, false, 'NPC mining never grants the assay');
    const records = Object.values(state.world.resourceBodies.byId);
    assert.ok(records.some(r => r.sectorId === original.sectorId && r.fieldId === original.fieldId
      && r.slotId === original.resourceSlotId && r.outcome === 'depleted'));
    const replacement = missions._resolveContract47aSampleSource(mission);
    assert.equal(replacement.id, source.id, 'the live sample body still resolves');
    assert.equal(replacement.data?.contract47aSample, true, 'the towable sample body is unaffected by the rock depletion');
    assert.equal(mission.params.sampleRecovered, false, 'depletion grants no sample');
    apply(await host.tick({ tick: 2, steps: 0, commands: [] }));
    // Only the player's latch recovers it — no cargo is minted by mining anything.
    state.player.tether = { active: true, targetId: replacement.id };
    bus.emit('tether:latched', { targetId: replacement.id, sourceId: player.id });
    assert.equal(mission.params.sampleRecovered, true);
    assert.equal(state.player.cargo.items.cmdty_47a_assay_sample, undefined);
  } finally { host.shutdown(); }
});

test('absence, unproven depletion and other-field rocks cannot move an existing fix', async () => {
  const host = createSimHost();
  try {
    await host.init({ profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
    const { state, registry, runtime } = host.host;
    state.mode = 'flight';
    registry.get('world').enterSector('sector_helios_prime');
    const player = runtime.spawn({ type: 'ship', isPlayer: true, pos: { x: 0, z: 0 }, data: {} });
    state.playerId = player.id;
    const missions = registry.get('missions');
    missions._installContract47aColdStart();
    const mission = state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery');
    const source = missions._resolveContract47aSampleSource(mission);
    const fix = structuredClone(mission.params.samplePos);
    const binding = structuredClone(mission.params.sampleSource);
    source.alive = false;
    // The tow flow re-materializes the sample body at the recorded fix instead of
    // returning a bare site marker — the fix and binding themselves must not move.
    assert.equal(missions._resolveContract47aSampleSource(mission).type, 'wreck');
    assert.deepEqual(mission.params.sampleSource, binding);
    assert.deepEqual(mission.params.samplePos, fix);
    // A false receipt from another field cannot authorize substitution.
    state.world.resourceBodies = { byId: { other: { sectorId: binding.sectorId, fieldId: 'wrong-field',
      slotId: binding.resourceSlotId, outcome: 'depleted' } } };
    assert.equal(missions._resolveContract47aSampleSource(mission).type, 'wreck');
    assert.deepEqual(mission.params.sampleSource, binding);
    assert.deepEqual(mission.params.samplePos, fix);
    for (const entity of state.entityList) {
      if (entity.type === 'asteroid' && entity.data?.fieldId === binding.fieldId) entity.alive = false;
    }
    state.world.resourceBodies = { byId: { depleted: { sectorId: binding.sectorId, fieldId: binding.fieldId,
      slotId: binding.resourceSlotId, outcome: 'depleted' } } };
    assert.equal(missions._resolveContract47aSampleSource(mission).type, 'wreck',
      'proven depletion alone cannot select an unloaded or other-field rock');
    assert.deepEqual(mission.params.sampleSource, binding);
    assert.deepEqual(mission.params.samplePos, fix);
  } finally { host.shutdown(); }
});

test('the seam recovery entry still recovers the sample after the marked exposure is destroyed', async () => {
  const host = createSimHost();
  try {
    await host.init({ profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
    const { state, registry, runtime, bus } = host.host;
    const sectorId = 'sector_helios_prime';
    state.mode = 'flight';
    const world = registry.get('world');
    world.enterSector(sectorId);
    const player = runtime.spawn({ type: 'ship', pos: { x: 0, z: 0 }, data: {} });
    state.playerId = player.id;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
    const missionOwner = registry.get('missions');
    missionOwner._installContract47aColdStart();
    const mission = state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery');
    const source = missionOwner._resolveContract47aSampleSource(mission);
    const binding = { ...mission.params.sampleSource };
    const rock = boundRock(state, binding);
    assert.ok(rock, 'the bound field rock is live in the sector');
    rock.hull = rock.data.oreHP = 0;
    rock.alive = false;
    assert.equal(world.persistResourceBody(rock).outcome, 'destroyed');

    // The sample body is its own hull beside the rock: destroying the exposure does
    // not strand the contract, and promoting still yields the towable sample.
    const replacement = missionOwner.promoteContract47aSample();
    assert.equal(replacement?.type, 'wreck');
    assert.equal(replacement.data?.contract47aSample, true);
    assert.equal(mission.params.sampleRecovered, false);
    state.player.tether = { active: true, targetId: replacement.id };
    bus.emit('tether:latched', { targetId: replacement.id, sourceId: player.id });
    assert.equal(mission.params.sampleRecovered, true);
    assert.equal(state.player.cargo.items.cmdty_47a_assay_sample, undefined);
  } finally { host.shutdown(); }
});
