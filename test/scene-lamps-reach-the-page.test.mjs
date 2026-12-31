// A scene lights a ship by writing two fields on the simulation's body. The page has its own copy of that ship, and
// it is the page that draws. These follow the light all the way there, by both roads the facts travel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNearMissLampFlash } from '../src/render/shipEffectPools.js';
import { collectEntityVitals, createRenderVitalEvents } from '../src/runtime/entityVitals.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simFacade.js';

function lane(path) {
  const ship = { id: 8, occupantGeneration: 3, type: 'ship', alive: true, data: { callsign: 'SOMEBODY' } };
  const state = { simTime: 100, entities: new Map([[8, ship]]), entityList: [ship] };
  const table = createRenderVitalEvents(), shadow = new Map(), model = createReadModel();
  applySpawnInfos(model, [entityInfoBlock(state, 8, { tableVitals: table })]);
  if (path === 'diff') collectEntityVitals(state, shadow);
  let sent = 0;
  const send = () => {
    if (path === 'table') table.visit(state, ship);
    const out = path === 'table' ? table.drain(state) : collectEntityVitals(state, shadow);
    sent += out.length;
    applyEntityVitals(model, out);
  };
  return { ship, state, row: model.entities.get(8), sent: () => sent,
    /** Fly on for this long; `each` is the scene's turn. Gives back seconds lit and how often the light came on. */
    run(seconds, each) {
      let lit = 0, came = 0, was = false;
      for (let i = 0; i < seconds * 60; i += 1) {
        state.simTime = Math.round((state.simTime + 1 / 60) * 1e6) / 1e6;
        if (i % 10 === 0) each?.(state.simTime, ship.data);
        send();
        const now = computeNearMissLampFlash(this.row, state.simTime) > 1;
        lit += now / 60;
        came += now && !was;
        was = now;
      }
      return { lit, came };
    } };
}
const ask = (data, until) => { data.lampsFlashing = true; if (until != null) data.lampFlashUntil = until; };

for (const path of ['table', 'diff']) {
  test(`${path}: lamps a scene lights are lit on the page, and go out`, () => {
    const l = lane(path);
    assert.equal(l.run(1).lit, 0);
    let asked = false;
    const { lit, came } = l.run(5, (now, data) => { if (!asked) ask(data, now + 1.2 + 1.78); asked = true; });
    assert.ok(lit > 1.3 && lit < 1.6, `held for 1.2 s and once more after (${lit.toFixed(2)})`);
    assert.equal(came, 2);
    assert.ok(l.sent() <= 2, `one ask is one message, not one a step (${l.sent()})`);
    ask(l.ship.data, l.state.simTime + 9);
    assert.ok(l.run(0.5).lit > 0.4);
    l.ship.data.lampsFlashing = false; // the scene puts them out itself
    assert.equal(l.run(2).lit, 0);
  });
}

test('an older scene that asks for less than the drawing needs still gets its two flashes', () => {
  for (const seconds of [0.3, 0.6, 0.9, 1.2, 1.5]) {
    const l = lane('table');
    let asked = false;
    const { lit, came } = l.run(4, (now, data) => { if (!asked) ask(data, now + seconds); asked = true; });
    assert.equal(came, 2, `${seconds} s`);
    assert.ok(lit > 0.35 && lit < 0.55, `${seconds} s: ${lit.toFixed(2)}`);
  }
});

test('a light with no end given flashes twice and goes out; nobody blinks faster than three times a second', () => {
  const forever = lane('table').run(20, (now, data) => ask(data));
  assert.equal(forever.came, 2);
  assert.ok(forever.lit < 0.6);
  for (const every of [2, 3, 4, 5]) { // turns between one ask and the next
    let turn = 0;
    const { came } = lane('table').run(12, (now, data) => { if (turn++ % every === 0) ask(data, now + 0.2 + 1.78); });
    assert.ok(came <= 12 * 2.2, `every ${every} turns: ${came} in 12 s`);
  }
  const steady = lane('table').run(10, (now, data) => ask(data, now + 0.4 + 1.78));
  assert.equal(steady.came, 1, 'asked every turn, it is simply lit');
  assert.ok(steady.lit > 9.8);
});

test('reduced flashing turns the same light down', () => {
  const l = lane('table');
  ask(l.ship.data, l.state.simTime + 5);
  l.run(0.2);
  assert.ok(computeNearMissLampFlash(l.row, l.state.simTime, true) < computeNearMissLampFlash(l.row, l.state.simTime) / 2);
});

test('only ships carry it: nothing else has lamps that are drawn', () => {
  const buoy = { id: 9, occupantGeneration: 1, type: 'beacon', alive: true, data: { lampsFlashing: true, lampFlashUntil: 5 } };
  const [[, fields]] = collectEntityVitals({ simTime: 1, entities: new Map([[9, buoy]]), entityList: [buoy] }, new Map());
  assert.equal('dataLampsUntil' in fields, false);
});
