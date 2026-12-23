// fh2-wayfinding-log-untracked-explains-and-offers-next: when the tracked contract settles
// failed/expired (abandoned from this log, or failed in flight), the beam head stops carrying
// its stale Track state and instead says — in one line, from the owner's receipt — that it is
// no longer tracked and why, offering the nearest live contract as a manual Track choice
// (never auto-tracking it). With nothing live, the return-to-chart line stands instead.
// Local DOM double follows INF-095; no browser, no boot.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { settledUntrackedJob } from '../src/ui/trackedJob.js';
import { untrackedNextAction } from '../src/ui/sim/missionNextAction.js';
import { missionLogScreen, recommendedActions } from '../src/ui/screens/missionLog.js';

class FakeEl {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.parentNode = null;
    this.hidden = false;
    this.className = '';
    this._listeners = {};
    let text = '';
    let html = '';
    Object.defineProperty(this, 'textContent', {
      get: () => text, set: (v) => { text = String(v); }, configurable: true,
    });
    Object.defineProperty(this, 'innerHTML', {
      get: () => html, set: (v) => { html = String(v); }, configurable: true,
    });
    const cls = new Set();
    this.classList = {
      add: (...n) => n.forEach((x) => cls.add(x)),
      remove: (...n) => n.forEach((x) => cls.delete(x)),
      toggle: (n, force) => {
        const on = force === undefined ? !cls.has(n) : !!force;
        if (on) cls.add(n); else cls.delete(n);
        return on;
      },
      contains: (n) => cls.has(n),
    };
  }
  appendChild(child) { this.children.push(child); if (child) child.parentNode = this; return child; }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener() {}
  setAttribute(k, v) { this.attributes[String(k)] = String(v); }
  getAttribute(k) { return this.attributes[String(k)] ?? null; }
  querySelector() { return new FakeEl('div'); }
  querySelectorAll() { return []; }
  closest() { return null; }
  contains() { return false; }
  focus() {}
}

