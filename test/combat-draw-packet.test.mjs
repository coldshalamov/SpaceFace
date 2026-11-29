import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMBAT_DRAW_ATTACHMENT as A,
  COMBAT_DRAW_BEAM as B,
  COMBAT_DRAW_CUE as C,
  COMBAT_DRAW_PACKET_SCHEMA as SCHEMA,
  COMBAT_DRAW_PLAYER_RECIPE_CAPACITY as PLAYER_RECIPE_CAPACITY,
  COMBAT_DRAW_ROW as R,
  createCombatDrawPacketReader,
  createCombatDrawPacketWriter,
  createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';

const layout = { capacity: 2, attachmentCapacity: 1, cueCapacity: 1, beamCapacity: 2 };
const beam = [1, 32, -1, 325, 10, 2, -7, 100, 2, -7, 0, 51];
const meta = (tick, epoch = 17) => ({
  epoch, schema: SCHEMA, contentVersion: 5, scope: 2, coverageTick: tick,
  gameplayCommit: tick + 3, physicsCommit: tick + 1, simTime: tick / 60,
  timeOrigin: 1750000000000, monotonicMs: tick * 16.7,
  resolvedInputSequence: 9, outcomeSequence: 77, playerId: 1,
});

function fill(tick, generation = 1) {
  return ({ rows, attachments, cues, beams }) => {
    rows.set([
      1, generation, tick, 328, 3, tick, 0, -4, 0.5, 0.1, 0.2, 12, 0, -8, 0.35, 2, 0, 1, 2.5, 3, 44, 8, 9, 0, 0,
      2, 31, 1, 38, 0, -9, 0, 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 4, 0, 0,
    ]);
    attachments.set([11, 1, 1, generation, 2, 31, tick, 0, -4, -9, 0, 18, 3]);
    cues.set([77, 2, 9, tick, 1, generation, 2, 30, tick, 0, -4, -3, 0, 10, 0.2, 0.8, 44, 1]);
    beams.set(beam);
    return { rowCount: 2, attachmentCount: 1, cueCount: 1, beamCount: 1 };
  };
}

function move(envelope) {
  return structuredClone(envelope, { transfer: [envelope.buffer] });
}

function sharedPair() {
  const descriptor = createSharedCombatDrawPacket(layout.capacity, layout);
  const writer = createCombatDrawPacketWriter(descriptor);
  const reader = createCombatDrawPacketReader();
  assert.equal(reader.bindShared(structuredClone(descriptor)), true);
  return { descriptor, writer, reader };
}

test('SAB and transferable readers deliver the same private complete sample', () => {
  const { writer: sharedWriter, reader: sharedReader } = sharedPair();
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  const initial = { ...meta(11), admissionGeneration: Number.MAX_SAFE_INTEGER };
  assert.equal(sharedWriter.write(initial, fill(11)), 1);
  assert.equal(writer.write(initial, fill(11)), 1);
  const posted = writer.takeTransfer();
  const credit = reader.acceptTransfer(move(posted));
  assert.equal(posted.buffer.byteLength, 0);
  assert.equal(writer.returnCredit(move(credit)), true);
  assert.deepEqual(reader.read(), sharedReader.read());
  assert.equal(reader.read().admissionGeneration, initial.admissionGeneration);
  assert.equal(reader.read().attachments[A.TARGET_GENERATION], 31);
  assert.equal(reader.read().cues[C.TARGET_GENERATION], 30);
  assert.equal(reader.read().rows[R.BIRTH_TICK], 11);
  assert.equal(reader.read().rows[R.OWNER_ID], 44);
  assert.equal(reader.read().beamCount, 1);
  assert.deepEqual(Array.from(reader.read().beams.subarray(0, B.STRIDE)), beam);
});

