// A climbing damage total follows its hull to the kill point, and stays seated in a horde.
// Run: node --test test/floating-text-fold-follow.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createFloatLedger } from '../src/ui/floatingTextRules.js';
import { mining } from '../src/systems/mining.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

function setup(t, ledger, { defaultView, avoidRects, projections, worldToScreen } = {}) {
  const prev = globalThis.document;
  const made = [];
  const doc = {
    defaultView,
    createElement() {
      const el = { id: '', style: { setProperty() {} }, className: '', children: [],
        get textContent() { return this._text !== undefined ? this._text : this.children.map((c) => c.textContent).join(''); },
        set textContent(v) { this.children.length = 0; this._text = v; },
        appendChild(c) { this.children.push(c); return c; } };
      made.push(el);
      return el;
    },
    getElementById(id) { return made.find((el) => el.id === id) || null; },
  };
  doc.head = doc.createElement();
  doc.body = doc.createElement();
  globalThis.document = doc;
  t.mock.method(Math, 'random', () => 0.5);
  const state = createGameState(7);
  state.settings = { gameplay: { damageNumbers: true } };
  const bus = createBus();
  const seen = [];
  const text = createFloatingText({
    state, bus, floatLedger: ledger, avoidRects,
    helpers: { worldToScreen: worldToScreen || ((p, out) => { seen.push({ x: p.x, z: p.z }); const o = out || {}; o.x = p.x; o.y = p.z; o.onScreen = true; return o; }) },
  }, projections);
  t.after(() => { text.destroy(); if (prev === undefined) delete globalThis.document; else globalThis.document = prev; });
  return { state, bus, text, seen };
}
function hull(state, id, x, z) {
  const e = { id, alive: true, pos: { x, z } };
  state.entities.set(id, e);
  return e;
}

test('an intake award keeps its last presented XYZ when the pilot slot turns over', t => {
  const seen = [];
  const { state, bus, text } = setup(t, undefined, { worldToScreen(p, out = {}) {
    seen.push([p.x, p.y, p.z]);
    return Object.assign(out, { x: p.x, y: p.z, onScreen: true });
  } });
  state.playerId = 1;
  const pilot = hull(state, 1, 100, 120);
  pilot.pos.y = 60;
  pilot.occupantGeneration = 1;
  pilot.mesh = { position: { x: 90, y: 20, z: 110 } };
  bus.emit('presentation:rewardLanded', { playerId: 1, credits: 20 });
  text.update(.01);
  pilot.mesh.position = { x: 95, y: -15, z: 115 };
  text.update(.01);
  pilot.occupantGeneration++;
  pilot.mesh.position.y = 90;
  text.update(.01);
  assert.deepEqual(seen, [[90, 20, 110], [95, -15, 115], [95, -15, 115]]);
});

test('the credit light and merged pickup word keep the collected height through the worker bridge', t => {
  const heights = [];
  const { state, bus, text } = setup(t, undefined, { worldToScreen(p, out = {}) {
    heights.push(p.y);
    return Object.assign(out, { x: p.x, y: p.z - p.y, onScreen: true });
  } });
  state.mode = 'flight';
  state.playerId = 1;
  const pilot = hull(state, 1, 340, 230);
  for (const y of [-30, -22, 0]) {
    const pickup = { id: 50 + y, alive: true, pos: { x: 340, y, z: 230 }, data: { kind: 'credits', amount: 3 } };
    mining._collectPickupViaEvent.call({ state, bus: { emit(type, payload) {
      const { flat } = projectBridgeEvent(type, payload);
      assert.deepEqual(flat.pos, y ? pickup.pos : { x: 340, z: 230 });
      bus.emit(type, flat);
    } } }, pickup, pilot);
    heights.length = 0;
    text.update(.01);
    assert.equal(text._activeCount(), y ? 2 : 3, 'one word, one light per distinct landing');
    assert.deepEqual(heights.sort((a, b) => a - b), y ? [y] : [-22, 0], 'coincident projections share one sample');
  }
});

