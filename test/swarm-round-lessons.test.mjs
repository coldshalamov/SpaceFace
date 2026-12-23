// PLAY-TEACH-BY-DOING — each early Swarm round teaches one verb at the moment it wins: shown only
// while that moment is on screen, standing beside its subject, in eight words or fewer naming the
// live control, cleared the instant the pilot does it, and never again once the profile has done
// the verb twice. The Rope comes first and is learned when a ship sticks to the haul, not when F is
// pressed. Driven through the real lane mount, the real bus events and the UI frame clock.
import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_HAUL_LESSON, SWARM_ROUND_LESSONS, SWARM_TEACHING_LADDER_ROUNDS, swarmRoundLesson } from '../src/data/swarmTeaching.js';
import { haulWordAt } from '../src/data/haul.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { flightWarningByState } from '../src/ui/hudAvoidRects.js';
import { SWARM_COURSE_CAST, swarmCastFor, swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import {
  mountSwarmTeaching, queueSwarmRetryCounter, resetSwarmTeachingSession, swarmLessonLine, swarmLessonParts, LESSON_PIN_ID,
} from '../src/ui/swarmTeaching.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { bindFirstHourVerbs, loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

afterEach(() => setPromptDevice('kbm'));

/** The size the small DOM gives the words. */
const PIN = { w: 180, h: 30 };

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
    // As in a browser, what is hidden has no size.
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, width: this.hidden ? 0 : PIN.w, height: this.hidden ? 0 : PIN.h }; }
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

// Twenty frames a second, the game clock of the rig that is up running with them.
let clock = 1000;
let live = null;
function frames(n = 8) { for (let i = 0; i < n; i++) { clock += 50; if (live) live.simTime += 0.05; pumpUiFrame(clock); } }