test('beam tables reject malformed complete samples and replacement can explicitly empty the table', () => {
  for (const { writer, reader } of [sharedPair(), {
    writer: createCombatDrawPacketWriter(null, layout), reader: createCombatDrawPacketReader(),
  }]) {
    function publish() {
      if (!writer.shared) writer.returnCredit(move(reader.acceptTransfer(move(writer.takeTransfer()))));
      return reader.read();
    }
    assert.equal(writer.write(meta(11), fill(11)), 1);
    assert.equal(publish().beamCount, 1);
    assert.equal(writer.write(meta(12), () => ({ rowCount: 0, beamCount: 3 })), 0);
    for (const [column, value] of [
      [B.OWNER_ID, 0], [B.OWNER_GENERATION, 0], [B.MOUNT_SLOT, -2], [B.WEAPON_KEY, 0], [B.TO_X, Infinity],
      [B.BURST, 0], [B.BURST, 1.5], [B.BURST, Number.MAX_SAFE_INTEGER + 1],
    ]) {
      assert.equal(writer.write(meta(12), ({ beams }) => {
        beams.set(beam);
        beams[column] = value;
        return { rowCount: 0, beamCount: 1 };
      }), 0);
    }
    assert.equal(writer.write(meta(12), ({ beams }) => {
      beams.set(beam, 0);
      beams.set(beam, B.STRIDE);
      return { rowCount: 0, beamCount: 2 };
    }), 0);
    assert.equal(reader.read().beamCount, 1);
    assert.equal(writer.write(meta(13), () => ({ rowCount: 0 })), 2);
    assert.equal(publish().beamCount, 0);
    assert.equal(reader.previous.beamCount, 1);
  }
});

test('a malformed beam row on the wire cannot replace a complete transfer', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  assert.equal(writer.write(meta(11), fill(11)), 1);
  writer.returnCredit(move(reader.acceptTransfer(move(writer.takeTransfer()))));
  assert.equal(writer.write(meta(12), fill(12)), 2);
  const corrupt = move(writer.takeTransfer());
  const wire = new Float64Array(corrupt.buffer);
  const firstBeam = 29 + layout.capacity * R.STRIDE + layout.attachmentCapacity * A.STRIDE + layout.cueCapacity * C.STRIDE;
  wire[firstBeam + B.DIR] = NaN;
  assert.equal(reader.acceptTransfer(corrupt), corrupt);
  assert.equal(reader.read().sequence, 1);
  assert.equal(reader.getStats().invalid, 1);
});

test('atomic player recipes reuse private bytes only for identical contents and scope', () => {
  for (const { writer, reader } of [sharedPair(), {
    writer: createCombatDrawPacketWriter(null, layout), reader: createCombatDrawPacketReader(),
  }]) {
    const key = 1_500_000_000;
    const initial = new Uint8Array([1, 2, 3]);
    const changed = new Uint8Array([1, 2, 4]);
    const write = (tick, playerRecipeKey, playerRecipeBytes, lifecycleGeneration = 1) =>
      writer.write({ ...meta(tick), admissionGeneration: 2, lifecycleGeneration },
        () => ({ rowCount: 0, playerRecipeKey, playerRecipeBytes }));
    function publish() {
      if (!writer.shared) {
        const copy = writer.copyPendingTransfer();
        const ordinary = writer.takeTransfer();
        assert.deepEqual(copy, ordinary);
        assert.equal(writer.returnCredit(move(reader.acceptTransfer(move(ordinary)))), true);
      }
      return reader.read();
    }
    assert.equal(write(11, key, initial), 1);
    const first = publish().playerRecipeBytes;
    assert.notEqual(first, initial);
    assert.deepEqual(first, initial);
    assert.equal(write(12, key, initial.slice()), 2);
    assert.equal(publish().playerRecipeBytes, first);
    assert.equal(write(13, key, changed), 3);
    const revised = publish().playerRecipeBytes;
    assert.notEqual(revised, first, 'same key with different contents is visible for validation');
    assert.deepEqual(revised, changed);
    assert.deepEqual(reader.previous.playerRecipeBytes, initial);
    assert.equal(write(14, key + 1, changed), 4);
    const newKey = publish();
    assert.equal(newKey.playerRecipeKey, key + 1);
    assert.notEqual(newKey.playerRecipeBytes, revised);
    const newKeyBytes = newKey.playerRecipeBytes;
    assert.equal(write(15, key + 1, changed, 2), 5);
    assert.notEqual(publish().playerRecipeBytes, newKeyBytes);
    assert.equal(write(16), 6);
    const empty = publish();
    assert.equal(empty.playerRecipeKey, 0);
    assert.equal(empty.playerRecipeBytes, null);
    assert.equal(write(17, key, new Uint8Array(PLAYER_RECIPE_CAPACITY + 1)), 0);
    assert.equal(write(17, key, new Uint8Array(0)), 0);
    assert.equal(write(17, key), 0);
    assert.equal(write(17, undefined, initial), 0);
    assert.equal(write(17, key - 1, initial), 0);
  }
});