test('the intake folds a kill chain into one confirmed award, independently of damage numbers', t => {
  const { state, bus, text } = setup(t);
  state.settings.gameplay.damageNumbers = false;
  state.playerId = 1;
  hull(state, 1, 300, 220);
  const land = p => bus.emit('presentation:rewardLanded', { playerId: 1, wallet: 'run', ...p });
  land({ credits: 6, xp: 14 });
  text.update(.17);
  land({ credits: 12, xp: 8 });
  text.update(.04);
  assert.match(document.body.textContent, /\+18 Scrap/);
  assert.doesNotMatch(document.body.textContent, /\+6 Scrap/);
  land({ playerId: 2, credits: 21 });
  land({ credits: 0, xp: 7 });
  assert.match(document.body.textContent, /\+7 XP/);
  land({ wallet: 'adventure', credits: 32 });
  assert.match(document.body.textContent, /\+32 cr/);
  assert.doesNotMatch(document.body.textContent, /\+39/);
});

test('a chip request shows no credit until the run wallet actually pays', t => {
  const {state,bus,text} = setup(t);
  state.settings.gameplay.damageNumbers = false;
  state.playerId = 1;
  hull(state,1,300,220);
  const payload = {reason:'chip_scooped',credits:25};
  const lines = () => document.body.textContent.match(/\+25 Scrap/g)?.length || 0;
  bus.emit('run:awardRequested',payload);
  text.update(1/60);
  assert.equal(lines(),0);
  bus.emit('run:awarded',{...payload,totalCredits:125});
  text.update(1/60);
  assert.equal(lines(),1);
  bus.emit('run:awarded',{...payload, credits: 10, totalCredits:135});
  text.update(.2);
  assert.equal(lines(),0);
  assert.match(document.body.textContent, /\+35 Scrap/);
  bus.emit('run:awarded',{...payload,totalCredits:160});
  text.update(1/60);
  assert.equal(lines(),1);
  assert.match(document.body.textContent, /\+35 Scrap/);
});

test('the worker publishes the bound chip value to the sight without exposing the ledger', async t => {
  const { entityInfoBlock } = await import('../src/runtime/laneSimulationService.js');
  const { runSession } = await import('../src/systems/runSession.js');
  const { survivalRewards } = await import('../src/systems/survivalRewards.js');
  const { planWave } = await import('../src/systems/survivalWavePlanner.js');
  const state = createGameState(7);
  const bus = createBus();
  state.playerId = 1;
  state.entityList.push(hull(state, 1, 300, 200));
  runSession.init({state, bus, helpers:{}});
  survivalRewards.init({state, bus, helpers:{}});
  bus.emit('run:beginRequested', { kind:'survival', ruleset:'scored', seed:7, arenaId:'helios_core' });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase:from, nextPhase:next, reason:'t', tick:0 });
    from = next;
  }
  const plan = planWave({ seed:7, arenaId:'helios_core', wave:1, act:0, difficulty:1, mutators:[], buildSummary:null });
  bus.emit('run:wavePlanned', {wave:1, plan});
  const victim = Object.assign(hull(state, 2, 310, 220), { alive:false, type:'ship', team:1,
    data:{level:1, runWave:1, runCohort:'survival'} });
  state.entityList.push(victim);
  let value;
  bus.on('loot:drop', ({items}) => {
    value = items[0].credits;
    const entity = Object.assign(hull(state, 3, 310, 220), { type:'pickup', data:{...items[0], credits:999, amount:999} });
    state.entityList.push(entity);
    bus.emit('entity:spawned', {id:3, type:'pickup', entity});
  });
  bus.emit('entity:killed', {id:2, killerId:1, type:'ship', pos:victim.pos});
  assert.ok(value > 0);
  const info = entityInfoBlock(state, 3, {});
  assert.equal(info.data.runChipValue, value);
  assert.equal(state.entities.get(3).data.runChipValue, undefined);
  const client = setup(t);
  const body = Object.assign(hull(client.state, 3, 310, 220), { type:'pickup', data:info.data });
  client.state.entityList.push(body);
  client.state.input.aimWorld = {x:310,z:220};
  client.text.update(1/60);
  assert.ok(document.body.textContent.includes(value + ' Scrap'));
  assert.doesNotMatch(document.body.textContent, /999 Scrap/);
  bus.emit('pickup:collected', {pickupId:3, collectorId:1, kind:'credit_chip', wallet:'run'});
  assert.equal(entityInfoBlock(state, 3, {}).data.runChipValue, 0);
  body.alive = false;
  client.text.update(1/60);
  assert.doesNotMatch(document.body.textContent, /Scrap/);
});

