// PLAY-TEACH-BY-DOING — each early Swarm round teaches one verb at the moment it wins: shown only
// while that moment is on screen, standing beside its subject, in eight words or fewer naming the
// live control, cleared the instant the pilot does it, and never again once the profile has done
// the verb twice. Driven through the real lane mount, the real bus events and the UI frame clock.
import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_ROUND_LESSONS, SWARM_TEACHING_LADDER_ROUNDS, swarmRoundLesson } from '../src/data/swarmTeaching.js';
import { SWARM_COURSE_CAST, swarmCastFor, swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import {
  mountSwarmTeaching, resetSwarmTeachingSession, swarmLessonLine, swarmLessonParts, LESSON_PIN_ID,
} from '../src/ui/swarmTeaching.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { bindFirstHourVerbs, loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';

afterEach(() => setPromptDevice('kbm'));

// ── a small DOM: enough for the lane and the lesson pin ─────────────────────────────────────────
function installDom() {
  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = []; this.parentNode = null; this.id = ''; this.className = '';
      this.textContent = ''; this.attributes = new Map(); this.dataset = {}; this.hidden = false;
      this.style = { transform: '', setProperty() {}, removeProperty() {} };
      this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
    querySelector() { return null; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, width: 180, height: 30 }; }
  }
  const html = new El('html');
  const head = new El('head');
  const body = new El('body');
  const root = new El('div'); root.id = 'ui-root';
  html.appendChild(head); html.appendChild(body); body.appendChild(root);
  const walk = (el, id) => {
    if (el.id === id) return el;
    for (const c of el.children) { const hit = walk(c, id); if (hit) return hit; }
    return null;
  };
  const doc = {
    documentElement: html, head, body,
    defaultView: { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} },
    createElement: (tag) => new El(tag),
    getElementById: (id) => walk(html, id),
    querySelector: () => null,
  };
  const saved = globalThis.document;
  globalThis.document = doc;
  return { doc, restore() { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; } };
}

function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); return () => {
      const list = handlers.get(name); const at = list.indexOf(fn); if (at >= 0) list.splice(at, 1); }; },
    emit(name, payload) { for (const fn of [...(handlers.get(name) || [])]) fn(payload); },
  };
}

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// The camera: world x/z straight onto the 1280x720 viewport around its centre.
const helpers = { worldToScreen(v, out = {}) {
  out.x = 640 + v.x; out.y = 360 + v.z; out.onScreen = out.x >= 0 && out.x <= 1280 && out.y >= 0 && out.y <= 720; return out;
} };

let clock = 1000;
function frames(n = 8) { for (let i = 0; i < n; i++) { clock += 50; pumpUiFrame(clock); } }

function rig(wave, bodies = []) {
  resetSwarmTeachingSession();
  useCrucibleMetaStorage(memoryStorage());
  const env = installDom();
  const bus = createBus();
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const state = {
    mode: 'flight', playerId: 1, tick: 0, simTime: 10,
    run: { kind: 'survival', ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active' },
    player: { hints: {} }, fields: { cooldowns: {} },
    settings: { controls: { bindings: null }, gameplay: {} },
    entities: new Map([[1, player], ...bodies.map((b) => [b.id, b])]),
  };
  const lane = mountSwarmTeaching({ bus, state, helpers, ttlMs: 60000 });
  return {
    env, bus, state, lane,
    pin: () => env.doc.getElementById(LESSON_PIN_ID),
    add(b) { state.entities.set(b.id, b); },
    close() { lane.destroy(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore(); },
  };
}

const hostile = (id, enemyId, x, z) => ({ id, type: 'ship', team: 3, alive: true, pos: { x, z }, data: { lootTableId: enemyId } });
const rock = (id, x, z) => ({ id, type: 'asteroid', alive: true, pos: { x, z }, data: { swarmArenaDebris: true } });
const words = (pin) => pin.attributes.get('aria-label');
const px = (pin) => Number(/translate3d\((-?\d+)px/.exec(pin.style.transform)?.[1]);

// ── the table ───────────────────────────────────────────────────────────────────────────────────

test('rounds 1-12 hold one lesson each, bosses none, and every verb on the rail is used by round twelve', () => {
  assert.equal(SWARM_TEACHING_LADDER_ROUNDS, 12);
  assert.equal(swarmRoundLesson(5), null, 'Iron Maw: Kiln only');
  assert.equal(swarmRoundLesson(10), null, 'Corsair Wing: Kiln only');
  assert.equal(swarmRoundLesson(13), null);
  const actions = new Set(Object.values(SWARM_ROUND_LESSONS).map((l) => l.action));
  for (const action of ['telekinesis', 'tether', 'cycleTarget', 'pull', 'shove', 'pin', 'bomb', 'rig']) {
    assert.ok(actions.has(action), `${action} is taught by round twelve`);
  }
  assert.equal(swarmRoundLesson(1).verb, 'rope');
  assert.equal(swarmRoundLesson(2).verb, 'tk');
  assert.equal(swarmRoundLesson(7).verb, 'tab', 'the lock lesson lives in Long Shots');
});

test('every lesson line is eight words or fewer on every device, names a live control and is never typed', () => {
  const state = { settings: { controls: { bindings: null }, gameplay: {} }, player: {}, entities: new Map() };
  for (const [round, lesson] of Object.entries(SWARM_ROUND_LESSONS)) {
    for (const table of [lesson.lines, lesson.then].filter(Boolean)) {
      for (const tpl of Object.values(table)) {
        assert.doesNotMatch(tpl, /\b(RMB|LMB|Tab|Space|Shift)\b|Press [A-Z0-9]\b|Select a/, `round ${round} types no key: ${tpl}`);
      }
    }
    for (const device of ['kbm', 'gamepad', 'touch']) {
      setPromptDevice(device);
      for (const step of ['lines', 'then']) {
        if (!lesson[step]) continue;
        const line = swarmLessonLine(state, lesson, step, device);
        // A control is one word however its glyph is drawn ("LB + X" is one press).
        const count = swarmLessonParts(state, lesson, step, device).reduce((n, p) => n + (p.key != null ? 1
          : p.text.replace(/[—·,.]/g, ' ').split(/\s+/).filter(Boolean).length), 0);
        assert.ok(line.length > 0, `round ${round} ${device} ${step} has words`);
        assert.ok(count <= 8, `round ${round} ${device} ${step}: "${line}" is ${count} words`);
      }
    }
  }
  setPromptDevice('kbm');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(2), 'lines', 'kbm'), 'Hold RMB — box them.');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(1), 'then', 'kbm'), 'F again — launch.');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(6), 'lines', 'kbm'), '2 — send them through each other.');
  setPromptDevice('gamepad');
  assert.match(swarmLessonLine(state, swarmRoundLesson(2), 'lines', 'gamepad'), /^LB \+ X — box them\.$/);
  setPromptDevice('touch');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(8), 'lines', 'touch'), 'Pull — bunch them. One throw.');
});