function rig(wave, bodies = [], view = helpers) {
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
  // The profile's own writer, as the simulation binds it.
  const unbind = bindFirstHourVerbs(bus, state);
  const lane = mountSwarmTeaching({ bus, state, helpers: view, ttlMs: 60000 });
  live = state;
  return {
    env, bus, state, lane,
    pin: () => env.doc.getElementById(LESSON_PIN_ID),
    add(b) { state.entities.set(b.id, b); },
    wave(n) { state.run.wave = n; bus.emit('run:waveStarted', { wave: n }); },
    /** The Rope is on this body, as the page draws it. */
    rope(id) {
      state.render = { combatLine: { managed: true, tether: { targetId: id } } };
      bus.emit('tether:latched', { targetId: id, sourceId: 1 });
    },
    /** One more ship sticks to body 20, with the payload src/systems/haul.js sends. */
    grew(count) {
      const { x, z } = state.entities.get(20).pos;
      bus.emit('haul:grew', { count, coreId: 20, memberId: 900 + count, x, z, dirX: 1, dirZ: 0,
        radius: 12, lumpRadius: 40, word: haulWordAt(count), victimId: 10 });
    },
    close() {
      live = null; unbind(); lane.destroy(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore();
    },
  };
}
/** A pilot who has already had a ship stick: his rounds teach their own tools. */
function hauled(h) {
  const meta = loadCrucibleMeta(); meta.toolsSeen.haul = 1; saveCrucibleMeta(meta);
  return h;
}

const hostile = (id, enemyId, x, z) => ({ id, type: 'ship', team: 3, alive: true, pos: { x, z }, data: { lootTableId: enemyId } });
const rock = (id, x, z) => ({ id, type: 'asteroid', alive: true, pos: { x, z }, data: { swarmArenaDebris: true } });
const crate = (id, x, z) => ({ id, type: 'prop', alive: true, pos: { x, z }, radius: 18, data: { propRole: 'spill_crate' } });
const words = (pin) => pin.attributes.get('aria-label');
const quiet = (h) => !h.pin() || h.pin().hidden;
const px = (pin) => Number(/translate3d\((-?\d+)px/.exec(pin.style.transform)?.[1]);
const py = (pin) => Number(/translate3d\(-?\d+px,(-?\d+)px/.exec(pin.style.transform)?.[1]);
/** Do the words lie over the box `half` pixels round this point of the glass? */
const over = (pin, x, y, half) => px(pin) < x + half && px(pin) + PIN.w > x - half && py(pin) < y + half && py(pin) + PIN.h > y - half;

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
  for (const [round, lesson] of [...Object.entries(SWARM_ROUND_LESSONS), ['any', SWARM_HAUL_LESSON]]) {
    for (const table of [lesson.lines, lesson.loose, lesson.then].filter(Boolean)) {
      for (const tpl of Object.values(table)) {
        assert.doesNotMatch(tpl, /\b(RMB|LMB|Tab|Space|Shift)\b|Press [A-Z0-9]\b|Select a/, `round ${round} types no key: ${tpl}`);
      }
    }
    for (const device of ['kbm', 'gamepad', 'touch']) {
      setPromptDevice(device);
      for (const step of ['lines', 'loose', 'then']) {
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
  assert.equal(swarmLessonLine(state, swarmRoundLesson(1), 'lines', 'kbm'), 'F — rope the crate.');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(6), 'lines', 'kbm'), '2 — send them through each other.');
  setPromptDevice('gamepad');
  assert.match(swarmLessonLine(state, swarmRoundLesson(2), 'lines', 'gamepad'), /^LB \+ X — box them\.$/);
  setPromptDevice('touch');
  assert.equal(swarmLessonLine(state, swarmRoundLesson(8), 'lines', 'touch'), 'Pull — bunch them. One throw.');
});

test('round 1 is the Rope in course, cast and lesson; round 2 teaches Telekinesis while its course still asks for the Rope', () => {
  const one = swarmCourseFor(1);
  assert.equal(one.twist, 'Ten Wasps. One crate.');
  assert.equal(one.answerVerb, 'rope');
  assert.equal(one.question, 'Swing the crate into them.');
  for (const room of ['lagrange_crucible', 'cryo_drift']) {
    const there = swarmCourseFor(1, room);
    assert.doesNotMatch(`${there.twist} ${there.question}`, /crate/i, `${room} has no crate on its floor`);
  }
  assert.ok(one.question.split(/\s+/).length <= 5, 'the opening banner prints this question: five words or fewer');
  for (const text of [one.twist, one.question]) assert.doesNotMatch(text, /box|throw|telekinesis/i);
  assert.equal(swarmCourseFor(2).answerVerb, 'rope');
  assert.equal(swarmCourseFor(2).question, 'Swing one into the rest.', 'round 2 asks for the first big haul');
  assert.equal(swarmCourseFor(4).question, 'Eight aboard, then let go.', 'round 4 asks for a full one, and says to let it go');
  assert.equal(swarmCourseFor(3).answerVerb, 'throw');
  assert.doesNotMatch(swarmCourseFor(5).question || '', /\bTab\b/, 'the lock lesson moved to round 7');
  const row = SWARM_COURSE_CAST[0];
  assert.deepEqual([...new Set(row.packages.map((p) => p.enemyId))], ['wasp_swarmer']);
  assert.equal(row.packages.reduce((n, p) => n + (p.count || 0), 0), swarmRoundBudget(1));
  assert.equal(swarmCastFor(1, FOUNDRY_ARENA_ID).answer, null);
});

// ── the live route ──────────────────────────────────────────────────────────────────────────────

test('round 2: nothing until three Wasps sit in one box, then the box beside them, then the throw, then gone', () => {
  const h = hauled(rig(2, [hostile(10, 'wasp_swarmer', 200, -40), hostile(11, 'wasp_swarmer', 240, 0)]));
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
  const h = hauled(rig(2, [hostile(10, 'wasp_swarmer', 200, 0), hostile(11, 'wasp_swarmer', 210, 10), hostile(12, 'wasp_swarmer', 220, 0)]));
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

// ── the Rope: three lines, each waiting for the world ───────────────────────────────────────────

test('round 1: nothing for two seconds, then the crate, then the swing, and at three aboard "F lets go."', () => {
  const h = rig(1, [crate(20, -95, -12), ...[10, 11, 12].map(id => hostile(id, 'wasp_swarmer', 200, id))]);
  try {
    h.wave(1);
    frames(36);
    assert.ok(quiet(h), 'nothing is said in the first two seconds');
    frames(12);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    assert.equal(px(h.pin()) + PIN.w, 640 - 95 - 30, 'beside the crate, on the side away from the ship');
    h.rope(20);
    frames();
    assert.equal(words(h.pin()), 'Swing it into them.');
    h.grew(1);
    assert.equal(h.pin().hidden, true, 'the swing broke something: the words go at once');
    assert.equal(h.lane.lesson(), null);
    frames(40);
    h.grew(2);
    frames(40);
    assert.equal(h.pin().hidden, true, 'and nothing is said until three are stuck');
    h.grew(3);
    frames(12);
    assert.equal(h.pin().hidden, true, 'the word beside the ball has its moment first');
    frames(12);
    assert.equal(words(h.pin()), 'F lets go.');
    assert.equal(px(h.pin()) + PIN.w, 640 - 95 - 40 - 30, 'thirty pixels off the edge of the ball, not off its middle');
    h.bus.emit('massline:throw', { cut: { accepted: false } });
    assert.equal(h.pin().hidden, false, 'a refused throw is not a throw');
    h.bus.emit('massline:throw', { cut: { accepted: true } });
    assert.equal(h.pin().hidden, true);
    h.grew(1); h.grew(2); h.grew(3);
    h.wave(2);
    frames(60);
    assert.notEqual(h.lane.lesson()?.id, 'letGo', 'once a run');
  } finally { h.close(); }
});

test('the first line is skipped when something is already on the Rope, and never waits behind the loading picture', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    const veil = h.env.doc.createElement('div'); veil.id = 'boot-overlay';
    h.env.doc.body.appendChild(veil);
    h.wave(1);
    frames(80);
    assert.ok(quiet(h), 'four seconds behind the loading picture count for nothing');
    veil.style.display = 'none';
    h.bus.emit('ui:loadingHidden', { mode: 'flight' });
    frames(20);
    assert.ok(quiet(h));
    h.rope(20);
    frames();
    assert.equal(words(h.pin()), 'Swing it into them.');
  } finally { h.close(); }
});

test('with the crate gone or off the glass the line stands beside whatever the Rope would take', () => {
  const h = rig(1, [crate(20, -95, -12), rock(21, 150, 60)]);
  try {
    h.state.masslineAcquisition = { selected: { status: 'ready', targetId: 21 } };
    h.wave(1);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    h.state.entities.get(20).pos.x = -3000;
    frames();
    assert.equal(words(h.pin()), 'F — rope it.');
    assert.equal(py(h.pin()) + PIN.h / 2, 360 + 60, 'level with the rock');
    assert.equal(px(h.pin()) + PIN.w, 640 + 150 - 30, 'and beside it');
    h.state.entities.get(20).pos.x = -95;
    frames();
    assert.equal(words(h.pin()), 'F — rope the crate.');
    h.state.entities.get(20).alive = false;
    frames();
    assert.equal(words(h.pin()), 'F — rope it.');
    h.state.masslineAcquisition = null;
    frames();
    h.state.entities.delete(21);
    frames();
    assert.equal(h.lane.lesson().step, 'loose', 'nothing to rope brings back no other words');
  } finally { h.close(); }
});

test('a rebound key, a pad and a phone each print their own seat in all four Rope lines', () => {
  const rope = swarmRoundLesson(1);
  const say = (state) => ['lines', 'loose', 'then'].map((step) => swarmLessonLine(state, rope, step))
    .concat(swarmLessonLine(state, SWARM_HAUL_LESSON));
  const stock = { settings: { controls: { bindings: null }, gameplay: {} } };
  assert.deepEqual(say(stock), ['F — rope the crate.', 'F — rope it.', 'Swing it into them.', 'F lets go.']);
  assert.deepEqual(say({ settings: { controls: { bindings: { tether: ['KeyQ'] } }, gameplay: {} } }),
    ['Q — rope the crate.', 'Q — rope it.', 'Swing it into them.', 'Q lets go.']);
  setPromptDevice('gamepad');
  assert.deepEqual(say(stock), ['LT — rope the crate.', 'LT — rope it.', 'Swing it into them.', 'LT lets go.']);
  setPromptDevice('touch');
  assert.deepEqual(say(stock), ['Tap Rope — rope the crate.', 'Tap Rope — rope it.', 'Swing it into them.', 'Rope lets go.']);
});

test('the Rope is learned when a ship sticks: ropes and throws on the profile do not hide it, a haul does', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    // Every profile from before the tool bag loads with letGo 1 (survivalRecords migration).
    const meta = loadCrucibleMeta(); meta.verbsDone.rope = 5; meta.toolsSeen.letGo = 1; saveCrucibleMeta(meta);
    h.wave(1);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    h.bus.emit('massline:throw', { cut: { accepted: true } });
    assert.equal(h.lane.lesson()?.id, 'rope', 'a throw that broke nothing teaches nothing');
    h.grew(1);
    assert.equal(loadCrucibleMeta().toolsSeen.haul, 1);
    h.grew(2); h.grew(3);
    frames(40);
    assert.equal(h.pin().hidden, true, 'this pilot already knows how to let go');
    resetSwarmTeachingSession();
    h.wave(1);
    frames(60);
    assert.equal(h.lane.lesson(), null, 'learned for good');
  } finally { h.close(); }
});

