import assert from 'node:assert/strict';
import test from 'node:test';

import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

async function bootNewGame(host, opts, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('New Game drops paid yard work before the starter hull can refund it into the new wallet', async t => {
  const host = await createSimTestHost({ seed: 17 });
  t.after(() => host.dispose());
  const { state, bus, registry } = host;
  registry.get('ships').newGame();
  state.player.credits = NEW_GAME.credits;
  state.playerId = host.runtime.spawn({ type: 'ship', isPlayer: true, team: 0, hull: 60, hullMax: 140 }).id;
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
  await bootNewGame(host, { seed: 18 }, 'yard-jobs-new-game');
  bus.flush();
  assert.notEqual(state.player.ownedShips[state.player.activeShipIndex], job._ownedHull);
  assert.equal(state.stationServices.player, null);
  assert.deepEqual(refunds, []);
  assert.equal(state.player.credits, NEW_GAME.credits);
});