function installDom() {
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
  };
  globalThis.document = {
    createElement: (tag) => new FakeEl(tag),
    createElementNS: undefined,
    getElementById: () => null,
    head: new FakeEl('head'),
    body: new FakeEl('body'),
    activeElement: null,
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  return () => {
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
    if (prev.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prev.raf;
    if (prev.caf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prev.caf;
  };
}

const delivery = (over = {}) => ({
  id: 'm_next', type: 'cargo_delivery', title: 'Haul ore to Helios',
  destStationId: 'station_helios', destSectorId: 'sector_helios_prime',
  deadline_s: 5000, duration_s: 5000,
  params: {}, objectiveProgress: 0, objectiveTarget: 1, reward_cr: 100,
  status: 'active',
  ...over,
});

const failedReceipt = (over = {}) => ({
  missionId: 'm_old', title: 'Old ore run', outcome: 'failed', reason: 'abandoned', at_s: 90,
  ...over,
});

// A log-open state after the tracked job settled: the owner cleared the pin
// (_clearMissionNav) and prepended its failed receipt; a fresh live job waits untracked.
function settledState(receipts, active, pin = null) {
  const state = createGameState(4242);
  state.onboarding = { active: false, finished: true };
  state.simTime = 100;
  state.world.currentSectorId = 'sector_helios_prime';
  state.missions.active = active;
  state.missions.receipts = receipts;
  state.ui.trackedMissionId = pin;
  return state;
}

test('settledUntrackedJob reads the live receipt: cleared or stale pin only, failed/expired only', () => {
  const cleared = settledState([failedReceipt()], [delivery()]);
  assert.deepEqual(settledUntrackedJob(cleared), {
    missionId: 'm_old', title: 'Old ore run', outcome: 'failed', reason: 'abandoned',
  }, 'pin cleared by the settle + newest failed receipt names the job and why');

  const stale = settledState([failedReceipt()], [delivery()], 'm_old');
  assert.equal(settledUntrackedJob(stale).missionId, 'm_old',
    'a pin still naming the settled job (mirror lag) reads the same receipt');

  const livePinned = settledState([failedReceipt()], [delivery()], 'm_next');
  assert.equal(settledUntrackedJob(livePinned), null, 'a live tracked job is never reported settled');

  const completedNewest = settledState(
    [{ missionId: 'm_done', title: 'Done run', outcome: 'completed', reason: null, at_s: 95 }, failedReceipt()],
    [delivery()],
  );
  assert.equal(settledUntrackedJob(completedNewest), null,
    'with the pin cleared, only the newest receipt counts — an older failure is history, not the head');

  const noReceipts = settledState([], [delivery()]);
  assert.equal(settledUntrackedJob(noReceipts), null, 'nothing pinned and nothing settled derives nothing');

  const expired = settledState([failedReceipt({ outcome: 'expired', reason: 'deadline' })], []);
  assert.equal(settledUntrackedJob(expired).outcome, 'expired', 'expiry is the other settle that clears the pin');
});

test('untrackedNextAction offers the nearest live contract and never pins it', () => {
  const lapsed = delivery({ id: 'm_lapsed', title: 'Lapsed run', deadline_s: 50 });
  const running = delivery({ id: 'm_running', title: 'Running run', deadline_s: 9000 });
  const later = delivery({ id: 'later', deadline_s: 9500 });
  const state = settledState([failedReceipt()], [lapsed, later, running]);
  const projected = untrackedNextAction(state);
  assert.equal(projected.settled.missionId, 'm_old');
  assert.equal(projected.candidate.id, 'm_running',
    'the nearest live deadline wins over a later one');
  assert.equal(untrackedNextAction(settledState([failedReceipt()], [lapsed])).candidate, null);
  assert.equal(projected.row.missionId, 'm_running', 'the derivation row names the same candidate');
  assert.equal(state.ui.trackedMissionId, null, 'deriving the offer does not auto-track it');

  const none = settledState([failedReceipt()], []);
  const empty = untrackedNextAction(none);
  assert.equal(empty.candidate, null, 'nothing live remains to offer');
  assert.equal(empty.row, null);
});

test('beam head: abandoned tracked job explains itself and offers a manual Track choice', () => {
  const state = settledState([failedReceipt()], [delivery()]);
  const actions = recommendedActions(state, state.missions.active, state.ui.trackedMissionId);
  const head = actions[0];
  assert.equal(head.label, 'UNTRACKED');
  assert.match(head.body, /^Old ore run is no longer tracked — the job was abandoned\.$/,
    'one line: no longer tracked, and why (the receipt reason in the log\'s own words)');
  assert.equal(head.title, 'Track Haul ore to Helios', 'the nearest live contract is the offer');
  assert.equal(head.action, 'track');
  assert.equal(head.actionLabel, 'TRACK NAV');
  assert.equal(head.missionId, 'm_next');
  assert.equal(state.ui.trackedMissionId, null, 'the offer is manual: nothing is pinned until the Track word is pressed');
});

test('beam head: expired tracked job names the lapsed window; stale pin reads the same', () => {
  const state = settledState(
    [failedReceipt({ outcome: 'expired', reason: 'deadline' })],
    [delivery()], 'm_old',
  );
  const head = recommendedActions(state, state.missions.active, state.ui.trackedMissionId)[0];
  assert.match(head.body, /Old ore run is no longer tracked — you ran out of time\./);
  assert.equal(head.missionId, 'm_next');
});

test('beam head: nothing live after the settle shows the return-to-chart line instead', () => {
  const state = settledState([failedReceipt()], []);
  const head = recommendedActions(state, [], state.ui.trackedMissionId)[0];
  assert.equal(head.label, 'UNTRACKED');
  assert.match(head.body, /Old ore run is no longer tracked — the job was abandoned\./);
  assert.match(head.body, /Open the chart and plot a route to a station with a job board\./,
    'the existing return-to-chart line');
  assert.equal(head.action, undefined, 'no Track choice is offered when nothing is live');
  assert.equal(head.missionId, undefined);
  assert.equal(head.mapAction.focus, 'galaxy', 'the chart verb still opens the route planner');
});

test('beam head is unchanged while a live job is tracked', () => {
  const state = settledState([failedReceipt()], [delivery()], 'm_next');
  const head = recommendedActions(state, state.missions.active, state.ui.trackedMissionId)[0];
  assert.equal(head.label, 'TRACKED', 'the tracked job still owns the head');
  assert.doesNotMatch(head.body, /no longer tracked/);
});

function renderHead(state) {
  const restore = installDom();
  try {
    const screen = Object.create(missionLogScreen);
    screen._recommendEl = new FakeEl('div');
    screen._ctx = { state };
    screen._renderRecommendations(state, state.missions.active, state.ui.trackedMissionId);
    return screen._recommendEl.innerHTML;
  } finally { restore(); }
}

test('the rendered head carries the explanation and a reachable manual Track word (static, no motion)', () => {
  const state = settledState([failedReceipt()], [delivery()]);
  const html = renderHead(state);
  assert.match(html, /Old ore run is no longer tracked — the job was abandoned\./,
    'the explanation reaches the player verbatim');
  assert.match(html, /k-row--static/, 'the cue is a static row: legible with reduced motion, nothing animates');
  assert.match(html, /data-rec-act="track"/, 'the manual Track word is bound on the existing click contract');
  assert.match(html, /data-mid="m_next"/, '…for the nearest live contract');
  assert.match(html, /Track nav/, 'the word the player presses (sentence-cased by the kit)');
});

test('the rendered head with nothing live offers the chart, not a dead Track word', () => {
  const state = settledState([failedReceipt()], []);
  const html = renderHead(state);
  assert.match(html, /no longer tracked — the job was abandoned/);
  assert.match(html, /Open the chart and plot a route to a station with a job board/);
  assert.match(html, /data-rec-act="openMap"/);
  assert.doesNotMatch(html, /data-rec-act="track"/);
});
