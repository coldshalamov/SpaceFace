import assert from 'node:assert/strict';
import test from 'node:test';

import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';

test('New Game drops paid yard work before the starter hull can refund it into the new wallet', async t => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 17 });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  const registry = { get: id => runtime.getSystem(id) };
  registry.get('ships').newGame();
  state.player.credits = NEW_GAME.credits;
  state.playerId = runtime.spawn({ type: 'ship', isPlayer: true, team: 0, hull: 60, hullMax: 140 }).id;
  state.mode = 'flight';
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  bus.emit('dock:docked', { stationId: state.ui.dockedStationId });
  bus.emit('ui:service', { type: 'repair' });
  bus.flush();
  const [job] = state.stationServices.player.jobs;
  assert.equal(job.type, 'repair');
  assert.ok(job.meta.cost > 0 && state.player.credits < NEW_GAME.credits);
  assert.equal(job._ownedHull, state.player.ownedShips[state.player.activeShipIndex]);

  const refunds = [];
  bus.on('toast', p => { if (/refunded/i.test(p.text)) refunds.push(p.text); });
  bus.on('economy:grantCredits', p => { if (p.reason?.startsWith('service:refund:')) refunds.push(p); });
  state.mode = 'loading';
  const result = await runNewGameSimBoot({
    state, bus, registry, helpers: runtime.getHelpers(), opts: { seed: 18 }, awaitPhysicsPrep: true,
  });
  bus.flush();
  assert.equal(result.ok, true);
  assert.notEqual(state.player.ownedShips[state.player.activeShipIndex], job._ownedHull);
  assert.equal(state.stationServices.player, null);
  assert.deepEqual(refunds, []);
  assert.equal(state.player.credits, NEW_GAME.credits);
});
