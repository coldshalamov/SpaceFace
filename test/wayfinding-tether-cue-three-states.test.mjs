// fh2-wayfinding-tether-cue-three-states — the held cue answers latched / throw-ready /
// cut-free from live rope custody, teaching the throw action through the current binding
// on kbm, gamepad and touch. Drives the real masslineHud update + submitted-mark paint.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { masslineHud, tetherCueRead } from '../src/ui/masslineHud.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { setPromptDevice } from '../src/ui/bindings.js';

function fakeDocument() {
  const makeNode = (tagName) => {
    const node = {
      tagName, id: '', className: '', children: [], parentNode: null, isConnected: true,
      textContent: '', attributes: {},
      style: { display: '', transform: '', setProperty(name, value) { this[name] = value; } },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      append(...kids) { kids.forEach((k) => this.appendChild(k)); },
      removeChild(child) { this.children = this.children.filter((e) => e !== child); child.parentNode = null; },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'class') this.className = String(value);
        if (name === 'id') this.id = String(value);
      },
    };
    node.classList = {
      contains(name) { return node.className.split(/\s+/).includes(name); },
      add(name) { if (!this.contains(name)) node.className = `${node.className} ${name}`.trim(); },
      remove(name) { node.className = node.className.split(/\s+/).filter((e) => e && e !== name).join(' '); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !this.contains(name) : !!force;
        if (shouldAdd) this.add(name); else this.remove(name);
        return shouldAdd;
      },
    };
    return node;
  };
  const body = makeNode('body'); const head = makeNode('head'); const hud = makeNode('div');
  hud.id = 'hud'; body.appendChild(hud);
  const byId = (id) => {
    const visit = (node) => {
      if (node.id === id) return node;
      for (const child of node.children) { const found = visit(child); if (found) return found; }
      return null;
    };
    return visit(head) || visit(body);
  };
  return { body, head, createElement: makeNode, createElementNS: (_ns, tag) => makeNode(tag), getElementById: byId };
}

function findByClass(root, className) {
  if (!root) return null;
  if (root.classList?.contains(className)) return root;
  for (const child of root.children || []) { const found = findByClass(child, className); if (found) return found; }
  return null;
}

test('tetherCueRead: only a live sever is cut-free; grades, breaks and expiry read null', () => {
  assert.equal(tetherCueRead(null), null);
  const base = { simTime: 10, playerId: 1, player: { tether: { active: false, targetId: null } } };
  const withVerdict = (v) => ({ ...base, masslineReleaseVerdict: v });
  assert.equal(tetherCueRead(withVerdict({ classification: 'clean', untilSimTime: 99 }))?.phase ?? null, null);
  assert.equal(tetherCueRead(withVerdict({ broke: true, untilSimTime: 99 }))?.phase ?? null, null);
  assert.equal(tetherCueRead(withVerdict({ severed: true, untilSimTime: 5 }))?.phase ?? null, null,
    'an expired sever must not linger as cut-free');
  const cut = tetherCueRead(withVerdict({ severed: true, targetId: 21, untilSimTime: 99 }));
  assert.equal(cut.phase, 'cut-free');
  assert.equal(cut.text, 'CUT');
  assert.equal(cut.ariaLabel, 'Line cut.');
});