test('Swarm damage stays readable off the presented pilot, then returns to the impact', t => {
  const { state, bus, text } = setup(t, createFloatLedger());
  state.run = { ruleset: 'swarm' };
  state.settings.video = { motionReduce: true };
  state.settings.gameplay.hitPips = false;
  state.playerId = 1;
  const pilot = hull(state, 1, 500, 300);
  pilot.mesh = { position: { x: 690, y: 0, z: 405 } };
  hull(state, 11, 660, 382);
  bus.emit('combat:damage', { amount: 930, targetId: 11, attackerId: 1 });
  text.update(.05);
  const word = document.getElementById('sf-floattext').children.find(el => el.textContent === '930');
  assert.ok(Number(word.style.opacity) > 0);
  assert.match(word.style.transform, /translate3d\(660px,350px,/);
  pilot.mesh.position.x = 900;
  text.update(.05);
  assert.match(word.style.transform, /translate3d\(660px,382px,/);
});

test('live word boxes follow folded damage and remeasure an identical pooled life without a layout read', (t) => {
  const watched = new Set();
  let publish;
  class ResizeObserver {
    constructor(callback) { publish = callback; }
    observe(el, options) { assert.equal(options.box, 'border-box'); watched.add(el); }
    unobserve(el) { watched.delete(el); }
    disconnect() { watched.clear(); }
  }
  const { state, bus, text } = setup(t, createFloatLedger(), {
    defaultView: { ResizeObserver },
    avoidRects: { get: () => [{ x: 220, y: 170, w: 40, h: 60 }] },
  });
  state.settings.video = { motionReduce: true };
  state.settings.gameplay.hitPips = false;
  hull(state, 11, 200, 200);
  const hit = amount => bus.emit('combat:damage', { amount, targetId: 11, attackerId: state.playerId });
  const pool = document.getElementById('sf-floattext').children.filter(el => el.className === 'sf-ft');
  for (const el of pool) Object.defineProperties(el, {
    offsetWidth: { get() { assert.fail('synchronous word width'); } },
    offsetHeight: { get() { assert.fail('synchronous word height'); } },
  });
  hit(5);
  const [word] = watched;
  const layout = width => publish([{ target: word, borderBoxSize: [{ inlineSize: width, blockSize: 20 }] }]);
  text.update(.05);
  assert.equal(word.style.opacity, '0', 'first box is pending');
  layout(12);
  text.update(.05);
  assert.ok(Number(word.style.opacity) > 0);
  const firstSeat = word.style.transform;
  hit(120);
  layout(64);
  text.update(.05);
  assert.equal(word.textContent, '125');
  assert.notEqual(word.style.transform, firstSeat, 'the longer number moves clear of the panel');
  const wideSeat = word.style.transform;
  text.update(1);
  assert.equal(watched.size, 0);

  for (let i = 1; i < pool.length; i++) { hit(5); text.update(1); }
  hit(125);
  assert.ok(watched.has(word), 'reuse subscribes again before a paint can report a zero size');
  layout(64);
  text.update(.05);
  assert.equal(word.style.transform, wideSeat);
  assert.ok(Number(word.style.opacity) > 0);
});

test('a total folded on a moving hull stays at the kill point after the hull dies', (t) => {
  const { state, bus, text, seen } = setup(t, createFloatLedger());
  const e = hull(state, 11, 100, 100);
  bus.emit('combat:damage', { amount: 5, targetId: 11, attackerId: state.playerId });
  e.pos.x = 400; e.pos.z = 300;
  bus.emit('combat:damage', { amount: 5, targetId: 11, attackerId: state.playerId, killing: true });
  state.entities.delete(11);
  seen.length = 0;
  text.update(0.05);
  assert.ok(seen.length > 0, 'the label was drawn');
  assert.deepEqual(seen[seen.length - 1], { x: 400, z: 300 }, 'the label sits where the hull died, not where the fire began');
});

test('a climbing total keeps its seat when a horde of other hulls is hit', (t) => {
  let clock = 0;
  const ledger = createFloatLedger({ now: () => clock });
  const { state, bus } = setup(t, ledger);
  for (let id = 1; id <= 5; id++) hull(state, id, id * 10, id * 10);
  const hit = (id) => { clock += 0.1; bus.emit('combat:damage', { amount: 5, targetId: id, attackerId: state.playerId }); };
  hit(1);
  const first = ledger.live[0];
  hit(2); hit(3); hit(4);
  hit(1); // folds into the first label: it is fresh again
  hit(5); // a fifth hull needs a seat: the oldest label gives way, not the climbing one
  assert.ok(ledger.live.includes(first), 'the climbing total survives');
});

test('on the played route the hull is swept before the drain, and the total still ends at the kill point as one number', (t) => {
  const { state, bus, text, seen } = setup(t, createFloatLedger());
  const e = hull(state, 21, 100, 100);
  const hit = (extra) => bus.emit('combat:damage', { amount: 5, targetId: 21, attackerId: state.playerId, pos: { x: e.pos.x, z: e.pos.z }, ...extra });
  bus.claimPresentationDrain();
  // Frame 1 drains while the hull is alive. Only another hit advances the total.
  hit();
  bus.drainPresentationTail();
  text.update(0.05);
  e.pos.x = 250; e.pos.z = 200;
  text.update(0.05);
  // Frame 2: the hull flies on, is killed and swept in the sim step; only then do presentation events run.
  e.pos.x = 290; e.pos.z = 230;
  hit({ killing: true });
  e.alive = false;
  state.entities.delete(21);
  bus.drainPresentationTail();
  seen.length = 0;
  text.update(0.05);
  assert.deepEqual(seen[seen.length - 1], { x: 290, z: 230 }, 'the total sits at the kill point, not where the fire began');
  const pool = globalThis.document.getElementById('sf-floattext').children;
  const numbers = pool.filter((el) => el.style.display === 'block' && /^\d+$/.test(el.textContent));
  assert.deepEqual(numbers.map((el) => el.textContent), ['10'], 'the killing hit joins the total instead of printing a second number');
});

test('a recycled id never merges a new hull into a dead hull total', (t) => {
  const { state, bus } = setup(t, createFloatLedger());
  const a = hull(state, 21, 100, 100);
  const at = (e, extra) => ({ amount: 5, targetId: 21, attackerId: state.playerId, pos: { x: e.pos.x, z: e.pos.z }, ...extra });
  bus.claimPresentationDrain();
  bus.emit('combat:damage', at(a));
  bus.emit('combat:damage', at(a));
  bus.drainPresentationTail();
  a.alive = false;
  state.entities.delete(21);
  const b = hull(state, 21, 900, 900);
  bus.emit('combat:damage', { ...at(b), amount: 7 });
  b.alive = false;
  state.entities.delete(21);
  bus.drainPresentationTail();
  const pool = globalThis.document.getElementById('sf-floattext').children;
  const numbers = pool.filter((el) => el.style.display === 'block' && /^\d+$/.test(el.textContent)).map((el) => el.textContent).sort();
  assert.deepEqual(numbers, ['10', '7'], 'two hulls, two labels');
});

test('adjacent pip, number and weak-point words share one projection within an update', (t) => {
  const { state, bus, text, seen } = setup(t, createFloatLedger());
  hull(state, 11, 100, 100);
  bus.emit('combat:damage', { amount: 5, targetId: 11, attackerId: state.playerId });
  bus.emit('combat:weakPointHit', { pos: { x: 100, z: 100 }, targetId: 11, label: 'WEAK POINT' });
  assert.equal(text._activeCount(), 3, 'pip, damage number and weak-point callout are all live on the hull');
  seen.length = 0;
  text.update(0.05);
  assert.deepEqual(seen, [{ x: 100, z: 100 }],
    'consecutive words use the same projection');
});

import { createScreenProjectionMemo } from '../src/ui/flightViewProjection.js';
import { projectPresentedHudAnchor } from '../src/ui/hud.js';

test('a pooled hit stays at impact as a reused hull moves under a passive plate', t => {
  const win = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { globalThis.window = win; });
  const projections = createScreenProjectionMemo();
  const calls = [];
  let zoom = 1, reads = 0;
  const worldToScreen = (point, out) => {
    calls.push([point.x, point.z]);
    return Object.assign(out, { x: projections.width / 2 + point.x * zoom,
      y: projections.height / 2 + point.z * zoom, onScreen: true });
  };
  const plate = { x: 0, y: 0, w: 120, h: 80 };
  const { state, bus, text } = setup(t, createFloatLedger(), { projections, worldToScreen,
    avoidRects: { get() { reads++; return [plate]; } } });
  state.playerId = 1;
  const old = hull(state, 17, 10, 10);
  old.occupantGeneration = 4;
  const pos = { x: 24, z: 12 };
  bus.emit('combat:damage', { attackerId: 1, targetId: 17, targetGeneration: 4, amount: 8, pos });
  pos.x = 900;
  old.alive = false;
  const next = hull(state, 17, 150, 20);
  next.occupantGeneration = 5;
  const pool = document.getElementById('sf-floattext').children;
  const pip = pool.find(el => el.className.includes('sf-ft--pip '));
  assert.ok(pip);
  for (const [width, height, scale] of [[1280, 720, 1], [1920, 1080, 2]]) {
    window.innerWidth = width; window.innerHeight = height; zoom = scale;
    projections.begin(worldToScreen, state);
    plate.x = width / 2 + 150 * scale - 60;
    plate.y = height / 2 + 20 * scale - 40;
    const warning = projectPresentedHudAnchor(state, projections, next, {}, {});
    assert.equal(warning.x, plate.x + 60);
    calls.length = 0;
    reads = 0;
    text.update(.025);
    assert.deepEqual(calls, [[24, 12]], 'one fixed projection for pip and number');
    assert.equal(reads, 1);
    assert.ok(pip.style.transform.startsWith(`translate3d(${width / 2 + 24 * scale}px,${height / 2 + 12 * scale}px,0)`));
    projections.end();
  }
  bus.emit('save:loaded');
  assert.equal(text._activeCount(), 0);
});

import { installDom } from './helpers/mini-dom.mjs';
import { mountOrreryCluster } from '../src/ui/orrery/hudAdapter.js';

test('mobile flight keeps the credit word above its light and respects damage numbers off', () => {
  const { document: doc, restore } = installDom();
  const root = doc.createElement('div');
  root.id = 'hud';
  doc.body.appendChild(root);
  doc.documentElement.dataset.sfMobileFlight = '1';
  const state = createGameState(19);
  state.mode = 'flight';
  state.playerId = 1;
  hull(state, 1, 300, 220);
  state.settings.video.motionReduce = true;
  state.settings.gameplay.damageNumbers = true;
  const bus = createBus();
  let cluster, floats;
  try {
    cluster = mountOrreryCluster(root, state, { bus });
    floats = createFloatingText({ state, bus, floatLedger: createFloatLedger(), avoidRects: { get: () => [] },
      helpers: { worldToScreen: (p, out) => Object.assign(out, { x: p.x, y: p.z, onScreen: true }) } });
    const scoop = pickupId => bus.emit('pickup:collected', { pickupId, collectorId: 1,
      kind: 'credit_chip', amount: 5, pos: { x: 580, z: 400 } });
    const words = () => root.querySelectorAll('.sf-ft--credits').filter(el => el.style.display === 'block');
    scoop(51);
    floats.update(.02);
    assert.equal(words().length, 1);
    assert.equal(words()[0].classList.contains('sf-ft--world-receipt'), false);
    assert.match(words()[0].style.transform, /^translate3d\(580px,382px,0\)/);
    floats.update(1.3);
    state.settings.gameplay.damageNumbers = false;
    scoop(52);
    floats.update(.02);
    assert.equal(words().length, 0);
    assert.equal(root.querySelectorAll('.sf-ft--credit-light').filter(el => el.style.display === 'block').length, 1);
  } finally { floats?.destroy(); cluster?.dispose(); restore(); }
});
