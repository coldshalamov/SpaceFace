// G16-01 review: the Swarm arcade layer's centre callouts live in ONE flow column and only one
// big beat shows at a time (BOSS DOWN > round slam > clear tally > scoreboard).
// A beat that loses the lane waits and starts its clock when it first shows. Headless fake DOM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null; this.className = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.textContent = ''; this.isConnected = true;
  }
  appendChild(c) { c.parentNode?.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute() {}
}
function install() {
  const body = new El('body');
  globalThis.document = {
    body, head: new El('head'),
    createElement: (t) => new El(t),
    getElementById: () => null,
  };
  return body;
}

const { swarmJuiceHud, SWARM_TITLE_S } = await import('../src/ui/swarmJuiceHud.js');
const { swarmChainBridge } = await import('../src/ui/survivalHud.js');
const { IRON_MAW } = await import('../src/data/encounters/capital-boss/iron-maw.js');

function boot() {
  install();
  const handlers = new Map();
  const bus = { on: (e, fn) => { handlers.set(e, fn); return () => handlers.delete(e); } };
  const state = {
    simTime: 10, mode: 'flight', settings: {}, ui: {},
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 3 },
  };
  swarmJuiceHud.init({ state, bus, helpers: {} });
  const emit = (e, p) => handlers.get(e)(p);
  const tick = (dt = 0.1) => { state.simTime += dt; swarmJuiceHud.update(dt, state); };
  tick(0);
  const dom = swarmJuiceHud._dom;
  const shown = () => ['title', 'tally', 'bossDown'].filter((k) => !dom[k].hidden);
  return { state, emit, tick, dom, shown };
}

test('the run plate yields while the card is up, and comes back on expiry or teardown', () => {
  const h = boot();
  let titled = false;
  h.dom.roundPlates = [{ classList: { toggle: (_name, on) => { titled = on; } } }];
  try {
    h.emit('swarm:roundSlam', { wave: 11, zone: { index: 1, name: 'The Wing', startWave: 11 } });
    h.tick();
    assert.equal(titled, true);
    h.tick(3);
    assert.equal(titled, false);
    h.emit('swarm:roundSlam', { wave: 12 });
    h.tick();
    assert.equal(titled, true);
  } finally {
    swarmJuiceHud.destroy();
  }
  assert.equal(titled, false);
});

test('every centre piece is a child of the one column; none is its own layer', () => {
  const h = boot();
  const col = h.dom.root.children.find((c) => c.className === 'sf-sj__col');
  assert.ok(col, 'the column exists');
  for (const k of ['calls', 'tally', 'bossDown']) {
    assert.equal(h.dom[k].parentNode, col, `${k} rides the column`);
  }
  for (const k of ['hero', 'boss']) {
    assert.equal(k in h.dom, false, `the run plate owns the standing ${k} readout; this layer is transient only`);
  }
  swarmJuiceHud.destroy();
});

test('Iron Maw’s live opening clears incidental callouts and does not replay them', (t) => {
  const h = boot();
  t.after(() => swarmJuiceHud.destroy());
  const bossId = 10;
  h.state.run.wave = 3;
  h.state.entities = new Map([[bossId, { id: bossId, alive: true, pos: { x: 50, z: 0 },
    radius: 40, data: { lootTableId: 'dreadnought_boss' } }]]);
  const fight = { fightId: 'swarm:w3', mode: 'swarm', wave: 3, encounterId: IRON_MAW.id, bossId, phase: 'windup', clock: 100 };
  h.state.capitalBossEncounters = { fights: { 'swarm:w3': fight } };
  h.emit('swarm:bossHp', { name: 'Iron Maw', hp: 90, maxHp: 100 });
  h.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });
  h.tick();
  assert.equal(h.dom.calls.hidden, false);

  fight.phase = 'recovery';
  fight.recovery = { beatId: 'port_battery', startedAt: fight.clock };
  h.tick();
  assert.equal(swarmChainBridge.bossHp?.name, 'Iron Maw', 'the run plate still has the boss to draw');
  assert.equal(h.dom.calls.hidden, true, 'a lingering callout yields to the opening');
  h.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });
  h.tick();
  assert.equal(h.dom.calls.children.length, 0, 'new incidental callouts never queue during the opening');

  // CX-113: the opening ends on the jaw clock, not a presentation flag.
  fight.clock = fight.recovery.startedAt + IRON_MAW.swarmMouth.openTicks;
  h.tick();
  assert.equal(h.dom.calls.hidden, true, 'stale callouts do not return after the opening');
  h.emit('swarm:announce', { kind: 'chainstar', text: 'Chain 12 — star' });
  h.tick();
  assert.deepEqual(h.dom.calls.children.map((c) => c.textContent), ['Chain 12 — star']);
});

