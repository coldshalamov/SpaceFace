import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { rateRelease } from '../src/systems/tetherGameplay.js';
import { masslineHud, releaseVerdictCopy } from '../src/ui/masslineHud.js';

// CV-THROW-1 — the cut-grade teaching slice. A deliberate cut gets a world-anchored verdict
// pill naming the grade and the measured cause; a snapped line is a consequence, not a
// lesson, so only `deliberate` ratings may ever reach the pill.

const player = () => ({
  id: 1, type: 'ship', alive: true, team: 0,
  pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0, radius: 8, mass: 200,
  data: { combat: {}, weapons: [] },
});

const payload = (id, x, z) => ({
  id, occupantGeneration: id + 100, type: 'asteroid', alive: true, team: 0,
  pos: { x, z }, vel: { x: 0, z: 0 }, radius: 20, mass: 5200, data: {},
});

const receiptFacts = (rock, load = 0.55) => ({
  targetGeneration: rock.occupantGeneration, targetX: rock.pos.x, targetZ: rock.pos.z,
  tonnageU: rock.mass, load, receiptStrain: 0.14,
});

function initHud(state) {
  // 026dfcd229 [fh2:fh2-engine-sim-31]: masslineHud subscribes its receipt mirrors
  // only with a document (the browser lane); a DOM-less init is a pure no-op, so
  // verdict fixtures run under the fake document like the pill-render test does.
  if (globalThis.document === undefined) globalThis.document = fakeDocument();
  const bus = createBus();
  const hud = Object.assign({}, masslineHud);
  hud.init({ state, bus, helpers: { worldToScreen: (p) => ({ x: p.x + 300, y: p.z + 200, onScreen: true }) } });
  return { bus, hud };
}

test('CV-THROW-1 verdict copy names the grade and its measured cause', () => {
  assert.equal(releaseVerdictCopy({ classification: 'razor', releasedAtApex: true }), 'WELL TIMED · AT THE APEX');
  assert.equal(releaseVerdictCopy({ classification: 'razor', technique: 'swing' }), 'WELL TIMED · AT THE CREST', 'the Line speaks one grammar, director 2026-11-23');
  assert.equal(releaseVerdictCopy({ classification: 'clean', technique: 'swing' }), 'CLEAN · AT THE CREST');
  assert.equal(releaseVerdictCopy({ classification: 'good', technique: 'swing' }), 'GOOD · NEEDED MORE SPEED');
  assert.equal(releaseVerdictCopy({ classification: 'messy', technique: 'tow' }), 'MESSY · NEVER SWUNG');
  assert.equal(releaseVerdictCopy({ classification: 'messy', technique: 'radial' }), 'MESSY · OFF THE ARC');
  assert.equal(releaseVerdictCopy({ classification: 'messy', technique: 'slack' }), 'MESSY · ROPE NOT LOADED');
  assert.equal(releaseVerdictCopy({ classification: 'messy', technique: 'unobserved' }), 'MESSY · UNGRADED');
  assert.equal(releaseVerdictCopy(null), '');
});

test('CV-THROW-1 rateRelease marks deliberate cuts and never calls a break an apex', () => {
  const p = player();
  const rock = payload(7, 120, 60);
  const state = {
    tick: 100, simTime: 5, playerId: p.id,
    player: { tether: { active: true, targetId: rock.id, phase: 'taut', load: 0.55, strain: 0.14 }, masslineTelemetry: {} },
    entities: new Map([[p.id, p], [rock.id, rock]]),
  };
  const cut = rateRelease(state, rock.id, { deliberate: true });
  assert.equal(cut.deliberate, true, 'a player-initiated release is marked deliberate');
  assert.deepEqual({ targetGeneration: cut.targetGeneration, targetX: cut.targetX, targetZ: cut.targetZ,
    tonnageU: cut.tonnageU, load: cut.load, receiptStrain: cut.receiptStrain }, receiptFacts(rock));
  const breakRating = rateRelease(state, rock.id);
  assert.equal(breakRating.deliberate, false, 'a break/target-loss rating is not deliberate');
  assert.equal(breakRating.releasedAtApex, false,
    'a non-deliberate rating can never claim the apex read');
});