test('until a ship has stuck the Rope holds rounds 2 and 3, and no other tool speaks', () => {
  const h = rig(2, [rock(20, -150, 60), ...[10, 11, 12].map(id => hostile(id, 'wasp_swarmer', 200, id)),
    hostile(13, 'detonator_dart', 100, 100)]);
  try {
    h.state.masslineAcquisition = { selected: { status: 'ready', targetId: 20 } };
    h.wave(2);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope it.', 'round 1 was cleared with guns: round 2 still teaches the Rope');
    assert.equal(h.lane.offer({ id: 'swarm:power:shove', mechanic: 'power:shove', kicker: 'Shove', line: 'Blasts.' }), 'held');
    assert.equal(h.lane.offer({ id: 'swarm:teach:hazard_arc_coil', mechanic: 'hazardTow', kicker: 'Hazard', line: 'Rope the Arc Coil.' }), 'held');
    h.wave(3);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope it.');
    h.grew(1);
    assert.equal(h.pin().hidden, true);
    assert.equal(h.lane.offer({ id: 'swarm:power:line', mechanic: 'power:line', kicker: 'Rope', line: 'Hook anything.' }), 'spent',
      'the caption on the Rope’s key has nothing left to say');
    assert.equal(h.lane.offer({ id: 'swarm:power:shove', mechanic: 'power:shove', kicker: 'Shove', line: 'Blasts.' }), 'shown',
      'a held caption was not spent');
    h.lane.retire('swarm:power:shove');
    h.wave(3);
    frames();
    assert.equal(h.lane.lesson().id, 'dart', 'one haul, and round 3 shows its own line');
  } finally { h.close(); }
});