test('round 1 is the Rope in course, cast and lesson; round 2 teaches Telekinesis while its course still asks for the Rope', () => {
  const one = swarmCourseFor(1);
  assert.equal(one.twist, 'One gate. Rope a rock.');
  assert.equal(one.answerVerb, 'rope');
  assert.equal(one.question, 'Rope a rock, swing it.');
  assert.ok(one.question.split(/\s+/).length <= 5, 'the opening banner prints this question: five words or fewer');
  for (const text of [one.twist, one.question]) assert.doesNotMatch(text, /box|throw|telekinesis/i);
  assert.equal(swarmCourseFor(2).answerVerb, 'rope');
  assert.equal(swarmCourseFor(3).answerVerb, 'throw');
  assert.doesNotMatch(swarmCourseFor(5).question || '', /\bTab\b/, 'the lock lesson moved to round 7');
  const row = SWARM_COURSE_CAST[0];
  assert.deepEqual([...new Set(row.packages.map((p) => p.enemyId))], ['wasp_swarmer']);
  assert.equal(row.packages.reduce((n, p) => n + (p.count || 0), 0), swarmRoundBudget(1));
  assert.equal(swarmCastFor(1, FOUNDRY_ARENA_ID).answer, null);
});

// ── the live route ──────────────────────────────────────────────────────────────────────────────

test('round 2: nothing until three Wasps sit in one box, then the box beside them, then the throw, then gone', () => {
  const h = rig(2, [hostile(10, 'wasp_swarmer', 200, -40), hostile(11, 'wasp_swarmer', 240, 0)]);
  try {
    h.bus.emit('run:waveStarted', { wave: 2 });
    frames();
    assert.ok(!h.pin() || h.pin().hidden, 'two Wasps are not the moment');
    h.add(hostile(12, 'wasp_swarmer', 220, 40));
    frames();
    assert.equal(h.pin().hidden, false);
    assert.equal(words(h.pin()), 'Hold RMB — box them.');
    assert.ok(px(h.pin()) > 640 + 220, 'the words stand beside the pack, right of it');
    assert.equal(h.lane.lesson().visible, true);
    h.state.player.telekinesis = { phase: 'aim', boxes: [{}] };
    frames();
    assert.equal(words(h.pin()), 'Drag LMB — throw.', 'time almost stops: the second line');
    h.bus.emit('telekinesis:cast', { thrown: 3 });
    assert.equal(h.pin().hidden, true, 'cleared the instant it is done');
    assert.equal(h.lane.lesson(), null);
  } finally { h.close(); }
});

test('a pilot who has boxed twice on this profile is not taught again; once is not enough', () => {
  const h = rig(2, [hostile(10, 'wasp_swarmer', 200, 0), hostile(11, 'wasp_swarmer', 210, 10), hostile(12, 'wasp_swarmer', 220, 0)]);
  try {
    const meta = loadCrucibleMeta(); meta.verbsDone.tk = 1; saveCrucibleMeta(meta);
    h.bus.emit('run:waveStarted', { wave: 2 });
    frames();
    assert.equal(h.pin().hidden, false, 'one use is not learned yet');
    const again = loadCrucibleMeta(); again.verbsDone.tk = 2; saveCrucibleMeta(again);
    h.bus.emit('run:waveStarted', { wave: 2 });
    frames();
    assert.equal(h.lane.lesson(), null);
    assert.ok(h.pin().hidden);
  } finally { h.close(); }
});

