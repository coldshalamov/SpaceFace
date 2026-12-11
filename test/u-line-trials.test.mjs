// fh2-u-line-trials — three swing-only timed courses on the race board.
// A trial flies its level's authored circuit through the level's practice
// contract as a solo time trial, so the launch, timing and medal record are
// the ordinary circuit path. The trial-specific content is the anchors: Pin
// posts planted just inside the sharp turns, and medal times that are the
// course's own record standards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { courseForLevel, medalForCourseTime, practiceContractForLevel, raceLevelById, racingOfferFor } from '../src/data/raceLevels.js';
import { LINE_TRIALS, lineTrialById, medalForLineTrialTime } from '../src/data/lineTrials.js';
import { awardCourseMedal, readRacingCareer } from '../src/systems/racingCareer.js';
import { raceBoardScreen } from '../src/ui/screens/raceBoard.js';
import { takeRacingLaunch } from '../src/ui/racingLaunch.js';
import { rememberRacingResult } from '../src/ui/racingControls.js';
import { fakeDom, findButtons, findAll, textLines } from './helpers/fake-dom.mjs';

function memoryStorage() {
  const rows = new Map();
  return {
    getItem(key) { return rows.has(key) ? rows.get(key) : null; },
    setItem(key, value) { rows.set(key, String(value)); },
    removeItem(key) { rows.delete(key); },
  };
}

