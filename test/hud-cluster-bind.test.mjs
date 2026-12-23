// The ship dial, helm marks and band chip write the page only when a value moved
// (fh2-engine-render-hud-bind-cluster).
//
// Drives the REAL flight cluster (+ Line Ratchet), flight helm and band HUD update paths.
// Each phase settles, then runs 120 steady frames. Steady frames alternate sub-quantisation
// nudges (vitals by 0.01, strain/cooldown inside the same displayed hundredth, player x by
// 0.001): the outer change keys roll or stay quiet while every rounded DOM value is
// identical, so a correct binder writes nothing. A fresh ordnance object each frame defeats
// the cluster's lean skip, exactly as the adapter rebuilds its model.
//
// The shared counting DOM parses the compact hull markup. The helm and band use a smaller stub.
import { installDom } from './helpers/hud-fake-dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createFlightCluster } from '../src/ui/orrery/flightCluster.js';
import { createFlightHelm } from '../src/ui/flightHelm.js';
import { createBandHud } from '../src/ui/bandHud.js';
import { createBus } from '../src/core/eventBus.js';

function makeCountingDocument(writes) {
  const bump = (kind) => writes.push(kind);
  function textNode(text) {
    let data = String(text ?? '');
    return {
      nodeType: 3,
      parentNode: null,
      get data() { return data; },
      set data(v) { bump('text'); data = String(v); },
      get textContent() { return data; },
      set textContent(v) { bump('text'); data = String(v); },
    };
  }
  function element(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      ownerDocument: null,
      children: [],
      parentNode: null,
      dataset: {},
      attributes: new Map(),
      isConnected: true,
      id: '',
      _className: '',
      _hidden: false,
      _title: '',
      offsetWidth: 0,
      offsetHeight: 0,
    };
    el.childNodes = el.children;
    const styleTarget = {};
    el.style = new Proxy(styleTarget, {
      get(target, prop) {
        if (prop === 'setProperty') return (name, value) => { bump('style'); target[name] = String(value); };
        if (prop === 'removeProperty') return (name) => { bump('style'); delete target[name]; };
        return target[prop];
      },
      set(target, prop, value) { bump('style'); target[prop] = value; return true; },
    });
    const classes = new Set();
    const syncClassName = () => { el._className = [...classes].join(' '); };
    el.classList = {
      toggle(name, force) {
        bump('class');
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name); else classes.delete(name);
        syncClassName();
        return on;
      },
      add(...names) { for (const n of names) { bump('class'); classes.add(n); } syncClassName(); },
      remove(...names) { for (const n of names) { bump('class'); classes.delete(n); } syncClassName(); },
      contains(name) { return classes.has(name); },
    };
    Object.defineProperty(el, 'className', {
      get() { return el._className; },
      set(v) {
        bump('className');
        el._className = String(v || '');
        classes.clear();
        for (const n of el._className.split(/\s+/).filter(Boolean)) classes.add(n);
      },
    });
    Object.defineProperty(el, 'hidden', {
      get() { return el._hidden; },
      set(v) { bump('hidden'); el._hidden = !!v; },
    });
    Object.defineProperty(el, 'title', {
      get() { return el._title; },
      set(v) { bump('title'); el._title = String(v || ''); },
    });
    Object.defineProperty(el, 'textContent', {
      get() { return el.children.map((c) => c.textContent || '').join(''); },
      set(v) {
        bump('text');
        el.children.length = 0;
        const t = String(v ?? '');
        if (t) { const tn = textNode(t); tn.parentNode = el; el.children.push(tn); }
      },
    });
    Object.defineProperty(el, 'firstChild', { get() { return el.children[0] || null; } });
    Object.defineProperty(el, 'lastChild', { get() { return el.children[el.children.length - 1] || null; } });
    el.appendChild = (child) => {
      bump('structure');
      if (child && child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el.children.push(child);
      return child;
    };
    el.append = (...kids) => { for (const k of kids) el.appendChild(k); };
    el.removeChild = (child) => {
      bump('structure');
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      if (child && child.parentNode === el) child.parentNode = null;
      return child;
    };
    el.remove = () => { if (el.parentNode) el.removeChild(el); };
    el.replaceChildren = (...nodes) => {
      bump('structure');
      el.children.length = 0;
      for (const n of nodes) { n.parentNode = el; el.children.push(n); }
    };
    el.setAttribute = (name, value) => {
      bump(`attr:${name}`);
      const t = String(value);
      el.attributes.set(name, t);
      if (name === 'id') el.id = t;
      if (name === 'class') {
        el._className = t;
        classes.clear();
        for (const n of t.split(/\s+/).filter(Boolean)) classes.add(n);
      }
      if (name.startsWith('data-')) el.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = t;
    };
    el.getAttribute = (name) => el.attributes.get(name) ?? null;
    el.hasAttribute = (name) => el.attributes.has(name);
    el.removeAttribute = (name) => { bump(`attr:~${name}`); el.attributes.delete(name); };
    const matches = (node, sel) => {
      const parts = String(sel).trim().split(/\s+/).at(-1);
      const m = parts.match(/^([a-z0-9]*)((?:\.[\w-]+)*)$/i);
      if (!m) return false;
      if (m[1] && node.tagName.toLowerCase() !== m[1].toLowerCase()) return false;
      return (m[2].match(/\.[\w-]+/g) || []).every((c) => classes.has(c.slice(1)));
    };
    const visit = (node, sel, out) => {
      for (const child of node.children || []) {
        if (child.nodeType === 1 && matches(child, sel)) out.push(child);
        if (child.nodeType === 1) visit(child, sel, out);
      }
    };
    el.querySelectorAll = (sel) => { const out = []; visit(el, sel, out); return out; };
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    el.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
    el.addEventListener = () => {};
    el.removeEventListener = () => {};
    el.focus = () => {};
    el.contains = (node) => { for (let p = node; p; p = p.parentNode) if (p === el) return true; return false; };
    return el;
  }
  const doc = {
    head: null,
    body: null,
    documentElement: null,
    createElement: (t) => element(t),
    createElementNS: (_ns, t) => element(t),
    createTextNode: (t) => textNode(t),
    getElementById(id) {
      const visit = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const c of node.children || []) { const f = visit(c); if (f) return f; }
        return null;
      };
      return visit(doc.head) || visit(doc.body);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.head = element('head');
  doc.body = element('body');
  doc.documentElement = element('html');
  doc.head.ownerDocument = doc;
  doc.body.ownerDocument = doc;
  doc.documentElement.ownerDocument = doc;
  const hudRoot = element('div');
  hudRoot.id = 'hud';
  hudRoot.ownerDocument = doc;
  doc.body.appendChild(hudRoot);
  const rawCreate = doc.createElement;
  doc.createElement = (t) => { const e = rawCreate(t); e.ownerDocument = doc; return e; };
  const rawCreateNS = doc.createElementNS;
  doc.createElementNS = (_ns, t) => { const e = rawCreateNS(_ns, t); e.ownerDocument = doc; return e; };
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
  return doc;
}

