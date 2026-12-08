// fh2-content-first-hour-one-teaching-ledger: Round 1 shows ONE instruction at a time and it leaves
// when you do it. While the verb card is up, no other surface names the same verb: the announce line is
// retracted, the power socket drops its hover hint, and TOO FAR speaks only for a Rope press just made.
//
// Run: node --test test/swarm-one-instruction.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  mountSwarmTeaching,
  resetSwarmTeachingSession,
  buildSwarmRoundCard,
  liveTeachingVerb,
  repeatsLiveTeachingVerb,
} from '../src/ui/swarmTeaching.js';
import { createPowerRail, liveTeachVerb } from '../src/ui/powerRail.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { createRunState } from '../src/core/runState.js';
import { createBus as createRealBus } from '../src/core/eventBus.js';

function installDom() {
  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.id = '';
      this._className = '';
      this.textContent = '';
      this.attributes = new Map();
      this.listeners = new Map();
      this.nodeType = 1;
      this.dataset = {};
      this.hidden = false;
      this.style = { setProperty() {}, removeProperty() {} };
      const names = () => this._className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...vs) => { const s = new Set(names()); vs.forEach((v) => v && s.add(v)); this._className = [...s].join(' '); },
        remove: (...vs) => { const d = new Set(vs); this._className = names().filter((n) => !d.has(n)).join(' '); },
        toggle: (v, force) => {
          const on = force === undefined ? !names().includes(v) : !!force;
          if (on) this.classList.add(v); else this.classList.remove(v);
          return on;
        },
        contains: (v) => names().includes(v),
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get isConnected() {
      for (let n = this; n; n = n.parentNode) if (n === doc.documentElement) return true;
      return false;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      return child;
    }
    addEventListener(type, fn) { (this.listeners.get(type) || this.listeners.set(type, []).get(type)).push(fn); }
    removeEventListener() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
    get firstElementChild() { return this.children[0] || null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 100, height: 20 }; }
  }
  const documentElement = new El('html');
  const body = new El('body');
  const uiRoot = new El('div'); uiRoot.id = 'ui-root';
  const hud = new El('div'); hud.id = 'hud';
  documentElement.appendChild(body);
  body.appendChild(uiRoot);
  uiRoot.appendChild(hud);
  const head = new El('head');
  documentElement.appendChild(head);
  const doc = {
    documentElement,
    body,
    head,
    createElement: (tag) => new El(tag),
    addEventListener() {},
    removeEventListener() {},
    getElementById: (id) => {
      const walk = (el) => {
        if (el.id === id) return el;
        for (const c of el.children) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(documentElement);
    },
  };
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
  };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return {
    doc,
    restore() {
      if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
      if (saved.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = saved.raf;
      if (saved.caf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = saved.caf;
    },
  };
}

// A synchronous bus with the same on/emit contract the real one has.
function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {
        const list = handlers.get(name);
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
  };
}

function createSwarmState(wave = 1) {
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, radius: 12, data: {} };
  const hostile = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 120, z: 0 }, radius: 10,
    data: { lootTableId: 'wasp_swarmer', combat: { targetId: 1 }, ai: { forcePlayerTarget: true, huntPlayer: true } } };
  const debris = { id: 10, type: 'asteroid', alive: true, pos: { x: 40, z: 0 }, radius: 8,
    data: { swarmArenaDebris: true } };
  const plainRock = { id: 12, type: 'asteroid', alive: true, pos: { x: 45, z: 0 }, radius: 8, data: {} };
  const entities = new Map([[player.id, player], [hostile.id, hostile], [debris.id, debris], [plainRock.id, plainRock]]);
  return {
    mode: 'flight', playerId: player.id, tick: 0, simTime: 0,
    run: Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 7 }), {
      arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active',
    }),
    player: { targetId: null, targetKind: null, selectCycle: null },
    entities,
    entityList: [...entities.values()],
    settings: { controls: { bindings: null }, gameplay: { controlScheme: 'pilot' } },
    ui: { screenStack: [] },
  };
}

