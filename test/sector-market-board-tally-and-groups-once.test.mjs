import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { auditorScanMultiplier } from '../src/economy/freightCausality.js';

const SID = 'station_ceres';
const OTHER = 'station_beltout';

// Count one full iteration per book: the board must partition each book to the
// printed berth in a single pass, never re-scanning it per row or per station.
function counted(rows, counts, key) {
  counts[key] = 0;
  return new Proxy(rows, {
    get(target, prop, receiver) {
      if (prop === Symbol.iterator) counts[key] += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
}

test('seed 4242: market board keeps order in one pass per book and tallies Penn once', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [economy] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const econ = sim.registry.get('economy');
  state.simTime = 100;

  const row = (id, stationId = SID) => ({ id, stationId });
  const firstShare = row('share-1');
  const counts = {};
  state.economy.convoyShares = {
    open: counted([firstShare, row('share-other', OTHER), null, row('share-2')], counts, 'shares'),
    settled: counted(
      [row('settled-c1'), row('settled-other', OTHER), null, row('settled-c2'), row('settled-c3')],
      counts, 'settledShares',
    ),
  };
  state.economy.forwardSlips = {
    open: counted([row('slip-other', OTHER), row('slip-1')], counts, 'slips'),
    settled: counted([row('settled-f1'), row('settled-f2', OTHER), row('settled-f3')], counts, 'settledSlips'),
  };
  state.economy.podIntakeReceipts = counted([
    row('pod-1'), row('pod-other', OTHER), null,
    row('pod-2'), row('pod-3'), row('pod-4'), row('pod-5'), row('pod-6'), row('pod-7'),
  ], counts, 'pods');
  state.economy.coldChain = { [SID]: { commodityIds: ['cmdty_ore_iron'], untilSimTime: 130 } };
  state.economy.auditorPenn = { byStation: { [SID]: { tally: 5, lastDumpAt: 100 } } };

  let tallyCalls = 0;
  const tally = econ.auditorTally.bind(econ);
  econ.auditorTally = (stationId) => { tallyCalls += 1; return tally(stationId); };

  const board = econ.marketPlayBoard(SID);

  assert.equal(board.stationId, SID);
  assert.deepEqual(board.shares.map((r) => r.id), ['share-1', 'share-2']);
  assert.deepEqual(board.slips.map((r) => r.id), ['slip-1']);
  // Convoy settled then slip settled, in book order; only the last four print.
  assert.deepEqual(board.settled.map((r) => r.id), ['settled-c2', 'settled-c3', 'settled-f1', 'settled-f3']);
  assert.deepEqual(board.podIntake.map((r) => r.id), ['pod-2', 'pod-3', 'pod-4', 'pod-5', 'pod-6', 'pod-7']);
  assert.deepEqual(board.coldChain, { commodityIds: ['cmdty_ore_iron'], remainingS: 30 });

  assert.equal(tallyCalls, 1, 'auditorTally runs once; scanMult reuses its value');
  assert.deepEqual(board.auditor, { tally: 5, scanMult: auditorScanMultiplier(5) });
  assert.deepEqual(counts, { shares: 1, settledShares: 1, slips: 1, settledSlips: 1, pods: 1 });

  // Printed rows are copies: scribbling on the board never writes the books.
  board.shares[0].id = 'scribbled';
  assert.equal(firstShare.id, 'share-1');
});