test('the CSS gives no centre piece a private vh offset', () => {
  const src = readFileSync(new URL('../src/ui/swarmJuiceHud.js', import.meta.url), 'utf8');
  for (const cls of ['calls', 'tally', 'bossdown']) {
    const rule = (src.match(new RegExp(`\\.sf-sj__${cls}\\s*\\{[^}]*\\}`)) || [''])[0];
    assert.ok(rule, `${cls} has a rule`);
    assert.doesNotMatch(rule, /position:absolute|top:\d+(\.\d+)?vh/, `${cls} must be a flow child`);
  }
});

test('round card, clear tally, scoreboard and boss-down never show together', () => {
  const h = boot();
  h.emit('swarm:roundSlam', { wave: 3 });
  h.emit('swarm:bossIntro', { name: 'Iron Maw', line: 'It eats ships.' });
  h.emit('swarm:roundClear', { wave: 2, tally: [{ label: 'KILLS', value: '9' }] });
  h.emit('swarm:scoreboardToggle');
  h.tick();
  assert.deepEqual(h.shown(), ['title'], 'the card owns the lane');
  h.emit('swarm:bossDown', { name: 'Iron Maw' });
  h.tick();
  assert.deepEqual(h.shown(), ['bossDown'], 'BOSS DOWN outranks the card');
  h.tick(3);
  assert.equal(h.dom.title.hidden, true, 'a dead boss cannot take the lane');
  swarmJuiceHud.destroy();
});

test('a clear tally held behind BOSS DOWN still shows after the next round is planned', () => {
  const h = boot();
  h.emit('swarm:bossDown', { name: 'Iron Maw' });
  h.emit('swarm:roundClear', { wave: 5, tally: [{ label: 'KILLS', value: '9' }, { label: 'TIME', value: '1:00' }] });
  h.tick();
  assert.deepEqual(h.shown(), ['bossDown']);
  h.emit('swarm:roundSlam', { wave: 6 });
  h.tick(2.3);
  assert.deepEqual(h.shown(), ['title'], 'the next round’s card takes its short turn first');
  h.tick(SWARM_TITLE_S + 0.1);
  assert.deepEqual(h.shown(), ['tally'], 'then the waiting tally appears, whole');
  // Swarm arcade HUD, owner 2026-11-23: sentence case, no ALL-CAPS label soup.
  assert.equal(h.dom.tallyTitle.textContent, 'Round 5 clear');
  h.tick(1);
  assert.equal(h.dom.tally.hidden, false, 'its hold began when it first showed');
  swarmJuiceHud.destroy();
});

test('a shorter clear tally never leaves the last round’s rows on the glass', () => {
  // Swarm stranger pass, owner demo 2026-11-23: 'BEST CHAIN ×44' printed twice because the tail
  // rows of the previous, longer summary were never hidden.
  const h = boot();
  h.emit('swarm:roundClear', { wave: 5, tally: [
    { label: 'Flawless', value: 'no hull lost' },
    { label: 'Cleared in', value: '12 s' },
    { label: 'Kills', value: '31' },
    { label: 'Best chain', value: '44' },
  ] });
  h.tick(0.1);
  h.tick(1.0);
  assert.equal(h.dom.tallyRows.filter((node) => !node.hidden).length, 4);
  h.emit('swarm:roundClear', { wave: 6, tally: [{ label: 'Kills', value: '9' }] });
  h.tick(0.1);
  const visible = h.dom.tallyRows.filter((node) => !node.hidden).map((node) => node.textContent);
  assert.deepEqual(visible, ['Kills  9']);
  swarmJuiceHud.destroy();
});

test('the announcer speaks one line: higher priority replaces, lower is dropped, repeats update in place', () => {
  const h = boot();
  h.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' });
  h.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });      // lower: dropped
  h.tick();
  assert.deepEqual(h.dom.calls.children.map((c) => c.textContent), ['OVERDRIVE']);
  h.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' });          // same kind: in place
  h.emit('swarm:announce', { kind: 'bossdown', text: 'BOSS DOWN' });          // higher: replaces
  h.tick();
  assert.deepEqual(h.dom.calls.children.map((c) => c.textContent), ['BOSS DOWN']);
  swarmJuiceHud.destroy();
});