function withRoundOne(run) {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const state = createSwarmState(1);
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 60_000 });
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  try { return run({ lane, bus, state }); } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('round 1 seats one verb card and an announce line repeating its verb is retracted', async () => {
  await withRoundOne(async ({ lane, bus, state }) => {
    const card = buildSwarmRoundCard(state, 1);
    assert.ok(card, 'round 1 has a verb card');
    lane.offer({ ...card, repeat: true });
    assert.equal(lane.visibleId(), card.id);
    assert.deepEqual(lane.liveIds(), [card.id], 'one card, nothing queued behind it');
    const verb = liveTeachingVerb();
    assert.equal(verb, card.mechanic, JSON.stringify(card));

    const hud = Object.create(survivalHud);
    hud.state = state;
    hud.bus = bus;
    // Real split: voiceArbiter lives in the sim worker and this HUD on the main thread, so they
    // never share a helpers object. The retraction crosses the lane as a voice:cancel bus intent.
    const cancelled = [];
    bus.on('voice:cancel', (p) => cancelled.push(p.id));
    const cleared = [];
    bus.on('voice:clear', (p) => cleared.push(p.id));
    // One line per verb a round can teach; the ones naming the live verb are retracted, the rest speak on.
    const lines = [
      { channel: 'objective', id: 'rope', text: 'Rope a rock and let go to throw it.' },
      { channel: 'objective', id: 'tk', text: 'Telekinesis: drag a box over a rock.' },
      { channel: 'objective', id: 'lock', text: 'Lock a target with Tab.' },
      { channel: 'objective', id: 'plain', text: 'Heavy bruiser inbound from the east gate.' },
      { channel: 'alert', id: 'danger', text: 'Rope snapped. Throw now.' },
    ];
    // The real round-1 lines the game speaks (twist and question), read from the course at test time.
    const realRound1 = swarmCourseFor(1, FOUNDRY_ARENA_ID);
    const realIds = [];
    for (const key of ['twist', 'question']) {
      if (realRound1 && realRound1[key]) {
        lines.push({ channel: 'objective', id: 'real-' + key, text: realRound1[key] });
        realIds.push('real-' + key);
      }
    }
    const expected = lines.filter((l) => l.channel === 'objective' && repeatsLiveTeachingVerb(l.text)).map((l) => l.id);
    for (const line of lines) hud._onVoiceSurface(line);
    await tick();
    assert.ok(!cleared.includes('plain'), 'an unrelated line is never dropped');
    assert.ok(!cleared.includes('danger'), 'a danger line is never dropped');
    assert.ok(expected.length >= 1, 'at least one line names the live verb: ' + verb);
    assert.match(verb, /telekinesis/i, 'round 1 teaches Telekinesis');
    assert.ok(realIds.length >= 1, 'the real round-1 course supplies lines');
    for (const id of realIds) assert.ok(cleared.includes(id), 'the real round-1 line ' + id + ' is retracted while its card is up');
    assert.deepEqual(cancelled.slice().sort(), expected.slice().sort(), 'the arbiter is told to cancel every retracted line');
    assert.deepEqual(cleared.sort(), expected.sort(), 'every announce line naming the live verb is retracted, at most the card remains');
  });
});

test('a retracted Swarm instruction leaves the worker voice queue so later lines are not stuck behind it', () => {
  const bus = createRealBus();
  // Minimal worker-side state: the arbiter only needs the sim clock for this path.
  const state = { simTime: 0 };
  const helpers = {};
  const sys = Object.create(voiceArbiter);
  sys.init({ bus, state, helpers });
  try {
    assert.ok(helpers.voice && typeof helpers.voice.say === 'function', 'the arbiter owns the worker voice helper');
    helpers.voice.say({ id: 'retract', channel: 'objective', text: 'Rope a rock.', ttl: 5 });
    const floor = sys.queue.step(0);
    assert.equal(floor && floor.id, 'retract', 'the retracted instruction takes the floor');
    helpers.voice.say({ id: 'later', channel: 'objective', text: 'Telekinesis: drag a box.', ttl: 5 });
    assert.deepEqual(sys.queue.pending.map((e) => e.id), ['later'], 'a later line waits behind the floor');

    bus.emit('voice:cancel', { id: 'retract' });

    assert.equal(sys.queue.active, null, 'the retracted line no longer holds the floor');
    assert.ok(sys.queue.pending.every((e) => e.id !== 'retract'), 'the retracted id is gone from the queue');
    assert.deepEqual(sys.queue.pending.map((e) => e.id), ['later'], 'the later line survives the retraction');
  } finally {
    sys.destroy();
  }
});

test('the live verb leaves with its card, and unrelated lines are never dropped', () => {
  withRoundOne(({ lane, state }) => {
    const card = buildSwarmRoundCard(state, 1);
    lane.offer({ ...card, repeat: true });
    assert.notEqual(liveTeachingVerb(), '');
    assert.equal(liveTeachVerb.mechanic, card.mechanic, 'the power rail sees the live verb');
    assert.equal(repeatsLiveTeachingVerb('Heavy bruiser inbound from the east gate.'), false);
    const pc = { ...card, id: 'test-power-card', mechanic: 'power:telekinesis', repeat: true };
    lane.used(card.mechanic);
    lane.offer(pc);
    assert.equal(liveTeachingVerb(), 'power:telekinesis');
    assert.equal(repeatsLiveTeachingVerb('Telekinesis: hold RMB and aim.'), true, 'a power card pulls the announce line naming its power');
    assert.equal(repeatsLiveTeachingVerb('Heavy bruiser inbound.'), false);
    lane.used(pc.mechanic);
    lane.offer({ ...card, repeat: true });
    lane.used(card.mechanic);
    assert.equal(liveTeachingVerb(), '');
    assert.equal(liveTeachVerb.mechanic, '', 'retired card releases the rail');
    assert.equal(repeatsLiveTeachingVerb('Anything you can throw is ammunition.'), false);
  });
});

