import test from 'node:test';
import assert from 'node:assert/strict';
import { FRONTIER_MODULES } from '../src/data/factions/free.js';
import { combatCargoRecipeForEntity } from '../src/runtime/combatCargoRecipes.js';
import { createRenderVitalEvents, collectEntityVitals } from '../src/runtime/entityVitals.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applySpawnInfos, applyEntityVitals, createReadModel } from '../src/sim/runtime/simFacade.js';

function site() {
  const tags = [
    ...FRONTIER_MODULES.map(({ id }) => ({ homesteadModule: id })),
    { supplyCargo: true }, { homesteadFrame: true }, { choirShrine: true }, { choirBell: true },
  ];
  const entityList = tags.map((data, i) => ({
    id: i + 1, occupantGeneration: i + 11, alive: true, collides: true,
    type: i < 7 ? 'payload' : 'station', data,
    physicsBody: { dynamic: true, material: 'payload' },
  }));
  const state = { entityList, entities: new Map(entityList.map(e => [e.id, e])) };
  const tableVitals = createRenderVitalEvents();
  const model = createReadModel();
  function rebuild() {
    applySpawnInfos(model, entityList.map(e => entityInfoBlock(state, e.id, { tableVitals })));
  }
  rebuild();
  return { state, model, tableVitals, rebuild };
}

test('Frontier and Choir birth identities survive a rebuild and avoid generic payload recipes', () => {
  const { state, model, rebuild } = site();
  const module = state.entityList[0];
  assert.ok(combatCargoRecipeForEntity({ ...module, data: {} }));
  for (const e of state.entityList) {
    assert.equal(combatCargoRecipeForEntity(e), undefined);
    for (const [key, value] of Object.entries(e.data)) assert.equal(model.entities.get(e.id).data[key], value);
  }
  const row = model.entities.get(module.id);
  Object.assign(module.data, { snapped: true, slotOffset: { dx: 0, dz: -31.25 } });
  rebuild();
  assert.equal(model.entities.get(module.id), row);
  assert.deepEqual(row.data, module.data);
  assert.notEqual(row.data.slotOffset, module.data.slotOffset);
});

for (const path of ['table', 'diff']) {
  test(`Frontier ${path} follows snap, slot correction, release and raising on existing rows`, () => {
    const { state, model, tableVitals } = site();
    const module = state.entityList[1], frame = state.entityList[7];
    const row = model.entities.get(module.id);
    const shadow = new Map();
    function drain() {
      if (path === 'diff') return collectEntityVitals(state, shadow);
      for (const e of state.entityList) tableVitals.visit(state, e);
      return tableVitals.drain(state);
    }
    drain();
    assert.deepEqual(drain(), []);
    Object.assign(module.data, { snapped: true, slotOffset: { dx: -18, dz: 0 } });
    const snap = drain();
    applyEntityVitals(model, snap);
    assert.deepEqual(row.data, module.data);
    module.data.slotOffset.dz = 13.5;
    frame.data.homestead = true;
    applyEntityVitals(model, drain());
    assert.deepEqual(row.data, module.data);
    assert.equal(model.entities.get(frame.id).data.homestead, true);
    Object.assign(module.data, { snapped: false, slotOffset: null });
    applyEntityVitals(model, drain());
    assert.deepEqual(row.data, module.data);
    assert.deepEqual(drain(), []);
    assert.equal('frontierLife' in row, false);
    module.occupantGeneration++;
    applySpawnInfos(model, [entityInfoBlock(state, module.id, { tableVitals })]);
    applyEntityVitals(model, snap);
    assert.equal(model.entities.get(module.id).data.snapped, false);
  });
}