test('one earned word on the glass: a call, a word at the hit and a stamp never stand together', () => {
  const h = boot();
  const pos = { x: 0, z: 0 };
  const words = () => [...h.dom.calls.children.map((c) => c.textContent),
    ...swarmJuiceHud._popups.filter((p) => p.kind !== 'score').map((p) => p.text),
    ...(swarmJuiceHud._stamp ? [swarmJuiceHud._stamp.text] : [])];
  const at = () => h.state.simTime;
  h.emit('swarm:word', { kind: 'multi', word: 'Pile-up 3', count: 3, pos, atS: at() });
  h.tick();
  assert.deepEqual(words(), ['Pile-up 3']);
  h.emit('swarm:word', { kind: 'multi', word: 'Pile-up 5', count: 5, pos, atS: at() });
  h.tick();
  assert.deepEqual(words(), ['Pile-up 5'], 'the pile-up climbs in its own place');
  h.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });
  h.tick();
  assert.deepEqual(words(), ['Pile-up 5'], 'a smaller deed says nothing over a bigger one');
  h.emit('swarm:masteryStamp', { id: 'tk_box_3', text: 'GRABBED THREE' });
  h.tick();
  assert.deepEqual(words(), ['GRABBED THREE'], 'a once-ever first takes the glass alone');
  h.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' });
  h.tick();
  assert.deepEqual(words(), ['OVERDRIVE'], 'and gives it to something bigger');
  h.tick(1.5);
  assert.deepEqual(words(), ['GRABBED THREE'], 'a first cut off before it was read comes back when the glass is free');
  swarmJuiceHud.destroy();
});

// — the haul's word —
const { haulWordAt, haulWordFor } = await import('../src/data/haul.js');
const { projectBridgeEvent } = await import('../src/sim/runtime/simEventBridge.js');
const { CENTRE_PRIORITY_BASE } = await import('../src/ui/voiceArbiter.js');
const { createBus } = await import('../src/core/eventBus.js');
const { flightWarningByState } = await import('../src/ui/hudAvoidRects.js');

const PILOT = 1, CORE = 9, REACH = 40;
const GLASS = { innerWidth: 1280, innerHeight: 720 };

/** The layer on a real bus. Every event goes through the worker's own projection first. One WU is `scale` pixels. */
function haulBoot({ settings = {}, obstacles = [], glass = GLASS, scale = 1 } = {}) {
  install();
  const bus = createBus();
  const view = { x: 0, z: 0 };
  const pilot = { id: PILOT, pos: { x: 0, z: 0 }, radius: 10 }, core = { id: CORE, pos: { x: 90, z: 20 }, data: {} };
  const state = {
    simTime: 100, mode: 'flight', settings, ui: {}, playerId: PILOT, entityList: [],
    entities: new Map([[PILOT, pilot], [CORE, core]]),
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 3, seed: 11 },
  };
  const helpers = { worldToScreen(v, out) {
    const { innerWidth: w, innerHeight: h } = glass;
    const x = w / 2 + (v.x - view.x) * scale, y = h / 2 + (v.z - view.z) * scale;
    return Object.assign(out || {}, { x, y, onScreen: x >= 0 && x <= w && y >= 0 && y <= h, behind: false });
  } };
  const claims = [];
  bus.on('voice:centre', (p) => claims.push(p));
  swarmJuiceHud.init({ state, bus, helpers, registry: { get: () => ({ hud: { getFlightTextObstacles: () => obstacles } }) } });
  const tick = (seconds = 0.05) => {
    for (let left = seconds; left > 1e-9; left -= 0.05) { state.simTime += 0.05; swarmJuiceHud.update(0.05, state); }
  };
  tick();
  const node = swarmJuiceHud._dom.haulWord;
  swarmJuiceHud._dom.root.ownerDocument = { defaultView: glass };
  const stamps = [];
  node.animate = (frames, { duration }) => stamps.push([frames[0].scale, frames[1].scale, duration]);
  const emit = (type, p) => bus.emit(type, projectBridgeEvent(type, p).flat);
  return {
    state, bus, view, pilot, core, claims, stamps, tick, node, emit,
    word: () => (node.hidden ? '' : node.textContent),
    pops: () => swarmJuiceHud._popups.map((p) => p.text),
    // The middle of the word on the glass, from where its left top corner was put.
    at() {
      const [left, top] = node.style.translate.split(' ').map(Number.parseFloat);
      const { width, height } = swarmJuiceHud._haul;
      return { x: left + width / 2, y: top + height / 2, left, top, right: left + width, bottom: top + height, half: width / 2 };
    },
    /** How far the word is from a point in the world, in pixels. 0 is on top of it. */
    off(pos) {
      const box = this.at(), p = helpers.worldToScreen(pos);
      return Math.hypot(Math.max(box.left - p.x, 0, p.x - box.right), Math.max(box.top - p.y, 0, p.y - box.bottom));
    },
    /** The least room between the word and the side of the glass, in pixels. */
    margin() {
      const box = this.at();
      return Math.min(box.left, box.top, glass.innerWidth - box.right, glass.innerHeight - box.bottom);
    },
    grew: (count, over = {}) => emit('haul:grew', { count, coreId: CORE, memberId: 70 + count, x: 60, z: 20, dirX: 1, dirZ: 0,
      radius: 12, lumpRadius: REACH, word: haulWordAt(count), victimId: null, ...over }),
    burst: (count, over = {}) => emit('haul:burst', { count, coreId: CORE, x: 200, z: -50, radius: REACH, speed: 240,
      word: haulWordFor(count), onBoss: false, reason: 'ship', struck: 1, ...over }),
  };
}

