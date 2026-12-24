import test from 'node:test';
import lived from '../src/data/encounters/lived.generated.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderLivedVignettes, AUTHORED_COLOR_INTERSTITIALS as authored } from '../scripts/build-lived-vignettes.mjs';

const AUTHORED_ORDERS = [391, 433, 448, 466, 495, 511, 540, 555, 566];

function spokenBeforeOffer({ runtime, trigger }) {
  const entities = new Map(), lines = [];
  const state = { entities, player: { credits: 500 } };
  const live = { vars: {}, ids: [], roles: {}, anchor: { x: 0, z: 0 } };
  let now = 0, nextId = 1;
  const director = {
    now: () => now,
    player: () => ({ pos: { x: 400, z: 0 } }),
    say(_live, _channel, line) { lines.push(line); },
    offerChoices() {},
    spawnShips(row, ships) {
      return ships.map(ship => {
        const id = nextId++;
        entities.set(id, { id, type: 'ship', alive: true, pos: { ...ship.pos }, data: {} });
        row.ids.push(id); row.roles[id] = ship.role;
        return id;
      });
    },
    spawnProp() { return { id: nextId++, data: {} }; },
    entsOf: row => row.ids.map(id => entities.get(id)),
    abort(_live, reason) { assert.fail(`unexpected scene abort: ${reason}`); },
  };
  runtime.fire(director, live, state);
  for (let i = 0; live.phase !== 'offer' && i < 30; i++) {
    now = live.deadlineAt + 0.01;
    runtime.tick(director, live, state, now);
  }
  assert.equal(live.phase, 'offer', trigger.id + ' reaches its ordinary choice point');
  return lines;
}

test('unscoped lived generation preserves all nine authored interstitial lines on their live speech route', () => {
  const shipped = readFileSync(new URL('../src/data/encounters/lived.generated.js', import.meta.url), 'utf8');
  assert.ok(renderLivedVignettes().get('lived.generated.js') === shipped.replaceAll('\r\n', '\n'),
    'unscoped generation reproduces every shipped story');
  for (const order of AUTHORED_ORDERS) {
    const scene = lived.find(m => m.encounterOrder === order);
    const line = authored[order];
    assert.ok(line, order + ' has an authored interstitial');
    assert.equal(spokenBeforeOffer(scene).filter(value => value === line).length, 1,
      order + ': the authored line must be reached exactly once before the choice');
  }
});