test('round 1: even with grouped Wasps, only teach the Rope and its launch', () => {
  const h = rig(1, [rock(20, -150, 60), ...[10, 11, 12].map(id => hostile(id, 'wasp_swarmer', 200, id))]);
  try {
    h.bus.emit('run:waveStarted', { wave: 1 });
    frames();
    assert.ok(!h.pin() || h.pin().hidden, 'nothing in hook reach: no words');
    h.state.masslineAcquisition = { selected: { status: 'ready', targetId: 20 } };
    frames();
    assert.equal(words(h.pin()), 'F — swing.');
    h.state.render = { combatLine: { managed: true, tether: { targetId: 20 } } };
    frames();
    assert.equal(words(h.pin()), 'F again — launch.');
    h.bus.emit('massline:throw', {});
    assert.equal(h.pin().hidden, true);
  } finally { h.close(); }
});

test('only an accepted massline throw clears the Rope lesson, and a letGo already on the profile never hides it', () => {
  const h = rig(1);
  const unbind = bindFirstHourVerbs(h.bus, h.state);
  try {
    // Every profile from before the tool bag loads with letGo 1 (survivalRecords migration).
    const meta = loadCrucibleMeta(); meta.toolsSeen.letGo = 1; saveCrucibleMeta(meta);
    h.bus.emit('run:waveStarted', { wave: 1 });
    assert.equal(h.lane.lesson()?.id, 'rope', 'an older profile still gets the Rope lesson');
    h.bus.emit('massline:throw', { cut: { accepted: false } });
    assert.equal(h.lane.lesson()?.id, 'rope', 'a refused throw clears nothing');
    h.bus.emit('massline:throw', { cut: { accepted: true } });
    assert.equal(h.lane.lesson(), null);
  } finally { unbind(); h.close(); }
});

test('round 7: the lock lesson waits for a Lancer on screen and clears on the lock', () => {
  const h = rig(7, [hostile(30, 'lancer_sniper', 2000, 0)]);
  try {
    h.bus.emit('run:waveStarted', { wave: 7 });
    frames();
    assert.ok(!h.pin() || h.pin().hidden, 'an off-screen Lancer is not on screen');
    h.state.entities.get(30).pos.x = 300;
    frames();
    assert.equal(words(h.pin()), 'Tab — your guns lead it.');
    h.bus.emit('swarm:targetLocked', { targetId: 30, wave: 7 });
    assert.equal(h.pin().hidden, true);
  } finally { h.close(); }
});

test('a power lesson never asks for a cooling key, and a lane card waits while the lesson speaks', () => {
  const h = rig(6, [hostile(40, 'bruiser_brawler', 120, 0), hostile(41, 'wasp_swarmer', 160, 30)]);
  try {
    h.state.fields.cooldowns.repulsor = 99;
    h.bus.emit('run:waveStarted', { wave: 6 });
    frames();
    assert.ok(!h.pin() || h.pin().hidden, 'Shove is recharging: say nothing');
    h.state.fields.cooldowns.repulsor = 0;
    frames();
    assert.equal(words(h.pin()), '2 — send them through each other.');
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    assert.equal(h.lane.visibleId(), null, 'one instruction at a time: the card waits');
    h.bus.emit('fields:deployed', { kind: 'repulsor', sourceId: 1, fieldId: 'f1' });
    h.state.fields.deployed = { f1: { powerVerb: 'shove' } };
    h.bus.emit('fields:deployed', { kind: 'repulsor', sourceId: 1, fieldId: 'f1' });
    assert.equal(h.pin().hidden, true);
    assert.equal(h.lane.visibleId(), 'swarm:teach:test', 'the card seats once the lesson is done');
  } finally { h.close(); }
});

test('a lane card already on the glass finishes its read before the lesson speaks', () => {
  const h = rig(7, [hostile(30, 'lancer_sniper', 300, 0)]);
  try {
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    h.bus.emit('run:waveStarted', { wave: 7 });
    frames();
    assert.equal(h.lane.visibleId(), 'swarm:teach:test');
    assert.ok(!h.pin() || h.pin().hidden, 'never two instructions at once');
    h.lane.retire('swarm:teach:test');
    frames();
    assert.equal(words(h.pin()), 'Tab — your guns lead it.');
  } finally { h.close(); }
});

test('the first Scrap chip says what Scrap buys, once', () => {
  const h = rig(1);
  try {
    h.bus.emit('pickup:collected', { kind: 'credit_chip', collectorId: 1, amount: 5 });
    assert.equal(h.lane.visibleId(), 'swarm:fact:scrap');
    h.lane.retire('swarm:fact:scrap');
    h.bus.emit('pickup:collected', { kind: 'credit_chip', collectorId: 1, amount: 5 });
    assert.equal(h.lane.visibleId(), null);
  } finally { h.close(); }
});

test('the live lane is handed the camera projection by uiRoot', () => {
  const src = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.match(src, /installSwarmTeaching\(\{[^}]*helpers: ctx\.helpers/);
});