test('the haul word stays off a raised load in a chase view along world X', (t) => {
  const h = haulBoot();
  t.after(() => swarmJuiceHud.destroy());
  h.state.render = { camera: { matrixWorld: { elements: [0, 0, 1] } } };
  h.core.pos.y = 60;
  h.core.pos.z = 95;
  swarmJuiceHud.helpers.worldToScreen = (v, out = {}) => {
    out.x = 640 + v.z * 2; out.y = 360 - (v.y || 0) * 2; out.onScreen = true; out.behind = false;
    return out;
  };
  h.grew(3);
  h.tick();
  assert.equal(h.word(), haulWordAt(3));
  assert.ok(Math.abs(h.at().left - (640 + 190 + 1.1 * REACH * 2)) <= 1);
  assert.ok(Math.abs(h.at().y - 240) <= 1);
});

test('a word is spent only where it can be seen, praise cannot hold the glass, and a refused word hushes nobody', (t) => {
  const h = haulBoot();
  t.after(() => swarmJuiceHud.destroy());
  const word = (kind, text, x, count) => { h.bus.emit('swarm:word', { kind, word: text, count, pos: { x, z: 0 }, atS: h.state.simTime }); h.tick(); };
  const calls = () => swarmJuiceHud._calls.map((c) => c.text);
  word('multi', 'Pile-up 9', 5000, 9);
  word('multi', 'Pile-up 3', 60, 3);
  assert.deepEqual(h.pops(), ['Pile-up 3'], 'a pile-up nobody saw does not silence the one in the picture');
  word('hero', 'RAZOR', 5000);
  const hero = swarmJuiceHud._popups.find((p) => p.kind === 'hero');
  assert.ok(!hero.node.hidden && hero.right <= GLASS.innerWidth, 'your own long throw is named at the edge it went over');

  const heard = h.claims.length;
  h.bus.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });
  h.tick(1.6);
  h.bus.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' });
  assert.deepEqual(calls(), []);
  assert.equal(h.claims.length, heard, 'a word that never showed took nothing from a person speaking');

  h.tick(5);
  for (let i = 0; i < 3; i++) { h.bus.emit('swarm:announce', { kind: 'closecall', text: 'KILL AT LOW HULL' }); h.tick(0.6); }
  assert.deepEqual(calls(), [], 'a kill a beat while nearly dead says it once, not for as long as it lasts');
});

test('every haul event crosses from the simulation to the page whole', () => {
  const sent = {
    'haul:grew': { count: 3, coreId: 9, memberId: 31, x: 1, z: 2, dirX: 0, dirZ: 1, radius: 12, lumpRadius: 30, word: haulWordAt(3), victimId: 31 },
    'haul:shed': { count: 3, cause: 'wall', x: 1, z: 2, lumpRadius: 20 },
    'haul:lost': { x: 1, z: 2, radius: 12 },
    'haul:launched': { count: 6, coreId: 9, coreGeneration: 4, speed: 240, x: 1, z: 2, radius: 40 },
    'haul:caught': { count: 6, coreId: 9, x: 1, z: 2 },
    'haul:burst': { count: 8, coreId: 9, x: 1, z: 2, radius: 40, speed: 240, word: haulWordFor(8), onBoss: true, reason: 'boss', struck: 2 },
    'haul:dropped': { count: 2, coreId: 9 },
  };
  for (const [type, p] of Object.entries(sent)) {
    const crossed = projectBridgeEvent(type, p);
    assert.equal(crossed.dropped, false, type);
    assert.deepEqual(crossed.flat, p, type);
  }
});

test('three aboard names the charge beside the lump for 0.8 s, and a bigger one takes its place at once', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  h.grew(2);
  h.tick();
  assert.equal(h.word(), '', 'two aboard is nothing yet');
  h.grew(3);
  h.tick();
  assert.equal(h.word(), haulWordAt(3));
  assert.equal(h.node.dataset.size, 'grown');
  assert.deepEqual(h.stamps, [['1.14', '1', 90]]);
  assert.deepEqual(h.claims.at(-1), { key: 'sj:haul', priority: CENTRE_PRIORITY_BASE + 4.5, ttlS: 0.8 });
  h.tick(0.2);
  h.grew(4);
  h.tick();
  assert.equal(h.word(), haulWordAt(3), 'a fourth earns no word and takes none away');
  h.grew(5);
  h.tick();
  assert.equal(h.word(), haulWordAt(5));
  h.tick(0.7);
  assert.equal(h.word(), haulWordAt(5));
  h.tick(0.1);
  assert.equal(h.word(), '', 'cut, not faded');
});