test('CV-THROW-1 only deliberate release ratings write a verdict, anchored at the payload', () => {
  const p = player();
  const rock = payload(7, 120, 60);
  const state = {
    simTime: 10,
    masslineDenial: null,
    masslineReleaseVerdict: null,
    player: { tether: { active: false } },
    entities: new Map([[p.id, p], [rock.id, rock]]),
  };
  const { bus } = initHud(state);

  bus.emit('tether:releaseRated', { targetId: rock.id, classification: 'messy', technique: 'tow' });
  assert.equal(state.masslineReleaseVerdict, null,
    'a rating without deliberate=true is evidence, not coaching — the pill stays silent');

  bus.emit('tether:releaseRated', {
    targetId: rock.id, classification: 'razor', technique: 'swing',
    deliberate: true, releasedAtApex: true, ...receiptFacts(rock),
  });
  const verdict = state.masslineReleaseVerdict;
  assert.ok(verdict, 'a deliberate release lands the verdict');
  assert.equal(verdict.classification, 'razor');
  assert.equal(verdict.technique, 'swing');
  assert.equal(verdict.releasedAtApex, true);
  assert.equal(verdict.targetId, rock.id);
  assert.equal(verdict.targetGeneration, rock.occupantGeneration);
  assert.equal(verdict.atX, rock.pos.x, 'the pill anchors at the released body');
  assert.equal(verdict.atZ, rock.pos.z);
  assert.ok(verdict.untilSimTime > state.simTime, 'the verdict carries a quantized expiry');

  bus.emit('tether:latched', { targetId: 99 });
  assert.equal(state.masslineReleaseVerdict, null,
    'a subsequent latch clears the verdict immediately — the tether mirror is the truth');
});

