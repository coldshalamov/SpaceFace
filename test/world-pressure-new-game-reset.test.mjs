import assert from 'node:assert/strict';
import test from 'node:test';

import { resetRunState } from '../src/core/newGameBoot.js';
import { FRESH_RUN_SYSTEMS, resetFreshRunSystems } from '../src/core/runReset.js';
import { createSimulation } from '../src/core/sim.js';
import { CAL_DAY_S, calendarDay } from '../src/data/worldCalendar.js';
import {
  GATE_AUDIT, GATE_AUDITS, SLOW_GRAY, WORLD_BOOK_DAYS, bookIndexFor, gateTransitClosed,
} from '../src/data/worldPressure.js';
import { worldPressure } from '../src/systems/worldPressure.js';

test('New Game reopens welded gates and resets Bloom and Slow Gray before world entry', t => {
  const sim = createSimulation({ seed: 19, systems: [worldPressure] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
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

  // Same retained registry and reset order as runNewGameSimBoot.
  resetRunState(state, { seed: 20 });
  resetFreshRunSystems(registry);
  const order = FRESH_RUN_SYSTEMS.indexOf('worldPressure');
  assert.ok(order >= 0 && order < FRESH_RUN_SYSTEMS.indexOf('world'));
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