test('the word stands off the lump on the side away from the pilot, and stays on that side', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const off = () => 1.1 * REACH + h.at().half;
  h.grew(3);
  h.tick();
  assert.ok(Math.abs(h.at().x - (640 + 90 + off())) <= 1, 'to the right of a lump on the pilot\'s right');
  assert.ok(Math.abs(h.at().y - (360 + 20)) <= 1, 'at the height of the lump');
  h.core.pos.x = -90; h.core.pos.z = -30;
  h.tick();
  assert.ok(Math.abs(h.at().x - (640 - 90 + off())) <= 1, 'it goes with the lump and does not jump over it');
  h.grew(5);
  h.tick();
  assert.ok(Math.abs(h.at().x - (640 - 90 - off())) <= 1, 'the next word chooses again');
  h.core.pos.x = 0; h.core.pos.z = -90;
  h.grew(8);
  h.tick();
  assert.ok(Math.abs(h.at().x - (640 + off())) <= 1, 'straight above him it goes right');
  h.state.entities.delete(CORE);
  h.state.entities.set(44, { id: 44, pos: { x: 100, z: 0 } });
  h.bus.emit('tether:rebound', { ownerId: PILOT, previousTargetId: CORE, targetId: 44 });
  h.tick();
  assert.ok(Math.abs(h.at().x - (640 + 100 + off())) <= 1, 'the Rope passed to the wreck of the ship in the middle');
});

test('a throw that lands stamps its charge once where it burst, whole and inside the edge until its time is up', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  h.grew(8);
  h.tick();
  h.burst(8);
  h.tick();
  assert.equal(h.word(), haulWordFor(8));
  assert.equal(h.node.dataset.size, 'burst');
  assert.ok(Math.abs(h.at().x - 840) <= 1 && Math.abs(h.at().y - 310) <= 1, 'at the burst, not at the lump');
  assert.equal(h.stamps.length, 2);
  h.view.x = -900; h.view.z = 700;
  h.tick();
  assert.deepEqual([Math.round(h.at().right), Math.round(h.at().top)], [1280 - 24, 24], 'the view went home');
  h.grew(1);
  h.emit('haul:dropped', { count: 1, coreId: 50 });
  h.tick();
  assert.equal(h.word(), haulWordFor(8), 'putting the next thing down does not take the stamp away');
  h.tick(1);
  assert.equal(h.word(), haulWordFor(8));
  h.tick(0.1);
  assert.equal(h.word(), '');
  assert.equal(h.stamps.length, 2);
});

test('a stamp held at the edge stops short of the round plate', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot({ obstacles: [{ left: 440, right: 840, top: 10, bottom: 96 }] });
  h.burst(5, { x: 0, z: -600 });
  h.tick();
  assert.ok(h.at().top >= 96 && h.at().top <= 110);
});

test('the stamp never lies over the pilot\'s own ship, wherever he flies under it', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  for (let side = 0; side < 8; side++) {
    const x = Math.cos(side * Math.PI / 4), z = Math.sin(side * Math.PI / 4);
    h.burst(8, { x: 0, z: 0 });
    let hops = 0, was = null;
    for (let i = -11; i <= 11; i++) { // straight through the burst at 200 WU/s
      Object.assign(h.pilot.pos, { x: x * i * 10, z: z * i * 10 });
      h.tick();
      assert.equal(h.word(), haulWordFor(8));
      assert.ok(h.off(h.pilot.pos) >= 10, `from side ${side}, step ${i}`);
      if (was && Math.hypot(h.at().x - was.x, h.at().y - was.y) > 30) hops++;
      was = h.at();
    }
    assert.ok(hops <= 3, `it steps aside and comes back, it does not flicker: ${hops} from side ${side}`);
  }
});

test('the stamp leaves the place at the edge to an attack warning', (t) => {
  const h = haulBoot();
  t.after(() => { flightWarningByState.delete(h.state); swarmJuiceHud.destroy(); });
  const warning = { placement: null };
  flightWarningByState.set(h.state, warning);
  for (let i = 0; i < 16; i++) {
    const x = Math.cos(i * Math.PI / 8), z = Math.sin(i * Math.PI / 8);
    h.burst(8, { x: x * 900, z: z * 900 });
    // Where the HUD puts a warning about an attacker out there: at the edge of the glass, that way.
    const out = Math.min(526 / Math.abs(x), 316 / Math.abs(z));
    const tell = { x: 640 + x * out, y: 360 + z * out, width: 180, height: 40 };
    warning.placement = tell;
    h.tick();
    const at = h.at();
    assert.equal(h.word(), haulWordFor(8));
    assert.ok(at.right <= tell.x - 90 || at.left >= tell.x + 90 || at.bottom <= tell.y - 20 || at.top >= tell.y + 20, `direction ${i}`);
    assert.ok(h.margin() >= 23.5, `whole, direction ${i}`);
    warning.placement = null;
    h.tick(1.3);
  }
});