test('with no haul at all round 4 goes on without the Rope', () => {
  const h = rig(4, [crate(20, -95, -12), hostile(30, 'bruiser_brawler', 200, 0)]);
  try {
    h.wave(4);
    frames();
    assert.equal(h.lane.lesson().id, 'plate');
    assert.equal(h.pin().hidden, false);
  } finally { h.close(); }
});

test('the haul line makes the round’s own line and a lane card step aside, and both come back', () => {
  const h = rig(7, [rock(20, -95, -12), hostile(30, 'lancer_sniper', 300, 0)]);
  try {
    // A swing that hits files a throw on the profile. This pilot has done that, and has never let go.
    const meta = loadCrucibleMeta(); meta.verbsDone.throw = 5; meta.toolsSeen.haul = 1; saveCrucibleMeta(meta);
    h.wave(7);
    frames();
    assert.equal(words(h.pin()), 'Tab — your guns lead it.');
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    assert.equal(h.lane.lesson().id, 'letGo');
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    assert.equal(h.lane.visibleId(), null);
    h.bus.emit('haul:launched', { count: 3, coreId: 20 });
    assert.equal(words(h.pin()), 'Tab — your guns lead it.', 'the round’s line is back before any card');
    assert.equal(h.pin().hidden, false);
    h.bus.emit('swarm:targetLocked', { targetId: 30, wave: 7 });
    assert.equal(h.lane.visibleId(), 'swarm:teach:test');
  } finally { h.close(); }

  const g = rig(13, [rock(20, -95, -12)]);
  try {
    g.wave(13);
    assert.equal(g.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    assert.equal(g.lane.visibleId(), 'swarm:teach:test');
    g.grew(1); g.grew(2); g.grew(3);
    frames(24);
    assert.equal(words(g.pin()), 'F lets go.');
    assert.equal(g.lane.visibleId(), null, 'one line on the glass');
    g.bus.emit('haul:launched', { count: 3, coreId: 20 });
    assert.equal(g.lane.visibleId(), 'swarm:teach:test', 'the card is read from the start again');
  } finally { g.close(); }
});

test('the haul line goes when there is nothing left to let go, and three more bring it back', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    h.wave(1);
    h.rope(20);
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    h.bus.emit('haul:shed', { count: 1, cause: 'wall', x: 0, z: 0, lumpRadius: 24 });
    frames();
    assert.equal(h.pin().hidden, false, 'two are still stuck');
    h.bus.emit('haul:shed', { count: 2, cause: 'wall', x: 0, z: 0, lumpRadius: 18 });
    assert.equal(h.pin().hidden, true);
    h.grew(1); h.grew(2);
    frames(24);
    assert.equal(h.pin().hidden, true);
    h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    h.bus.emit('haul:dropped', { count: 3 });
    assert.equal(h.pin().hidden, true);
    // The ship in the middle dies and the Rope passes to its wreck: the words follow the Rope.
    h.grew(1); h.grew(2); h.grew(3);
    h.state.entities.get(20).alive = false;
    h.add(rock(22, 200, 0));
    h.rope(22);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    assert.ok(px(h.pin()) > 640 + 200);
  } finally { h.close(); }
});

