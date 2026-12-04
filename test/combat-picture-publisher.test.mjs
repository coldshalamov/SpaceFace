import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { postCombatPictureTransfer, stageCombatPictureSource } from '../src/runtime/combatPicturePublisher.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';

const layout = { capacity: 2, attachmentCapacity: 1, cueCapacity: 1, beamCapacity: 1 };
const admissionGeneration = 7;
const lifecycleGeneration = 3;
const identity = { token: 'candidate', admissionGeneration, lifecycleGeneration, epoch: 11, transport: 'transfer' };
const receive = (port, event = 'message') => once(port, event, { signal: AbortSignal.timeout(5000) });
const write = (writer, epoch, tick) => writer.write({
  epoch, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 5, scope: 2, coverageTick: tick,
  gameplayCommit: tick + 3, physicsCommit: tick + 1, simTime: tick / 60,
  timeOrigin: 1750000000000, monotonicMs: tick * 16.7, resolvedInputSequence: 9,
  outcomeSequence: 0, playerId: 1, admissionGeneration, lifecycleGeneration,
}, () => ({ rowCount: 0, attachmentCount: 0, cueCount: 0, beamCount: 0 }));

test('an Adventure pose update sends only changed rows of the same committed cohort', () => {
  const messages = [];
  const port = { postMessage: message => messages.push(message), close() {} };
  const first = { revision: 1, placePicture: { status: 'ready', places: [] },
    fieldPicture: { status: 'ready', rocks: [] }, farPicture: { status: 'ready', actors: [{ id: 4 }, { id: 5 }] } };
  const source = stageCombatPictureSource(port, identity, null, () => 20, null, first);
  assert.equal(messages.at(-1).farPicture, first.farPicture);
  const actor = { id: 4, pos: { x: 2, z: 3 } };
  source.publishAdventureScene({ ...first, revision: 2,
    farPicture: { status: 'ready', actors: [actor, first.farPicture.actors[1]] } });
  assert.equal(messages.at(-1).previousRevision, 1);
  assert.equal(messages.at(-1).placePicture, undefined);
  assert.equal(messages.at(-1).fieldPicture, undefined);
  assert.deepEqual(messages.at(-1).farPicture, { status: 'delta', updates: [[0, actor]] });
  source.retire('test');
});

test('the next Foundry stock pick uses the ordered picture source without cloning the wave plan', () => {
  const messages = [];
  const port = { postMessage: message => messages.push(message), close() {} };
  const wave = { wave: 32, runToken: 40, coverageTick: 100 };
  const hint = { ...wave, revision: 1, nextStreamIndex: 3, enemyId: 'quiet_ghost', batchLimit: 3 };
  const source = stageCombatPictureSource(port, identity, null, () => 20, wave, null, hint);
  source.publishWavePlan(wave);
  source.publishFoundryStreamHint(hint);
  source.publishFoundryStreamHint({ ...hint, revision: 2, coverageTick: 101, batchLimit: 7 });
  assert.deepEqual(messages.map(row => row.kind), ['combatPictureSource', 'combatPictureWavePlan',
    'combatPictureFoundryStream', 'combatPictureFoundryStream']);
  assert.deepEqual(messages.at(-1), { kind: 'combatPictureFoundryStream', ...identity, ...hint,
    revision: 2, coverageTick: 101, batchLimit: 7 });
  source.retire('test');
});

test('ordinary picture sender can retry a synchronous transfer refusal', async t => {
  const { port1, port2 } = new MessageChannel();
  const writer = createCombatDrawPacketWriter(null, layout);
  let retryCount = 0;
  const flush = target => postCombatPictureTransfer(target, writer, admissionGeneration, () => 10, () => retryCount++);
  t.after(() => { port1.close(); port2.close(); });

  assert.equal(write(writer, 11, 1), 1);
  flush({ postMessage() { throw new Error('synchronous refusal'); } });
  assert.equal(retryCount, 1);
  const first = receive(port2);
  flush(port1);
  const [old] = await first;
  assert.equal(old.admissionGeneration, admissionGeneration);
  assert.equal(old.workerSentAtMs, 10);
  assert.equal(old.epoch, 11);
  assert.equal(old.sequence, 1);

  const reader = createCombatDrawPacketReader();
  assert.ok(reader.acceptTransfer(old));
  assert.equal(reader.read().lifecycleGeneration, lifecycleGeneration);
});

