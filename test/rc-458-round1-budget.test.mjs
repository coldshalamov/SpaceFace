import assert from 'node:assert/strict';
import test from 'node:test';
import { withStrangerFlight } from './helpers/strangerFlight.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createStrangerPilot } from '../scripts/lib/bench/playthroughPilots.mjs';
import { checkFirstHourBudget, overall } from '../scripts/player-truth/checks.mjs';

test('a scripted pilot cannot pass an expired latch deadline without attaching', () => {
  const trace = { meta: { mode: 'adventure', tutorialPilot: true },
    events: [{ ev: 'input', kind: 'keydown', sim: 0 }], samples: [{ sim: 250 }] };
  const verdict = checkFirstHourBudget(trace);
  assert.equal(verdict.status, 'FAIL');
  assert.equal(overall([verdict]), 'FAIL');
  assert.deepEqual(verdict.value, { latchS: null, raidS: null });
});

test('missing latch is pending through its deadline and expires on observed simulation time', () => {
  const trace = { meta: { mode: 'adventure', tutorialPilot: true },
    events: [{ ev: 'input', kind: 'keydown', sim: 10 }], samples: [{ sim: 70 }] };
  assert.equal(checkFirstHourBudget(trace).status, 'N/A');
  trace.samples.push({ sim: 70 + 1 / 60 });
  assert.equal(checkFirstHourBudget(trace).status, 'FAIL');
  trace.meta.tutorialPilot = false;
  assert.equal(checkFirstHourBudget(trace).status, 'N/A', 'ordinary Adventure need not follow the tutorial');
  trace.meta.tutorialPilot = true;
  trace.samples = [];
  trace.events.push({ ev: 'milestone', milestone: 'momentumKill', sim: 200 });
  assert.equal(checkFirstHourBudget(trace).status, 'FAIL', 'events also establish elapsed sim time');
  trace.events.shift();
  assert.equal(checkFirstHourBudget(trace).status, 'N/A', 'no clock before actual flight input');
});

test('stranger uses the live player line after an unrelated release or a refused cut', () => {
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const raider = { id: 2, alive: true, pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 } };
  const rock = { id: 3, alive: true, type: 'asteroid', radius: 80, pos: { x: 400, z: 0 } };
  const state = { meta: { seed: 4242 }, tick: 120, simTime: 2, playerId: 1,
    entities: new Map([[1, player], [2, raider], [3, rock]]), entityList: [player, raider, rock],
    player: { tether: { active: true, targetId: 2 } }, input: { actions: {}, aimWorld: {} },
    // e5077c5b61: the pilot presses only when the scored receipt names the intended body
    // (a held press on an unnamed contact is a missed latch, not a retry).
    masslineAcquisition: { selected: { status: 'ready', targetId: 2 } },
    onboarding: { raid: { active: true, ids: { raider: 2 } }, beatDoneAt: {} } };
  const bus = createBus();
  const pilot = createStrangerPilot({ state, bus, ledger: { recordDecision() {} }, services: {} });
  bus.emit('tether:released', { targetId: 99 });
  pilot.step(1 / 60, state.tick);
  assert.equal(state.input.actions.massline.lineControl, true, 'keep towing the actual player line');
  assert.equal(state.input.actions.massline.latch, false, 'do not attempt to relatch an active line');
  state.player.tether.active = false;
  bus.emit('tether:attached', { actorId: 99, targetId: 2 });
  pilot.step(1 / 60, state.tick);
  assert.equal(state.input.actions.massline.lineControl, false, 'an NPC attachment is not the player line');
  assert.equal(state.input.actions.massline.latch, true);
});

test('seed 4242 earns first latch and raider latch through player inputs', async (t) => {
  const events = [];
  const observe = (_, bus) => bus.on('firsthour:milestone', p => events.push({
    ev: 'milestone', milestone: p.milestone, sim: p.atS, cause: p.cause,
  }));
  await withStrangerFlight(4242, observe, (state, meta, step) => {
    assert.equal(meta.tutorialPilot, true);
    assert.equal(meta.seed, 4242);
    const trace = { meta, events, samples: [] };
    let firstInput = false, attempts = 0;
    function onInput(input) {
      const raid = state.onboarding?.raid;
      if (raid?.active && input.actions.massline?.latch) {
        const selected = state.masslineAcquisition?.selected;
        assert.equal(selected?.status, 'ready');
        assert.equal(selected.targetId, raid.ids.raider);
        assert.ok(!input.tetherMode, 'the pilot uses the offered target');
        attempts++;
      }
      if (!firstInput && (input.moveX || input.moveZ || input.turnIntent || input.brake
          || input.fire || input.boost || input.actions.massline?.latch)) {
        events.push({ ev: 'input', kind: 'keydown', sim: state.simTime });
        firstInput = true;
      }
    }
    for (let frame = 0; frame <= 181 * 60; frame++) {
      step(onInput);
      if (state.onboarding?.beatDoneAt?.raider != null) break;
      trace.samples[0] = { sim: state.simTime };
      if (checkFirstHourBudget(trace).status === 'FAIL') break;
    }
    trace.samples[0] = { sim: state.simTime };
    const verdict = checkFirstHourBudget(trace);
    t.diagnostic(JSON.stringify({ verdict, events, attempts, beat: state.onboarding?.beatAction }));
    assert.equal(verdict.status, 'PASS');
    assert.ok(attempts > 0);
    assert.equal(events.filter(e => e.milestone === 'raidLatched').length, 1);
    assert.ok(!events.some(e => e.milestone === 'momentumKill'), 'a latch alone is never a kill');
    assert.equal(state.player.tether.targetId, state.onboarding.raid.ids.raider);
  });
});
