import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimTestHost } from '../src/testing/simTestHost.js';
import { CAL_DAY_S, calendarDay } from '../src/data/worldCalendar.js';
import {
  GATE_AUDIT, GATE_AUDITS, SLOW_GRAY, WORLD_BOOK_DAYS, bookIndexFor, gateTransitClosed,
} from '../src/data/worldPressure.js';

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('New Game reopens welded gates and resets Bloom and Slow Gray before world entry', async t => {
  const host = await createSimTestHost({ seed: 19 });
  t.after(() => host.dispose());
  const { state, registry } = host;
  const pressure = registry.get('worldPressure');
  const { a, b, book } = GATE_AUDITS[0];
  state.mode = 'flight';
  state.run.kind = 'adventure';

  // A wreck with salvage left feeds the tide. Let the daily clock do the welding and index drops.
  state.aftermathWrecks = { bySector: { [a]: [{ markerId: 'wreck-1', salvagePool: { cmdty_ore_iron: 2 } }] } };
  const days = book * WORLD_BOOK_DAYS + Math.ceil(1 / GATE_AUDIT.weldProgressPerDay);
  for (let day = 1; day <= days; day++) {
    state.simTime = day * CAL_DAY_S;
    pressure.update(0.5, state);
  }
  assert.equal(gateTransitClosed(state, a, b), true);
  assert.ok(state.worldPressure.tide[a] > 0);
  assert.ok(state.worldPressure.slowGray.index < SLOW_GRAY.startIndex);
  assert.ok(state.worldPressure.lastDay > 0);

  // The public New Game route on the retained registry.
  await bootNewGame(host, 20, 'world-pressure-new-game-reset');
  assert.equal(state.simTime, 0);
  const fresh = state.worldPressure;
  assert.deepEqual(fresh.gates, {});
  assert.equal(gateTransitClosed(state, a, b), false);
  assert.deepEqual(fresh.tide, {});
  assert.equal(fresh.slowGray.index, SLOW_GRAY.startIndex);
  assert.equal(fresh.lastBook, bookIndexFor(0));
  assert.equal(fresh.lastDay, calendarDay(0));
  pressure.update(0.5, state);
  assert.deepEqual(fresh.tide, {}, 'the first tick must not advance the tide by a day');
});