test('staging sends the ordinary encoding while keeping its own transfer credit', async t => {
  const { port1, port2 } = new MessageChannel();
  const messages = [];
  port2.on('message', message => messages.push(message));
  const source = stageCombatPictureSource(port1, identity, null, () => 20);
  t.after(() => { source.retire('test'); port2.close(); });

  const writer = createCombatDrawPacketWriter(null, layout);
  const first = receive(port2);
  assert.equal(write(writer, 11, 1), 1);
  source.publish(writer);
  const ordinary = writer.takeTransfer();
  await first;
  if (messages.length < 2) await receive(port2);
  const [attached, staged] = messages;
  assert.equal(attached.status, 'attached');
  assert.equal(staged.sequence, ordinary.sequence);
  assert.notEqual(staged.buffer, ordinary.buffer);
  assert.deepEqual(new Uint8Array(staged.buffer), new Uint8Array(ordinary.buffer));
  assert.equal(write(writer, 11, 2), 2);
  const guardedWriter = { copyPendingTransfer: () => assert.fail('copied without credit') };
  source.publish(guardedWriter);

  const credited = receive(port1);
  port2.postMessage({ kind: 'combatDrawCredit', epoch: 12, sequence: staged.sequence, buffer: new ArrayBuffer(0) });
  await credited;
  source.publish(guardedWriter);
  const recycled = receive(port1);
  port2.postMessage({ ...staged, kind: 'combatDrawCredit' }, [staged.buffer]);
  await recycled;
  const following = receive(port2);
  source.publish(writer);
  const [newest] = await following;
  assert.equal(newest.sequence, 2);
  assert.ok(writer.returnCredit(ordinary));
  assert.equal(writer.takeTransfer().sequence, newest.sequence);

  const retiring = receive(port2);
  source.retire('lifecycle-changed');
  assert.equal((await retiring)[0].status, 'retired');
  source.publish(guardedWriter);
});

test('live shared staging binds the already-published authority bank', async t => {
  const { port1, port2 } = new MessageChannel();
  const messages = [];
  port2.on('message', message => messages.push(message));
  const descriptor = createSharedCombatDrawPacket(layout.capacity, layout);
  const writer = createCombatDrawPacketWriter(descriptor);
  assert.equal(write(writer, 11, 1), 1);
  const first = receive(port2);
  const source = stageCombatPictureSource(port1, { ...identity, transport: 'shared' }, descriptor, () => 20);
  t.after(() => { source.retire('test'); port2.close(); });
  await first;
  if (messages.length < 2) await receive(port2);
  const [attached, shared] = messages;
  assert.equal(attached.status, 'attached');
  assert.equal(shared.kind, 'combatDrawShared');
  const reader = createCombatDrawPacketReader();
  assert.ok(reader.bindShared(shared.descriptor));
  assert.equal(reader.read().coverageTick, 1);
  assert.equal(write(writer, 11, 2), 2);
  assert.equal(reader.read().coverageTick, 2);
});

test('failed candidate packet post retires staging and preserves ordinary packet', () => {
  const messages = [];
  let closed = false;
  const source = stageCombatPictureSource({
    postMessage(message) {
      if (message.kind === 'combatDrawPacket') throw new Error('synchronous refusal');
      messages.push(message);
    },
    close() { closed = true; },
  }, identity, null, () => 20);
  const writer = createCombatDrawPacketWriter(null, layout);
  assert.equal(write(writer, 11, 1), 1);
  source.publish(writer);
  assert.equal(source.active, false);
  assert.equal(closed, true);
  assert.equal(messages.at(-1).reason, 'post-failed');
  assert.equal(writer.takeTransfer().sequence, 1);
});