function findByClass(root, className, out = []) {
  if (!root) return out;
  if (root.classList && root.classList.contains(className)) out.push(root);
  for (const child of root.children || []) findByClass(child, className, out);
  return out;
}

function installCountingDom(writes) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousRaf = globalThis.requestAnimationFrame;
  globalThis.document = makeCountingDocument(writes);
  globalThis.window = {
    innerWidth: 1440, innerHeight: 900, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  // Springs emit instantly without a frame clock, so a retarget paints synchronously (as built).
  delete globalThis.requestAnimationFrame;
  return () => {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = previousRaf;
  };
}

const GROUPS = [
  { name: 'Pull', icon: 'pull', power: 'pull', slots: [{ id: '1', name: 'Pull', key: '1', icon: 'pull', power: 'pull' }] },
  { name: 'Shove', icon: 'shove', power: 'shove', slots: [{ id: '2', name: 'Shove', key: '2', icon: 'shove', power: 'shove' }] },
];

function clusterModel(nudge, overrides = {}) {
  const s = nudge ? 0.01 : 0;
  const c = nudge ? 0.0004 : 0;
  return {
    hull: 80 + s, hullMax: 100,
    shield: 40 + s, shieldMax: 100,
    armor: 30 + s, armorMax: 100,
    energy: 60 + s, energyMax: 100,
    heat: 0.25 + c, heatWeaponName: '',
    heatSlots: [
      { index: 0, frac: 0.3 + c, amber: false, locked: false },
      { index: 1, frac: 0.65 + c, amber: true, locked: false },
    ],
    // the progression bag as the owner keeps it; a nudge inside one tooth winds nothing
    line: { classIndex: 2, tonnageLoggedT: 3_000 + s },
    boost: 0.3 + c, boosting: false, driveActive: false,
    drift: 5 + s,
    perks: [{ id: 'scavenger', name: 'Scavenger', icon: 'credits' }],
    perkPulses: {},
    quietTelemetry: false,
    tether: { state: 'Tethered', weight: 'Heavy', strain: 0.5 + c },
    // Fresh ordnance object every frame: the lean skip never settles, paintSocket runs.
    ordnance: {
      1: { state: 'ready', key: '1', label: 'Pull', tip: 'Pull things in' },
      2: { state: 'cooldown', cooldown: 0.5 + c, cooldownSec: 3, key: '2', label: 'Shove', tip: 'Shove things — recharging' },
    },
    moreKey: 'Q',
    ...overrides,
  };
}