test('zoomed in, the words stand off the ball as it is drawn', () => {
  const near = { worldToScreen(v, out = {}) {
    out.x = 640 + v.x * 2; out.y = 360 + v.z * 2; out.onScreen = true; return out;
  } };
  const h = rig(1, [crate(20, -95, -12)], near);
  try {
    h.wave(1);
    frames(48);
    assert.ok(px(h.pin()) + PIN.w <= 640 - 190 - 36, 'clear of the crate, twice the size on the glass');
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    assert.equal(px(h.pin()) + PIN.w, 640 - 190 - 80 - 30);
  } finally { h.close(); }
});

test('the words never cover a danger tell', () => {
  const h = rig(1, [crate(20, 0, 0)]);
  const tell = { placement: null };
  flightWarningByState.set(h.state, tell);
  try {
    h.wave(1);
    frames(48);
    assert.equal(h.pin().dataset.side, 'right');
    tell.placement = { x: 740, y: 360, width: 160, height: 40 };
    frames();
    assert.equal(h.pin().dataset.side, 'left', 'the tell has the right-hand side');
    tell.placement = { x: 640, y: 360, width: 600, height: 40 };
    frames();
    assert.equal(py(h.pin()), 360 + 20 + 8, 'the tell has both sides: the words go under it');
    tell.placement = null;
    frames();
    assert.equal(h.pin().dataset.side, 'left', 'and stay on the side they had');
    assert.equal(py(h.pin()), 360 - 15);
  } finally { flightWarningByState.delete(h.state); h.close(); }
});

test('the words never cover the ship while the crate goes round it, and do not flicker from side to side', () => {
  const h = rig(1, [crate(20, 120, 0)]);
  h.state.entities.get(1).radius = 14;
  try {
    h.wave(1);
    h.rope(20);
    frames(8);
    assert.equal(words(h.pin()), 'Swing it into them.');
    let turns = 0, was = h.pin().dataset.side;
    for (const long of [120, 60, 200]) {
      for (let i = 0; i < 240; i++) { // two turns
        Object.assign(h.state.entities.get(20).pos, { x: Math.cos(i * Math.PI / 60) * long, z: Math.sin(i * Math.PI / 60) * long });
        frames(1);
        assert.equal(over(h.pin(), 640, 360, 14), false, `clear of the ship at ${long}, step ${i}`);
        if (h.pin().dataset.side !== was) { turns++; was = h.pin().dataset.side; }
      }
    }
    assert.ok(turns <= 14, `two changes of side a turn, no more: ${turns} in six turns`);
  } finally { h.close(); }
});