test('the growing word stays whole in the picture on a small glass and a long Rope, off the lump and off the ship', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot({ glass: { innerWidth: 667, innerHeight: 375 }, scale: 1.7 });
  for (const rope of [90, 160, 200]) {
    for (const [count, reach] of [[3, 30], [5, 38], [8, 48]]) {
      for (let i = 0; i < 16; i++) {
        const place = (a) => Object.assign(h.core.pos, { x: Math.cos(a) * rope, z: Math.sin(a) * rope });
        const say = `${count} aboard, Rope ${rope}, direction ${i}`;
        place(i * Math.PI / 8);
        h.grew(count, { lumpRadius: reach });
        for (let step = 0; step < 15; step++) { // it swings on at 60 WU/s
          place(i * Math.PI / 8 + step * 3 / rope);
          h.tick();
          assert.equal(h.word(), haulWordAt(count), say);
          assert.ok(h.margin() >= 23.5, `whole: ${say}`);
          assert.ok(h.off(h.core.pos) >= reach * 1.7 - 1, `off the lump: ${say}`);
          assert.ok(h.off(h.pilot.pos) >= 17, `off the ship: ${say}`);
        }
      }
    }
  }
});

test('no charge for a miss, for two ships, or for a haul put down', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  for (const end of [() => h.burst(8, { struck: 0 }), () => h.burst(2), () => h.emit('haul:dropped', { count: 3, coreId: CORE })]) {
    h.grew(3);
    h.tick();
    assert.equal(h.word(), haulWordAt(3));
    end();
    h.tick();
    assert.equal(h.word(), '');
  }
});

test('a haul word and a kill pop are never up together', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const pos = { x: 30, z: 30 };
  const kill = (count) => {
    h.bus.emit('swarm:word', { kind: 'multi', word: `Pile-up ${count}`, count, pos, atS: h.state.simTime });
    h.bus.emit('swarm:killPopup', { score: 30, pos, atS: h.state.simTime });
  };
  kill(3);
  h.tick();
  assert.deepEqual(h.pops(), ['Pile-up 3', '+30']);
  h.grew(3);
  h.tick();
  assert.deepEqual([h.word(), h.pops()], [haulWordAt(3), []], 'the charge takes the glass');
  kill(9);
  h.bus.emit('swarm:word', { kind: 'hero', word: 'DROPPED A HEAVY', pos, atS: h.state.simTime });
  h.tick(0.3);
  assert.deepEqual([h.word(), h.pops()], [haulWordAt(3), []]);
  h.bus.emit('swarm:announce', { kind: 'bossdown', text: 'IRON MAW DOWN' });
  h.tick();
  assert.equal(h.word(), '', 'a boss going down is bigger news');
});

test('the haul\'s word is the one that shows, whatever else is said in the same half second', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const dom = swarmJuiceHud._dom;
  const others = {
    OVERDRIVE: () => h.bus.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' }),
    'PAID THEM BACK': () => h.bus.emit('swarm:announce', { kind: 'revenge', text: 'PAID THEM BACK' }),
    'THROW LANDED': () => h.bus.emit('swarm:word', { kind: 'hero', word: 'THROW LANDED', deed: 'razorRelease', pos: { x: 30, z: 30 }, atS: h.state.simTime }),
    'GRABBED THREE': () => h.bus.emit('swarm:masteryStamp', { id: 'tk_box_3', text: 'GRABBED THREE' }),
  };
  const glass = () => [...swarmJuiceHud._calls.map((c) => c.text), ...h.pops(), ...(dom.stamp.hidden ? [] : [dom.stamp.textContent])];
  for (const [text, say] of Object.entries(others)) {
    for (const first of [true, false]) {
      if (first) { say(); h.tick(); assert.deepEqual(glass(), [text]); h.tick(0.25); }
      h.burst(5);
      h.tick();
      assert.deepEqual([h.word(), glass()], [haulWordFor(5), []], `${text} ${first ? 'gives the glass up' : 'does not take it'}`);
      if (!first) { say(); h.tick(0.45); assert.deepEqual([h.word(), glass()], [haulWordFor(5), []], text); }
      h.tick(9);
    }
  }
});