test('flight cluster + Line Ratchet write nothing on steady nudged frames, and a real change still lands', () => {
  const { writes, restore } = installDom({ countWrites: true });
  delete globalThis.requestAnimationFrame;
  let cluster = null;
  try {
    cluster = createFlightCluster({ groups: GROUPS, restSlot: '1' });
    const root = cluster.el;
    const pilot = {id:1, hull:80, hullMax:100, shield:40, shieldMax:100};
    const frame = (i) => cluster.update(clusterModel(i % 2 === 1), pilot, 1 / 60, false, false);
    const settle = (frames = 5) => { for (let i = 0; i < frames; i++) frame(i); };
    const steady120 = (label, drive = frame) => {
      writes.length = 0;
      for (let i = 0; i < 120; i++) drive(i);
      console.log(`[hud-cluster-bind] ${label}: writes/120 steady frames = ${writes.length}`);
      assert.equal(writes.length, 0,
        `${label}: steady frames must write nothing, got ${writes.length} (${writes.slice(0, 12).join(',')})`);
    };

    settle();
    const numeral = findByClass(root, 'orr-ratchet__numeral')[0];
    assert.ok(numeral, 'Line Class numeral mounted');
    assert.equal(numeral.textContent, 'II', `numeral changed: ${JSON.stringify(numeral.textContent)}`);
    assert.equal(findByClass(root, 'orr-ratchet__tooth').filter((n) => n.classList.contains('is-lit')).length, 1,
      '1,000 of the 13,000 tonnes to III light one tooth');
    assert.equal(findByClass(root, 'orr-value').map(n => n.textContent).join('|'), '',
      'no extra heat or capacitor numerals');
    const hull = root.querySelector('.sf-integrity__bar-fill--hull');
    const shield = root.querySelector('.sf-integrity__bar-fill--shield');
    assert.equal(hull.style.transform, 'translateX(-20.0%)');
    assert.equal(shield.style.transform, 'translateX(-60.0%)');
    const keys = findByClass(root, 'orr-cluster__key');
    assert.equal(keys.length, 2, 'both power sockets mounted');
    const wipe = keys[1].querySelector('.orr-cluster__cdwipe');
    assert.equal(wipe.style['--cd-rem'], '0.500', 'cooldown wipe painted');
    steady120('cluster+ratchet cruising');

    // A real change lands through the same live update path.
    pilot.hull = 90;
    pilot.shield = 25;
    const changedFrame = (i) => cluster.update(clusterModel(i % 2 === 1, {
      line: { classIndex: 3, tonnageLoggedT: 20_000 }, energy: 30, heat: 0.9,
      ordnance: {
        1: { state: 'ready', key: '1', label: 'Pull', tip: 'Pull things in' },
        2: { state: 'cooldown', cooldown: 0.25 + (i % 2 ? 0.0004 : 0), cooldownSec: 1, key: '2', label: 'Shove', tip: 'Shove things — recharging' },
      },
    }), pilot, 1 / 60, false, false);
    writes.length = 0;
    changedFrame(0);
    assert.ok(writes.length > 0, 'a changed frame writes');
    for (let i = 0; i < 140; i++) changedFrame(i);
    assert.equal(findByClass(root, 'orr-ratchet__numeral')[0].textContent, 'III', 'the class-up seated a new wheel');
    assert.equal(hull.style.transform, 'translateX(-10.0%)');
    assert.equal(shield.style.transform, 'translateX(-75.0%)');
    assert.equal(wipe.style['--cd-rem'], '0.750', 'cooldown wipe followed the change');
    steady120('cluster+ratchet after change', changedFrame);

    const lock = seconds => cluster.update(clusterModel(false, {
      heat: 0.95, heatLocked: true, heatLockRemainingS: seconds, heatWeaponName: 'Cinder',
    }), pilot, 1 / 60, false, false);
    lock(0.82);
    assert.equal(root.querySelectorAll('.orr-visor__meter-fill').length, 2, 'legacy gun heat cannot create a third meter');
    assert.doesNotMatch(root.textContent, /Overheated|0\.8s/);
    lock(0.01);
    assert.doesNotMatch(root.textContent, /Overheated|0\.1s/);
    frame(0);
    assert.equal(hull.style.transform, 'translateX(-10.0%)');
    assert.equal(shield.style.transform, 'translateX(-75.0%)');
  } finally {
    cluster?.dispose();
    restore();
  }
});