function fakePort() {
  const messages = [];
  const transfers = [];
  const port = {
    messages,
    transfers,
    onmessage: null,
    onmessageerror: null,
    closed: false,
    postMessage(message, transfer = []) {
      if (transfer.length) messages.push(structuredClone(message, { transfer }));
      else messages.push(message);
      transfers.push(transfer);
    },
    close() { port.closed = true; },
    packets: () => messages.filter(message => message.kind === 'combatDrawPacket'),
  };
  return port;
}

function receiveLeasePacket(port, reader) {
  const index = port.messages.findIndex(message => message.kind === 'combatDrawPacket');
  if (index < 0) return null;
  const [message] = port.messages.splice(index, 1);
  const credit = reader.acceptTransfer(message);
  assert.ok(credit);
  port.onmessage({ data: { ...credit, kind: 'combatDrawCredit' } });
  return { frame: reader.read(), credit };
}

test('a transfer lease holds one complete picture through a backlog and resumes at the newest generation', () => {
  const port = fakePort();
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  const source = stageCombatPictureSource(port, identity, null, () => 20);
  for (let tick = 1; tick <= 5; tick++) {
    assert.equal(write(writer, 11, tick), tick);
    assert.equal(source.publish(writer), true);
    assert.equal(receiveLeasePacket(port, reader).frame.coverageTick, tick);
  }

  // A renderer backlog: 30 completes pass while the host reads nothing. The lease may keep
  // only the one picture it already posted; every newer one coalesces into the writer's pending.
  for (let tick = 6; tick <= 35; tick++) {
    assert.equal(write(writer, 11, tick), tick);
    source.publish(writer);
  }
  assert.equal(port.packets().length, 1, 'one complete picture waits in the backlog');
  assert.equal(port.packets()[0].sequence, 6);
  assert.equal(port.transfers.filter(transfer => transfer.length).length, 6);

  // The host catches up: it receives the picture it already owed, returns its buffer, and the
  // lease resumes at the newest complete picture, not the one that was queued before the backlog.
  const caughtUp = receiveLeasePacket(port, reader);
  assert.equal(caughtUp.frame.coverageTick, 6);
  assert.equal(write(writer, 11, 36), 36);
  assert.equal(source.publish(writer), true);
  const resumed = receiveLeasePacket(port, reader);
  assert.equal(resumed.frame.coverageTick, 36, 'the newest complete picture after the backlog');
  const resumedTransfer = port.transfers.at(-1);
  assert.equal(resumedTransfer[0], caughtUp.credit.buffer, 'the returned lease buffer is recycled');
  assert.equal(port.transfers.filter(transfer => transfer.length).length, 7);
  source.retire('test');
  assert.equal(port.closed, true);
  assert.equal(port.onmessage, null, 'a retired lease ignores a late credit');
});

test('a lease releases its posting slot when a matching credit cannot recycle its buffer', () => {
  const port = fakePort();
  const writer = createCombatDrawPacketWriter(null, layout);
  const source = stageCombatPictureSource(port, identity, null, () => 20);
  assert.equal(write(writer, 11, 1), 1);
  assert.equal(source.publish(writer), true);
  // A host that copies the usable bytes into a smaller buffer returns a buffer the lease cannot
  // use as its next copy target. The credit still proves delivery of the complete picture.
  port.onmessage({ data: { kind: 'combatDrawCredit', epoch: 11, sequence: 1, buffer: new ArrayBuffer(8) } });
  assert.equal(write(writer, 11, 2), 2);
  assert.equal(source.publish(writer), true, 'a non-recyclable credit frees the only posting slot');
  assert.equal(port.packets().at(-1).sequence, 2, 'the lease resumes at the newest complete picture');
  assert.notEqual(port.packets().at(-1).buffer.byteLength, 8, 'the small returned buffer is not the copy target');
  source.retire('test');
});