test('the words follow the pilot from keys to a pad to a phone, and a new key, while they stay up', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    h.wave(1);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    setPromptDevice('touch');
    frames(6);
    assert.equal(words(h.pin()), 'Tap Rope — rope the crate.');
    setPromptDevice('gamepad');
    frames(6);
    assert.equal(words(h.pin()), 'LT — rope the crate.');
    setPromptDevice('kbm');
    h.state.settings.controls.bindings = { tether: ['KeyQ'] };
    frames(6);
    assert.equal(words(h.pin()), 'Q — rope the crate.');
    assert.equal(h.pin().hidden, false);
  } finally { h.close(); }
});

test('"rope it" stays by one body while the Rope’s aim jumps about, and follows the aim once it rests', () => {
  const h = rig(2, [rock(21, 150, 60), rock(22, -200, 90), rock(23, 60, -150)]);
  const aim = (id) => { h.state.masslineAcquisition = { selected: id == null ? null : { status: 'ready', targetId: id } }; };
  const at = () => [21, 22, 23].find((id) => {
    const p = h.state.entities.get(id).pos;
    return Math.abs(py(h.pin()) + PIN.h / 2 - 360 - p.z) < 1
      && (px(h.pin()) === 640 + p.x + 30 || px(h.pin()) + PIN.w === 640 + p.x - 30);
  });
  try {
    aim(21);
    h.wave(2);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope it.');
    assert.equal(at(), 21);
    for (let i = 0; i < 40; i++) { aim([22, 23, null, 21][i % 4]); frames(10); assert.equal(at(), 21, `half a second on another body, ${i}`); }
    aim(22);
    frames(28);
    assert.equal(at(), 22, 'the pilot is aiming at that one: so do the words');
    aim(23);
    frames(28);
    assert.equal(at(), 22, 'two seconds beside a body at the least');
    frames(20);
    assert.equal(at(), 23);
    aim(21);
    h.state.entities.get(23).pos.x = 5000;
    frames(6);
    assert.equal(at(), 21, 'out of the Rope’s reach: at once');
    aim(22);
    h.state.entities.get(21).alive = false;
    frames(6);
    assert.equal(at(), 22);
  } finally { h.close(); }
});

test('a beaten pilot reads what killed him, once, before the Rope’s line, however slow the picture', () => {
  for (const slow of [false, true]) {
    const h = rig(1, [crate(20, -95, -12)]);
    try {
      const veil = h.env.doc.createElement('div'); veil.id = 'boot-overlay';
      veil.style.display = slow ? '' : 'none';
      h.env.doc.body.appendChild(veil);
      h.state.run.seed = 7;
      queueSwarmRetryCounter({ ruleset: SWARM_RULESET, outcome: 'defeat', arenaId: FOUNDRY_ARENA_ID,
        defeat: { source: { kind: 'contact', label: 'Tether-Control Raider' } } }, { arenaId: FOUNDRY_ARENA_ID, seed: 7 });
      h.bus.emit('run:started', { ruleset: SWARM_RULESET, seed: 7 });
      h.wave(1);
      // Another card is waiting too. It is not this one, and does not go first.
      h.lane.offer({ id: 'swarm:teach:test', kicker: 'New contact', line: 'Hook it.' });
      if (slow) {
        frames(80);
        assert.equal(h.lane.visibleId(), null);
        veil.style.display = 'none';
      }
      frames(8);
      assert.equal(h.lane.visibleId(), 'swarm:round:1', `slow ${slow}`);
      frames(100);
      assert.ok(quiet(h), 'one instruction at a time');
      h.lane.retire('swarm:round:1'); // its read is over
      assert.equal(h.lane.visibleId(), null, 'the Rope’s line is next, not another card');
      frames(6);
      assert.equal(words(h.pin()), 'F — rope the crate.');
      h.wave(2);
      frames(60);
      assert.ok(!h.lane.liveIds().includes('swarm:round:1'), 'once');
    } finally { h.close(); }
  }
});

