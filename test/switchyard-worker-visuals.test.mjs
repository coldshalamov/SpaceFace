import test from 'node:test';
import assert from 'node:assert/strict';
import { collectEntityVitals, createRenderVitalEvents, entityVitalsOf } from '../src/runtime/entityVitals.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simFacade.js';

for (const path of ['table', 'diff']) {
  test(`Switchyard ${path} preserves car identity through derailment, restore and re-railing`, () => {
    const car = { id: 8, occupantGeneration: 17, type: 'payload', alive: true, data: {
      payloadType: 'switchyard_freight', switchyardCarId: 'main_car_0', switchyardDerailed: false,
    } };
    const state = { entities: new Map([[car.id, car]]), entityList: [car] };
    const tableVitals = createRenderVitalEvents(), shadow = new Map(), model = createReadModel();
    function rebuild() {
      applySpawnInfos(model, [entityInfoBlock(state, car.id, { tableVitals })]);
      return model.entities.get(car.id);
    }
    function drain() {
      if (path === 'diff') return collectEntityVitals(state, shadow);
      tableVitals.visit(state, car);
      return tableVitals.drain(state);
    }
    const row = rebuild();
    assert.deepEqual(row.data, car.data);
    drain();
    delete car.data.switchyardDerailed;
    applyEntityVitals(model, drain());
    assert.equal(Object.hasOwn(row.data, 'switchyardDerailed'), false);
    car.data.switchyardDerailed = true;
    const derail = drain();
    applyEntityVitals(model, derail);
    assert.equal(row.data.switchyardDerailed, true);
    assert.equal('switchyardDerailed' in row, false);
    assert.equal(rebuild(), row);
    assert.deepEqual(row.data, car.data);
    assert.deepEqual(drain(), []);
    delete car.data.switchyardDerailed;
    applyEntityVitals(model, drain());
    assert.deepEqual(row.data, car.data);
    assert.deepEqual(drain(), []);
    car.occupantGeneration++;
    const replacement = rebuild();
    applyEntityVitals(model, derail);
    assert.equal(Object.hasOwn(replacement.data, 'switchyardDerailed'), false);
  });
}

test('rail and ordinary payload rows carry no car vitals', () => {
  for (const data of [{ payloadType: 'switchyard_rail' }, {}, { switchyardDerailed: true }]) {
    const fields = entityVitalsOf({ id: 1, occupantGeneration: 4, type: 'payload', data });
    assert.equal('switchyardLife' in fields, false);
    assert.equal('switchyardDerailed' in fields, false);
  }
});
