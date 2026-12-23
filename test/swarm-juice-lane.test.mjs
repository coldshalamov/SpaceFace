// G16-01 review: the Swarm arcade layer's centre callouts live in ONE flow column and only one
// big beat shows at a time (BOSS DOWN > round slam > boss card > clear tally > scoreboard).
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

const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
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
  const shown = () => ['slam', 'tally', 'card', 'bossDown'].filter((k) => !dom[k].hidden);
  return { state, emit, tick, dom, shown };
}

test('a wide chapter shares the live count, then releases its slot on resize, expiry or teardown', () => {
  const h = boot();
  const round = new El('div');
  const count = round.appendChild(new El('span'));
  count.textContent = '10 left';
  h.dom.roundPlates = [round];
  h.dom.wideChapter = { matches: true };
  try {
    h.state.run.wave = 1;
    const zone = { index: 0, name: 'The Pack', startWave: 1, starsEarned: 2 };
    h.emit('swarm:roundSlam', { wave: 1, zone });
    h.tick();
    assert.equal(h.dom.slam.parentNode, round);
    assert.equal(h.dom.slamTitle.textContent, 'THE PACK');
    assert.equal(h.dom.slamStars.textContent, '★★☆');
    assert.ok(h.dom.slamSub.textContent);
    assert.equal(count.textContent, '10 left');
    h.dom.wideChapter.matches = false;
    h.tick();
    assert.equal(h.dom.slam.parentNode, h.dom.col);
    h.dom.wideChapter.matches = true;
    h.tick();
    assert.equal(h.dom.slam.parentNode, round);
    h.tick(3);
    assert.equal(h.dom.slam.parentNode, h.dom.col);
    h.emit('swarm:roundSlam', { wave: 1, zone });
    h.tick();
    assert.equal(h.dom.slam.parentNode, round);
  } finally {
    swarmJuiceHud.destroy();
  }
  assert.deepEqual(round.children, [count]);
});

test('every centre piece is a child of the one column; none is its own layer', () => {
  const h = boot();
  const col = h.dom.root.children.find((c) => c.className === 'sf-sj__col');
  assert.ok(col, 'the column exists');
  for (const k of ['calls', 'slam', 'tally', 'card', 'bossDown']) {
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
  h.emit('swarm:announce', { kind: 'revenge', text: 'REVENGE' });
  h.tick();
  assert.equal(h.dom.calls.hidden, false);

  fight.phase = 'recovery';
  fight.recovery = { beatId: 'port_battery', startedAt: fight.clock };
  h.tick();
  assert.equal(swarmChainBridge.bossHp?.name, 'Iron Maw', 'the run plate still has the boss to draw');
  assert.equal(h.dom.calls.hidden, true, 'a lingering callout yields to the opening');
  h.emit('swarm:announce', { kind: 'revenge', text: 'REVENGE' });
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
  for (const cls of ['calls', 'slam', 'tally', 'card', 'bossdown']) {
    const rule = (src.match(new RegExp(`\\.sf-sj__${cls}\\s*\\{[^}]*\\}`)) || [''])[0];
    assert.ok(rule, `${cls} has a rule`);
    assert.doesNotMatch(rule, /position:absolute|top:\d+(\.\d+)?vh/, `${cls} must be a flow child`);
  }
});

test('round slam, boss card, clear tally, scoreboard and boss-down never show together', () => {
  const h = boot();
  h.emit('swarm:roundSlam', { wave: 3 });
  h.emit('swarm:bossIntro', { name: 'Iron Maw', line: 'It eats ships.' });
  h.emit('swarm:roundClear', { wave: 2, tally: [{ label: 'KILLS', value: '9' }] });
  h.emit('swarm:scoreboardToggle');
  h.tick();
  assert.deepEqual(h.shown(), ['slam'], 'the slam owns the lane');
  h.emit('swarm:bossDown', { name: 'Iron Maw' });
  h.tick();
  assert.deepEqual(h.shown(), ['bossDown'], 'BOSS DOWN outranks the slam');
  h.tick(3);
  // HUD-2 item 9: a headline lives at most ~1.5 s; a round slam that waited behind BOSS DOWN is
  // stale news by then and is dropped — the waiting boss card (never yet shown) takes the lane.
  assert.deepEqual(h.shown(), ['card'], 'the stale slam is dropped; the waiting card takes the lane');
  swarmJuiceHud.destroy();
});

test('a round plate holds its authored beat, then the waiting boss card takes the lane', () => {
  const h = boot();
  h.emit('swarm:roundSlam', { wave: 5 });
  h.emit('swarm:bossIntro', { name: 'Iron Maw', line: '' });
  h.tick();
  h.emit('run:waveStarted', { wave: 5 });
  h.tick(0.1);
  assert.deepEqual(h.shown(), ['slam'], 'the round plate keeps its time — no bare FIGHT wipe');
  h.tick(1.2);
  assert.deepEqual(h.shown(), ['slam'], 'still inside the plate’s own time (a round that asks a question holds ~3 s so the key can be read; one with no question ~1.9 s)');
  h.tick(1.8);
  assert.deepEqual(h.shown(), ['card'], 'the card shows once the slam clears');
  h.tick(1.2);
  assert.deepEqual(h.shown(), ['card'], 'still inside its own ~1.5 s (HUD-2 item 9: one short headline)');
  h.tick(0.6);
  assert.deepEqual(h.shown(), [], 'then it ends');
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
  assert.deepEqual(h.shown(), ['tally'], 'the tally appears after BOSS DOWN, whole');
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
    { label: 'Room kills', value: '31' },
    { label: 'Best chain', value: '44' },
  ] });
  h.tick(0.1);
  h.tick(1.0);
  assert.equal(h.dom.tallyRows.filter((node) => !node.hidden).length, 4);
  h.emit('swarm:roundClear', { wave: 6, tally: [{ label: 'Room kills', value: '9' }] });
  h.tick(0.1);
  const visible = h.dom.tallyRows.filter((node) => !node.hidden).map((node) => node.textContent);
  assert.deepEqual(visible, ['Room kills  9']);
  swarmJuiceHud.destroy();
});

