// The rope/throw readouts write the page only when something changed (fh2 hud-bind-massline).
//
// Drives the REAL masslineHud.update + paintSubmittedLineMark over a ready acquisition, a passive
// invalid aim, a held rope with an armed throw, and the release back to acquisition. Each phase
// settles, then runs 120 steady frames. The signature skip in update() is defeated by alternating
// the player's x by 0.001 world units per frame: the signature rolls (so every writer really
// runs) while every rounded screen transform stays identical, so a correct binder writes nothing.
//
// The fake DOM counts every mutation kind (text, text-node data, style, attribute, class,
// hidden, className, structure) from birth; hud-fake-dom has no counting, so it lives here.
import test from 'node:test';
import assert from 'node:assert/strict';

import { masslineHud } from '../src/ui/masslineHud.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';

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
    el.replaceChildren = (...nodes) => {
      bump('structure');
      el.children.length = 0;
      for (const n of nodes) { n.parentNode = el; el.children.push(n); }
    };
    el.setAttribute = (name, value) => {
      bump('attr');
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
    el.removeAttribute = (name) => { bump('attr'); el.attributes.delete(name); };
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
  // Elements created later get ownerDocument from the document factory closure below.
  const rawCreate = doc.createElement;
  doc.createElement = (t) => { const e = rawCreate(t); e.ownerDocument = doc; return e; };
  const rawCreateNS = doc.createElementNS;
  doc.createElementNS = (_ns, t) => { const e = rawCreateNS(_ns, t); e.ownerDocument = doc; return e; };
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
  return doc;
}

function findByClass(root, className) {
  if (!root) return null;
  if (root.classList && root.classList.contains(className)) return root;
  for (const child of root.children || []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

const w2s = ({ x, z }) => ({ x: x + 720, y: z + 450, onScreen: true });

function baseState() {
  const pilot = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0.3, z: 0 }, vel: { x: 70, z: 0 }, rot: 0, radius: 8, mass: 200,
    data: { combat: {}, weapons: [] }, occupantGeneration: 3,
  };
  const anchor = {
    id: 20, type: 'asteroid', alive: true, team: 0,
    pos: { x: 150, z: 145 }, vel: { x: 0, z: 0 }, radius: 34, mass: 5200,
    data: {}, occupantGeneration: 7,
  };
  const payload = {
    id: 21, type: 'payload', alive: true, team: 0,
    pos: { x: 180, z: 120 }, vel: { x: 0, z: 0 }, radius: 7, mass: 20,
    data: {}, occupantGeneration: 9,
  };
  return {
    mode: 'flight',
    simTime: 1,
    playerId: 1,
    player: { tether: { active: false, targetId: null } },
    entities: new Map([[1, pilot], [20, anchor], [21, payload]]),
    settings: { video: { motionReduce: true }, accessibility: { motionPreference: 'reduce' } },
    massline2: { cloak: { active: false, available: false, energy: 0.5, radius: 0 } },
    masslineAcquisition: {
      id: 'm-ready',
      validUntil: 999,
      selected: {
        targetId: 20, occupantGeneration: 7, status: 'ready', reason: null,
        targetLabel: 'Heavy Anchor', intentLabel: 'ANCHOR', context: 'massive-anchor-sling', confidence: 0.8,
      },
    },
  };
}