test('a validator sees mutated recipe bytes on the wire even under a reused key', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const key = 1_500_000_001;
  const bytes = new Uint8Array([9]);
  const read = [];
  const reader = createCombatDrawPacketReader({ validateSample(frame) {
    read.push(frame.playerRecipeBytes[0]);
    return frame.playerRecipeKey === key && frame.playerRecipeBytes[0] === 9;
  } });
  const fillRecipe = () => ({ rowCount: 0, playerRecipeKey: key, playerRecipeBytes: bytes });
  assert.equal(writer.write(meta(11), fillRecipe), 1);
  writer.returnCredit(move(reader.acceptTransfer(move(writer.takeTransfer()))));
  assert.equal(writer.write(meta(12), fillRecipe), 2);
  const tampered = move(writer.takeTransfer());
  new Uint8Array(tampered.buffer, tampered.buffer.byteLength - PLAYER_RECIPE_CAPACITY)[0] = 8;
  reader.acceptTransfer(tampered);
  assert.deepEqual(read, [9, 8]);
  assert.equal(reader.read().sequence, 1);
  assert.equal(reader.read().playerRecipeBytes[0], 9);
  assert.equal(reader.getStats().invalid, 1);
});

test('failed posting releases only the exact transfer, preserving the newest intact pending sample', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  assert.equal(writer.write(meta(11), fill(11)), 1);
  const undelivered = writer.takeTransfer();
  assert.equal(writer.returnUndeliveredTransfer({ ...undelivered }), false);
  assert.equal(writer.takeTransfer(), null);
  assert.equal(writer.returnUndeliveredTransfer(undelivered), true);
  const retry = writer.takeTransfer();
  assert.notEqual(retry, undelivered);
  assert.equal(retry.buffer, undelivered.buffer);
  assert.equal(retry.sequence, 1);
  assert.equal(writer.returnUndeliveredTransfer(undelivered), false);

  assert.equal(writer.write(meta(12), fill(12)), 2);
  assert.equal(writer.returnUndeliveredTransfer(retry), true);
  const newest = writer.takeTransfer();
  assert.equal(newest.sequence, 2);
  const detached = move(newest);
  assert.equal(writer.returnUndeliveredTransfer(newest), true);
  assert.equal(writer.takeTransfer(), null);
  assert.equal(writer.returnCredit(detached), false);
  assert.equal(writer.write(meta(13), fill(13)), 3);
  const next = writer.takeTransfer();
  assert.equal(next.sequence, 3);
  assert.equal(writer.returnCredit(reader.acceptTransfer(move(next))), true);
  assert.equal(reader.read().admissionGeneration, 0);
  assert.equal(writer.getStats().undelivered, 3);
});

test('an invalid admission generation cannot replace a complete sample', () => {
  const { writer, reader } = sharedPair();
  assert.equal(writer.write({ ...meta(11), admissionGeneration: 24 }, fill(11)), 1);
  for (const admissionGeneration of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, null, '24']) {
    assert.equal(writer.write({ ...meta(12), admissionGeneration }, fill(12)), 0);
  }
  assert.equal(reader.read().admissionGeneration, 24);
});

