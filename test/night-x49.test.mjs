import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { worldPressure } from '../src/systems/worldPressure.js';
import { GATE_AUDITS, auditEdgeKey } from '../src/data/worldPressure.js';

test('an audit keeps the first live platform and replaces it only after removal', t => {
  const sim = createSimulation({ seed: 19, systems: [worldPressure] });
  t.after(() => sim.dispose());
  const { state, registry, helpers } = sim;
  const pressure = registry.get('worldPressure');
  const { a, b, docket } = GATE_AUDITS[0];
  const key = auditEdgeKey(a, b);
  state.world.currentSectorId = a;
  state.world.activeSector = { id: a, gates: [{ to: b, pos: { x: 10, z: 20 } }] };
  pressure.newGame();
  const rec = { a, b, key, docket, status: 'welding', weld: 0.4, delayedUntil: 0 };
  state.worldPressure.gates[key] = rec;
  const tick = () => pressure._tickScaffolds(state, 100);
  const platforms = () => state.entityList.filter(e => e.alive && e.data?.gateAuditScaffold);
  tick();
  const [first] = platforms();
  assert.equal(first.data.weldPct, 40);
  const second = helpers.spawnEntity({ type: 'station', pos: { x: 9, z: 8 },
    data: { gateAuditScaffold: true, auditKey: key, weldPct: 1 } });
  rec.weld = 0.55;
  tick();
  assert.equal(first.data.weldPct, 55);
  assert.equal(second.data.weldPct, 1);
  helpers.removeEntity(first.id, { immediate: true });
  tick();
  assert.equal(second.data.weldPct, 55);
  helpers.removeEntity(second.id, { immediate: true });
  tick();
  tick();
  assert.equal(platforms().length, 1);
  assert.notEqual(platforms()[0], second);
});
