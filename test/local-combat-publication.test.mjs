// Combat publication on the shipping worker route (recreated after
// 556c85f22a3 deleted the main-lane original). Mapping from the parent file's
// two cases:
// - Parent case 1 ("presents only native-committed packets and retires their
//   world ownership"): its worker-route equivalents are pinned below — an
//   invalid packet holds the previous accepted sample, keepalive ticks
//   publish no new gameplay commit, and a Continue admission blocks explicit
//   worker steps. Dropped, with no worker-host equivalent: combatActors /
//   combatLine ownership retirement on admission-generation change and
//   presentCombatOnDrawnClock (main-lane read-model ownership in
//   simLaneMain.js; the worker host owns no render actors), and the
//   physics._nativeRestoreDeferred deferral (createSimulationRunner's
//   main-lane restore path only).
// - Parent case 2 ("discards a mutated step without a native receipt and
//   locks save"): dropped. Its mechanism was createSimulationRunner's
//   stepOnce native-receipt check on the retired main lane; the worker's
//   authority-fault quarantine equivalent is covered by
//   test/worker-authority-fault-storage.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';

test('combat draw packet reader holds the previous accepted sample when a packet is invalid', () => {
  const writer = createCombatDrawPacketWriter(null);
  const reader = createCombatDrawPacketReader();
  const meta = {
    epoch: 2, schema: COMBAT_DRAW_PACKET_SCHEMA, admissionGeneration: 5, contentVersion: 1,
    scope: 2, coverageTick: 120, gameplayCommit: 1, physicsCommit: 1, simTime: 2,
    timeOrigin: 0, monotonicMs: 1, resolvedInputSequence: 0, outcomeSequence: 0, playerId: 1,
  };
  assert.equal(writer.write(meta, () => ({ rowCount: 0 })), 1, 'the accepted sample publishes');
  const credit = reader.acceptTransfer(writer.takeTransfer());
  assert.equal(writer.returnCredit(credit), true);
  const accepted = reader.read();
  assert.equal(accepted.coverageTick, 120);

  // The parent case's NaN projectile position, at the packet layer the worker
  // publishes through: a non-finite sample is refused at write time and the
  // reader keeps serving the previous accepted packet.
  assert.equal(writer.write({ ...meta, coverageTick: 121, simTime: NaN }, () => ({ rowCount: 0 })), 0,
    'an invalid packet is not published');
  assert.equal(writer.takeTransfer(), null);
  assert.deepEqual(reader.read(), accepted, 'an invalid packet holds the previous accepted sample');
});

async function bootCombatHost(onFlightCommit) {
  const { createSimTestHost } = await import('../src/testing/simTestHost.js');
  return createSimTestHost({
    seed: 47,
    hostOptions: {
      onFlightCommit,
      // Staging a restored picture happens inside a real save restore; this
      // host only needs the callback present for the gate to arm (the gate
      // unit behaviour itself is pinned in continue-picture-admission).
      onRestorePicture: (_state, identity) => ({ ...identity, epoch: 2, packetSequence: 1 }),
    },
    initExtra: { combatDrawTransport: true },
  });
}

test('worker keepalive steps publish their input snapshot but advance no gameplay commit', async () => {
  const commits = [];
  const host = await bootCombatHost((_state, watermarks) => commits.push({ ...watermarks }));
  try {
    const gameplay = await host.send(1);
    assert.equal(gameplay.stepsExecuted, 1);
    assert.ok(commits.length >= 1, 'a gameplay step publishes a flight commit');
    const gameplayCommit = commits.at(-1).gameplay;
    assert.ok(gameplayCommit >= 1, 'the gameplay step advanced the gameplay commit');

    host.state.ui.docked = true;
    const before = host.state.tick;
    const keepalive = await host.send(1);
    assert.equal(keepalive.stepsExecuted, 1, 'a docked step is still consumed as a step');
    assert.equal(host.state.tick, before + 1);
    assert.equal(keepalive.inputPublishes.length, 1, 'the keepalive step still publishes its input snapshot');
    assert.equal(commits.at(-1).gameplay, gameplayCommit,
      'keepalive ticks never publish a new gameplay packet');
  } finally { host.dispose(); }
});

test('worker Continue admission blocks explicit steps until a superseding boot', async () => {
  const host = await bootCombatHost(() => {});
  try {
    assert.equal(host.lane.continueAdmissionHeld(), false);
    const tickBefore = host.state.tick;
    // The production directive carries the draw admission it was issued
    // under; mirror it onto the hand-stepped directive the same way the
    // sim test host's onDirective hook is used in its other suites.
    host.onDirective = (directive) => { directive.admissionGeneration = 7; };
    try {
      await host.send(0, { kind: 'busEmit', emit: 'game:load', payload: { slot: 'latest', continueAdmission: 7 } });
    } finally { host.onDirective = null; }
    assert.equal(host.lane.continueAdmissionHeld(), true, 'game:load with a Continue admission arms the gate');
    assert.equal(host.lane.inspectContinueAdmission({ admission: 7 }, 7), 'picture-not-staged');

    const blocked = await host.send(1);
    assert.equal(blocked.stepsExecuted, 0, 'explicit steps are blocked while the admission is held');
    assert.equal(host.state.tick, tickBefore, 'a blocked step does not advance the tick');

    const reboot = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'combat-publication-reboot', op: 'newGameBoot', args: { opts: { seed: 47 } } });
    const ack = reboot.rpcAcks.find((row) => row.id === 'combat-publication-reboot');
    assert.equal(ack.result.ok, true, 'the superseding boot completes');
    assert.equal(host.lane.continueAdmissionHeld(), false, 'a superseding transition cannot inherit the hold');
    await host.send(0, { kind: 'mode', mode: 'flight' });
    const resumed = await host.send(1);
    assert.equal(resumed.stepsExecuted, 1, 'steps run again once the hold is superseded');
  } finally { host.dispose(); }
});