test('flight helm writes nothing on steady frames in offer, course and berth-lane phases', () => {
  const writes = [];
  const restore = installCountingDom(writes);
  let helm = null;
  try {
    const station = { id: 10, type: 'station', alive: true, name: 'Helios Station', stationId: 'station_helios', pos: { x: 3000, z: 0 }, data: {} };
    const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 14 };
    const entities = new Map([[1, player], [10, station]]);
    const state = {
      mode: 'flight', playerId: 1, simTime: 10, entities,
      entityList: [...entities.values()],
      player: { targetId: null },
      nav: { autopilot: null, waypoint: null },
      ui: {},
    };
    const host = document.createElement('div');
    helm = createFlightHelm(host, state, {
      worldToScreen: () => ({ x: 640, y: 300, onScreen: true }),
    });
    const frame = (i) => {
      player.pos.x = i % 2 ? 0.001 : 0;
      helm.frame(1 / 60, 1440, 900);
    };
    const settle = (frames = 16) => { for (let i = 0; i < frames; i++) frame(i); };
    const steady120 = (label) => {
      writes.length = 0;
      for (let i = 0; i < 120; i++) frame(i);
      console.log(`[hud-cluster-bind] helm ${label}: writes/120 steady frames = ${writes.length}`);
      assert.equal(writes.length, 0,
        `helm ${label}: steady frames must write nothing, got ${writes.length} (${writes.slice(0, 12).join(',')})`);
    };
    const byClass = (cls) => findByClass(host, cls)[0];

    // Phase 1: the berth offer chip is up, distance quoted, lane and mode quiet.
    settle();
    const offer = byClass('sf-helm-offer');
    assert.ok(offer, 'offer chip mounted');
    assert.equal(offer.hidden, false, 'berth offer shows');
    assert.match(byClass('sf-helm-offer__dist').textContent, /\S/, 'offer distance painted');
    steady120('berth offer');

    // Phase 2: a plotted course autopilot steers; the mode chip names it, the offer clears.
    state.nav.autopilot = { active: true, label: 'Ceres Gate' };
    settle();
    const mode = byClass('sf-helm-mode');
    assert.equal(mode.hidden, false, 'mode chip shows while autopilot steers');
    assert.equal(byClass('sf-helm-mode__title').textContent, 'Autopilot');
    assert.match(byClass('sf-helm-mode__detail').textContent, /Ceres Gate/, 'mode chip names the course');
    steady120('course autopilot');

    // Phase 3: the berth run flies; the approach lane draws ship → berth.
    state.ui.berthAutopilotStationId = 10;
    state.nav.autopilot = { active: true, targetEntityId: 10, label: 'Helios Station' };
    settle();
    const lane = byClass('sf-helm-lane');
    assert.ok(lane, 'lane svg mounted');
    assert.equal(lane.getAttribute('hidden'), null, 'approach lane shows during the berth run');
    steady120('berth lane');
  } finally {
    helm?.destroy();
    restore();
  }
});