test('the power rail drops a socket hint only while its own verb card is up', () => {
  const env = installDom();
  try {
    const rail = createPowerRail({ document: env.doc });
    liveTeachVerb.mechanic = 'rope';
    rail.update({}, 0);
    const html = JSON.stringify(rail.el.innerHTML ?? '');
    assert.doesNotMatch(html, /Hook anything/, 'Rope hint is held while the Rope card teaches it');
    assert.match(html, /Drags everything near the cursor together|Pull/, 'other sockets keep their hints');
    liveTeachVerb.mechanic = '';
    rail.update({}, 0);
    assert.match(JSON.stringify(rail.el.innerHTML ?? ''), /Hook anything/, 'the hint returns when the card is gone');
  } finally {
    liveTeachVerb.mechanic = '';
    env.restore();
  }
});

test('TOO FAR: an asked denial keeps its words for the full pill; a passive one shows no box', async () => {
  const { createBus } = await import('../src/core/eventBus.js');
  const { masslineHud } = await import('../src/ui/masslineHud.js');
  const bus = createBus();
  const state = { simTime: 10, masslineDenial: null, player: { tether: { active: false } } };
  const hud = Object.assign({}, masslineHud);
  hud.init({ state, bus, helpers: {} });
  const el = () => ({ style: {}, attrs: {}, textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    getBoundingClientRect() { return { left: 0, top: 0, width: 140, height: 20 }; } });
  const dom = { previewEl: el(), previewMark: el(), previewSourceMark: el(), previewSvg: el() };
  state.entities = new Map([[7, { id: 7, pos: { x: 694, z: 0 }, radius: 20, alive: true }]]);
  const w2s = () => ({ x: 400, y: 300, onScreen: true });
  const draw = () => hud._renderDenialPill(dom, state, { pos: { x: 0, z: 0 } }, w2s, state.masslineDenial);
  const receipt = { sequence: 1, tick: 1, phase: 'latch' };
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7, lineActionReceipt: receipt });
  assert.equal(state.masslineDenial.asked, true);
  // Real time passes well beyond the old 600 ms window; the words belong to the denial, not the clock.
  const realNow = performance.now.bind(performance);
  performance.now = () => realNow() + 5000;
  try {
    draw();
    assert.equal(dom.previewEl.textContent, 'TOO FAR · FLY CLOSER', 'an asked denial speaks for the full pill');
    assert.equal(dom.previewEl.style.display, 'block');
  } finally { performance.now = realNow; }
  // A repeat of the same held denial without a press must not unset it; a Rope press upgrades a passive one.
  state.masslineDenial = null;
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7 });
  assert.equal(state.masslineDenial.asked, false);
  draw();
  assert.equal(dom.previewEl.textContent, '');
  assert.equal(dom.previewEl.style.display, 'none', 'a passive denial with no words shows no empty box');
  bus.emit('tether:latchDenied', { reason: 'out-of-range', targetId: 7, lineActionReceipt: receipt });
  assert.equal(state.masslineDenial.asked, true, 'a press on a live passive denial makes it asked');
});

test('the real round 1-4 lines name their verbs to the one-instruction rule', () => {
  withRoundOne(({ lane, state }) => {
    const card = buildSwarmRoundCard(state, 1);
    lane.offer({ ...card, id: 'p-lock', mechanic: 'lock', repeat: true });
    for (const t of ['Tab to lead', 'Tab a Lancer']) assert.equal(repeatsLiveTeachingVerb(t), true, t);
    const r5 = swarmCastFor(5, FOUNDRY_ARENA_ID);
    const q5 = r5 && r5.question;
    assert.match(q5 || '', /^Tab the staged Dart/, 'round 5 question read from the real cast');
    assert.equal(repeatsLiveTeachingVerb(q5), false, 'a lock card never retires the Round 5 Dart instruction');
    lane.used('lock');
    lane.offer({ ...card, id: 'p-tk', mechanic: 'telekinesis', repeat: true });
    for (const t of ['One gate. Box and throw.', 'Ten Wasps through one gate. Box them and throw them into each other.']) {
      assert.equal(repeatsLiveTeachingVerb(t), true, t);
    }
    lane.used('telekinesis');
  });
});
