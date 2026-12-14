import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { ensureCombatant } from '../src/combat/runtime.js';
import { addEnvironmentHeat } from '../src/systems/environmentMaterials.js';
import { captureEntitySelection } from '../src/ui/sim/stableSelection.js';
import { promoteAsteroidFieldRock } from '../src/world/asteroidField.js';
import { findResourceBodyForEntity } from '../src/world/resourceBodyRecords.js';

test('saving mid-flight records hot rocks without changing any live entity or field row', async t => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 3 });
  const { state, registry } = host;
  const field = state.world.asteroidField;
  const isStarter = e => e.data?.authoredBoulderId === 'ladder_f_helios_starter_4_4';
  const rock = state.entityList.find(isStarter) || promoteAsteroidFieldRock(
    state, field.rocks.find(isStarter).id, registry.get('world').helpers, 'mine');
  const dormant = field.rocks.find(e => e.alive && e.data.fieldId === 'f_helios_starter' && !isStarter(e));
  assert.ok(addEnvironmentHeat(state, rock, 15));
  assert.ok(addEnvironmentHeat(state, dormant, 7));

  // The first save also needs to name this wreck for navigation and combat.
  const tender = state.entityList.find(e => e.data?.uniqueWreckId === 'wreck_choir_tender');
  assert.equal(tender.data.worldRecordId, undefined);
  host.bus.emit('ui:setCourse', {
    pos: { x: tender.pos.x, z: tender.pos.z }, targetEntityId: tender.id,
    stable: captureEntitySelection(tender), label: tender.data.name,
  });
  const { kernel } = registry.get('combat');
  const runtime = ensureCombatant(state, tender, kernel.catalog);
  const burn = kernel.statuses.schedule(tender, runtime,
    { id: 'status_burning', stacks: 1, durationTicks: 240 }, { attackerId: state.playerId });
  assert.ok(burn.ok, burn.reason);
  const before = structuredClone(state.entityList);
  const rows = structuredClone(field.rocks);
  const records = structuredClone(state.world.resourceBodies);
  const actors = structuredClone(state.world.records);
  const link = rock.data.resourceBodyId;
  const slot = dormant.data.asteroidSlotId;

  const envelope = registry.get('save').serialize('quick');
  assert.equal(state.entityList.length, before.length);
  for (const [i, entity] of state.entityList.entries()) {
    assert.deepEqual(structuredClone(entity), before[i], `changed ${entity.type} #${entity.id}`);
  }
  assert.deepEqual(structuredClone(field.rocks), rows);
  assert.deepEqual(state.world.resourceBodies, records);
  assert.deepEqual(structuredClone(state.world.records), actors);
  const wreck = envelope.data.entities.persistent.find(e => e.data?.uniqueWreckId === 'wreck_choir_tender');
  assert.ok(envelope.data.world.records.byId[wreck.data.worldRecordId]);
  assert.equal(wreck.stableEntityKey, `world:${wreck.data.worldRecordId}`);
  assert.equal(envelope.data.nav.waypoint.targetWorldRecordId, wreck.data.worldRecordId);
  assert.equal(envelope.data.nav.autopilot.targetWorldRecordId, wreck.data.worldRecordId);
  const savedCombat = envelope.data.combat.entities.find(e => e.entityRef.saveId === String(wreck.id));
  assert.ok(savedCombat.pendingStatuses.some(s => s.id === 'status_burning'));
  const saved = envelope.data.world.resourceBodies;
  assert.equal(findResourceBodyForEntity(saved, rock).materialCondition.heat, 15);
  assert.equal(findResourceBodyForEntity(saved, dormant).materialCondition.heat, 7);
  assert.equal((await host.reload(envelope)).ok, true);
  const restored = state.entityList.find(isStarter);
  assert.equal(restored.data.resourceBodyId, link);
  assert.equal(restored.data.materialCondition.heat, 15);
  const shelf = state.world.asteroidField.rocks.find(e =>
    e.data.fieldId === 'f_helios_starter' && e.data.asteroidSlotId === slot);
  assert.equal(shelf.data.materialCondition.heat, 7);
});