// --- local DOM extensions (same shape as the racing board tests) ------------
function matchSimple(node, sel) {
  if (!node || typeof node !== 'object' || !node.tagName) return false;
  let rest = sel.trim();
  const tagM = rest.match(/^([a-zA-Z*][\w-]*)/);
  if (tagM) {
    if (tagM[1] !== '*' && String(node.tagName).toLowerCase() !== tagM[1].toLowerCase()) return false;
    rest = rest.slice(tagM[1].length);
  }
  while (rest.length) {
    let m;
    if ((m = rest.match(/^\.([\w-]+)/))) {
      if (!node.classList?.contains?.(m[1])) return false;
    } else if ((m = rest.match(/^#([\w-]+)/))) {
      if (node.id !== m[1]) return false;
    } else if ((m = rest.match(/^\[([\w-]+)(?:\s*=\s*["']?([^"'\]]*)["']?)?\]/))) {
      const value = node.getAttribute?.(m[1]);
      if (value == null || (m[2] !== undefined && value !== m[2])) return false;
    } else return false;
    rest = rest.slice(m[0].length);
  }
  return true;
}
function queryAll(root, sel) {
  const out = [];
  for (const part of sel.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const visit = (node) => {
      for (const child of node.children || []) if (matchSimple(child, trimmed)) out.push(child);
      for (const child of node.children || []) visit(child);
    };
    visit(root);
  }
  return out;
}
function boardDocument() {
  const doc = fakeDom();
  const make = (tag) => {
    const node = doc._make(tag);
    node.nodeType = 1;
    node.ownerDocument = doc;
    node.replaceChildren = (...children) => {
      for (const old of node.children) old.parentNode = null;
      node.children.length = 0; node.append(...children);
    };
    node.querySelector = (sel) => queryAll(node, sel)[0] || null;
    node.querySelectorAll = (sel) => queryAll(node, sel);
    node.contains = (other) => { let p = other; while (p) { if (p === node) return true; p = p.parentNode; } return false; };
    return node;
  };
  doc.createElement = make;
  doc.createElementNS = (_ns, tag) => make(tag);
  return doc;
}

function harness() {
  const state = createGameState(4242);
  state.mode = 'menu';
  state.world.currentSectorId = 'sector_helios_prime';
  const player = { id: 1, alive: true, pos: { x: 10, z: 20 }, vel: { x: 0, z: 0 }, rot: 0 };
  state.playerId = 1;
  state.entities.set(1, player);
  const bus = createBus();
  const emitted = [];
  const realEmit = bus.emit;
  bus.emit = (event, payload) => { emitted.push({ event, payload }); realEmit(event, payload); };
  const screenManager = { popScreen() {} };
  const ctx = { state, bus, registry: { get: () => null }, screenManager };
  return { state, bus, ctx, emitted };
}

function mountBoard(ctx, storage) {
  takeRacingLaunch();
  const previousDocument = globalThis.document;
  const previousStorage = globalThis.localStorage;
  const doc = boardDocument();
  globalThis.document = doc;
  globalThis.localStorage = storage;
  raceBoardScreen._fit = { starter: 'starter_hitch', drive: 'standard', raceMode: 'race', raceDifficulty: 'club' };
  raceBoardScreen._selectedContractId = null;
  raceBoardScreen._boardTab = null;
  const root = doc.createElement('div');
  raceBoardScreen.mount(root, ctx);
  return {
    root,
    restore() {
      try { raceBoardScreen.unmount(); } catch (_) { /* already unmounted */ }
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
      globalThis.document = previousDocument;
    },
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
const startButton = (root) => findButtons(root).find((b) => (b.className || '').includes('race-board-launch'));

test('three Line Trial courses load on real circuits with Pin anchors inside the turns', () => {
  assert.equal(LINE_TRIALS.length, 3);
  assert.equal(new Set(LINE_TRIALS.map((t) => t.id)).size, 3);
  for (const trial of LINE_TRIALS) {
    const level = raceLevelById(trial.levelId);
    assert.ok(level, `${trial.id} rides a real circuit level`);
    const course = courseForLevel(trial.levelId);
    assert.deepEqual(trial.gates, course.gates, `${trial.id} flies the authored course gates`);
    assert.equal(trial.courseLengthWU, course.courseLengthWU);
    assert.deepEqual(trial.medalTimes, course.medalTimes, `${trial.id} medal times are the course standards`);
    assert.equal(trial.contractId, practiceContractForLevel(trial.levelId).id);
    const offer = racingOfferFor(trial.contractId);
    assert.ok(offer, `${trial.id} has a launchable offer`);
    assert.deepEqual(offer.params.gates, course.gates.map((g) => ({ x: g.x, z: g.z })),
      `${trial.id} launch carries the same gates the trial table draws`);
    assert.ok(trial.anchors.length >= 3, `${trial.id} marks swing anchors`);
    for (const anchor of trial.anchors) {
      const gate = trial.gates[anchor.gateIndex];
      assert.ok(gate, `${trial.id} anchor gate ${anchor.gateIndex} exists`);
      assert.ok(Number.isFinite(anchor.x) && Number.isFinite(anchor.z));
      const dist = Math.hypot(anchor.x - gate.x, anchor.z - gate.z);
      assert.ok(dist > 180 && dist < 320, `${trial.id} anchor sits a Pin-plant inside gate ${anchor.gateIndex} (dist ${dist.toFixed(0)})`);
    }
    // Long legs are the point: every leg before the closing approach is a
    // swung leg, not a short hop between buoys.
    const legs = trial.legLengthsWU.slice(0, -1);
    assert.ok(Math.min(...legs) > 350, `${trial.id} legs are long (min ${Math.min(...legs)})`);
    assert.equal(lineTrialById(trial.id), trial);
  }
});

test('a time maps to the right medal, and the medal saves through the circuit record', () => {
  const storage = memoryStorage();
  for (const trial of LINE_TRIALS) {
    const { gold, silver, bronze } = trial.medalTimes;
    assert.equal(medalForLineTrialTime(trial, gold - 0.01), 'Gold');
    assert.equal(medalForLineTrialTime(trial, gold), 'Silver', 'strictly-beat rule, as on the circuit record');
    assert.equal(medalForLineTrialTime(trial, silver), 'Bronze');
    assert.equal(medalForLineTrialTime(trial, bronze), null);
    assert.equal(medalForLineTrialTime(trial.id, gold - 1), medalForCourseTime(trial.levelId, gold - 1));
    assert.equal(medalForLineTrialTime(trial, Number.NaN), null);
    assert.equal(medalForLineTrialTime(trial, 0), null);
    assert.equal(medalForLineTrialTime('trial_does_not_exist', 1), null);
    const awarded = awardCourseMedal({ levelId: trial.levelId, elapsedS: gold - 1, raceMode: 'time-trial' }, storage);
    assert.equal(awarded.ok, true);
    assert.equal(awarded.medal, 'Gold');
    assert.equal(readRacingCareer(storage).medals[trial.levelId].medal, 'Gold',
      `${trial.id} medal persists in a normal save record`);
  }
});

test('the board Trials tab lists the courses, shows saved medals and launches a trial', async () => {
  const storage = memoryStorage();
  const trial = LINE_TRIALS[0];
  awardCourseMedal({ levelId: trial.levelId, elapsedS: trial.medalTimes.gold - 1, raceMode: 'time-trial' }, storage);
  const h = harness();
  const b = mountBoard(h.ctx, storage);
  try {
    let lines = textLines(b.root);
    assert.ok(lines.some((line) => line.includes('Line Trials')), 'tab names the trials');
    assert.ok(!lines.some((line) => line.includes(trial.name)), 'trials stay hidden until the tab opens');
    const tab = findAll(b.root, (n) => n.dataset && n.dataset.boardTab === 'trials')[0];
    assert.ok(tab, 'Line Trials tab control exists');
    tab.click();
    assert.equal(raceBoardScreen._fit.raceMode, 'time-trial', 'trials always launch as solo time trials');
    const trialCards = findAll(b.root, (n) => n.dataset && n.dataset.contractId)
      .filter((n) => LINE_TRIALS.some((t) => t.contractId === n.dataset.contractId));
    assert.equal(trialCards.length, 3, 'all three trials listed');
    lines = textLines(b.root);
    for (const t of LINE_TRIALS) {
      assert.ok(lines.some((line) => line.includes(t.name)), `${t.name} is listed`);
      assert.ok(lines.some((line) => line.includes('Pin posts inside gates')), `${t.name} marks its Pin posts`);
    }
    assert.ok(lines.some((line) => line.includes('Your medal: Gold')), 'saved trial medal shows on its card');
    assert.equal(findButtons(b.root).filter((btn) => (btn.className || '').includes('race-board-launch')).length, 1, 'exactly one START');
    const pick = findAll(b.root, (n) => n.tagName === 'button' && n.dataset && n.dataset.action === trial.contractId)[0];
    assert.ok(pick, 'trial has a selection control');
    pick.click();
    assert.equal(raceBoardScreen._selectedContractId, trial.contractId);
    const start = startButton(b.root);
    assert.equal(start.disabled, false);
    start.click();
    await flush();
    const news = h.emitted.filter((e) => e.event === 'game:new');
    assert.equal(news.length, 1, 'START launches the trial flight');
    assert.equal(news[0].payload.racingSession, true);
    const staged = takeRacingLaunch();
    assert.equal(staged.contractId, trial.contractId);
    assert.equal(staged.options.raceMode, 'time-trial');
  } finally { b.restore(); }

  // The finish-side record path: a remembered time-trial result for a trial
  // contract awards its medal when the board next mounts.
  const other = LINE_TRIALS[1];
  rememberRacingResult({
    racingContractId: other.contractId, levelId: other.levelId, raceMode: 'time-trial',
    status: 'finished', raceElapsedS: other.medalTimes.silver - 1, raceClean: true, raceLapTimesS: [],
  });
  const b2 = mountBoard(h.ctx, storage);
  try {
    assert.equal(readRacingCareer(storage).medals[other.levelId]?.medal, 'Silver',
      'finishing a trial records its medal through the existing path');
  } finally { b2.restore(); }
});
