import test from 'node:test';
import assert from 'node:assert/strict';
import { POWER_PAGES, TOUCH_ACTIONS } from '../src/systems/mobile/catalog.js';
import { createLaneTouchReducer } from '../src/systems/mobile/laneTouchReducer.js';
import { createMasslineInputGrammar } from '../src/systems/masslineInputGrammar.js';
import { handsFlight } from './helpers/handsFlight.mjs';

test('the phone pages share the reducer’s immutable action definitions', () => {
  assert.ok(Object.isFrozen(TOUCH_ACTIONS));
  for (const action of Object.values(TOUCH_ACTIONS)) assert.ok(Object.isFrozen(action), action.id);
  for (const { powers } of POWER_PAGES) {
    for (const power of powers) assert.equal(TOUCH_ACTIONS[power.id], power);
  }
});

test('worker touch snapshots release omitted brake, fire and power actions', () => {
  const touch = createLaneTouchReducer();
  const host = { _held:()=>false, _heldExcept:()=>false, _holdToggleLatches:{} };
  touch.applyLaneFrame({ active:true, axes:{leftY:0}, actions:{brake:true,fire:true,bomb:true} }, host);
  assert.equal(touch.actions.brake.held, true);
  assert.equal(host._held({}, 'bomb'), true);
  assert.equal(host._heldExcept({}, 'bomb', 'Digit4'), true, 'excluding a key leaves the touch hold intact');
  assert.equal(host._held({}, 'fire'), false, 'fire already has a dedicated input channel');
  touch.applyLaneFrame({ active:true, axes:{leftY:-.63}, actions:{} }, host);
  for (const id of ['brake','fire','bomb']) {
    assert.equal(touch.actions[id].held, false, `${id} is released when absent from the next complete snapshot`);
    assert.equal(touch.actions[id].released, true);
  }
  assert.equal(touch.axes.leftY, -.63, 'releasing the brake leaves the flight thumb live');
  assert.equal(host._held({},'brake'),false);
  assert.equal(host._heldExcept({}, 'bomb', 'Digit4'), false);
  touch.applyLaneFrame({ active:true, axes:{leftY:-.63}, actions:{fire:true} }, host);
  assert.equal(touch.actions.fire.pressed,true,'a fresh tap creates a new edge');
});

test('the worker releases the Gyre hold latch when the mobile toggle turns off', () => {
  const touch = createLaneTouchReducer();
  const host = { _held:()=>false, _heldExcept:()=>false, _holdToggleLatches:{gyreSnare:true} };
  touch.applyLaneFrame({active:true,actions:{gyreSnare:true}},host);
  touch.applyLaneFrame({active:true,actions:{}},host);
  assert.equal(host._holdToggleLatches.gyreSnare,false);
  assert.equal(touch.actions.gyreSnare.held,false);
});

test('disabling the touch surface releases held powers and its Massline grammar', () => {
  const touch = createLaneTouchReducer();
  const grammar = createMasslineInputGrammar();
  const command = grammar.step(0.2, { attached:true, held:true, source:'touch' });
  const committed = grammar.snapshot();
  const state = { input:{ actions:{ massline:command } } };
  const host = { state, _held:()=>false, _heldExcept:()=>false,
    _holdToggleLatches:{gyreSnare:true, bulletTime:true}, _masslineGrammar:grammar };

  touch.applyLaneFrame({active:true,actions:{tether:true,gyreSnare:true}},host);
  touch.applyLaneFrame({active:false},host);

  assert.equal(host._holdToggleLatches.gyreSnare,false);
  assert.equal(host._holdToggleLatches.bulletTime,true,'unrelated host latches are left alone');
  assert.equal(touch.actions.tether.held,false);
  assert.deepEqual(state.input.actions.massline, committed,
    'preserve the last committed command snapshot before resetting the grammar-owned object');
  assert.equal(grammar.snapshot().phase,'idle');
  assert.equal(grammar.snapshot().latch,false);
});

test('worker lane: a phone tap released before the step still fires exactly once', t => {
  const { host, state, step } = handsFlight(t, {});
  // countermeasure's read surface is state.input.deployCountermeasure (consumed and
  // cleared by systems/countermeasures.js); the rest read state.input.actions.
  const cases = [
    ['countermeasure', run => run.input.deployCountermeasure],
    ['cloak', run => run.actions.cloakToggle],
    ['cruise', run => run.actions.cruise],
    ['travelBurn', run => run.actions.travelBurn],
    ['deployBeacon', run => run.actions.deployBeacon],
    ['cycleBomb', run => run.actions.cycleBomb],
    ['jettisonLot', run => run.actions.jettisonLot],
  ];
  const run = () => { const actions = step(); return { actions, input: state.input }; };
  for (const [action, read] of cases) {
    host.ingestLaneDomEvent({ type: 'touchFrame', frame: { active: true, actions: { [action]: true } } });
    host.ingestLaneDomEvent({ type: 'touchFrame', frame: { active: true, actions: {} } });
    assert.equal(read(run()), true, `${action} tap released before the step must fire exactly once`);
    state.input.deployCountermeasure = false; // the consumer's consume, as in the live game
    assert.notEqual(read(run()), true, `${action} must not replay on the next step`);
  }
});

test('worker lane: an ordinary tap that spans two steps fires once, never twice', t => {
  const { host, state, step } = handsFlight(t, {});
  // Cloak and cruise are toggles: a second fire undoes the first, which the player reads as a dead button.
  const cases = [
    ['countermeasure', () => state.input.deployCountermeasure],
    ['cloak', actions => actions.cloakToggle],
    ['cruise', actions => actions.cruise],
    ['travelBurn', actions => actions.travelBurn],
    ['deployBeacon', actions => actions.deployBeacon],
    ['cycleBomb', actions => actions.cycleBomb],
    ['jettisonLot', actions => actions.jettisonLot],
  ];
  const fired = read => { const on = read(step()) === true; state.input.deployCountermeasure = false; return on ? 1 : 0; };
  for (const [action, read] of cases) {
    host.ingestLaneDomEvent({ type: 'touchFrame', frame: { active: true, actions: { [action]: true } } });
    let count = fired(read);
    host.ingestLaneDomEvent({ type: 'touchFrame', frame: { active: true, actions: {} } });
    count += fired(read);
    count += fired(read);
    assert.equal(count, 1, `${action} tapped across two steps must fire exactly once`);
  }
});
