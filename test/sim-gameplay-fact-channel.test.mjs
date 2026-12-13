import test from 'node:test';
import assert from 'node:assert/strict';
import { createLeanTurnPublisher } from '../src/core/leanTurnPublish.js';
import { killFactClaimId } from '../src/core/simGameplayFactChannel.js';
import { createSimEventRingBuffer, SimEventRingProducer, SimEventRingConsumer } from '../src/core/simEventRing.js';

for (const shared of [true, false]) {
  test(`${shared ? 'shared' : 'transfer'} journal delivers every kill once in order across a delayed drain`, () => {
    const ring = shared ? createSimEventRingBuffer({ capacity: 1024, shared }) : null;
    const producer = new SimEventRingProducer(ring);
    const consumer = new SimEventRingConsumer(ring);
    const publisher = createLeanTurnPublisher(producer);
    const expected = [];
    const spills = [];
    for (let tick = 1; tick <= 180; tick++) {
      const p = { id: tick % 16 + 1, occupantGeneration: tick, simTime: tick / 60 };
      const turn = publisher.publish({ lifecycleGeneration: 4, stateTick: tick,
        events: [{ t: 'entity:killed', p, m: 'flight', pictureCaptured: true }] }, false);
      expected.push(killFactClaimId(4, p));
      if (turn?.spill) spills.push(turn.spill);
    }
    assert.ok(spills.length > 0);
    assert.equal(producer.unreadRecords(), expected.length);
    const received = consumer.drainAll();
    for (const spill of spills) consumer.acceptSpill(spill);
    received.push(...consumer.drainAll());
    assert.deepEqual(received.map(row => row.payload.claimId), expected);
    assert.equal(consumer.drainAll().length, 0);
    if (!shared) producer.noteTransferRead(consumer.nextSeq);
    assert.equal(producer.unreadRecords(), 0);
  });
}
