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