test('the haul’s own word has the ball to itself: "F lets go." gives way to it and comes back', () => {
  const h = rig(13, [rock(20, -95, -12)]);
  try {
    h.wave(13);
    let n = 0;
    const next = () => { h.grew(++n); return haulWordAt(n); };
    while (n < 3) next();
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.');
    while (!next()) assert.equal(h.pin().hidden, false, 'a ship more with no word changes nothing');
    assert.equal(h.pin().hidden, true, `the word at ${n}`);
    h.lane.offer({ id: 'swarm:teach:test', kicker: 'New contact', line: 'Hook it.' });
    frames(10);
    assert.equal(h.pin().hidden, true);
    assert.equal(h.lane.visibleId(), null, 'and no card slips in');
    frames(14);
    assert.equal(h.pin().hidden, false);
    assert.equal(words(h.pin()), 'F lets go.');
  } finally { h.close(); }
});

test('the real round 1: the crate on the floor, a real F press, and a real Wasp stuck to it', { timeout: 180_000 }, async () => {
  resetSwarmTeachingSession();
  useCrucibleMetaStorage(memoryStorage());
  const env = installDom();
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 1 });
  // The page's camera, on the pilot.
  const camera = { worldToScreen(v, out = {}) {
    out.x = 640 + v.x - player.pos.x; out.y = 360 + v.z - player.pos.z;
    out.onScreen = out.x >= 0 && out.x <= 1280 && out.y >= 0 && out.y <= 720; return out;
  } };
  const lane = mountSwarmTeaching({ bus, state, helpers: camera, ttlMs: 60000 });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { runtime.step(DT); clock += 1000 / 60; pumpUiFrame(clock); } };
  const line = () => { const pin = env.doc.getElementById(LESSON_PIN_ID); return pin && !pin.hidden ? words(pin) : ''; };
  try {
    const box = state.entityList.find((e) => e.alive !== false && e.data?.propRole === 'spill_crate');
    assert.ok(box, 'round 1 has its crate');
    bus.emit('run:waveStarted', { wave: 1 });
    step(110);
    assert.equal(line(), '');
    step(30);
    assert.equal(line(), 'F — rope the crate.');
    state.input.tetherPointer = { x: box.pos.x, z: box.pos.z, active: true, screenX: 545, screenY: 348 };
    state.input.actions.tetherFire = true;
    step();
    state.input.actions.tetherFire = false;
    state.input.tetherPointer = null;
    assert.equal(state.player.tether.targetId, box.id, 'F takes the crate');
    step(20);
    assert.equal(line(), 'Swing it into them.');
    // Send the crate through the nearest Wasp, the way a swing does.
    const grown = [];
    bus.on('haul:grew', (p) => grown.push(p));
    for (let i = 0; i < 600 && !grown.length; i++) {
      const wasp = state.entityList.filter((e) => e.alive !== false && e.data?.lootTableId === 'wasp_swarmer')
        .sort((a, b) => Math.hypot(a.pos.x - box.pos.x, a.pos.z - box.pos.z) - Math.hypot(b.pos.x - box.pos.x, b.pos.z - box.pos.z))[0];
      if (wasp && i % 10 === 0) {
        const dx = wasp.pos.x - box.pos.x, dz = wasp.pos.z - box.pos.z, d = Math.hypot(dx, dz) || 1;
        queuePhysicsImpulse(box, { x: (dx / d * 140 - box.vel.x) * box.mass, z: (dz / d * 140 - box.vel.z) * box.mass });
      }
      step();
    }
    assert.equal(grown[0]?.coreId, box.id, 'a Wasp broke on the crate and stuck');
    assert.equal(line(), '', 'and the words are gone');
    assert.equal(loadCrucibleMeta().toolsSeen.haul, 1);
  } finally {
    lane.destroy(); runtime.dispose(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore();
  }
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