test('held cue progresses latched → throw-ready → cut-free on the live binding per device', (t) => {
  const prevFlags = { enabled: MASSLINE2_FLAGS.enabled, throw: MASSLINE2_FLAGS.throw };
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.throw = true;
  setPromptDevice('kbm');
  t.after(() => {
    setPromptDevice('kbm');
    MASSLINE2_FLAGS.enabled = prevFlags.enabled;
    MASSLINE2_FLAGS.throw = prevFlags.throw;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  });

  const pilot = { id: 1, type: 'ship', alive: true, team: 0, occupantGeneration: 1,
    pos: { x: 0, z: 0 }, vel: { x: 70, z: 0 }, rot: 0, radius: 8, mass: 200, data: { combat: {}, weapons: [] } };
  const payload = { id: 21, type: 'payload', alive: true, team: 0, occupantGeneration: 121,
    pos: { x: 200, z: 155 }, vel: { x: 0, z: 0 }, radius: 7, mass: 20, data: {} };
  const solution = { valid: true, onSolution: false, errorRad: 0.4, tolRad: 0.1, interceptAngle: 0,
    predicted: { x: 200, z: 0 }, degraded: false, sampleTick: 1 };
  const state = {
    mode: 'flight', simTime: 10, playerId: 1,
    player: { targetId: null, tether: { active: true, targetId: 21, restLength: 180, strain: 0.1 } },
    entities: new Map([[1, pilot], [21, payload]]),
    settings: { controls: { bindings: { tether: ['KeyQ'] } },
      video: { motionReduce: true, fov: 60 }, accessibility: { motionPreference: 'reduce' } },
    massline2: { cloak: { active: false, available: false, energy: 0.5, radius: 0 },
      throw: { armed: true, payloadId: 21, aimTargetId: null, solution } },
    masslineAcquisition: null, masslineDenial: null, masslineReleaseVerdict: null,
  };
  const hud = Object.assign({}, masslineHud);
  hud.init({ state, bus: createBus(),
    helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
  const preview = () => findByClass(document.getElementById('sf-ml2'), 'ml2-preview');
  const frame = () => {
    hud.update(1 / 60, state);
    hud._submittedPreviewAt = -Infinity; // the frame owner calls this on its own clock
    hud.paintSubmittedLineMark(state, null);
  };

  try {
    // 1. Latched without throwing: held cargo, window shut — says so, names the live key,
    //    and never implies the perfect frame is required.
    frame();
    assert.equal(preview().textContent, 'LATCHED · Q · THROW ANYTIME');
    assert.equal(preview().attributes['data-tether-cue'], 'latched');
    assert.equal(preview().attributes['data-window'], '0');
    assert.match(preview().attributes['aria-label'], /any time/);

    // 2. The release window opens: same binding, ready state.
    solution.onSolution = true;
    solution.errorRad = 0;
    frame();
    assert.equal(preview().textContent, 'ON TARGET · Q · THROW ANYTIME');
    assert.equal(preview().attributes['data-tether-cue'], 'throw-ready');
    assert.equal(preview().attributes['data-window'], '1');
    assert.match(preview().attributes['aria-label'], /On target.*any time/);

    // 3. Touch teaches the flick gesture, not a tapped key.
    setPromptDevice('touch');
    solution.onSolution = false;
    pilot.pos.x += 0.301; // roll the HUD signature so the caption repaints
    frame();
    assert.equal(preview().textContent, 'LATCHED · FLICK · THROW ANYTIME');

    // 4. Gamepad teaches its own glyph for the same action.
    setPromptDevice('gamepad');
    pilot.pos.x += 0.301;
    frame();
    assert.match(preview().textContent, /^LATCHED · .+ · THROW ANYTIME$/,
      `gamepad cue must name the pad glyph: ${preview().textContent}`);
    assert.doesNotMatch(preview().textContent, /FLICK|Q ·/);

    // 5. A real cut: custody gone, the severed verdict pill is the cut-free instant.
    setPromptDevice('kbm');
    state.player.tether = { active: false, targetId: null };
    state.massline2.throw = { armed: false, payloadId: null, solution: { valid: false } };
    state.masslineReleaseVerdict = { severed: true, targetId: 21, targetGeneration: 121,
      atX: 200, atZ: 155, untilSimTime: state.simTime + 1.8 };
    frame();
    assert.equal(preview().textContent, 'CUT');
    assert.equal(preview().attributes['data-tether-cue'], 'cut-free');
    assert.equal(preview().attributes['aria-label'], 'Line cut.');
  } finally {
    hud.destroy();
  }
});
