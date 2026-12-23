import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { input } from '../src/systems/input.js';
import { BOT_FRAME_DT, BotInputBridge } from '../src/testing/bots/harness.js';
import { createPilotBot } from '../src/testing/bots/pilotBot.js';

function snapshotFor({ attached = false, mouth = null, throwWindowOpen = false, lineMark = null,
  throwImpactTime = 0.45 } = {}) {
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
      lineMark,
      throwWindowOpen,
      throwAimTargetId: null,
      throwAimPoint: throwWindowOpen && mouth ? { x: mouth.x, z: mouth.z } : null,
      throwImpactTime,
      mawMouth: mouth,
      docked: false,
      mode: 'flight',
    },
  };
}

test('the pilot pre-latches a Detonator and throws it into the open Maw mouth', () => {
  const bot = createPilotBot({ persona: 'gunner:ordinary', seed: 73311 });
  const first = bot.decide(snapshotFor({ lineMark: { targetId: 22, status: 'ready' } }));
  assert.equal(first.verbPress, undefined, 'a mark on an absent body cannot authorize a Detonator latch');
  assert.equal(first.verb, 'aim-latch');
  assert.deepEqual(first.aim, { x: 120, z: 0 });
  const unavailable = bot.decide(snapshotFor({ lineMark: { targetId: 44, status: 'protected' } }));
  assert.equal(unavailable.verbPress, undefined, 'the Detonator itself must be ready');
  const ready = bot.decide(snapshotFor({ lineMark: { targetId: 44, status: 'ready' } }));
  assert.equal(ready.verbPress, 'KeyF');
  assert.equal(ready.verb, 'latch');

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

  const movedMouth = { ...mouth, z: 4 };
  const releasing = bot.decide(snapshotFor({ attached: true, mouth: movedMouth, throwWindowOpen: true }));
  assert.equal(releasing.verbPress, undefined);
  assert.equal(releasing.keys.has('KeyF'), false, 'one decision is one press: the bridge holds the tap, the pilot adds nothing');
  assert.equal(releasing.verb, 'throw-release-wait');
  assert.deepEqual(releasing.aim, { x: 369, z: 4 }, 'keep following the mouth through F release');
  const blink = bot.decide(snapshotFor({ attached: true }));
  assert.equal(blink.keys.has('KeyF'), false);
  assert.deepEqual(blink.aim, { x: 369, z: 0 }, 'a closing cue still must not snap aim back to the payload');
});

test('the pilot feeds a visible shell without waiting for a Dart or wasting a late window', () => {
  const bot = createPilotBot({ persona: 'gunner:ordinary', seed: 73311 });
  const shell = { id: 24, type: 'payload', pos: { x: 70, z: 20 }, vel: { x: 0, z: 0 },
    radius: 8, alive: true, label: 'Spent shell' };
  const live = (options) => {
    const shot = snapshotFor(options);
    shot.bodies = shot.bodies.filter(body => body.id !== 44);
    shot.bodies.push(shell);
    shot.rocks.push(shell);
    shot.hostiles = shot.hostiles.filter(body => body.id !== 44);
    if (options?.attached) shot.hud.tetherTargetId = shell.id;
    return shot;
  };
  const aiming = bot.decide(live());
  assert.equal(aiming.verb, 'aim-latch');
  assert.deepEqual(aiming.aim, shell.pos);
  assert.equal(bot.decide(live({ lineMark: { targetId: shell.id, status: 'ready' } })).verbPress, 'KeyF');
  assert.equal(bot.decide(live({ attached: true })).verb, 'swing');

  const mouth = { x: 369, z: 0, radius: 7, bossId: 77, remainingS: 1.1 };
  const late = bot.decide(live({ attached: true, mouth, throwWindowOpen: true, throwImpactTime: 1.3 }));
  assert.equal(late.verb, 'wait-throw');
  assert.equal(late.verbPress, undefined);
  const displacedAim = live({ attached: true, mouth, throwWindowOpen: true });
  displacedAim.hud.throwAimPoint = { x: mouth.x, z: mouth.z + 20 };
  assert.equal(bot.decide(displacedAim).verbPress, undefined);
  const open = bot.decide(live({ attached: true, mouth, throwWindowOpen: true }));
  assert.equal(open.verbPress, 'KeyF');
  assert.deepEqual(open.aim, { x: mouth.x, z: mouth.z });
});