test('a later sequence cannot rewind a published commit in the same epoch', () => {
  for (const { descriptor, writer, reader } of [sharedPair(), {
    writer: createCombatDrawPacketWriter(null, layout), reader: createCombatDrawPacketReader(),
  }]) {
    assert.equal(writer.write(meta(11), fill(11)), 1);
    if (!descriptor) writer.returnCredit(reader.acceptTransfer(writer.takeTransfer()));
    const retained = reader.read();
    const empty = () => ({ rowCount: 0 });
    assert.equal(writer.write({ ...meta(12), coverageTick: 10 }, empty), 0);
    assert.equal(writer.write({ ...meta(12), gameplayCommit: 13 }, empty), 0);
    assert.equal(writer.write({ ...meta(12), physicsCommit: 11 }, empty), 0);
    assert.equal(writer.write({ ...meta(12), simTime: 0 }, empty), 0);
    assert.equal(writer.write({ ...meta(12), resolvedInputSequence: 8 }, empty), 0);
    assert.equal(writer.write({ ...meta(12), outcomeSequence: 76 }, empty), 0);

    assert.equal(writer.write(meta(12), empty), 2);
    const transfer = descriptor ? null : writer.takeTransfer();
    // Sequence 2 occupies shared bank zero, after the 24-byte control page.
    const received = descriptor ? new Float64Array(descriptor.sab, 24) : new Float64Array(transfer.buffer);
    received[12] = 10; // A well-formed, empty picture claiming an earlier coverage tick.
    if (transfer) writer.returnCredit(reader.acceptTransfer(transfer));
    assert.equal(reader.read(), retained);
    assert.equal(reader.getStats().stale, 1);

    assert.equal(writer.write(meta(13), fill(13)), 3);
    if (!descriptor) writer.returnCredit(reader.acceptTransfer(writer.takeTransfer()));
    assert.equal(reader.read().coverageTick, 13);
    assert.equal(reader.previous, retained);
  }
});

test('one transfer stays posted while a burst coalesces, and matching credit recycles buffers', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  assert.equal(writer.write(meta(11), fill(11)), 1);
  const first = writer.takeTransfer();
  const credit = reader.acceptTransfer(move(first));
  const retained = reader.read();
  assert.equal(writer.write(meta(12), () => ({ rowCount: 0 })), 2);
  assert.equal(writer.write(meta(13), fill(13, 2)), 3);
  assert.equal(writer.takeTransfer(), null);
  assert.equal(writer.returnCredit({ ...credit, epoch: 16 }), false);
  assert.equal(writer.returnCredit({ ...credit, sequence: 2 }), false);
  const returned = move(credit);
  assert.equal(writer.returnCredit(returned), true);
  const latest = writer.takeTransfer();
  assert.equal(latest.sequence, 3);
  assert.equal(writer.returnCredit(returned), false);
  const latestCredit = reader.acceptTransfer(move(latest));
  assert.equal(reader.previous, retained);
  assert.equal(retained.rows[R.BIRTH_GENERATION], 1);
  assert.equal(reader.read().rows[R.ID], retained.rows[R.ID]);
  assert.equal(reader.read().rows[R.BIRTH_GENERATION], 2);
  assert.equal(reader.read().rows[R.BIRTH_TICK], 13);
  assert.equal(writer.write(meta(14), fill(14, 2)), 4);
  assert.equal(writer.write(meta(15), fill(15, 2)), 5);
  assert.equal(writer.returnCredit(move(latestCredit)), true);
  assert.equal(writer.takeTransfer().buffer, returned.buffer);
  assert.equal(writer.getStats().staleCredit, 3);
  assert.equal(writer.getStats().coalesced, 2);
});

test('credit for a truncated transfer frees the slot without recycling the truncated buffer', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  writer.write(meta(11), fill(11));
  assert.ok(writer.returnCredit(move(reader.acceptTransfer(move(writer.takeTransfer())))));
  const retained = reader.read();

  writer.write(meta(12), fill(12));
  const posted = move(writer.takeTransfer());
  const truncated = { ...posted, buffer: posted.buffer.slice(0, -8) };
  const credit = move(reader.acceptTransfer(truncated));
  writer.write(meta(13), fill(13));
  writer.write(meta(14), fill(14, 2));
  assert.equal(writer.takeTransfer(), null);
  assert.equal(writer.returnCredit({ ...credit, epoch: credit.epoch + 1 }), false);
  assert.equal(reader.read(), retained);
  assert.equal(writer.returnCredit(credit), true);

  const latest = writer.takeTransfer();
  assert.equal(latest.sequence, 4);
  assert.equal(latest.buffer.byteLength, posted.buffer.byteLength);
  assert.ok(writer.returnCredit(move(reader.acceptTransfer(move(latest)))));
  assert.equal(reader.read().coverageTick, 14);
  assert.equal(reader.read().rows[R.BIRTH_GENERATION], 2);
  assert.equal(reader.getStats().invalid, 1);
});

