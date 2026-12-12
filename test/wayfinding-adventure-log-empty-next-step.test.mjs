// fh2-wayfinding-adventure-log-empty-next-step: the Adventure log's empty stage names the
// next step (one sentence from the shared next-action derivation) with a working chart verb,
// instead of blank space. No live job projects -> the return-to-chart line. An untracked
// focused contract keeps its chart verb too. Local DOM double follows INF-095; no browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { nextJob, trackedJob } from '../src/ui/trackedJob.js';
import { emptyLogNextStep, missionNextActionRow } from '../src/ui/sim/missionNextAction.js';
import { missionLogScreen, chartActionForNextStep } from '../src/ui/screens/missionLog.js';

class FakeEl {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.parentNode = null;
    this.hidden = false;
    this.isConnected = true;
    this.className = '';
    this._listeners = {};
    this._bySel = new Map();
    this._cls = new Set();
    let text = '';
    let html = '';
    Object.defineProperty(this, 'textContent', {
      get: () => text, set: (v) => { text = String(v); }, configurable: true,
    });
    Object.defineProperty(this, 'innerHTML', {
      get: () => html, set: (v) => { html = String(v); this._hasHtml = html.length > 0; }, configurable: true,
    });
    this.classList = {
      add: (...n) => n.forEach((x) => this._cls.add(x)),
      remove: (...n) => n.forEach((x) => this._cls.delete(x)),
      toggle: (n, force) => {
        const on = force === undefined ? !this._cls.has(n) : !!force;
        if (on) this._cls.add(n); else this._cls.delete(n);
        return on;
      },
      contains: (n) => this._cls.has(n),
    };
  }
  get firstChild() {
    if (this.children.length) return this.children[0];
    if (this._hasHtml) {
      if (!this._implicit) { this._implicit = new FakeEl('div'); this._implicit.parentNode = this; }
      return this._implicit;
    }
    return null;
  }
  querySelector(sel) {
    if (!this._bySel.has(sel)) {
      const child = new FakeEl('div');
      child._hasHtml = true;
      this._bySel.set(sel, child);
    }
    return this._bySel.get(sel);
  }
  querySelectorAll() { return []; }
  getElementsByClassName() { return []; }
  appendChild(child) { this.children.push(child); if (child) child.parentNode = this; return child; }
  append(...nodes) { nodes.flat().forEach((n) => { if (typeof n === 'string') return; this.appendChild(n); }); }
  prepend(...nodes) { nodes.flat().forEach((n) => { if (typeof n === 'string') return; this.appendChild(n); }); }
  replaceChildren(...nodes) {
    for (const c of this.children) if (c) c.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  removeChild(child) { const at = this.children.indexOf(child); if (at >= 0) this.children.splice(at, 1); return child; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener() {}
  setAttribute(k, v) { this.attributes[String(k)] = String(v); }
  getAttribute(k) { return this.attributes[String(k)] ?? null; }
  removeAttribute(k) { delete this.attributes[String(k)]; }
  hasAttribute(k) { return String(k) in this.attributes; }
  closest() { return null; }
  contains() { return false; }
  focus() {}
  insertAdjacentElement(pos, node) { this.parentNode ? this.parentNode.appendChild(node) : this.appendChild(node); return node; }
}

function installDom() {
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    gcs: globalThis.getComputedStyle,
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
    if (prev.gcs === undefined) delete globalThis.getComputedStyle; else globalThis.getComputedStyle = prev.gcs;
  };
}

function walk(node, out = []) {
  if (!node) return out;
  out.push(node);
  for (const c of node.children || []) walk(c, out);
  return out;
}

const delivery = (over = {}) => ({
  id: 'm_next', type: 'cargo_delivery', title: 'Haul ore to Helios',
  destStationId: 'station_helios', destSectorId: 'sector_helios_prime',
  params: {}, objectiveProgress: 0, objectiveTarget: 1, reward_cr: 100,
  ...over,
});

