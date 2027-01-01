// PLAY-TEACH-BY-DOING, CONTENT-LESSONS-ONE-A-ROUND — each of the first nine Swarm rounds but the fifth
// teaches one tool at the moment it wins: shown only while that moment is on screen, standing beside
// its subject, in eight words or fewer naming the live control, cleared the instant the pilot does it,
// and never again once the profile has done the verb. The Rope comes first and is learned when a ship sticks to the haul, not when F is
// pressed. Driven through the real lane mount, the real bus events and the UI frame clock.
import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { CRUCIBLE_RUPTURE } from '../src/data/redBarrel.js';
import { GRAVITY_CORE, SHIELD_BELL, INDUCTION_CRUCIBLE } from '../src/data/hazardTotems.js';
import {
  SWARM_BOUNCE_LESSON, SWARM_HAUL_LESSON, SWARM_ROUND_LESSONS, SWARM_SWING_LESSON, SWARM_TEACHING_LADDER_ROUNDS, SWARM_WRECK_LESSON,
  SWARM_TOW_LESSONS, swarmRoundLesson,
} from '../src/data/swarmTeaching.js';
import { haulWordAt } from '../src/data/haul.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { flightWarningByState } from '../src/ui/hudAvoidRects.js';
import { SWARM_TOOL_ROUNDS } from '../src/data/pilotRecord.js';
import { SWARM_COURSE_CAST, swarmCastFor, swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import {
  mountSwarmTeaching, queueSwarmRetryCounter, resetSwarmTeachingSession, swarmLessonLine, swarmLessonParts, swarmLessonSubject, LESSON_PIN_ID,
} from '../src/ui/swarmTeaching.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import { bindFirstHourVerbs, loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { powerOutcome } from '../src/systems/powerVerbs.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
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
/** Whatever the test is about, no frame may show the words beside a thing and a card in the margin. */
let oneLine = null;
function frames(n = 8) {
  for (let i = 0; i < n; i++) { clock += 50; if (live) live.simTime += 0.05; pumpUiFrame(clock); oneLine?.(); }
}
/** From round 3 on, a line waits this many frames for the round's banner to have its say. */
const BANNER = 38;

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
  const pin = () => env.doc.getElementById(LESSON_PIN_ID);
  oneLine = () => assert.ok(!pin() || pin().hidden || lane.visibleId() == null, 'never two lines at once');
  return {
    env, bus, state, lane, pin,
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
    /** The rest of what src/systems/haul.js tells of a haul, and nothing more. */
    shed: (count, cause, at = { x: 0, z: 0 }) => bus.emit('haul:shed', { count, cause, x: at.x, z: at.z, lumpRadius: 24 }),
    /** F, and the throw it is until it bursts. */
    letGo(count) {
      state.render = { combatLine: { managed: true, tether: null } };
      bus.emit('massline:throw', { cut: { accepted: true } });
      bus.emit('haul:launched', { count, coreId: 20, coreGeneration: null, speed: 120, x: 0, z: 0, radius: 40 });
    },
    burst: (count, struck = 0) => bus.emit('haul:burst', { count, coreId: 20, x: 0, z: 0, radius: 40, speed: 120,
      word: haulWordAt(count), onBoss: false, reason: 'glass', struck }),
    /** The Rope is off, and it was not the pilot's doing. */
    snapped(count) {
      state.render = { combatLine: { managed: true, tether: null } };
      bus.emit('haul:dropped', { count, coreId: 20 });
    },
    /** Again: the profile stays, the session is a new one. */
    again(n) { resetSwarmTeachingSession(); bus.emit('run:started', { ruleset: SWARM_RULESET }); this.wave(n); },
    close() {
      live = null; oneLine = null; unbind(); lane.destroy(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore();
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
/** What is left of a dead ship, as aftermathWrecks and hullFracture mark it. */
const deadShip = (id, x, z, data = {}) => ({ id, type: 'wreck', alive: true, collides: true, pos: { x, z }, radius: 10, mass: 10.5,
  data: { parentType: 'ship', fracturePiece: 'remainder', killedAt: 9, ...data } });
const crate = (id, x, z) => ({ id, type: 'prop', alive: true, pos: { x, z }, radius: 18, data: { propRole: 'spill_crate' } });
const words = (pin) => pin.attributes.get('aria-label');
const quiet = (h) => !h.pin() || h.pin().hidden;
/** What stands on the glass now, or ''. */
const said = (h) => (quiet(h) ? '' : words(h.pin()));
const px = (pin) => Number(/translate3d\((-?\d+)px/.exec(pin.style.transform)?.[1]);
const py = (pin) => Number(/translate3d\(-?\d+px,(-?\d+)px/.exec(pin.style.transform)?.[1]);
/** Do the words lie over the box `half` pixels round this point of the glass? */
const over = (pin, x, y, half) => px(pin) < x + half && px(pin) + PIN.w > x - half && py(pin) < y + half && py(pin) + PIN.h > y - half;

// ── the table ───────────────────────────────────────────────────────────────────────────────────

// Section 4 of plans/first-hour/briefs/dir.hit-game.md, as each device prints it.
const LINES = {
  1: ['rope', 'F — rope the crate.', 'LT — rope the crate.', 'Tap Rope — rope the crate.'],
  2: ['tk', 'Drag RMB — box them.', 'Tap LB — box them.', 'Tap Telekinesis — box them.'],
  3: ['shove', '2 — send them back.', 'B — send them back.', 'Tap Shove — send them back.'],
  4: ['pull', '1 — bunch them.', 'A — bunch them.', 'Tap Pull — bunch them.'],
  6: ['bomb', '4 — stick it. Press again.', 'Y — stick it. Press again.', 'Tap Bomb — stick it. Tap again.'],
  7: ['pin', '3 — stake one.', 'X — stake one.', 'Tap Pin — stake one.'],
  8: ['plow', '5 — gather. Let it go.', 'LB + X — gather. Let it go.', 'Tap Plow — gather. Let it go.'],
  9: ['tab', 'Tab — your guns lead it.', 'LB + R3 — your guns lead it.', 'Tap one — your guns lead it.'],
};

test('the first nine rounds teach one tool each, word for word, and no other round teaches', () => {
  const state = { settings: { controls: { bindings: null }, gameplay: {} }, player: {}, entities: new Map() };
  assert.deepEqual(Object.keys(SWARM_ROUND_LESSONS), Object.keys(LINES));
  for (const round of [5, 10, 11, 12, 13]) assert.equal(swarmRoundLesson(round), null, `round ${round}`);
  for (const [round, [verb, ...lines]] of Object.entries(LINES)) {
    const row = swarmRoundLesson(Number(round));
    assert.equal(row.verb, verb);
    ['kbm', 'gamepad', 'touch'].forEach((device, i) => {
      setPromptDevice(device);
      assert.equal(swarmLessonLine(state, row, 'lines', device), lines[i], `round ${round} on ${device}`);
    });
  }
  for (const [tool, round] of Object.entries(SWARM_TOOL_ROUNDS)) {
    assert.equal(swarmRoundLesson(round)?.id, tool, `${tool} is taught in the round its slot arrives`);
  }
  assert.equal(SWARM_TEACHING_LADDER_ROUNDS, 12, 'the tactical card stays off the glass for longer than the lessons');
});

test('every lesson line is eight words or fewer on every device, names a live control and is never typed', () => {
  const state = { settings: { controls: { bindings: null }, gameplay: {} }, player: {}, entities: new Map() };
  for (const [round, lesson] of [...Object.entries(SWARM_ROUND_LESSONS),
    ...[SWARM_HAUL_LESSON, SWARM_SWING_LESSON, SWARM_WRECK_LESSON, SWARM_BOUNCE_LESSON, ...SWARM_TOW_LESSONS].map((row) => ['any', row])]) {
    for (const table of [lesson.lines, lesson.loose, lesson.then, lesson.reel, lesson.crucible].filter(Boolean)) {
      for (const tpl of Object.values(table)) {
        assert.doesNotMatch(tpl, /\b(RMB|LMB|Tab|Space|Shift)\b|Press [A-Z0-9]\b|Select a/, `round ${round} types no key: ${tpl}`);
      }
    }
    for (const device of ['kbm', 'gamepad', 'touch']) {
      setPromptDevice(device);
      for (const step of ['lines', 'loose', 'then', 'reel', ...Object.keys(lesson.crucible || {})]) {
        if (step === 'slide' || (!lesson[step] && !lesson.crucible?.[step])) continue;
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
  for (const room of [FOUNDRY_ARENA_ID, 'lagrange_crucible', 'cryo_drift']) {
    const three = swarmCourseFor(3, room);
    assert.deepEqual([three.answerVerb, three.question, three.twist], ['shove', 'Shove the Darts back.', 'Darts. Shove them back.'],
      `round 3 in ${room} asks for the tool it teaches`);
  }
  assert.doesNotMatch(swarmCourseFor(5).question || '', /\bTab\b/, 'the lock lesson lives in round 9');
  const row = SWARM_COURSE_CAST[0];
  assert.deepEqual([...new Set(row.packages.map((p) => p.enemyId))], ['wasp_swarmer']);
  assert.equal(row.packages.reduce((n, p) => n + (p.count || 0), 0), swarmRoundBudget(1));
  assert.equal(swarmCastFor(1, FOUNDRY_ARENA_ID).answer, null);
});

// ── the live route ──────────────────────────────────────────────────────────────────────────────

/** Three Wasps inside one telekinesis box, their middle 220 right of the ship. */
const waspPack = () => [hostile(10, 'wasp_swarmer', 200, -40), hostile(11, 'wasp_swarmer', 240, 0), hostile(12, 'wasp_swarmer', 220, 40)];

test('round 2: nothing until three Wasps sit in one box, then the box beside them, then the throw, then gone', () => {
  const h = hauled(rig(2, waspPack().slice(0, 2)));
  try {
    h.bus.emit('run:waveStarted', { wave: 2 });
    frames(260);
    assert.ok(quiet(h), 'two Wasps are not the moment');
    h.add(hostile(12, 'wasp_swarmer', 220, 40));
    frames();
    assert.equal(h.pin().hidden, false);
    assert.equal(words(h.pin()), 'Drag RMB — box them.');
    assert.ok(px(h.pin()) > 640 + 220, 'the words stand beside the pack, right of it');
    assert.equal(h.lane.lesson().visible, true);
    h.state.player.telekinesis = { phase: 'aim', boxes: [{}] };
    frames();
    assert.equal(words(h.pin()), 'LMB Click to throw. Backspace Cancel.', 'time almost stops: the second line');
    h.state.player.telekinesis.vectorFrom = { x: 5, z: 0 };
    frames();
    assert.equal(words(h.pin()), 'LMB Release to throw. Backspace Cancel.');
    h.bus.emit('telekinesis:cast', { thrown: 3 });
    assert.equal(h.pin().hidden, true, 'cleared the instant it is done');
    assert.equal(h.lane.lesson(), null);
  } finally { h.close(); }
});

test('round 2: the banner has asked for a swing, so not a word about boxes for twelve seconds; a card may be read', () => {
  const h = hauled(rig(2, waspPack()));
  try {
    h.wave(2);
    h.lane.offer({ id: 'swarm:teach:test', kicker: 'New contact', line: 'Hook it.' });
    assert.equal(h.lane.visibleId(), 'swarm:teach:test', 'a power pressed now is explained now');
    frames(100);
    h.lane.retire('swarm:teach:test'); // its read is over
    frames(136);
    assert.ok(quiet(h), 'nearly twelve seconds');
    frames(12);
    assert.equal(said(h), 'Drag RMB — box them.');
  } finally { h.close(); }
});

test('round 2 with two aboard: the Telekinesis line stays away past twelve seconds, F lets go, and it comes', () => {
  const h = hauled(rig(2, [crate(20, -95, -12), ...waspPack()]));
  try {
    h.wave(2);
    h.rope(20);
    h.grew(1); h.grew(2);
    frames(400);
    assert.ok(quiet(h), 'he is busy with a haul');
    h.letGo(2);
    frames(8);
    assert.equal(said(h), 'Drag RMB — box them.');
    h.rope(20);
    frames(6);
    assert.equal(h.pin().hidden, true, 'something is on the Rope again');
  } finally { h.close(); }
});

test('a pilot who opens the box himself before the line is due is told how to throw', () => {
  const h = hauled(rig(2, waspPack()));
  try {
    h.wave(2);
    frames(60);
    assert.ok(quiet(h));
    h.state.player.telekinesis = { phase: 'aim', boxes: [{}] };
    frames();
    assert.equal(said(h), 'LMB Click to throw. Backspace Cancel.');
    h.bus.emit('telekinesis:cast', { thrown: 3 });
    h.state.player.telekinesis = null;
    frames(300);
    assert.ok(quiet(h), 'done once, never said');
  } finally { h.close(); }
});

/** Each tool of rounds 3 to 9: what the moment looks like, and what the simulation sends when he does it. */
const press = (power, result) => (h) => {
  h.state.tick += 1;
  const contacts = result === 'hit' || result === 'staked' ? [{ targetId: 30, targetGeneration: 1, x: 200, z: 60, dx: 1, dz: 0 }] : [];
  powerOutcome(h.bus, h.state, power, result, { contacts });
};
/** A Dart on its way in at full speed, 209 from the ship: a Shove reaches 170. */
const dart = (id, x, z) => ({ ...hostile(id, 'detonator_dart', x, z), vel: { x: -150, z: 0 } });
const MOMENTS = [
  [3, [dart(30, 200, 60)], press('shove', 'hit')],
  [4, [hostile(30, 'wasp_swarmer', 180, 60), hostile(31, 'wasp_swarmer', 220, 60), hostile(32, 'bruiser_brawler', 200, 60)], press('pull', 'hit')],
  [6, [hostile(30, 'bruiser_brawler', 200, 60)], (h) => h.bus.emit('bombs:detonated', { ownerId: 1 })],
  [7, [hostile(30, 'lancer_sniper', 200, 60)], press('pin', 'staked')],
  [8, [rock(30, 200, 60), rock(31, 220, 60)], (h) => h.bus.emit('fields:plowLaunched', { count: 2 })],
  [9, [hostile(30, 'tether_control_raider', 200, 60)], (h) => h.bus.emit('swarm:targetLocked', { targetId: 30, wave: 9 })],
];
for (const [round, bodies, act] of MOMENTS) {
  const [verb, line] = LINES[round];
  test(`round ${round}: "${line}" beside its subject, a haul aboard or not; gone when he does it, and never said again`, () => {
    const h = hauled(rig(round, [crate(20, -95, -12), rock(40, -400, 60)]));
    try {
      h.wave(round);
      h.rope(20); h.grew(1);
      frames(BANNER);
      assert.ok(quiet(h), 'its moment is not on the glass');
      for (const b of bodies) h.add(b);
      frames();
      assert.equal(said(h), line);
      assert.equal(px(h.pin()), 640 + 200 + 30, 'right beside it');
      assert.equal(py(h.pin()) + PIN.h / 2, 360 + 60);
      act(h);
      assert.equal(h.pin().hidden, true, 'gone the instant it is done');
      assert.equal(h.lane.lesson(), null);
      assert.equal(loadCrucibleMeta().verbsDone[verb], 1);
      h.again(round);
      frames(40);
      assert.equal(h.lane.lesson(), null, 'once on this profile is enough');
      assert.ok(quiet(h));
    } finally { h.close(); }
  });
}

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

function hotPot() {
  const pot = { id: 21, type: 'prop', alive: true, occupantGeneration: 4, pos: { x: -148, z: 70 }, radius: 24,
    hull: 100000, hullMax: 100000, data: { hazardTotem: 'fire' } };
  const h = rig(1, [crate(20, -95, -12), pot]);
  const aim = { selected: { status: 'ready', targetId: pot.id, occupantGeneration: 4, pointerPick: true } };
  h.state.render = { combatLine: { managed: true, acquisition: aim, tether: null } };
  return { h, pot, aim };
}

test('Foundry Crucible borrows the single crate pin only for a settled, live catch', () => {
  const { h, pot, aim } = hotPot();
  try {
    const crateLine = 'F — rope the crate.';
    const shoot = 'LMB Shoot to crack. F Tow it.';
    const render = h.state.render;
    render.linePointerAcquisition = { presentedPointer: true, selected: null };
    h.wave(1); frames(48);
    assert.equal(said(h), crateLine, 'a page miss beats an earlier worker pick');
    const pin = h.pin();
    render.linePointerAcquisition = null;
    frames(5);
    assert.equal(said(h), crateLine, 'one beat passing over the pot leaves the pin put');
    frames(7);
    assert.equal(said(h), shoot);
    assert.equal(h.pin(), pin);
    assert.equal(py(pin) + PIN.h / 2, 360 + pot.pos.z, 'the pin moved to the actual target');
    assert.equal(pin.children.filter(el => el.className === 'sf-teach-pin__key').length, 2);
    assert.equal(pin.dataset.pair, '');
    setPromptDevice('gamepad'); frames();
    assert.equal(said(h), 'RT Shoot to crack. LT Tow it.');
    setPromptDevice('touch'); frames();
    assert.equal(said(h), 'Gun Shoot to crack. Rope Tow it.');
    setPromptDevice('kbm');
    h.state.settings.controls.bindings = { tether: ['KeyQ'], fire: ['KeyJ'] };
    frames();
    assert.equal(said(h), 'J Shoot to crack. Q Tow it.');
    pot.hull -= CRUCIBLE_RUPTURE.primeDamage - 1;
    frames();
    assert.match(said(h), /Shoot to crack/);
    pot.hull--;
    frames(1);
    assert.equal(said(h), 'Q Tow. Slam hard. J Or keep firing.');
    aim.selected.status = 'blocked'; frames();
    assert.equal(said(h), 'Q — rope the crate.');
    aim.selected.status = 'ready';
    aim.validUntil = h.state.simTime - 1;
    frames(14);
    assert.equal(said(h), 'Q — rope the crate.', 'expired marks cannot advertise the pot');
    delete aim.validUntil;
    pot.occupantGeneration++;
    frames(14);
    assert.equal(said(h), 'Q — rope the crate.', 'an id alone cannot turn into a fresh catch');
    aim.selected.occupantGeneration++;
    h.state.settings.gameplay.tutorialHints = false; frames(14);
    assert.ok(quiet(h));
    h.state.settings.gameplay.tutorialHints = true;
    h.wave(2); frames(58);
    assert.ok(quiet(h), 'the ordinary crate invitation has already had a full read');
    assert.equal(h.lane.lesson().id, swarmRoundLesson(2).id);
  } finally { h.close(); }
});

test('the Foundry Crucible pin follows the submitted picture through a worker tick and clears with the mark', () => {
  const { h, pot, aim } = hotPot();
  try {
    const view = h.state.render;
    view.combatLine.acquisition = null;
    view.getSubmittedLineMark = () => ({ ...aim, submittedPicture: true, displayed: true, validUntil: 10 });
    h.wave(1); frames(36);
    assert.ok(quiet(h));
    for (let i = 0; i < 16; i++) {
      frames(1);
      if (!quiet(h)) assert.equal(said(h), 'LMB Shoot to crack. F Tow it.', 'no opening flash of crate text');
    }
    assert.ok(!quiet(h));
    pot.pos = { x: CRUCIBLE_RUPTURE.safeTow - 2, z: 0 }; frames(1);
    assert.equal(said(h), 'Blast too close. Back away before shooting.');
    view.combatLine.acquisition = aim;
    view.getSubmittedLineMark = () => null;
    frames();
    assert.equal(said(h), 'F — rope the crate.', 'a missing mark cannot borrow a worker pick');
  } finally { h.close(); }
});

test('Foundry Crucible on the Rope follows damage and actual blast clearance through the swing', () => {
  const { h, pot } = hotPot();
  try {
    h.wave(1);
    h.rope(pot.id); frames();
    assert.equal(said(h), 'LMB Crack it or tow a fire trail.', 'a real latch needs no hover or lead-in');
    pot.hull -= CRUCIBLE_RUPTURE.primeDamage;
    frames();
    assert.equal(said(h), 'LMB Keep firing or slam hard to burst.');
    pot.pos = { x: CRUCIBLE_RUPTURE.safeTow - 1, z: 0 };
    h.state.settings.controls.bindings = { reelOut: ['KeyU'] };
    frames(120);
    assert.equal(said(h), 'U Reel out. Back away from blast.', 'no turn-hard lesson in the blast');
    setPromptDevice('touch'); frames();
    assert.equal(said(h), 'Slide Rope down. Back away from blast.');
    pot.pos.x += 2; frames();
    assert.equal(said(h), 'Slide Rope down. Back away from blast.', 'no flicker on a bouncing line');
    pot.pos.x += 10; frames();
    assert.equal(said(h), 'Gun Keep firing or slam hard to burst.');
    pot.alive = false; frames(1);
    assert.ok(quiet(h), 'a spent pot loses the pin on this frame');
  } finally { h.close(); }
});

test('a moving Crucible teaches a real cut, keeps the same pin on a turn and yields to danger', () => {
  const { h, pot } = hotPot();
  try {
    Object.assign(pot, { mass: 54, physicsBody: { dynamic: true }, vel: { x: 1, z: 0 } });
    pot.data.masslineTetherable = true;
    h.state.settings.controls.bindings = { tether: ['KeyQ'] };
    h.wave(1);
    h.rope(pot.id); frames();
    assert.equal(said(h), 'LMB Crack it or tow a fire trail.');
    const pin = h.pin();
    pot.vel.z = CRUCIBLE_RUPTURE.closing;
    frames(1);
    assert.equal(h.pin(), pin);
    assert.equal(said(h), 'Q Throw it or keep trailing fire.');
    pot.vel.z = 37; frames(1);
    assert.equal(said(h), 'Q Throw it or keep trailing fire.');
    pot.hull -= CRUCIBLE_RUPTURE.primeDamage;
    frames(1);
    assert.equal(said(h), 'Q Throw it. Hard hits set it off.');
    setPromptDevice('gamepad'); frames();
    assert.equal(said(h), 'LT Throw it. Hard hits set it off.');
    setPromptDevice('touch'); frames();
    assert.equal(said(h), 'Rope Throw it. Hard hits set it off.');
    pot.pos = { x: CRUCIBLE_RUPTURE.safeTow - 1, z: 0 };
    frames(1);
    assert.equal(said(h), 'Slide Rope down. Back away from blast.');
    pot.pos.x += 10; pot.vel.z = 0; frames(1);
    assert.equal(said(h), 'Gun Keep firing or slam hard to burst.', 'a slack release would be a drop');
  } finally { h.close(); }
});

test('an experienced pilot gets no extra prompt at the Foundry Crucible', () => {
  const { h, pot } = hotPot();
  try {
    hauled(h); h.wave(1); frames(60); h.rope(pot.id); frames();
    assert.ok(quiet(h));
    assert.equal(h.lane.lesson(), null);
  } finally { h.close(); }
});

test('a rebound key, a pad and a phone each print their own seat in all seven Rope lines', () => {
  const rope = swarmRoundLesson(1);
  const say = (state) => ['lines', 'loose', 'then'].map((step) => swarmLessonLine(state, rope, step))
    .concat([SWARM_HAUL_LESSON, SWARM_SWING_LESSON, SWARM_WRECK_LESSON, SWARM_BOUNCE_LESSON].map((row) => swarmLessonLine(state, row)));
  const lines = (key, press = key) => [`${press} — rope the crate.`, `${press} — rope it.`, 'Swing it into them.', `${key} lets go.`,
    'Turn hard. It whips round.', `${press} — rope a wreck. Go again.`, `${key} lets go. Hits harder.`];
  const stock = { settings: { controls: { bindings: null }, gameplay: {} } };
  assert.deepEqual(say(stock), lines('F'));
  assert.deepEqual(say({ settings: { controls: { bindings: { tether: ['KeyQ'] } }, gameplay: {} } }), lines('Q'));
  setPromptDevice('gamepad');
  assert.deepEqual(say(stock), lines('LT'));
  setPromptDevice('touch');
  assert.deepEqual(say(stock), lines('Rope', 'Tap Rope'));
});

test('one successful latch retires the Rope key across runs, even before a ship sticks', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    h.wave(1);
    frames(48);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    h.rope(20);
    h.snapped(0);
    frames(48);
    assert.ok(quiet(h));
    h.again(1);
    frames(48);
    assert.equal(h.lane.lesson(), null);
  } finally { h.close(); }
});

test('a gun pilot gets one readable Rope hint, then the next round teaches something else', () => {
  const box = crate(20, 160, 0);
  const h = rig(1, [box, ...waspPack()]);
  try {
    h.wave(1);
    frames(65);
    assert.equal(words(h.pin()), 'F — rope the crate.');
    frames(140);
    assert.ok(quiet(h), 'the invitation expires even if the pilot ignores it');
    h.wave(2);
    frames(250);
    assert.equal(said(h), 'Drag RMB — box them.');
  } finally { h.close(); }
});

test('the crate invitation waits for a possible catch, even when the crate projects onto the screen', () => {
  const box = crate(20, 5000, 0);
  const h = rig(1, [box]);
  try {
    assert.deepEqual(swarmLessonSubject(h.state, swarmRoundLesson(1)), []);
    box.pos.x = 150;
    assert.deepEqual(swarmLessonSubject(h.state, swarmRoundLesson(1)), [20]);
  } finally { h.close(); }
});

test('an unread Rope hint can retry in round two without taking over round three', () => {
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
    assert.equal(h.lane.lesson().id, 'shove', 'one haul, and round 3 shows its own line');
  } finally { h.close(); }
});

function introducingDart() {
  const lead = dart(30, 120, 0);
  lead.data.dartLessonUntilTick = 240;
  lead.data.detonator = { triggerRange: 56 };
  const h = rig(3, [lead, rock(20, 40, 90)]);
  h.state.masslineAcquisition = { selected: { status: 'ready', targetId: 20 } };
  return h;
}

function nearTool(h, kind, pos) {
  const tool = { id: 21, type: 'prop', alive: true, occupantGeneration: 4, radius: kind.radius, pos,
    data: { hazardTotem: kind.id } };
  h.add(tool);
  h.state.entities.get(1).radius = 16;
  const { id, mechanic, kicker, title, line } = kind.hint;
  h.state.player.hints[id] = true; // maybeHint marks it before the bus call, even if the Rope holds the round
  h.bus.emit('swarm:teach', projectBridgeEvent('swarm:teach', {
    id, mechanic, kicker, title, line, entityId: tool.id, atSim: h.state.simTime,
  }).flat);
  return { tool, aim() {
    const selected = { status: 'ready', targetId: tool.id, occupantGeneration: tool.occupantGeneration, pointerPick: true };
    h.state.render = { combatLine: { managed: true, acquisition: { selected }, tether: null } };
  } };
}

test('Foundry tow hints wait for a catch and the Bell teaches cover instead of a swing', () => {
  assert.ok(!INDUCTION_CRUCIBLE.hint, 'no automatic card alongside the first pack and Crucible pin');
  const h = rig(2, [crate(20, -95, -12)]);
  try {
    h.wave(2);
    const { tool, aim } = nearTool(h, SHIELD_BELL, { x: 52, z: -84 });
    frames(48);
    assert.equal(h.lane.visibleId(), null);
    assert.equal(said(h), 'F — rope the crate.');
    aim(); frames(5);
    assert.equal(said(h), 'F — rope the crate.', 'one beat passing over it is not a choice');
    frames(7);
    assert.equal(said(h), 'F Tow the Bell for cover.');
    h.rope(tool.id); frames(1);
    assert.equal(said(h), 'LMB Shoot through the guards.');
    tool.pos = { x: SHIELD_BELL.charged.reachWu - 15, z: 0 };
    h.state.settings.controls.bindings = { reelIn: ['KeyU'] };
    frames();
    assert.equal(said(h), 'U Reel in until both guards show.', 'centre safe, rim exposed');
    setPromptDevice('touch'); frames();
    assert.equal(said(h), 'Slide Rope up until both guards show.');
    tool.pos.x -= 1;
    setPromptDevice('gamepad'); frames();
    assert.equal(said(h), 'RT Shoot through the guards.');
    frames(130);
    assert.ok(quiet(h), 'no turn-hard instruction for the portable shield after its read');
    assert.equal(h.lane.visibleId(), null);
  } finally { h.close(); }
});

test('Foundry tow hints pause on the broken Bell through recovery and spend only the remaining read', () => {
  const h = rig(2);
  try {
    h.wave(2);
    h.add({ id: 21, occupantGeneration: 3, data: { hazardTotem: SHIELD_BELL.id } });
    h.bus.emit('shieldPylon:overloaded', { pairId: 'bell_21' });
    const { tool } = nearTool(h, SHIELD_BELL, { x: 52, z: -84 });
    const pairId = `bell_${tool.id}`;
    const edge = (type, id = pairId) => h.bus.emit(type, projectBridgeEvent(type, {
      pairId: id, tick: h.state.tick, until: h.state.simTime + SHIELD_BELL.shield.pool.overloadS,
    }).flat);
    h.rope(tool.id); frames(32);
    const covered = 'LMB Shoot through the guards.';
    assert.equal(said(h), covered, 'the previous occupant of this slot cannot silence the new Bell');
    edge('shieldPylon:overloaded', 'bell_22');
    assert.equal(said(h), covered);
    edge('shieldPylon:overloaded');
    assert.ok(quiet(h), 'the cover promise disappears with the guards');
    edge('shieldPylon:recovered', 'bell_22');
    frames(Math.ceil(20 * (SHIELD_BELL.shield.pool.overloadS + SHIELD_BELL.shield.pool.recoverS)) + 1);
    assert.ok(quiet(h), 'neither a timer nor another Bell can put the pin back');
    tool.pos.x = SHIELD_BELL.charged.reachWu;
    h.state.settings.controls.bindings = { reelIn: ['KeyU'] };
    edge('shieldPylon:recovered'); frames(1);
    assert.equal(said(h), 'U Reel in until both guards show.');
    tool.pos.x = 52; frames(68);
    assert.equal(said(h), covered);
    frames(34);
    assert.ok(quiet(h), 'the time read before overload still counts');
  } finally { h.close(); }
});

test('Foundry tow hints never point the generic Rope at an offline Bell, even before its proximity call', () => {
  const h = rig(2);
  try {
    h.wave(2);
    h.bus.emit('shieldPylon:overloaded', { pairId: 'bell_21' });
    const { tool, aim } = nearTool(h, SHIELD_BELL, { x: 52, z: -84 });
    aim();
    h.state.masslineAcquisition = h.state.render.combatLine.acquisition;
    frames(50);
    assert.ok(quiet(h));
    h.bus.emit('shieldPylon:recovered', { pairId: `bell_${tool.id}` }); frames(12);
    assert.equal(said(h), 'F Tow the Bell for cover.');
    h.rope(tool.id); frames(1);
    h.bus.emit('shieldPylon:overloaded', { pairId: `bell_${tool.id}` });
    h.letGo(0); frames();
    h.bus.emit('shieldPylon:recovered', { pairId: `bell_${tool.id}` }); frames(12);
    assert.ok(quiet(h), 'a released lesson stays retired');
  } finally { h.close(); }
});

test('Foundry tow hints leave the first pack clear and a live Dart takes priority over the core', () => {
  const h = hauled(introducingDart());
  try {
    h.wave(3);
    const { tool, aim } = nearTool(h, GRAVITY_CORE, { x: 80, z: 69 });
    assert.equal(h.lane.visibleId(), null, 'no six-second card for a pilot who knows the Rope');
    aim(); frames(48);
    assert.equal(said(h), '2 — send them back.');
    h.state.entities.delete(30);
    setPromptDevice('gamepad'); frames(12);
    assert.equal(said(h), 'LT Tow the core past wrecks.');
    setPromptDevice('touch');
    h.rope(tool.id); frames(1);
    assert.equal(said(h), 'Gather wrecks. Tap Rope mid-swing to throw.');
    h.letGo(0); frames();
    assert.ok(quiet(h));
    assert.equal(h.lane.visibleId(), null);
  } finally { h.close(); }
});

test('Foundry tow hints respect opt-out, recycled slots and the box lesson for a pilot who flies past', () => {
  const h = hauled(rig(2, waspPack()));
  try {
    h.wave(2);
    const { tool, aim } = nearTool(h, SHIELD_BELL, { x: 52, z: -84 });
    assert.equal(h.lane.visibleId(), null);
    h.state.settings.gameplay.tutorialHints = false;
    aim(); frames(55);
    assert.ok(quiet(h));
    h.state.settings.gameplay.tutorialHints = true;
    tool.occupantGeneration++; aim(); frames(24);
    assert.ok(quiet(h), 'the old hint cannot direct a catch on the new body');
    frames(180);
    assert.equal(said(h), 'Drag RMB — box them.');
  } finally { h.close(); }
});

test('the first incoming Dart gets the live Shove key even for a pilot who cleared rounds 1 and 2 with guns', () => {
  const h = introducingDart();
  try {
    h.wave(3);
    frames(25);
    assert.ok(quiet(h), 'let the banner speak first');
    frames(13);
    assert.equal(said(h), '2 — send them back.');
    setPromptDevice('gamepad'); frames();
    assert.equal(said(h), 'B — send them back.');
    setPromptDevice('kbm');
    press('shove', 'hit')(h);
    assert.ok(quiet(h));
    frames(16);
    assert.ok(quiet(h), 'the player can watch the Dart before another order');
    frames(16);
    assert.equal(said(h), 'F — rope it.', 'resume the missing Rope lesson');
    h.again(3);
    frames(48);
    assert.equal(said(h), 'F — rope it.', 'a successful Shove is remembered');
  } finally { h.close(); }
});

test('a held rock still leaves Shove available, a Dart on the Rope keeps the swing instruction', () => {
  const h = introducingDart();
  try {
    h.wave(3);
    h.rope(20);
    frames(BANNER);
    assert.equal(said(h), '2 — send them back.');
    h.rope(30);
    frames(35);
    assert.equal(said(h), 'Swing it into them.');
    h.wave(4);
    frames(BANNER);
    assert.equal(h.lane.lesson()?.id, 'pull');
  } finally { h.close(); }
});

test('Shove yields when cooling, muted, out of time or too close to beat the fuse', () => {
  const h = introducingDart();
  const lead = h.state.entities.get(30);
  try {
    h.state.fields.cooldowns.repulsor = 99;
    h.wave(3); frames(48);
    assert.equal(said(h), 'F — rope it.');
    h.state.fields.cooldowns.repulsor = 0;
    h.state.settings.gameplay.tutorialHints = false;
    frames();
    assert.ok(quiet(h));
    h.state.settings.gameplay.tutorialHints = true;
    frames();
    assert.equal(said(h), '2 — send them back.');
    lead.pos.x = 65; frames(1);
    assert.notEqual(said(h), '2 — send them back.', 'at 150 WU/s the Dart beats the pressure front to its fuse');
    lead.pos.x = 56; frames();
    assert.ok(quiet(h), 'no fallback F on top of the explosion');
    frames(24);
    assert.equal(said(h), 'F — rope it.');
    lead.pos.x = 110; h.state.tick = 240; frames();
    assert.equal(said(h), 'F — rope it.');
    lead.alive = false; frames();
    assert.equal(said(h), 'F — rope it.');
  } finally { h.close(); }
});

test('a first haul during the warning leaves the Shove pin up and retires only the Rope', () => {
  const h = introducingDart();
  try {
    h.wave(3); frames(BANNER);
    h.grew(1); frames();
    assert.equal(said(h), '2 — send them back.');
    press('shove', 'hit')(h); frames(40);
    assert.ok(quiet(h));
    assert.equal(h.lane.lesson(), null);
  } finally { h.close(); }
});

test('the pin cannot follow a recycled Dart id between lesson beats', () => {
  const h = introducingDart();
  try {
    h.wave(3); frames(BANNER);
    assert.equal(said(h), '2 — send them back.');
    h.add({ ...h.state.entities.get(30), occupantGeneration: 2 });
    frames(1);
    assert.ok(quiet(h));
  } finally { h.close(); }
});

test('with no haul at all round 4 goes on without the Rope', () => {
  const h = rig(4, [crate(20, -95, -12), ...waspPack()]);
  try {
    h.wave(4);
    frames(BANNER - 12);
    assert.equal(h.lane.lesson().id, 'pull');
    assert.ok(quiet(h), 'the banner is still asking for eight aboard, and a lesson would take it down');
    frames(12);
    assert.equal(said(h), '1 — bunch them.');
  } finally { h.close(); }
});

test('the haul line makes the round’s own line and a lane card step aside, and both come back', () => {
  const h = rig(9, [rock(20, -95, -12), hostile(30, 'tether_control_raider', 300, 0)]);
  try {
    // A swing that hits files a throw on the profile. This pilot has done that, and has never let go.
    const meta = loadCrucibleMeta(); meta.verbsDone.throw = 5; meta.toolsSeen.haul = 1; saveCrucibleMeta(meta);
    h.wave(9);
    frames(BANNER);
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
    h.bus.emit('swarm:targetLocked', { targetId: 30, wave: 9 });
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

// ── the pilot who gets stuck: three more, and he who does not never sees them ─────────────────────

test('five seconds of swinging with nothing hit: "Turn hard. It whips round.", until something sticks', () => {
  const h = rig(1, [crate(20, -95, -12)]);
  try {
    h.wave(1);
    h.rope(20);
    frames(80);
    assert.equal(words(h.pin()), 'Swing it into them.', 'four seconds');
    h.state.render = null;
    frames(10);
    assert.equal(h.pin().hidden, true, 'he let go of it, and knows which key takes it back');
    h.rope(20);
    frames(90);
    assert.equal(words(h.pin()), 'Swing it into them.', 'the count starts again with the next thing he takes');
    frames(20);
    assert.equal(words(h.pin()), 'Turn hard. It whips round.');
    assert.equal(px(h.pin()) + PIN.w, 640 - 95 - 30, 'beside the crate, where the line before it stood');
    h.state.render = null;
    frames(10);
    assert.equal(h.pin().hidden, true, 'nothing on the Rope, nothing to turn with');
    h.wave(2);
    h.rope(20);
    frames(8);
    assert.equal(words(h.pin()), 'Turn hard. It whips round.', 'in the next round he is still the pilot who has not hit anything');
    h.grew(1);
    assert.equal(h.pin().hidden, true, 'gone with the first ship that sticks');
    frames(200);
    assert.equal(h.pin().hidden, true);
    h.again(1);
    h.rope(20);
    frames(200);
    assert.ok(quiet(h), 'and for good');
  } finally { h.close(); }
});

test('"Turn hard" belongs to the rounds that teach the Rope', () => {
  const h = rig(3, [crate(20, -95, -12)]);
  try {
    h.wave(3);
    h.rope(20);
    frames(110);
    assert.equal(words(h.pin()), 'Turn hard. It whips round.');
    h.wave(4);
    frames(200);
    assert.equal(h.pin().hidden, true);
    assert.equal(h.lane.lesson()?.id, 'pull');
  } finally { h.close(); }
});

test('the first haul let go: "F — rope a wreck. Go again." beside a dead ship lying loose, until one is on the Rope', () => {
  const h = rig(1, [crate(20, -95, -12), deadShip(40, 150, 60), deadShip(41, 320, -60),
    { ...deadShip(42, 30, 40), collides: false }, // aboard something
    deadShip(43, 40, 30, { fracturePiece: 'seam' }), deadShip(44, 30, 50, { fracturePiece: undefined, collisionTearOff: true }),
    { ...rock(45, 50, 20), type: 'wreck' }]); // the room's own scrap
  try {
    h.wave(1);
    h.rope(20);
    h.grew(1); h.grew(2);
    frames(20);
    h.letGo(2);
    frames(20);
    assert.equal(said(h), '', 'the throw is still in the air');
    h.burst(2);
    frames(4);
    assert.equal(words(h.pin()), 'F — rope a wreck. Go again.');
    assert.equal(py(h.pin()) + PIN.h / 2, 360 + 60, 'the nearest ship, not a chip of one, one aboard or the room’s scrap');
    assert.equal(px(h.pin()), 640 + 150 + 30);
    h.state.entities.get(41).pos.x = 60;
    frames(80);
    assert.equal(px(h.pin()), 640 + 150 + 30, 'and it stays by that one');
    h.rope(20);
    assert.equal(h.pin().hidden, true, 'with something on the Rope F lets go: gone at once');
    frames(40);
    assert.equal(h.pin().hidden, true);
    h.state.render = null;
    frames(10);
    assert.equal(words(h.pin()), 'F — rope a wreck. Go again.');
    h.rope(41);
    assert.equal(h.pin().hidden, true);
    assert.equal(loadCrucibleMeta().toolsSeen.wreckRope, 1);
    h.grew(1); h.letGo(1); h.burst(1);
    frames(40);
    assert.equal(h.pin().hidden, true, 'once a run');
    h.again(1);
    h.rope(20); h.grew(1); h.letGo(1); h.burst(1);
    frames(40);
    assert.ok(quiet(h), 'and never again on this profile');
  } finally { h.close(); }
});

test('no wreck on the glass, no line; the next ship that sticks ends it, and it is not said twice', () => {
  const h = rig(2, [crate(20, -95, -12), deadShip(40, 2000, 0)]);
  try {
    h.wave(2);
    h.rope(20);
    h.grew(1);
    h.snapped(1);
    frames(40);
    assert.ok(quiet(h), 'the wreck is off the glass');
    h.state.entities.get(40).pos.x = 200;
    frames();
    assert.equal(words(h.pin()), 'F — rope a wreck. Go again.', 'a Rope that snapped loses a haul too');
    h.state.entities.get(1).alive = false;
    frames();
    assert.equal(h.pin().hidden, true, 'not to a dead pilot');
    h.state.entities.get(1).alive = true;
    frames();
    assert.equal(h.pin().hidden, false);
    h.grew(1);
    assert.equal(h.pin().hidden, true, 'he has gone again without it');
    h.snapped(1);
    frames(40);
    assert.equal(h.pin().hidden, true);
    assert.equal(loadCrucibleMeta().toolsSeen.wreckRope, undefined, 'it was never done: his next run may say it');
    h.again(2);
    h.rope(20); h.grew(1); h.snapped(1);
    frames(10);
    assert.equal(words(h.pin()), 'F — rope a wreck. Go again.');
    h.wave(4);
    frames(10);
    assert.notEqual(h.lane.lesson()?.id, 'wreck', 'round 4 is past it');
  } finally { h.close(); }
});

test('a haul put down as the run ends says nothing, and neither does one lost from round 4 on', () => {
  for (const wave of [1, 4]) {
    const h = rig(wave, [crate(20, -95, -12), deadShip(40, 150, 60)]);
    try {
      h.wave(wave);
      h.rope(20); h.grew(1);
      if (wave === 1) h.bus.emit('run:ended', {});
      h.snapped(1);
      frames(40);
      assert.ok(quiet(h), `round ${wave}`);
    } finally { h.close(); }
  }
});

test('the word of the burst has its moment before "rope a wreck", and no card slips in', () => {
  const h = rig(1, [crate(20, -95, -12), deadShip(40, 150, 60)]);
  try {
    h.wave(1);
    h.rope(20);
    h.grew(1); h.grew(2); h.grew(3);
    h.letGo(3);
    h.burst(3, 2);
    h.lane.offer({ id: 'swarm:teach:test', kicker: 'New contact', line: 'Hook it.' });
    frames(20);
    assert.equal(said(h), '');
    assert.equal(h.lane.visibleId(), null);
    frames(10);
    assert.equal(said(h), 'F — rope a wreck. Go again.');
    h.rope(40);
    frames(1);
    assert.equal(h.lane.visibleId(), 'swarm:teach:test');
  } finally { h.close(); }
});

test('"rope a wreck" is one read of six seconds however he plays on, and then the glass is free', () => {
  // An old hand, whose profile has never been told of wrecks, and a first throw that hits.
  const h = rig(1, [crate(20, -95, -12), deadShip(40, 150, 60), deadShip(41, -150, 90),
    ...[10, 11, 12].map(id => hostile(id, 'wasp_swarmer', 200, id))]);
  try {
    const meta = loadCrucibleMeta(); meta.verbsDone.rope = 900; Object.assign(meta.toolsSeen, { haul: 1, letGo: 1 }); saveCrucibleMeta(meta);
    const wreckLine = 'F — rope a wreck. Go again.';
    let read = 0;
    const count = (n) => { for (let i = 0; i < n; i++) { frames(1); if (said(h) === wreckLine) read++; } };
    h.wave(1);
    h.rope(20);
    h.grew(1); h.grew(2); h.grew(3);
    h.letGo(3);
    h.burst(3, 2);
    count(80);
    assert.ok(read > 40 && read < 80, `first the burst's own word, then ${read} frames of the line`);
    h.rope(20);
    const before = read;
    count(100);
    assert.equal(read, before, 'something on the Rope: off the glass, and not being read');
    h.state.render = null;
    count(10);
    assert.equal(said(h), wreckLine, 'he let go of it: the rest of the read');
    count(600);
    assert.ok(read >= 115 && read <= 130, `six seconds in all, at twenty frames a second: ${read}`);
    assert.equal(said(h), '', 'the Rope left empty does not bring it back');
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    assert.equal(h.lane.visibleId(), 'swarm:teach:test');
    h.lane.retire('swarm:teach:test');
    h.wave(2);
    count(260);
    assert.equal(said(h), 'Drag RMB — box them.', 'and round 2 teaches its own tool');
  } finally { h.close(); }
});

test('a round does not open on "rope a wreck"; never read, it waits for the next haul he loses', () => {
  for (const read of [true, false]) {
    const h = rig(1, [crate(20, -95, -12), deadShip(40, read ? 150 : 2000, 60),
      ...[10, 11, 12].map(id => hostile(id, 'wasp_swarmer', 200, id))]);
    try {
      const lose = () => { h.rope(20); h.grew(1); h.snapped(1); frames(10); };
      h.wave(1);
      lose();
      assert.equal(said(h), read ? 'F — rope a wreck. Go again.' : '', 'the round ends just here');
      h.state.entities.get(40).pos.x = 150;
      h.wave(2);
      for (let i = 0; i < 260; i++) { assert.doesNotMatch(said(h), /wreck/); frames(1); }
      assert.equal(said(h), 'Drag RMB — box them.');
      lose();
      const line = read ? 'Drag RMB — box them.' : 'F — rope a wreck. Go again.';
      assert.equal(said(h), line);
      h.state.player.telekinesis = { phase: 'aim', boxes: [{}] };
      frames();
      assert.equal(said(h), 'LMB Click to throw. Backspace Cancel.', 'time almost stops in a cast: the words are for that');
      h.state.player.telekinesis = null;
      frames(4);
      assert.equal(said(h), line);
    } finally { h.close(); }
  }
});

/** Round 3, the crate on the Rope, a Wasp near the Reaver's side; the haul of three has just met the Reaver. */
function bounced(known = {}) {
  const h = rig(3, [crate(20, -95, -12), { ...hostile(30, 'reaver_pirate', 250, 90), radius: 18, mass: 60 },
    { ...hostile(31, 'wasp_swarmer', 222, 60), radius: 12, mass: 16 }]);
  const meta = loadCrucibleMeta(); Object.assign(meta.toolsSeen, { haul: 1, ...known }); saveCrucibleMeta(meta);
  h.wave(3);
  h.rope(20);
  h.grew(1); h.grew(2); h.grew(3);
  frames(24);
  h.shed(3, 'ship', { x: 233, z: 84 });
  return h;
}

test('a haul bounces off the Reaver: nothing until three are aboard again, then "F lets go. Hits harder." beside it', () => {
  for (const known of [{}, { letGo: 1 }]) { // a pilot who has never let go, and one who has
    const h = bounced(known);
    try {
      frames(40);
      assert.doesNotMatch(said(h), /lets go/, 'the crate is bare');
      h.grew(1); h.grew(2);
      frames(40);
      assert.doesNotMatch(said(h), /lets go/, 'two would only bounce again');
      h.grew(3);
      frames(24);
      assert.equal(words(h.pin()), 'F lets go. Hits harder.', 'in the place of "F lets go."');
      assert.equal(px(h.pin()), 640 + 250 + 30, 'beside the ship it bounced off, not the Wasp and not the haul');
      assert.equal(py(h.pin()) + PIN.h / 2, 360 + 90);
      h.shed(1, 'wall');
      assert.doesNotMatch(said(h), /Hits harder/, 'two again: not now');
      h.grew(3);
      frames(24);
      assert.equal(words(h.pin()), 'F lets go. Hits harder.');
      h.letGo(3);
      assert.doesNotMatch(said(h), /lets go/);
      assert.equal(loadCrucibleMeta().toolsSeen.throwBack, 1);
      h.again(3);
      h.rope(20); h.grew(1); h.grew(2); h.grew(3); h.shed(3, 'ship', { x: 233, z: 84 }); h.grew(1); h.grew(2); h.grew(3);
      frames(40);
      assert.doesNotMatch(said(h), /lets go/, 'learned for good');
    } finally { h.close(); }
  }
});

test('letting go of one or two after the bounce is not doing it: the line is still to come', () => {
  const h = bounced({ letGo: 1 });
  try {
    const three = () => { h.rope(20); h.grew(1); h.grew(2); h.grew(3); };
    h.rope(20); h.grew(1);
    h.letGo(1); h.burst(1);
    assert.equal(loadCrucibleMeta().toolsSeen.throwBack, undefined);
    three();
    frames(24);
    assert.equal(said(h), 'F lets go. Hits harder.');
    h.shed(1, 'wall');
    h.letGo(2); h.burst(2);
    assert.equal(loadCrucibleMeta().toolsSeen.throwBack, undefined, 'nor with the line read');
    h.again(3);
    three(); h.shed(3, 'ship', { x: 233, z: 84 }); three();
    frames(24);
    assert.equal(said(h), 'F lets go. Hits harder.', 'and the next run may say it');
    h.letGo(3);
    assert.equal(loadCrucibleMeta().toolsSeen.throwBack, 1);
    h.burst(3); three();
    frames(40);
    assert.doesNotMatch(said(h), /lets go/);
  } finally { h.close(); }
});

test('when the ship it bounced off dies the line goes for good, and "F lets go." has its turn', () => {
  const h = bounced();
  try {
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go. Hits harder.');
    h.state.entities.get(30).alive = false;
    frames(6);
    assert.equal(words(h.pin()), 'F lets go.');
    h.add({ ...hostile(32, 'reaver_pirate', 250, 90), radius: 18, mass: 60 });
    h.shed(3, 'ship', { x: 233, z: 84 });
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(words(h.pin()), 'F lets go.', 'once a run');
  } finally { h.close(); }
});

test('a haul that would only burst on that ship is not told to let go at it, and a wall is not a ship', () => {
  const h = bounced({ letGo: 1 });
  try {
    const told = (strength) => { h.state.lineProgression = { presentationHold: { targetId: 20, strength } }; };
    told(58);
    h.grew(1); h.grew(2); h.grew(3);
    frames(40);
    assert.doesNotMatch(said(h), /lets go/, 'a Reaver weighs 60');
    told(72);
    h.grew(4);
    frames(8);
    assert.equal(words(h.pin()), 'F lets go. Hits harder.');
  } finally { h.close(); }
  const g = rig(3, [crate(20, -95, -12), { ...hostile(30, 'reaver_pirate', 250, 90), radius: 18, mass: 60 }]);
  try {
    g.wave(3);
    g.rope(20); g.grew(1); g.grew(2); g.grew(3); g.shed(3, 'wall', { x: 233, z: 84 }); g.grew(1); g.grew(2); g.grew(3);
    frames(24);
    assert.equal(words(g.pin()), 'F lets go.');
    g.letGo(3);
    assert.equal(loadCrucibleMeta().toolsSeen.throwBack, undefined);
  } finally { g.close(); }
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

test('in chase the release prompt clears the projected haul when world X points into the picture', () => {
  const chase = { worldToScreen(v, out = {}) {
    out.x = 640 + v.z * 2; out.y = 360 - v.y * 2; out.onScreen = true; return out;
  } };
  const load = crate(20, 12, -95);
  load.pos.y = 12;
  const h = rig(1, [load], chase);
  try {
    h.state.render = { camera: { matrixWorld: { elements: [0, 0, 1] } } };
    h.wave(1);
    frames(48);
    h.grew(1); h.grew(2); h.grew(3);
    frames(24);
    assert.equal(said(h), 'F lets go.');
    assert.equal(px(h.pin()) + PIN.w, 640 - 190 - 80 - 30);
    assert.equal(py(h.pin()) + PIN.h / 2, 360 - 24);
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
    for (const id of [22, 23, null, 21]) { aim(id); frames(5); assert.equal(at(), 21, 'a glance leaves the words still'); }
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
    frames(400);
    assert.ok(quiet(h), 'changing the aim cannot restart the invitation');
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
    // He lets go, the haul bursts, and the words stand by a ship he can rope.
    let bursts = 0;
    bus.on('haul:burst', () => { bursts++; });
    state.input.actions.tetherFire = true;
    step();
    state.input.actions.tetherFire = false;
    for (let i = 0; i < 300 && !bursts; i++) { step(); if (!bursts) assert.equal(line(), '', 'nothing while it flies'); }
    assert.equal(bursts, 1);
    for (let i = 0; i < 300 && !line(); i++) step();
    assert.equal(line(), 'F — rope a wreck. Go again.');
    const pin = env.doc.getElementById(LESSON_PIN_ID);
    const beside = (e) => Math.abs(px(pin) + PIN.w / 2 - 640 - e.pos.x + player.pos.x) < PIN.w / 2 + 60
      && Math.abs(py(pin) + PIN.h / 2 - 360 - e.pos.z + player.pos.z) < 60;
    const wreck = state.entityList.find((e) => e.type === 'wreck' && e.alive !== false && beside(e));
    assert.ok(wreck && !wreck._haul, 'beside a real one');
    const take = () => {
      state.input.tetherPointer = { x: wreck.pos.x, z: wreck.pos.z, active: true, screenX: 545, screenY: 348 };
      state.input.actions.tetherFire = true;
      step();
      state.input.actions.tetherFire = false;
      state.input.tetherPointer = null;
      step();
    };
    // He flies up to it from where he is: from any other side a machine may stand on the line.
    const off = Math.hypot(player.pos.x - wreck.pos.x, player.pos.z - wreck.pos.z), near = Math.min(1, 100 / off);
    player.pos.x = wreck.pos.x + (player.pos.x - wreck.pos.x) * near;
    player.pos.z = wreck.pos.z + (player.pos.z - wreck.pos.z) * near;
    take();
    assert.equal(state.entities.get(state.player.tether.targetId)?.type, 'wreck', 'F takes it');
    assert.equal(line(), '');
    assert.equal(loadCrucibleMeta().toolsSeen.wreckRope, 1);
  } finally {
    lane.destroy(); runtime.dispose(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore();
  }
});

test('the real round 3: five seconds with no hit, then a haul of three meets the Reaver, and is let go at it', { timeout: 240_000 }, async (t) => {
  resetSwarmTeachingSession();
  useCrucibleMetaStorage(memoryStorage());
  const env = installDom();
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 3, hullId: 'ship_kestrel' });
  player.hull = player.hullMax = 1e6;
  // The whole room on the glass.
  const camera = { worldToScreen(v, out = {}) {
    out.x = 640 + (v.x - player.pos.x) / 3; out.y = 360 + (v.z - player.pos.z) / 3; out.onScreen = true; return out;
  } };
  const lane = mountSwarmTeaching({ bus, state, helpers: camera, ttlMs: 60000 });
  const pin = () => env.doc.getElementById(LESSON_PIN_ID);
  const line = () => (pin() && !pin().hidden ? words(pin()) : '');
  const step = (n = 1) => { for (let i = 0; i < n; i++) {
    // The ship it bounced off stands back, or the haul breaks it on the way to three aboard.
    if (reaver && reaver.alive !== false) { reaver.pos.x = player.pos.x + 260; reaver.pos.z = player.pos.z; }
    runtime.step(DT); clock += 1000 / 60; pumpUiFrame(clock);
    assert.ok(!line() || lane.visibleId() == null, 'never two lines at once');
  } };
  // The ship a haul bounced off, by the solver's own contact: the lesson has only a point on the floor.
  let ball = null, touched = null, reaver = null, at = null;
  bus.on('physics:impact', (p) => {
    const other = ball && (p.aId === ball.id ? p.bId : p.bId === ball.id ? p.aId : null);
    if (other != null && state.entities.get(other)?.type === 'ship') touched = state.entities.get(other);
  });
  bus.on('haul:shed', (p) => {
    if (p.cause !== 'ship' || (reaver && reaver.alive !== false)) return;
    reaver = touched; at = p;
  });
  const far = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  const push = (body, to, speed) => {
    const d = far(to, body) || 1;
    queuePhysicsImpulse(body, { x: (speed * (to.pos.x - body.pos.x) / d - body.vel.x) * body.mass, z: (speed * (to.pos.z - body.pos.z) / d - body.vel.z) * body.mass });
  };
  try {
    bus.emit('run:waveStarted', { wave: 3 });
    ball = runtime.spawn({ type: 'asteroid', pos: { x: player.pos.x + 90, z: player.pos.z }, vel: { x: 0, z: 0 }, radius: 9, mass: 24,
      hull: 1e6, hullMax: 1e6, physicsBody: { mass: 24, dynamic: true }, data: { typeId: 'ast_common_rock' } });
    step();
    state.input.tetherPointer = { x: ball.pos.x, z: ball.pos.z, active: true, screenX: 545, screenY: 348 };
    state.input.actions.tetherFire = true;
    step();
    state.input.actions.tetherFire = false;
    state.input.tetherPointer = null;
    assert.equal(state.player.tether.targetId, ball.id, 'F takes it');
    step(30);
    assert.equal(line(), 'Swing it into them.');
    for (let i = 0; i < 320 && line() !== 'Turn hard. It whips round.'; i++) { step(); assert.equal(state.haul.ships.length, 0); }
    assert.equal(line(), 'Turn hard. It whips round.');
    // One flies up on the clear floor by the pilot, across the Rope from the ball, and is swung into. If the
    // room gets it first, there comes another.
    const meet = (kind, met) => {
      let ship = null;
      for (let i = 0; i < 1500 && !met(); i++) {
        if (!ship || ship.alive === false || i % 200 === 199) {
          if (ship) ship.alive = false;
          const x = ball.pos.x - player.pos.x, z = ball.pos.z - player.pos.z, d = Math.hypot(x, z) || 1;
          const spec = makeEnemySpawnSpec(kind, 1, { x: player.pos.x + (x - 0.9 * z) / d * 80, z: player.pos.z + (z + 0.9 * x) / d * 80 });
          Object.assign(spec.data, { runCohort: 'survival', runWave: 3 });
          Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
          ship = runtime.spawn(spec);
        }
        if (i % 3 === 0) push(ball, ship, 150);
        step();
      }
      assert.ok(met(), kind);
    };
    const gather = () => {
      for (let n = state.haul.ships.length; n < 3; n = state.haul.ships.length) {
        meet('wasp_swarmer', () => state.haul.ships.length > n);
        if (state.haul.ships.length < 3) assert.doesNotMatch(line(), /Hits harder/);
      }
    };
    gather();
    assert.notEqual(line(), 'Turn hard. It whips round.');
    // The room fights on: when it breaks that Reaver before three are aboard again, he meets another.
    for (let n = 0; n < 6 && !/Hits harder/.test(line()); n++) {
      gather();
      meet('reaver_pirate', () => !!reaver && reaver.alive !== false);
      t.diagnostic(`a knock took ${at.count} off, ${Math.hypot(reaver.pos.x - at.x, reaver.pos.z - at.z).toFixed(0)} WU from the middle of a ${reaver.data.lootTableId} of ${reaver.mass}`);
      gather();
      for (let i = 0; i < 90 && !/Hits harder/.test(line()); i++) step();
    }
    assert.equal(line(), 'F lets go. Hits harder.');
    const mark = camera.worldToScreen(reaver.pos);
    assert.ok(Math.abs(px(pin()) + PIN.w / 2 - mark.x) < PIN.w / 2 + 60 && Math.abs(py(pin()) + PIN.h / 2 - mark.y) < 60, 'beside the ship it met');
    state.input.actions.tetherFire = true;
    step();
    state.input.actions.tetherFire = false;
    step();
    assert.doesNotMatch(line(), /lets go/);
    assert.equal(loadCrucibleMeta().toolsSeen.throwBack, 1);
  } finally {
    lane.destroy(); runtime.dispose(); resetSwarmTeachingSession(); useCrucibleMetaStorage(null); env.restore();
  }
});

test('round 9: the lock lesson waits for a Tether Raider on screen and clears on the lock', () => {
  const h = rig(9, [hostile(30, 'tether_control_raider', 2000, 0)]);
  try {
    h.bus.emit('run:waveStarted', { wave: 9 });
    frames(BANNER);
    assert.ok(!h.pin() || h.pin().hidden, 'an off-screen Raider is not on screen');
    h.state.entities.get(30).pos.x = 300;
    frames();
    assert.equal(words(h.pin()), 'Tab — your guns lead it.');
    h.bus.emit('swarm:targetLocked', { targetId: 30, wave: 9 });
    assert.equal(h.pin().hidden, true);
  } finally { h.close(); }
});

test('a power lesson never asks for a cooling key, and a lane card waits while the lesson speaks', () => {
  const h = hauled(rig(3, [hostile(40, 'detonator_dart', 120, 0)]));
  try {
    h.state.fields.cooldowns.repulsor = 99;
    h.bus.emit('run:waveStarted', { wave: 3 });
    frames(BANNER);
    assert.ok(!h.pin() || h.pin().hidden, 'Shove is recharging: say nothing');
    h.state.fields.cooldowns.repulsor = 0;
    frames();
    assert.equal(words(h.pin()), '2 — send them back.');
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    assert.equal(h.lane.visibleId(), null, 'one instruction at a time: the card waits');
    press('shove', 'hit')(h);
    assert.equal(h.pin().hidden, true);
    assert.equal(h.lane.visibleId(), 'swarm:teach:test', 'the card seats once the lesson is done');
  } finally { h.close(); }
});

test('a lane card already on the glass finishes its read before the lesson speaks', () => {
  const h = rig(9, [hostile(30, 'tether_control_raider', 300, 0)]);
  try {
    assert.equal(h.lane.offer({ id: 'swarm:teach:test', mechanic: 'line', kicker: 'New contact', line: 'Hook it.' }), 'shown');
    h.bus.emit('run:waveStarted', { wave: 9 });
    frames(BANNER);
    assert.equal(h.lane.visibleId(), 'swarm:teach:test');
    assert.ok(!h.pin() || h.pin().hidden, 'never two instructions at once');
    h.lane.retire('swarm:teach:test');
    frames();
    assert.equal(words(h.pin()), 'Tab — your guns lead it.');
  } finally { h.close(); }
});

test('a tool pressed for the first time still gets its card: the press that raised it does not count against it', () => {
  const h = rig(5);
  const card = { id: 'swarm:power:shove', mechanic: 'power:shove', kicker: 'Shove', line: 'Blasts.' };
  try {
    h.wave(5);
    press('shove', 'hit')(h);
    assert.equal(loadCrucibleMeta().verbsDone.shove, 1);
    resetSwarmTeachingSession();
    assert.equal(h.lane.offer(card), 'shown');
    h.lane.retire(card.id);
    press('shove', 'hit')(h);
    resetSwarmTeachingSession();
    assert.equal(h.lane.offer(card), 'spent', 'the second time he knows it');
  } finally { h.close(); }
});

test('round 3: no word about Shove until the Dart is nearly in its reach, and one that reaches nobody teaches nothing', () => {
  const h = hauled(rig(3, [dart(30, 400, 0)]));
  try {
    h.wave(3);
    frames(BANNER);
    assert.ok(quiet(h), 'on the glass, and far out of a Shove’s reach');
    const body = h.state.entities.get(30);
    body.pos.x = 220; body.vel.x = 150;
    frames();
    assert.ok(quiet(h), 'just out of reach and going away');
    body.vel.x = -150;
    frames();
    assert.equal(said(h), '2 — send them back.', 'by the time that is read it is in reach');
    press('shove', 'miss')(h);
    h.state.fields.cooldowns.repulsor = h.state.simTime + 8;
    frames();
    assert.ok(quiet(h), 'the key is cooling');
    assert.equal(loadCrucibleMeta().verbsDone.shove, 0, 'and he has not done it');
    h.state.fields.cooldowns.repulsor = 0;
    frames();
    assert.equal(said(h), '2 — send them back.', 'so it is said again');
    press('shove', 'hit')(h);
    frames(40);
    assert.ok(quiet(h));
    assert.equal(loadCrucibleMeta().verbsDone.shove, 1);
  } finally { h.close(); }
});

test('round 7: a Lancer past the Pin’s reach is not the moment; a post in its place counts as using it', () => {
  const h = hauled(rig(7, [hostile(30, 'lancer_sniper', 500, 0)]));
  try {
    h.wave(7);
    frames(BANNER);
    assert.ok(quiet(h), 'a press now plants a post and stakes nobody');
    h.state.entities.get(30).pos.x = 300;
    frames();
    assert.equal(said(h), '3 — stake one.');
    press('pin', 'miss')(h);
    assert.equal(loadCrucibleMeta().verbsDone.pin, 0, 'its mark died first');
    press('pin', 'post')(h);
    assert.ok(quiet(h));
    assert.equal(loadCrucibleMeta().verbsDone.pin, 1);
  } finally { h.close(); }
});

test('round 4: the words move off a haul that stays under them, and one swinging past does not make them hop', () => {
  const h = hauled(rig(4, [crate(20, 300, 60), hostile(30, 'wasp_swarmer', 180, 60), hostile(31, 'wasp_swarmer', 220, 60), hostile(32, 'wasp_swarmer', 200, 60)]));
  const ball = h.state.entities.get(20).pos;
  try {
    h.wave(4);
    h.rope(20);
    // What the page is told of it (simReadModel.js).
    h.state.lineProgression = { presentationHold: { targetId: 20, lumpRadius: 50 } };
    frames(BANNER);
    assert.equal(said(h), '1 — bunch them.');
    assert.equal(h.pin().dataset.side, 'left', 'the haul is where the words would have stood');
    assert.equal(over(h.pin(), 640 + 300, 360 + 60, 50), false);
    for (let turn = 0; turn < 4; turn++) {
      ball.x = 100; frames(5); // a quarter of a second on them
      assert.equal(h.pin().dataset.side, 'left', 'the words stay for a haul that is only passing');
      ball.x = 300; frames(10);
      assert.equal(h.pin().dataset.side, 'left');
    }
    ball.x = 100; frames(12);
    assert.equal(h.pin().dataset.side, 'right', 'this one has stopped on them');
    assert.equal(over(h.pin(), 640 + 100, 360 + 60, 50), false);
  } finally { h.close(); }
});

test('a drop, a card, a cook-off or somebody else’s tool never takes a line away or files the verb', () => {
  const h = hauled(rig(6, [hostile(30, 'bruiser_brawler', 200, 0)]));
  try {
    h.wave(6);
    frames(BANNER);
    assert.equal(said(h), '4 — stick it. Press again.');
    // BIG BANG's own Shove, an echo of a Pull: fields with no press behind them.
    h.bus.emit('fields:deployed', { kind: 'repulsor', sourceId: 1, fieldId: 'f1' });
    h.bus.emit('fields:deployed', { kind: 'well', sourceId: 1, fieldId: 'f2' });
    for (const trigger of ['chain_reactor', 'shield_break', 'battering_ram', 'pierce_spent', 'firestorm', 'pilot_combo',
      'sympathetic', 'light_cookoff', 'detonator_dart']) h.bus.emit('charge:detonated', { ownerId: 1, trigger, hits: [] });
    h.bus.emit('charge:detonated', { ownerId: 77, trigger: 'proximity', hits: [] });
    h.bus.emit('presentation:powerOutcome', { ownerId: 77, power: 'pin', accepted: true });
    frames(1);
    assert.equal(said(h), '4 — stick it. Press again.');
    const { bomb, shove, pull, pin } = loadCrucibleMeta().verbsDone;
    assert.deepEqual({ bomb, shove, pull, pin }, { bomb: 0, shove: 0, pull: 0, pin: 0 });
    h.bus.emit('charge:detonated', { ownerId: 1, trigger: 'manual', hits: [] });
    assert.ok(quiet(h));
    assert.equal(loadCrucibleMeta().verbsDone.bomb, 1);
  } finally { h.close(); }
});

test('what ends each power’s line survives the trip from the simulation to the page', () => {
  const h = hauled(rig(3));
  try {
    for (const [power, result] of [['shove', 'hit'], ['pull', 'captured'], ['pull', 'deployed'], ['pin', 'staked'], ['pin', 'post']]) {
      let sent = null;
      const off = h.bus.on('presentation:powerOutcome', (p) => { sent = projectBridgeEvent('presentation:powerOutcome', p); });
      press(power, result)(h);
      off();
      assert.equal(sent.dropped, false);
      assert.deepEqual([sent.flat.power, sent.flat.accepted, sent.flat.ownerId], [power, true, 1]);
    }
  } finally { h.close(); }
});

test('a paid kill teaches automatic Scrap once, including when followed by a physical chip', () => {
  const h = rig(1);
  try {
    const paid = { playerId: 1, wallet: 'run', credits: 7, xp: 2, victimId: 41, count: 1, tier: 1 };
    for (const wrong of [{ playerId: 77 }, { wallet: 'adventure' }, { credits: 0 }]) {
      h.bus.emit('combat:rewardPaid', { ...paid, ...wrong });
      assert.equal(h.lane.visibleId(), null);
    }
    h.bus.emit('combat:rewardPaid', paid);
    assert.equal(h.lane.visibleId(), 'swarm:fact:scrap');
    const card = h.lane.laneEl().firstChild;
    assert.match(card.children.find(child => child.className === 'sf-teach__line').textContent, /Kills pay Scrap automatically/);
    h.lane.retire('swarm:fact:scrap');
    h.bus.emit('combat:rewardPaid', { ...paid, victimId: 42 });
    h.bus.emit('pickup:collected', { kind: 'credit_chip', collectorId: 1, amount: 5 });
    assert.equal(h.lane.visibleId(), null);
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