test('rope readouts write nothing on steady frames through the live update (ready, passive, held+throw, released)', (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => (now += 100));
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousEnabled = MASSLINE2_FLAGS.enabled;
  const previousThrow = MASSLINE2_FLAGS.throw;
  const writes = [];
  globalThis.document = makeCountingDocument(writes);
  globalThis.window = {
    innerWidth: 1440, innerHeight: 900, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.throw = true;
  const state = baseState();
  const pilot = state.entities.get(1);
  const hud = { ...masslineHud };
  let mark = null;
  const frame = () => {
    hud.update(1 / 60, state);
    mark = hud.paintSubmittedLineMark(state, mark);
  };
  // pos.x rolls the busy signature; cloak.energy rolls the quiescent one (passive aim). Both
  // stay inside the same rounded DOM values, so a correct binder still writes nothing.
  const nudge = (i) => {
    pilot.pos.x = i % 2 ? 0.301 : 0.3;
    if (state.massline2.cloak) state.massline2.cloak.energy = i % 2 ? 0.501 : 0.5;
  };
  const settle = (frames = 3) => { for (let i = 0; i < frames; i++) { nudge(i); frame(); } };
  const steady120 = (label) => {
    writes.length = 0;
    for (let i = 0; i < 120; i++) { nudge(i); frame(); }
    assert.equal(writes.length, 0,
      `${label}: steady frames must write nothing, got ${writes.length} (${writes.slice(0, 12).join(',')})`);
    console.log(`[hud-massline-bind] ${label}: writes/120 steady frames = ${writes.length}`);
  };
  try {
    hud.init({ state, helpers: { worldToScreen: w2s } });
    const root = () => document.getElementById('sf-ml2');
    const preview = () => findByClass(root(), 'ml2-preview');

    // Phase 1: ready acquisition caption.
    settle();
    assert.equal(preview().style.display, 'block', 'ready acquisition caption shows');
    assert.match(preview().textContent, /· x26 HUGE$/, `caption carries the mass tag (5200/200 = x26 HUGE, fh2-feel-verbs-line-aim-mass-tag): ${JSON.stringify(preview().textContent)}`);
    steady120('ready acquisition');

    // Phase 2: passive invalid aim (caption hidden, no words) — the bracket-writes-then-clears trap.
    state.masslineAcquisition = {
      id: 'm-invalid',
      validUntil: 999,
      selected: { targetId: 20, occupantGeneration: 7, status: 'invalid', reason: 'target_socket_unavailable' },
    };
    settle();
    assert.equal(preview().style.display, 'none', 'passive invalid aim stays quiet');
    steady120('passive invalid');

    // Phase 3: held rope, throw armed (held-throw caption + release diamond label).
    const payload = state.entities.get(21);
    state.player.tether = { active: true, targetId: 21, restLength: 180, strain: 0.1 };
    state.massline2 = {
      cloak: { active: false, available: false, energy: 0.5, radius: 0 },
      throw: {
        armed: true, payloadId: 21, aimTargetId: null,
        releaseTarget: { kind: 'point', pos: { x: 200, z: 0 } },
        solution: {
          valid: true, onSolution: true, errorRad: 0, tolRad: 0.1, interceptAngle: 0,
          predicted: { x: 200, z: 0 }, degraded: false, sampleTick: 1,
        },
      },
    };
    settle();
    assert.equal(preview().getAttribute('data-throw-cue'), '1', 'held payload shows the throw cue');
    assert.match(preview().textContent, /THROW/, `held caption changed: ${JSON.stringify(preview().textContent)}`);
    const throwLabel = findByClass(root(), 'ml2-throw').children[0];
    assert.ok(throwLabel.textContent.length > 0, `throw diamond label changed: ${JSON.stringify(throwLabel.textContent)}`);
    assert.ok(payload.alive, 'payload still live');
    steady120('held rope + armed throw');

    // Phase 4: release — rope down, throw disarmed, ready acquisition again.
    state.player.tether = { active: false, targetId: null };
    state.massline2 = {
      cloak: { active: false, available: false, energy: 0.5, radius: 0 },
      throw: { armed: false, payloadId: null, solution: { valid: false } },
    };
    state.masslineAcquisition = {
      id: 'm-released',
      validUntil: 999,
      selected: {
        targetId: 20, occupantGeneration: 7, status: 'ready', reason: null,
        targetLabel: 'Heavy Anchor', intentLabel: 'ANCHOR', context: 'massive-anchor-sling', confidence: 0.8,
      },
    };
    settle();
    assert.match(preview().textContent, /· x26 HUGE$/, `post-release caption carries the mass tag: ${JSON.stringify(preview().textContent)}`);
    steady120('released');
  } finally {
    hud.destroy();
    MASSLINE2_FLAGS.enabled = previousEnabled;
    MASSLINE2_FLAGS.throw = previousThrow;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('non-lean throw mark (diamond label + ghost path) writes nothing on a repeated frame', () => {
  const writes = [];
  const fakeEl = () => {
    const el = {
      style: {},
      attrs: {},
      classes: new Set(),
      firstChild: null,
      lastChild: null,
    };
    let text = '';
    Object.defineProperty(el, 'textContent', {
      get() { return text; },
      set(v) { writes.push('text'); text = String(v ?? ''); },
    });
    el.classList = {
      toggle(name, on) { writes.push('class'); if (on) el.classes.add(name); else el.classes.delete(name); },
      contains(name) { return el.classes.has(name); },
    };
    el.setAttribute = (name, value) => { writes.push('attr'); el.attrs[name] = String(value); };
    el.style = new Proxy({}, {
      get(o, p) {
        if (p === 'setProperty') return (n, v) => { writes.push('style'); o[n] = String(v); };
        return o[p];
      },
      set(o, p, v) { writes.push('style'); o[p] = v; return true; },
    });
    return el;
  };
  const dom = {
    throwEl: fakeEl(), throwLabel: fakeEl(), selfEl: fakeEl(), selfLabel: fakeEl(),
    ghostSvg: fakeEl(), ghostPath: fakeEl(), ghostD: null,
  };
  const entities = new Map([[5, {
    id: 5, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6,
  }]]);
  const state = { entities, playerId: 1 };
  const armed = {
    armed: true, payloadId: 5, aimTargetId: null,
    releaseTarget: { kind: 'point', pos: { x: 200, z: 0 } },
    solution: {
      valid: true, onSolution: true, errorRad: 0, tolRad: 0.1, interceptAngle: 0,
      predicted: { x: 200, z: 0 }, fieldAware: true,
      projectedPath: [{ x: 0, z: 0 }, { x: 100, z: 20 }, { x: 200, z: 0 }],
    },
  };
  const previousLean = masslineHud._lean;
  masslineHud._lean = false;
  try {
    masslineHud._updateThrowMark(dom, armed, state, w2s);
    assert.equal(dom.ghostSvg.style.display, 'block', 'armed throw shows the ghost');
    assert.match(dom.ghostPath.attrs.d, /^M720 450/, 'ghost path painted');
    assert.ok(dom.throwLabel.textContent.length > 0, 'diamond label painted');
    writes.length = 0;
    masslineHud._updateThrowMark(dom, armed, state, w2s);
    assert.equal(writes.length, 0, `repeated throw-mark frame must write nothing, got (${writes.join(',')})`);
  } finally {
    masslineHud._lean = previousLean;
  }
});