test('an ordinary transfer keeps the newest complete picture through a backlog and recycles its buffer', () => {
  const port = fakePort();
  const writer = createCombatDrawPacketWriter(null, layout);
  const reader = createCombatDrawPacketReader();
  const flush = () => postCombatPictureTransfer(port, writer, admissionGeneration, () => 10,
    () => assert.fail('unexpected synchronous refusal'));
  assert.equal(write(writer, 11, 1), 1);
  flush();
  assert.equal(port.packets().length, 1);
  for (let tick = 2; tick <= 30; tick++) {
    assert.equal(write(writer, 11, tick), tick);
    flush();
  }
  assert.equal(port.packets().length, 1, 'one transfer stays posted while the rest coalesce');
  assert.equal(writer.takeTransfer(), null);

  const firstCredit = reader.acceptTransfer(port.packets()[0]);
  assert.equal(reader.read().coverageTick, 1);
  assert.equal(writer.returnCredit(firstCredit), true);
  flush();
  assert.equal(port.packets().length, 2);
  assert.equal(port.packets()[1].sequence, 30, 'the newest complete picture after the backlog');
  const secondCredit = reader.acceptTransfer(port.packets()[1]);
  assert.equal(reader.read().coverageTick, 30);
  assert.equal(writer.returnCredit(secondCredit), true);

  assert.equal(write(writer, 11, 31), 31);
  flush();
  assert.equal(port.packets().length, 3, 'the next written generation is posted after credit');
  assert.equal(port.packets()[2].sequence, 31);
});

test('a shared lease held through a backlog reads the newest published bank, not the held one', () => {
  const descriptor = createSharedCombatDrawPacket(layout.capacity, layout);
  const port = fakePort();
  const writer = createCombatDrawPacketWriter(descriptor);
  const source = stageCombatPictureSource(port, { ...identity, transport: 'shared' }, descriptor, () => 20);
  const shared = port.messages.find(message => message.kind === 'combatDrawShared');
  const reader = createCombatDrawPacketReader();
  assert.ok(reader.bindShared(shared.descriptor));
  for (let tick = 1; tick <= 30; tick++) assert.equal(write(writer, 11, tick), tick);
  assert.equal(reader.read().coverageTick, 30, 'no intermediate read is needed to reach the newest bank');
  assert.equal(write(writer, 11, 31), 31);
  assert.equal(reader.read().coverageTick, 31);
  assert.equal(port.packets().length, 0, 'the shared lease sends no transfer pictures');
  source.retire('test');
});

test('a replacement lease starts at the newest complete picture and keeps its own credit', () => {
  const firstPort = fakePort();
  const writer = createCombatDrawPacketWriter(null, layout);
  const firstReader = createCombatDrawPacketReader();
  const first = stageCombatPictureSource(firstPort, identity, null, () => 20);
  for (let tick = 1; tick <= 5; tick++) {
    assert.equal(write(writer, 11, tick), tick);
    assert.equal(first.publish(writer), true);
    assert.equal(receiveLeasePacket(firstPort, firstReader).frame.coverageTick, tick);
  }
  assert.equal(write(writer, 11, 6), 6);
  assert.equal(first.publish(writer), true, 'the old lease holds the pre-change picture');
  assert.equal(firstPort.packets().length, 1);

  first.retire('source-changed');
  assert.equal(firstPort.messages.at(-1).status, 'retired');
  assert.equal(firstPort.closed, true);

  const secondPort = fakePort();
  const second = stageCombatPictureSource(secondPort, { ...identity, token: 'replacement' }, null, () => 21);
  assert.equal(secondPort.messages[0].status, 'attached');
  assert.equal(write(writer, 11, 7), 7);
  assert.equal(second.publish(writer), true);
  assert.deepEqual(secondPort.messages.map(message => message.kind),
    ['combatPictureSource', 'combatDrawPacket']);
  assert.equal(secondPort.packets()[0].sequence, 7, 'a replacement lease starts at the newest complete picture');
  const pending = writer.copyPendingTransfer();
  assert.deepEqual(new Uint8Array(secondPort.packets()[0].buffer), new Uint8Array(pending.buffer),
    'the replacement copied the writer pending, not the retired lease copy');
  // A late credit for the retired lease's sequence cannot free the replacement's sole posting slot.
  secondPort.onmessage({ data: { kind: 'combatDrawCredit', epoch: 11, sequence: 6, buffer: new ArrayBuffer(16) } });
  assert.equal(second.publish(writer), false, 'a stale credit does not free the replacement slot');
  second.retire('test');
});