test('the announcer speaks one line: higher priority replaces, lower is dropped, repeats update in place', () => {
  const h = boot();
  h.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' });
  h.emit('swarm:announce', { kind: 'revenge', text: 'REVENGE' });      // lower: dropped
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
  h.emit('swarm:announce', { kind: 'revenge', text: 'REVENGE' });
  h.tick();
  assert.deepEqual(words(), ['Pile-up 5'], 'a smaller deed says nothing over a bigger one');
  h.emit('swarm:masteryStamp', { id: 'first_throw', text: 'FIRST THROW' });
  h.tick();
  assert.deepEqual(words(), ['FIRST THROW'], 'a once-ever first takes the glass alone');
  h.emit('swarm:announce', { kind: 'overdrive', text: 'OVERDRIVE' });
  h.tick();
  assert.deepEqual(words(), ['OVERDRIVE'], 'and gives it to something bigger');
  swarmJuiceHud.destroy();
});

test('a ladder round names its question and the key that answers it, from the wave table', async () => {
  const { swarmRoundAnswer, swarmAnswerKeys, swarmSlamBanner } = await import('../src/ui/swarmJuiceHud.js');
  const row = swarmRoundAnswer(1);
  assert.ok(row && row.verb && row.question, 'round 1 asks a question with an answering verb');
  const banner = swarmSlamBanner({ wave: 1 });
  assert.equal(banner.sub, row.question, 'the card says the wave table question');
  assert.equal(banner.answer.verb, row.verb);
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  assert.deepEqual(swarmAnswerKeys(state, 'telekinesis'), ['RMB']);
  assert.deepEqual(swarmAnswerKeys(state, 'lock'), ['Tab']);
  assert.deepEqual(swarmAnswerKeys(state, 'rope'), ['F']);
  assert.deepEqual(swarmAnswerKeys(state, 'throw'), ['F', 'RMB']);
  assert.equal(swarmSlamBanner({ wave: 7 }).answer, null, 'a round past the ladder shows no verb');
});

test('on touch the round card names the phone deck buttons, never TAP and never a doubled glyph', async () => {
  const { swarmAnswerKeys } = await import('../src/ui/swarmJuiceHud.js');
  const { setPromptDevice, getPromptDevice } = await import('../src/ui/bindings.js');
  const before = getPromptDevice();
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  try {
    setPromptDevice('touch');
    assert.deepEqual(swarmAnswerKeys(state, 'rope'), ['Rope'], 'the phone deck labels the rope button ROPE');
    assert.deepEqual(swarmAnswerKeys(state, 'throw'), ['Rope', 'Telekinesis']);
    for (const verb of ['telekinesis', 'lock', 'shove', 'well']) {
      assert.deepEqual(swarmAnswerKeys(state, verb), [], `${verb} has no distinct touch glyph, so the card shows its word alone`);
    }
  } finally { setPromptDevice(before); }
});