function makeLineBridge(t) {
  const state = createGameState(73311);
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
  state.entities.set(44, { id: 44, type: 'asteroid', alive: true, pos: { x: 120, z: 0 },
    vel: { x: 0, z: 0 }, data: { isChunk: true } });
  state.entities.set(22, { id: 22, type: 'asteroid', alive: true, pos: { x: 100, z: 40 }, vel: { x: 0, z: 0 } });
  const host = Object.create(input);
  host.init({ state, bus: createBus(), helpers: {} });
  const bridge = new BotInputBridge({ state, getSystem: () => host });
  t.after(() => { bridge.releaseAll(); host.destroy(); });
  const frame = (keys, aim = { x: 369, z: 0 }, fire = false) => {
    bridge.apply({ keys: new Set(keys), aim, fire });
    state.tick++;
    state.simTime += BOT_FRAME_DT;
    host.update(BOT_FRAME_DT, state);
    bridge.drainActionReceipts();
    return state.input.actions;
  };
  return { state, host, bridge, frame };
}

test('the bridge sends the browser Line descriptor with the displayed target at press', (t) => {
  const { state, host, bridge } = makeLineBridge(t);
  state.masslineAcquisition = {
    id: 'displayed', selected: { targetId: 44, occupantGeneration: 3, status: 'ready' },
  };
  bridge.pressOneShot('KeyF');
  state.masslineAcquisition = { id: 'later', selected: { targetId: 22, status: 'ready' } };
  const edge = host._keyEdgeQueue[0];
  assert.equal(edge.tetherPreview.id, 'displayed');
  assert.equal(edge.tetherPreview.selected.targetId, 44);
  assert.equal(edge.tetherPreview.selected.occupantGeneration, 3);
});

// F lets go of what F caught, so a tap that reached the game as two presses roped a load and dropped it
// two ticks later: the Foundry billet fell off the line and slammed the deck.
test('a one-shot tap is one press of the key, held for its ticks and then let up', (t) => {
  const { host, bridge } = makeLineBridge(t);
  const sent = [];
  const ingest = host.ingestLaneDomEvent;
  host.ingestLaneDomEvent = function (event) {
    if (event.type === 'keydown' || event.type === 'keyup') sent.push(`${bridge.frame} ${event.type} ${event.code}`);
    return ingest.call(this, event);
  };
  const flying = () => bridge.apply({ keys: new Set(['KeyW']), aim: { x: 369, z: 0 }, fire: false });
  flying();
  sent.length = 0;
  bridge.pressOneShot('KeyF', 2);
  bridge.pressOneShot('Digit2', 1);
  for (let i = 0; i < 5; i++) flying();
  assert.deepEqual(sent, ['1 keydown KeyF', '1 keydown Digit2', '2 keyup Digit2', '3 keyup KeyF']);
});

// Owner ruling 2026-12-13: the Line key has no hold and no throw. A press on a live line lets go on
// its own frame, however busy the pointer and the other keys are, and the body is never thrown.
test('a Line press on a held line lets go on its own frame despite busy pointer input', (t) => {
  const { state, bridge, frame } = makeLineBridge(t);
  state.player.tether = { active: true, targetId: 44, attachmentId: 8 };
  frame(['KeyW'], { x: 369, z: 0 });
  bridge.pressOneShot('KeyF');
  const acts = frame(['KeyD', 'KeyS', 'ShiftLeft'], { x: 369, z: 1 }, true);
  assert.equal(acts.tetherCut, true, 'the press lets go');
  assert.notEqual(acts.throwTap, true, 'letting go is never a throw');
  assert.equal(acts.massline.reelIn, 0, 'the Line key never reels');
  assert.notEqual(frame(['KeyA', 'KeyX', 'KeyW'], { x: 369, z: 2 }).tetherCut, true,
    'one press lets go once');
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
