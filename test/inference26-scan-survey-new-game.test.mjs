import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimTestHost } from '../src/testing/simTestHost.js';

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('the canonical New Game boot starts a fresh wreck-survey career on the same seed', async () => {
  const host = await createSimTestHost({ seed: 4242 });
  try {
    const { state, bus } = host;
    // lossLedger hashes lossId from (seed, sectorId, kind, simTime, assetId), so the
    // same seeded loss reproduces only when each career records it in the same field
    // at the same career-relative clock. The pre-host fixture recorded at t=0 on an
    // unticked sim; a real boot restarts simTime at 0 but replaces the sector fixture
    // with the authored starting sector, so stage the same field for each career.
    const SECTOR_ID = 'sector_inference26_new_survey';
    const setupCareerSector = () => {
      state.mode = 'flight';
      state.world.currentSectorId = SECTOR_ID;
      state.world.sectors = { [SECTOR_ID]: { name: 'New Survey Field' } };
      state.simTime = 0;
    };
    setupCareerSector();
    const recordLoss = () => {
      bus.emit('automation:assetLost', { kind: 'trader', id: 'same-seed-loss', value: 10,
        sectorId: state.world.currentSectorId });
      return state.lossLedger.entries[0].lossId;
    };
    const lossId = recordLoss();
    const player = host.runtime.spawn({ type: 'ship', team: 0, radius: 10, hull: 100,
      pos: { x: 0, z: 0 }, data: {} });
    state.playerId = player.id;
    const spawnWreck = (id) => host.runtime.spawn({ type: 'wreck', team: 2, radius: 8, hull: 1,
      pos: { x: 100, z: 0 }, data: { provenance: { lossId: id },
        salvagePool: { cmdty_scrap_metal: 1 } } });
    spawnWreck(lossId);
    const grants = [];
    bus.on('economy:grantCredits', event => grants.push(event));
    bus.emit('scan:pulse', { pos: player.pos });
    assert.equal(grants.length, 1);
    assert.ok(state.scanReveal.investigated[lossId]);
    await bootNewGame(host, 4242, 'inference26-new-game');
    assert.deepEqual(state.scanReveal, { investigated: {}, milestones: {} });
    // The new boot rematerializes the same seeded loss with a fresh unscanned hull.
    setupCareerSector();
    const freshLossId = recordLoss();
    assert.equal(freshLossId, lossId, 'the same seeded loss belongs to the new career');
    assert.equal(state.lossLedger.entries.length, 1, 'the new career ledger holds only its own recorded loss');
    spawnWreck(freshLossId);
    bus.emit('scan:pulse', { pos: player.pos });
    assert.equal(grants.length, 2, 'a new career can earn its own first survey payment');
    bus.emit('scan:pulse', { pos: player.pos });
    assert.equal(grants.length, 2, 'the new career still pays only once');
  } finally { host.dispose(); }
});