test('an overflow, exception or invalid row leaves the preceding complete sample on both transports', () => {
  const shared = sharedPair();
  const transfer = {
    writer: createCombatDrawPacketWriter(null, layout),
    reader: createCombatDrawPacketReader(),
  };
  for (const { writer, reader } of [shared, transfer]) {
    assert.equal(writer.write(meta(11), fill(11)), 1);
    assert.equal(writer.write(meta(12), ({ rows }) => {
      rows[R.ID] = 999;
      return { rowCount: 3 };
    }), 0);
    assert.equal(writer.write(meta(12), ({ rows }) => {
      rows[R.ID] = 888;
      throw new Error('fill failed');
    }), 0);
    assert.equal(writer.write(meta(12), (columns) => {
      const counts = fill(12)(columns);
      columns.rows[R.STRIDE + R.ID] = 1;
      return counts;
    }), 0);
    if (!writer.shared) reader.acceptTransfer(move(writer.takeTransfer()));
    assert.equal(reader.read().rows[R.ID], 1);
    assert.equal(reader.read().sequence, 1);
    assert.equal(writer.getStats().overflow, 1);
    assert.equal(writer.getStats().invalid, 1);
    assert.equal(writer.getStats().writeErrors, 1);
    if (writer.shared) {
      assert.equal(reader.getStats().overflow, 1);
      assert.equal(reader.getStats().producerInvalid, 1);
      assert.equal(reader.getStats().writeErrors, 1);
    }
  }
});

test('truncated and malformed transfers or stale epochs cannot replace a complete sample', () => {
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  writer.write(meta(11), fill(11));
  let transfer = writer.takeTransfer();
  reader.acceptTransfer(transfer);
  writer.returnCredit(transfer);
  const retained = reader.read();
  writer.write(meta(12), fill(12));
  transfer = writer.takeTransfer();
  reader.acceptTransfer({ ...transfer, buffer: transfer.buffer.slice(0, -8) });
  reader.acceptTransfer({ ...transfer, buffer: transfer.buffer.slice(0, 5) });
  const malformed = transfer.buffer.slice();
  new Float64Array(malformed)[5] = 3; // Header announces a roster beyond its capacity.
  reader.acceptTransfer({ ...transfer, buffer: malformed });
  reader.acceptTransfer({ ...transfer, sequence: 3 });
  assert.equal(reader.read(), retained);
  reader.acceptTransfer(transfer);
  reader.acceptTransfer(transfer);
  const nextWriter = createCombatDrawPacketWriter(null, layout);
  nextWriter.write(meta(2, 18), fill(2));
  const nextEpoch = nextWriter.takeTransfer();
  reader.acceptTransfer(nextEpoch);
  assert.equal(reader.getStats().invalid, 4);
  assert.equal(reader.getStats().stale, 2);
  assert.equal(reader.read().coverageTick, 12);
  reader.reset(18);
  reader.acceptTransfer(transfer);
  assert.equal(reader.read(), null);
  reader.acceptTransfer(nextEpoch);
  assert.equal(reader.read().epoch, 18);
  assert.equal(reader.previous, null);
});

test('an owned shared transport rejects a second writer and an invalid bank preserves its last read', () => {
  const { descriptor, writer, reader } = sharedPair();
  assert.throws(() => createCombatDrawPacketWriter(descriptor), /already has a writer/);
  writer.write(meta(11), fill(11));
  const retained = reader.read();
  assert.equal(writer.write(meta(12, 18), fill(12)), 0);
  assert.equal(writer.write(meta(12), fill(12)), 2);
  new Float64Array(descriptor.sab, 24)[0] = 0;
  assert.equal(reader.read(), retained);
  assert.equal(reader.getStats().invalid, 1);
  assert.equal(writer.write(meta(13), fill(13)), 3);
  assert.equal(reader.read().sequence, 3);
  assert.equal(reader.previous, retained);
});
