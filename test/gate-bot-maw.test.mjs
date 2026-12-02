import test from 'node:test';
import assert from 'node:assert/strict';
import { createPilotBot } from '../src/testing/bots/pilotBot.js';

function snapshotFor({ attached = false, mouth = null, throwWindowOpen = false } = {}) {
  const dart = { id: 44, type: 'ship', pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, heading: 0, radius: 10, hull: 34, hullMax: 34, team: 1, alive: true, detonator: true, label: 'Detonator Dart' };
  const boss = { id: 77, type: 'ship', pos: { x: 330, z: 0 }, vel: { x: 0, z: 0 }, heading: 0, radius: 28, hull: 680, hullMax: 680, team: 1, alive: true, label: "Dreadnought 'Iron Maw'" };
  return {
    tick: 1000,
    simTime: 20,
    player: { id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, heading: 0, radius: 16, hull: 260, hullMax: 260, team: 0, alive: true, label: 'player' },
    bodies: [dart, boss],
    hostiles: [dart, boss],
    projectiles: [],
    rocks: [],
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 5 },
    nav: null,
    hud: {
      targetId: null,
      tetherActive: attached,
      tetherTargetId: attached ? 44 : null,
      throwWindowOpen,
      throwAimTargetId: null,
      mawMouth: mouth,
      docked: false,
      mode: 'flight',
    },
  };
}

test('the pilot pre-latches a Detonator and throws it into the open Maw mouth', () => {
  const bot = createPilotBot({ persona: 'gunner:ordinary', seed: 73311 });
  const first = bot.decide(snapshotFor());
  assert.equal(first.verbPress, 'KeyF');
  assert.equal(first.verb, 'latch');
  assert.deepEqual(first.aim, { x: 120, z: 0 });

  const held = bot.decide(snapshotFor({ attached: true }));
  assert.equal(held.verbPress, undefined);
  assert.equal(held.keys.has('KeyF'), true);

  const mouth = { x: 369, z: 0, radius: 7, bossId: 77, remainingS: 1.1 };
  const waiting = bot.decide(snapshotFor({ attached: true, mouth, throwWindowOpen: false }));
  assert.equal(waiting.keys.has('KeyF'), true);
  assert.equal(waiting.verbPress, undefined);
  assert.deepEqual(waiting.aim, { x: 369, z: 0 });

  const throwing = bot.decide(snapshotFor({ attached: true, mouth, throwWindowOpen: true }));
  assert.equal(throwing.verbPress, 'KeyF');
  assert.equal(throwing.verb, 'throw');
  assert.deepEqual(throwing.aim, { x: 369, z: 0 });

  const releasing = bot.decide(snapshotFor({ attached: true, mouth, throwWindowOpen: true }));
  assert.equal(releasing.verbPress, undefined);
  assert.equal(releasing.keys.has('KeyF'), false);
  assert.equal(releasing.verb, 'throw-release-wait');
});

test('the pilot keeps a Maw dart for the mouth instead of spending it closed', () => {
  const bot = createPilotBot({ persona: 'gunner:ordinary', seed: 73311 });
  bot.decide(snapshotFor());
  const attached = snapshotFor({ attached: true });
  bot.decide(attached);
  const lateClosed = snapshotFor({ attached: true });
  lateClosed.tick = attached.tick + 300;
  lateClosed.simTime = attached.simTime + 5;
  const held = bot.decide(lateClosed);
  assert.equal(held.verbPress, undefined);
  assert.equal(held.verb, 'swing');
  assert.match(held.log || '', /Maw's mouth/);
});

test('the pilot keeps the dart through a closing mouth and a long swing until the throw cue opens', () => {
  for (const { elapsed, remainingS } of [{ elapsed: 1, remainingS: 0.12 }, { elapsed: 300, remainingS: 1.1 }]) {
    const bot = createPilotBot({ persona: 'gunner:ordinary', seed: 73311 });
    const attached = snapshotFor({ attached: true });
    bot.decide(attached);
    const mouth = { x: 369, z: 0, radius: 7, bossId: 77, remainingS };
    const offCourse = snapshotFor({ attached: true, mouth });
    offCourse.tick = attached.tick + elapsed;
    const waiting = bot.decide(offCourse);
    assert.equal(waiting.verbPress, undefined);
    assert.equal(waiting.verb, 'wait-throw');
    assert.equal(waiting.keys.has('KeyF'), true);

    const open = snapshotFor({ attached: true, mouth: { ...mouth, remainingS: 1.1 }, throwWindowOpen: true });
    open.tick = offCourse.tick + 1;
    const ready = bot.decide(open);
    assert.equal(ready.verbPress, 'KeyF');
    assert.equal(ready.verb, 'throw');
  }
});
