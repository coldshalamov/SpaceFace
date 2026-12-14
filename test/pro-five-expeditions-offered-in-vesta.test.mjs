import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { PRO_FIVE_SIGNPOSTS } from '../src/data/expeditionSignposts.js';
import { trigger as storm } from '../src/data/encounters/8104-pro-five-storm-chase.js';
import { createDerelictExpeditionSystem } from '../src/features/derelictExpedition/runtime.js';
import { createStormChaseSystem } from '../src/features/stormChase/runtime.js';
import { createKineticCatalystsRuntime } from '../src/features/kineticCatalysts/runtime.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { fields } from '../src/systems/fields.js';
import { ships } from '../src/systems/ships.js';

const sectorId = 'sector_vesta_forge';
const zone = zonesForSector(sectorId).find(z => z.id === 'zone_vesta_derelict');

test('the GLASSWAKE Chart lead points to the live storm trigger', () => {
  assert.equal(PRO_FIVE_SIGNPOSTS.find(sp => sp.id === 'storm_chase').encounterId, storm.id);
});

function enterDrift() {
  const state = createGameState(4242);
  const bus = createBus(), helpers = {}, registry = new Map();
  const ctx = { state, bus, helpers, registry };
  state.mode = 'flight';
  state.run.kind = 'adventure';
  state.world.currentSectorId = sectorId;
  state.world.enterSerial = 1;
  state.player.ownedShips.push({ defId: 'ship_kestrel', fittings: Array(7).fill(null), fittedInstances: {} });
  const director = Object.create(encounterDirector);
  for (const owner of [
    Object.create(core), Object.create(cargo), Object.create(economy), Object.create(fields),
    Object.create(ships), createDerelictExpeditionSystem(), createStormChaseSystem(),
    createKineticCatalystsRuntime(), director,
  ]) {
    registry.set(owner.name, owner);
    owner.init(ctx);
  }
  const entryPoint = sectorLocalToGlobalForSector(zone.center, sectorId);
  state.playerId = helpers.spawnEntity({
    type: 'ship', isPlayer: true, pos: entryPoint, radius: 12, mass: 16,
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel' },
  }).id;
  bus.emit('sector:enter', {
    sectorId, sector: SECTOR_BY_ID.get(sectorId), entryPoint, firstVisit: true,
    continuous: false, noTeleport: false, enterEpoch: state.world.enterSerial,
    payloadGenerationCutoff: null, enterSimTime: state.simTime, enterTick: state.tick,
  });
  return { ...ctx, director };
}

for (const [kind, choiceId] of [
  ['blackbox_runs', 'enter'],
  [storm.id, 'lee_arc'],
  ['kinetic_catalysts_trial', 'orbital_magazine'],
]) {
  test(`the director offers ${kind} in Dead Freighter Drift and the pilot can start it`, () => {
    const { state, bus, helpers, director } = enterDrift();
    let offer;
    bus.on('encounter:choiceOffered', p => { if (p.kind === kind) offer = p; });
    // Let earlier offers expire naturally while the director paces the shared zone.
    while (!offer && state.simTime < 240) {
      state.tick += 30;
      state.simTime = state.tick / 60;
      director.update(1 / 60, state);
    }
    assert.ok(offer?.options.some(option => option.id === choiceId && option.available), kind);
    const live = state.encounterDirector.live[offer.encounterId];
    assert.equal(live.zoneId, zone.id);
    bus.emit('encounter:choose', { encounterId: offer.encounterId, choiceId, source: 'keyboard' });
    if (kind === 'blackbox_runs') {
      assert.equal(helpers.derelictExpedition.getStatus()?.record.accepted, true);
    } else if (kind === storm.id) {
      assert.equal(state.stormChase.active?.phase, 'expedition');
      assert.equal(state.stormChase.active.plan.patternId, choiceId);
    } else {
      assert.equal(live.phase, 'trial');
      assert.equal(live.vars.catalystId, choiceId);
      assert.equal(live.vars.bodyIds.length, 4);
    }
  });
}