test('a first\'s stamp and the everyday word for the same deed are never up together: the stamp has it', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  for (const [id, stamp, deed, word] of [
    ['razor_release', 'THROW LANDED', 'razorRelease', 'THROW LANDED'],
    ['plough_kill', 'RAN ONE OVER', 'ploughKill', 'RAN ONE OVER'],
    ['throw_kill_heavy', 'DROPPED A HEAVY', 'throwKillHeavy', 'DROPPED A HEAVY'],
  ]) for (const wordFirst of [true, false]) {
    const h = haulBoot();
    const dom = swarmJuiceHud._dom;
    const say = () => h.bus.emit('swarm:word', { kind: 'hero', word, deed, pos: { x: 30, z: 30 }, atS: h.state.simTime });
    const strike = () => h.bus.emit('swarm:masteryStamp', { id, text: stamp });
    for (const tell of wordFirst ? [say, strike] : [strike, say]) { tell(); h.tick(); }
    assert.deepEqual([dom.stamp.hidden, dom.stamp.textContent, h.pops()], [false, stamp, []], `${id}, word first: ${wordFirst}`);
    h.tick(2);
    assert.deepEqual([dom.stamp.hidden, h.pops()], [true, []], 'and the word does not come after it either');
    swarmJuiceHud.destroy();
  }
});

/** The real lessons on the same bus, started after the layer as the page starts them. `line` is the one on the glass. */
const { LESSON_PIN_ID, mountSwarmTeaching, resetSwarmTeachingSession } = await import('../src/ui/swarmTeaching.js');
const { pumpUiFrame } = await import('../src/ui/uiFrameClock.js');
const { useCrucibleMetaStorage } = await import('../src/systems/survivalRecords.js');
function lessonBoot() {
  useCrucibleMetaStorage({ getItem: () => null, setItem() {}, removeItem() {} }); // a pilot on his first run
  resetSwarmTeachingSession();
  const h = haulBoot();
  const pins = [];
  const node = (tag) => Object.assign(new El(tag), { classList: { add() {}, remove() {} }, getAttribute: () => null, querySelector: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 180, height: 30 }) });
  const root = node('div');
  Object.assign(globalThis.document, { documentElement: node('html'), querySelector: () => null,
    defaultView: { ...GLASS, addEventListener() {}, removeEventListener() {} },
    createElement: (tag) => { const el = node(tag); Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null }); pins.push(el); return el; },
    getElementById: (id) => (id === 'ui-root' ? root : pins.find((el) => el.id === id) || null) });
  Object.assign(h.state.run, { wave: 1, arenaId: 'helios_core' });
  Object.assign(h.state, { player: { hints: {} }, fields: { cooldowns: {} } });
  Object.assign(h.pilot, { type: 'ship', alive: true, data: {} });
  h.state.entities.set(60, { id: 60, type: 'wreck', alive: true, pos: { x: -120, z: 40 }, radius: 10, data: { killedAt: 1 } });
  const lane = mountSwarmTeaching({ bus: h.bus, state: h.state, helpers: { worldToScreen: (v, out) =>
    Object.assign(out, { x: 640 + v.x, y: 360 + v.z, onScreen: true }) } });
  let clock = 0;
  const pin = () => pins.find((el) => el.id === LESSON_PIN_ID);
  h.bus.emit('run:waveStarted', { wave: 1 });
  return { ...h, lane, line: () => (pin() && !pin().hidden ? pin().dataset.lesson : ''),
    frames(seconds) { for (let i = 0; i < Math.round(seconds / 0.05); i++) { h.tick(0.05); pumpUiFrame(clock += 50); } } };
}

test('a lesson steps aside for the haul\'s word, so the word is there to be read', (t) => {
  const h = lessonBoot();
  t.after(() => { h.lane.destroy(); swarmJuiceHud.destroy(); });
  h.grew(3);
  h.frames(1.5);
  for (const count of [5, 8]) {
    assert.equal(h.line(), 'letGo');
    h.bus.emit('swarm:word', { kind: 'multi', word: 'TRIPLE', count: 3, pos: { x: 30, z: 30 }, atS: h.state.simTime });
    h.grew(count);
    h.frames(0.1);
    assert.deepEqual([h.word(), h.line(), h.pops()], [haulWordAt(count), '', []]);
    h.frames(1.5);
  }
  h.bus.emit('voice:floor', { priority: 110, untilS: h.state.simTime + 6 });
  h.grew(8);
  h.frames(0.1);
  assert.equal(h.word(), '', 'a warning still has the glass');
});