test('the projection reads the one job reader: untracked and unset-status jobs project, settled ones do not', () => {
  const untracked = { missions: { active: [delivery({ status: 'active' })] }, ui: { trackedMissionId: null } };
  assert.equal(trackedJob(untracked), null, 'nothing pinned on a fresh save');
  assert.equal(nextJob(untracked).id, 'm_next', 'the first live job is the next job');
  const projected = emptyLogNextStep(untracked);
  assert.equal(projected.mission.id, 'm_next');
  assert.equal(projected.row.missionId, 'm_next', 'the derivation row names the same job');

  const pinnedSecond = {
    missions: { active: [delivery({ status: 'active' }), delivery({ id: 'm_second', status: 'active' })] },
    ui: { trackedMissionId: 'm_second' },
  };
  assert.equal(nextJob(pinnedSecond).id, 'm_second', 'the pinned job wins over the first live one');

  const unset = { missions: { active: [delivery()] }, ui: { trackedMissionId: null } };
  assert.equal(emptyLogNextStep(unset).mission.id, 'm_next',
    'a record with no status field still projects, as trackedJob reads it everywhere else');

  const settled = { missions: { active: [delivery({ status: 'failed' })] }, ui: { trackedMissionId: null } };
  assert.equal(nextJob(settled), null);
  assert.equal(emptyLogNextStep(settled), null, 'a failed record is not a next step');
  assert.equal(missionNextActionRow(settled, settled.missions.active[0]), null);
});

test('chartActionForNextStep opens the contract route: local in-sector, galaxy off-sector', () => {
  const home = { world: { currentSectorId: 'sector_helios_prime' } };
  const local = chartActionForNextStep(home, delivery());
  assert.equal(local.focus, 'local');
  assert.equal(local.screenId, 'galaxyMap');
  assert.equal(local.missionId, 'm_next');
  assert.equal(local.stationId, 'station_helios');

  const away = { world: { currentSectorId: 'sector_charon_expanse' } };
  assert.equal(chartActionForNextStep(away, delivery()).focus, 'galaxy');
  assert.equal(chartActionForNextStep(away, null), null);
});

function renderStage(state, mission, tracked) {
  const restore = installDom();
  try {
    const screen = Object.create(missionLogScreen);
    screen._stageEl = globalThis.document.createElement('div');
    screen._ctx = { state };
    screen._renderStage(state, mission, tracked);
    return walk(screen._stageEl);
  } finally { restore(); }
}

test('empty stage with no live job shows the return-to-chart line and a working chart verb', () => {
  const state = createGameState(4242);
  state.missions.active = [];
  state.ui.trackedMissionId = null;
  const nodes = renderStage(state, null, null);
  const sentence = nodes.find((n) => String(n.className || '').includes('sf-mlog-empty-next'));
  assert.ok(sentence, 'the empty stage carries the next-step sentence slot');
  assert.match(sentence.textContent, /Open the chart and plot a route to a station with a job board/);
  const html = nodes.map((n) => n.innerHTML || '').join('\n');
  assert.match(html, /data-act="openMap"/, 'a working chart verb is bound on the stage');
  assert.match(html, /Open the chart/);
  assert.match(html, /data-screen-id="galaxyMap"/);
});

test('empty stage with an untracked installed job names its next step and opens its route', () => {
  const state = createGameState(4242);
  state.world.currentSectorId = 'sector_helios_prime';
  // No status field: the beam filter (status 'active') leaves the stage empty, exactly the
  // record shape trackedJob reads as a live job on every other surface.
  state.missions.active = [delivery()];
  state.ui.trackedMissionId = null;
  const nodes = renderStage(state, null, null);
  const sentence = nodes.find((n) => String(n.className || '').includes('sf-mlog-empty-next'));
  assert.ok(sentence, 'the empty stage carries the next-step sentence slot');
  assert.match(sentence.textContent, /follow tracked nav to Helios Station, dock, and hand over the cargo/,
    'one sentence from the existing next-step wording, naming the route');
  const html = nodes.map((n) => n.innerHTML || '').join('\n');
  assert.match(html, /data-mid="m_next"/, 'the chart verb carries the projected job');
  assert.match(html, /data-act="openMap"/);
});

test('an untracked focused contract keeps its next-step sentence and gains the chart verb', () => {
  const state = createGameState(4242);
  state.world.currentSectorId = 'sector_helios_prime';
  const mission = delivery({ status: 'active' });
  state.missions.active = [mission];
  state.ui.trackedMissionId = null;
  const nodes = renderStage(state, mission, null);
  const html = nodes.map((n) => n.innerHTML || '').join('\n');
  const nextLine = nodes.find((n) => String(n.className || '').includes('sf-mlog-next'));
  assert.ok(nextLine, 'the untracked card carries its next-step sentence');
  assert.match(nextLine.textContent, /follow tracked nav to Helios Station/);
  assert.match(html, /sf-mlog-btn-map/, 'the untracked card now carries the chart verb');
  assert.match(html, /data-act="openMap"/);
  assert.match(html, /data-mid="m_next"/);
});