test('CV-THROW-1 the verdict pill renders the grade, anchors on the body, and expires', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => { now += 100; return now; });
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  try {
    const p = player();
    const rock = payload(7, 120, 60);
    const state = {
      mode: 'flight',
      simTime: 10,
      playerId: p.id,
      player: { tether: { active: false, targetId: null } },
      entities: new Map([[p.id, p], [rock.id, rock]]),
      settings: { video: { motionReduce: true }, accessibility: { motionPreference: 'reduce' } },
      massline2: {},
      masslineReleaseVerdict: null,
    };
    const { bus, hud } = initHud(state);
    const submit = () => {
      hud.update(1 / 60, state);
      hud.paintSubmittedLineMark(state);
    };
    bus.emit('tether:releaseRated', {
      targetId: rock.id, classification: 'razor', technique: 'swing',
      deliberate: true, releasedAtApex: true, ...receiptFacts(rock),
    });
    submit();

    const root = document.getElementById('sf-ml2');
    const preview = findByClass(root, 'ml2-preview');
    const mark = findByClass(root, 'ml2-preview-mark');
    assert.equal(preview.style.display, 'block', 'the verdict owns the pill slot while it lives');
    assert.equal(preview.textContent, 'WELL TIMED',
      'Adventure reads one plain grade word; the cause stays in details copy');
    assert.equal(preview.attributes['data-bracket-state'], 'verdict');
    assert.equal(preview.attributes['data-target-id'], String(rock.id));
    assert.equal(preview.classList.contains('ml2-preview-verdict'), true);
    assert.equal(preview.classList.contains('ml2-verdict-razor'), true);
    assert.equal(mark.classList.contains('ml2-shape-can'), true,
      'an earned cut keeps the solid diamond — the mark is a result, not a denial');
    assert.equal(mark.attributes['aria-label'], 'WELL TIMED');
    assert.equal(mark.style.transform, 'translate3d(420px, 260px, 0)', 'the stamped live body anchors the mark');

    // A messy cut reads differently — weaker shape, warn grade.
    state.masslineReleaseVerdict = null;
    bus.emit('tether:releaseRated', {
      targetId: rock.id, classification: 'messy', technique: 'tow', deliberate: true, ...receiptFacts(rock),
    });
    submit();
    assert.equal(preview.textContent, 'MESSY',
      'Adventure keeps the grade word; the measured cause is details copy');
    assert.equal(preview.classList.contains('ml2-verdict-messy'), true);
    assert.equal(preview.classList.contains('ml2-verdict-razor'), false,
      'a new grade must not inherit the previous grade class');
    assert.equal(mark.classList.contains('ml2-shape-range'), true,
      'a sub-razor grade shows the broken ring, not the earned diamond');

    // The worker's presentation snapshot carries the throw tick and payload, without wall time.
    state.massline2.throw = { lastThrow: { tick: 600, releaseId: 'throw:600', payloadId: rock.id } };
    bus.emit('tether:releaseRated', {
      targetId: rock.id, classification: 'messy', technique: 'tow', deliberate: true,
      observedTick: 601, ...receiptFacts(rock),
    });
    submit();
    assert.equal(preview.textContent, 'QUICK');
    assert.equal(preview.classList.contains('ml2-verdict-good'), true);
    assert.equal(mark.classList.contains('ml2-verdict-good'), true);
    assert.equal(mark.classList.contains('ml2-verdict-messy'), false);

    bus.emit('tether:releaseRated', {
      targetId: rock.id, classification: 'messy', technique: 'tow', deliberate: true,
      observedTick: 617, ...receiptFacts(rock),
    });
    submit();
    assert.equal(preview.textContent, 'MESSY', 'a later ordinary cut does not inherit the old throw');
    assert.equal(preview.classList.contains('ml2-verdict-good'), false);
    assert.equal(mark.classList.contains('ml2-verdict-good'), false);

    // Expiry: past untilSimTime the slot returns to ordinary acquisition state.
    state.simTime = 12.5;
    submit();
    assert.equal(preview.style.display, 'none', 'an expired verdict stops drawing');

    hud.destroy();
    assert.equal(state.masslineReleaseVerdict, null, 'destroy clears the verdict field');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('an unstamped legacy release never borrows the current entity life or position', () => {
  const rock = payload(7, 120, 60);
  const state = { mode: 'flight', simTime: 10, playerId: 1, player: { tether: { active: false } },
    entities: new Map([[rock.id, rock]]) };
  const { bus, hud } = initHud(state), receipts = [];
  bus.on('toast', p => { if (p.channel === 'massline') receipts.push(p.text); });
  bus.emit('tether:releaseRated', { targetId: rock.id, deliberate: true, load: 0 });
  assert.equal(state.masslineReleaseVerdict.targetGeneration, null);
  assert.equal(state.masslineReleaseVerdict.atX, null);
  assert.equal(state.masslineReleaseVerdict.atZ, null);
  assert.deepEqual(receipts, [], 'the Line speaks one grammar, director 2026-11-23: no tonnes and no strain percent');
  hud.destroy();
});

function findByClass(root, className) {
  if (!root) return null;
  if (root.classList && root.classList.contains(className)) return root;
  for (const child of root.children || []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

function fakeDocument() {
  const makeNode = (tagName) => {
    const node = {
      tagName,
      id: '',
      className: '',
      children: [],
      parentNode: null,
      isConnected: true,
      textContent: '',
      attributes: {},
      style: {
        display: '',
        transform: '',
        setProperty(name, value) { this[name] = value; },
      },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      append(...children) { for (const child of children) this.appendChild(child); },
      removeChild(child) { this.children = this.children.filter((entry) => entry !== child); child.parentNode = null; },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'class') this.className = String(value);
        if (name === 'id') this.id = String(value);
      },
    };
    node.classList = {
      contains(name) { return node.className.split(/\s+/).includes(name); },
      add(name) { if (!this.contains(name)) node.className = `${node.className} ${name}`.trim(); },
      remove(name) { node.className = node.className.split(/\s+/).filter((entry) => entry && entry !== name).join(' '); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !this.contains(name) : !!force;
        if (shouldAdd) this.add(name); else this.remove(name);
        return shouldAdd;
      },
    };
    return node;
  };
  const body = makeNode('body');
  const head = makeNode('head');
  const hud = makeNode('div');
  hud.id = 'hud';
  body.appendChild(hud);
  const roots = [head, body];
  const byId = (id) => {
    const visit = (node) => {
      if (node.id === id) return node;
      for (const child of node.children) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    for (const root of roots) {
      const found = visit(root);
      if (found) return found;
    }
    return null;
  };
  return {
    body,
    head,
    createElement: makeNode,
    createElementNS: (_namespace, tagName) => makeNode(tagName),
    getElementById: byId,
  };
}