test('while a lesson keeps a first\'s stamp off the glass the word at the hit says it, and no first is lost', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  for (const wordFirst of [true, false]) {
    const h = lessonBoot();
    const dom = swarmJuiceHud._dom;
    const glass = () => [...(dom.stamp.hidden ? [] : [dom.stamp.textContent]), ...h.pops()];
    h.grew(3);
    h.bus.emit('haul:launched', { count: 3, coreId: CORE });
    h.burst(3, { struck: 0, word: '' });
    h.frames(1.5);
    assert.equal(h.line(), 'wreck', 'his first throw is gone: rope a wreck');
    const say = () => h.bus.emit('swarm:word', { kind: 'hero', word: 'THROW LANDED', deed: 'razorRelease', pos: { x: 30, z: 30 }, atS: h.state.simTime });
    const strike = () => h.bus.emit('swarm:masteryStamp', { id: 'razor_release', text: 'THROW LANDED' });
    for (const tell of wordFirst ? [say, strike] : [strike, say]) { tell(); h.frames(0.05); }
    assert.deepEqual(glass(), ['THROW LANDED']);
    h.bus.emit('swarm:masteryStamp', { id: 'tk_box_3', text: 'GRABBED THREE' });
    h.frames(4);
    assert.deepEqual([h.line(), glass()], ['wreck', []]);
    h.lane.destroy();
    h.frames(0.1);
    assert.deepEqual(glass(), ['GRABBED THREE'], 'it waited, and the deed already said is not said again');
    swarmJuiceHud.destroy();
  }
});

test('a word at a hit that takes the glass from a stamp takes it in the same picture', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const dom = swarmJuiceHud._dom;
  h.bus.emit('swarm:masteryStamp', { id: 'tk_box_3', text: 'GRABBED THREE' });
  h.tick();
  assert.equal(dom.stamp.hidden, false);
  h.bus.emit('swarm:word', { kind: 'hero', word: 'DROPPED A HEAVY', deed: 'throwKillHeavy', pos: { x: 30, z: 30 }, atS: h.state.simTime });
  h.tick();
  assert.deepEqual([dom.stamp.hidden, h.pops()], [true, ['DROPPED A HEAVY']]);
});

test('the glass is free the moment the charge goes, and praise keeps its own quiet through it', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const word = (kind, text, count) => {
    h.bus.emit('swarm:word', { kind, word: text, count, pos: { x: 30, z: 30 }, atS: h.state.simTime });
    h.tick();
  };
  for (const [kind, text, count] of [['multi', 'Pile-up 3', 3], ['hero', 'DROPPED A HEAVY']]) {
    h.burst(8);
    h.tick(1.25);
    assert.equal(h.word(), '');
    word(kind, text, count);
    assert.deepEqual(h.pops(), [text], 'what the spray breaks next is named at once');
    h.tick(5);
  }
  word('multi', 'Pile-up 5', 5);
  h.grew(3);
  h.tick(0.85);
  assert.deepEqual([h.word(), h.pops()], ['', []]);
  word('multi', 'Pile-up 4', 4);
  assert.deepEqual(h.pops(), [], 'a smaller pile-up in the same breath still says nothing');
  word('multi', 'Pile-up 6', 6);
  assert.deepEqual(h.pops(), ['Pile-up 6']);
});

test('a warning on the floor keeps the charge off the glass; the round opener nobody sees does not', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const h = haulBoot();
  const floor = (id, priority) => {
    h.bus.emit('voice:surface', { id });
    h.bus.emit('voice:floor', { priority, untilS: h.state.simTime + 6 });
  };
  floor('hull', 110);
  h.grew(3);
  h.tick();
  assert.equal(h.word(), '');
  floor('survival:w3:open', 60);
  h.burst(5);
  h.tick();
  assert.equal(h.word(), haulWordFor(5));
});

test('reduced motion keeps the charge and its time without the stamp; effects off shows none', (t) => {
  t.after(() => swarmJuiceHud.destroy());
  const reduced = haulBoot({ settings: { video: { motionReduce: true } } });
  reduced.grew(3);
  reduced.tick(0.7);
  assert.equal(reduced.word(), haulWordAt(3));
  assert.deepEqual(reduced.stamps, []);
  reduced.tick(0.2);
  assert.equal(reduced.word(), '');
  swarmJuiceHud.destroy();
  const off = haulBoot();
  off.state.settings = { video: { arcadeEffects: 'off' } };
  off.grew(3);
  off.tick();
  assert.equal(off.word(), '');
  assert.equal(off.claims.length, 0, 'and holds nobody else back');
});

test('round one leaves the count alone and saves the first latch for the records', () => {
  const h = boot();
  h.emit('swarm:roundSlam', { wave: 1, zone: { index: 0, name: 'The Pack', startWave: 1 } });
  h.emit('swarm:masteryStamp', { id: 'first_rope', text: 'HOOKED ONE' });
  h.tick();
  assert.ok(!h.dom.title.hidden && h.dom.stamp.hidden, 'the episode title opens round one; the stamp waits');
  swarmJuiceHud.destroy();
});
