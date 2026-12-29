import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createCombatCatalog, ensureCombatant } from '../src/combat/runtime.js';
import { serializeCombatState } from '../src/combat/persistence.js';
import { save } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';
import { world } from '../src/systems/world.js';

const json = value => JSON.parse(JSON.stringify(value));
const catalog = createCombatCatalog();

function fixture(t) {
  const sim = createSimulation({ seed: 73311, systems: [world, save] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.tick = 450;
  state.simTime = 7.5;
  const player = sim.spawn({ type: 'ship', isPlayer: true, hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel' } });
  state.playerId = player.id;
  const wreck = sim.spawn({ type: 'wreck', ttl: 12, mass: 5.44, radius: 8,
    data: { physicalBreakup: true, fractureOf: 400 } });
  const runtime = ensureCombatant(state, wreck, catalog);
  runtime.statuses.status_pinned = { id: 'status_pinned', stacks: 1, attackerId: player.id,
    appliedTick: 436, expiresTick: 526 };
  return { state, player, wreck, runtime, saver: sim.registry.get('save') };
}

test('a transient wreck keeps its original Well expiry across two Continue saves', t => {
  const { state, wreck, saver } = fixture(t);
  const generation = wreck.occupantGeneration;
  let id = wreck.id;
  for (let pass = 0; pass < 2; pass++) {
    const envelope = json(saver.serialize('wreck-test'));
    const row = envelope.data.entities.persistent.find(body => body.id === id);
    assert.equal(row?.occupantGeneration, generation);
    assert.equal(saver.loadEnvelope(envelope), true);
    const restored = state.entityList.find(e => e.alive && e.type === 'wreck' && e.data?.fractureOf === 400);
    assert.equal(restored?.occupantGeneration, generation);
    id = restored.id;
    const { statuses } = ensureCombatant(state, restored, catalog);
    assert.equal(statuses.status_pinned?.expiresTick, 526);
    assert.equal(statuses.status_pinned?.attackerId, state.playerId);
  }
});

test('a saved wreck status does not authorize a line or a stale, absent or light body', t => {
  const { state, player, wreck, runtime, saver } = fixture(t);
  const row = saver._serializeEntities().persistent.find(body => body.id === wreck.id);
  state.combat.attachments.byId.line = { id: 'line', defId: 'tether_standard',
    ownerId: player.id, targetId: wreck.id, state: 'active' };
  const capture = rows => serializeCombatState(state, undefined, rows);
  const count = rows => capture(rows).entities.filter(e => e.entityRef.saveId === String(wreck.id)).length;
  assert.equal(count([row]), 1);
  assert.equal(capture([row]).attachments.byId.line, undefined);
  assert.equal(count([]), 0);
  assert.equal(count([{ ...row, type: 'ship' }]), 0);
  assert.equal(count([{ ...row, occupantGeneration: row.occupantGeneration + 1 }]), 0);
  wreck.data.lightRow = true;
  assert.equal(count([row]), 0);
  delete wreck.data.lightRow;
  runtime.occupantGeneration++;
  assert.equal(count([row]), 0);
});

test('a remapped wreck id cannot transfer a Well pin to another life', t => {
  const { state, wreck, saver } = fixture(t);
  const data = json(saver.serializeData());
  const other = state.entities.get(state.playerId);
  const session = saver._openRestoreSession(data, 'wreck-test', { rollback: true });
  try {
    const remap = new Map([[String(wreck.id), wreck.id]]);
    wreck.occupantGeneration++;
    saver._restoreCombat(data.combat, remap);
    assert.equal(state.combat.entities[wreck.id]?.statuses?.status_pinned, undefined);
    remap.set(String(wreck.id), other.id);
    saver._restoreCombat(data.combat, remap);
    assert.equal(state.combat.entities[other.id]?.statuses?.status_pinned, undefined);
  } finally {
    saver._closeRestoreSession(session, null);
  }
});

test('older saves without a transient combat record still restore the original fragment', t => {
  const { state, wreck, saver } = fixture(t);
  const envelope = json(saver.serialize('wreck-test'));
  const combat = envelope.data.combat;
  const before = combat.entities.length;
  combat.entities = combat.entities.filter(e => e.entityRef.saveId !== String(wreck.id));
  assert.equal(combat.entities.length, before - 1);
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  assert.equal(saver.loadEnvelope(envelope), true);
  const restored = state.entityList.find(e => e.alive && e.type === 'wreck' && e.data?.fractureOf === 400);
  assert.ok(restored);
  assert.equal(ensureCombatant(state, restored, catalog).statuses.status_pinned, undefined);
});