test('band chip writes nothing on steady updates, a bucket crossing lands, and a refusal clears cleanly', () => {
  const writes = [];
  const restore = installCountingDom(writes);
  let hud = null;
  try {
    const bus = createBus();
    const state = {
      mode: 'flight', ui: { docked: false },
      bandRadio: { channelId: 'concord_bulletin', signalStrength: 0.5, effectiveChannelId: 'concord_bulletin', effectiveSourceId: 'station_broadcast' },
    };
    const host = document.getElementById('hud');
    hud = createBandHud({ state, bus }, {
      documentRef: document, host,
      windowRef: { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {} },
    });
    const settle = () => { hud.update(); hud.update(); hud.update(); };
    const steady120 = (label) => {
      writes.length = 0;
      for (let i = 0; i < 120; i++) hud.update();
      console.log(`[hud-cluster-bind] band ${label}: writes/120 steady frames = ${writes.length}`);
      assert.equal(writes.length, 0,
        `band ${label}: steady updates must write nothing, got ${writes.length} (${writes.slice(0, 12).join(',')})`);
    };

    settle();
    assert.equal(hud.button.getAttribute('data-off'), 'false', 'tuned chip is not off');
    assert.match(hud.button.getAttribute('aria-label') || '', /clear signal/, 'aria label landed');
    steady120('tuned');

    // A strength bucket crossing still lands on the same live update path.
    state.bandRadio.signalStrength = 0.9;
    writes.length = 0;
    hud.update();
    assert.ok(writes.length > 0, 'a bucket crossing writes');
    assert.match(hud.button.getAttribute('aria-label') || '', /strong signal/, 'aria label followed the crossing');
    settle();
    steady120('strong bucket');

    // A refused bearing paints its line, holds steady, then clears back to the chip text.
    bus.emit('band:bearingUnavailable', { reason: 'canonical-record-rejected' });
    assert.match(hud.button.textContent, /refused/i, `refusal line painted: ${JSON.stringify(hud.button.textContent)}`);
    assert.equal(hud.button.getAttribute('data-bearing-refusal'), 'canonical-record-rejected');
    steady120('refusal held');

    bus.emit('save:loaded');
    settle();
    assert.match(hud.button.textContent, /Radio/, `chip text restored after refusal: ${JSON.stringify(hud.button.textContent)}`);
    assert.equal(hud.button.getAttribute('data-bearing-refusal'), null, 'refusal mark cleared');
    steady120('refusal cleared');
  } finally {
    hud?.destroy();
    restore();
  }
});

test('Shove lands once on the simulation clock, including a paused frame', async t => {
  const { mountOrreryCluster } = await import('../src/ui/orrery/hudAdapter.js');
  const { createGameState } = await import('../src/core/gameState.js');
  const { createRunState, createPilotProgress } = await import('../src/core/runState.js');
  const { useCrucibleMetaStorage } = await import('../src/systems/survivalRecords.js');
  const dom = installDom({ countWrites: true });
  useCrucibleMetaStorage({ getItem: () => null, setItem() {} });
  t.after(() => { useCrucibleMetaStorage(null); dom.restore(); });
  const bus = createBus();
  const state = createGameState(47);
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 47 }),
    phase: 'active', wave: 2, pilot: createPilotProgress() };
  const player = { id: 1, type: 'ship', team: 0, alive: true, hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel' }, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  state.entities.set(1, player);
  state.playerId = 1;
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  t.after(() => hud.dispose());
  const frame = time => {
    state.simTime = time;
    hud.update(state, player, false, 1 / 60, false, false);
  };
  frame(1);
  assert.ok(!hud.host.querySelector('.is-arriving'));
  assert.ok(!hud.host.querySelector('[data-slot="2"]'));
  state.run.wave = 3;
  bus.emit('run:waveStarted', { wave: 3 });
  frame(1.1);
  const shove = hud.host.querySelector('[data-slot="2"]');
  assert.ok(shove.classList.contains('is-striking'));
  const spit = shove.querySelector('.orr-tool-spit');
  assert.ok(spit);
  hud.updateSlow(state, player);
  frame(1.1);
  assert.ok(shove.querySelector('.orr-tool-spit') === spit);
  frame(1.16);
  assert.ok(!shove.classList.contains('is-striking'));
  assert.ok(shove.classList.contains('is-arriving'));
  frame(1.3);
  assert.ok(!shove.classList.contains('is-arriving'));
  assert.ok(!shove.querySelector('.orr-tool-spit'));
  frame(1.4);
  dom.writes.length = 0;
  frame(1.4);
  assert.equal(dom.writes.length, 0);
});
