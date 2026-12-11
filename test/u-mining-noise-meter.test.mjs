// fh2-u-mining-noise-meter — the mining HUD's noise bar, driven through the real producer.
//
// The sim's noise meter (state.player.miningNoise in src/systems/mining.js) is never published,
// so the HUD mirrors it: it integrates the sim's own exported rates (+8/s beaming, −3/s idle,
// danger past 70) over sim time from the mining:start/stop edges it already mirrors. No sim
// event, no replay change. These tests drive the REAL module through the REAL bus with the
// REAL mining:start/stop payload shapes (mining.js:487ff / :877) and advancing simTime — the
// mirror value is never set by hand; beam time is the only input, exactly as live.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import {
  advanceNoiseMirror,
  miningHud,
  resolveNoiseBar,
} from '../src/ui/miningHud.js';
import {
  MINING_NOISE_DANGER,
  MINING_NOISE_DECAY_PER_S,
  MINING_NOISE_GAIN_PER_S,
} from '../src/systems/mining.js';

const NOW = 100;

test('the mirror runs the sim\u2019s published rates: +8/s beaming, \u22123/s idle, danger past 70', () => {
  assert.equal(MINING_NOISE_GAIN_PER_S, 8);
  assert.equal(MINING_NOISE_DECAY_PER_S, 3);
  assert.equal(MINING_NOISE_DANGER, 70);
  // One sim second of beam, then one second idle, clamped both ways — the sim's own arithmetic.
  assert.equal(advanceNoiseMirror(0, true, 1), 8);
  assert.equal(advanceNoiseMirror(16, false, 1), 13);
  assert.equal(advanceNoiseMirror(98, true, 1), 100, 'clamped at the meter top');
  assert.equal(advanceNoiseMirror(2, false, 10), 0, 'clamped at quiet');
  const cue = resolveNoiseBar({ beaming: true, noise: 71 });
  assert.equal(cue.visible, true);
  assert.equal(cue.danger, true, 'past the sim\u2019s danger line');
  assert.equal(cue.dangerPct, 0.7, 'the tick sits at 70% of the bar');
  assert.equal(resolveNoiseBar({ beaming: true, noise: 70 }).danger, false,
    'exactly on the line is not past it (the sim emits on the crossing)');
  assert.equal(resolveNoiseBar({ beaming: false, noise: 90 }).visible, false,
    'the bar exists only while beaming, however loud the meter still is');
  assert.equal(resolveNoiseBar({ beaming: true, noise: 1 }).visible, false,
    'a beam tap under the visible floor shows nothing');
});

// ── mounted: real module, real bus, shared fake-document pattern ───────────────────────────────

function fakeDocument() {
  const roots = [];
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
      style: { display: '' },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        this.children = this.children.filter((entry) => entry !== child);
        child.parentNode = null;
      },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'class') this.className = String(value);
        if (name === 'id') this.id = String(value);
      },
    };
    node.classList = {
      contains(name) { return node.className.split(/\s+/).includes(name); },
      add(name) { if (!this.contains(name)) node.className = `${node.className} ${name}`.trim(); },
      remove(name) {
        node.className = node.className.split(/\s+/)
          .filter((entry) => entry && entry !== name).join(' ');
      },
      toggle(name, force) {
        const enabled = force === undefined ? !this.contains(name) : !!force;
        if (enabled) this.add(name); else this.remove(name);
        return enabled;
      },
    };
    return node;
  };
  const body = makeNode('body');
  const head = makeNode('head');
  const hud = makeNode('div');
  hud.id = 'hud';
  body.appendChild(hud);
  roots.push(head, body);
  const getElementById = (id) => {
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
    documentElement: { clientWidth: 1440, clientHeight: 900 },
    createElement: makeNode,
    createElementNS: (ns, tag) => makeNode(`svg:${tag}`),
    getElementById,
  };
}

function flightState() {
  return {
    mode: 'flight',
    ui: { docked: false },
    simTime: NOW,
    settings: { video: { motionReduce: false }, accessibility: {} },
    playerId: 'player',
    entities: new Map(),
  };
}

function mountInstrument(state) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = fakeDocument();
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  const bus = createBus();
  const hud = Object.create(miningHud);
  hud.init({
    state,
    bus,
    helpers: {
      worldToScreen: (v) => ({ x: 700 + (v.x || 0) * 2, y: 300, onScreen: true }),
    },
  });
  hud.update(1 / 60, state);
  return {
    bus,
    hud,
    state,
    mark: hud._dom.mark,
    dom: hud._dom,
    cleanup() {
      hud.destroy();
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
      if (previousWindow === undefined) delete globalThis.window;
    },
  };
}

const classesOf = (node) => node.className.split(/\s+/).filter(Boolean);

test('the bar rises with beam time, hides on release, and resumes from the decayed meter', () => {
  const t = mountInstrument(flightState());
  try {
    // Beam engages (real mining:start shape): at zero beam-time the bar is not there yet.
    t.bus.emit('mining:start', { minerId: 'player', targetId: 'ast_1', verb: 'mine', position: { x: 120, z: 0 } });
    t.hud.update(1 / 60, t.state);
    assert.equal(t.dom.noise.style.display, 'none', 'no beam time yet — no bar');
    assert.equal(t.mark.style.display, 'none', 'a cold, quiet beam shows no instrument');

    // One sim second of beam: +8/s on the sim's own rate.
    t.state.simTime = NOW + 1;
    t.hud.update(1 / 60, t.state);
    assert.equal(t.mark.style.display, 'block');
    assert.equal(t.dom.noise.style.display, 'block', 'the bar exists while beaming');
    assert.equal(t.dom.noiseFill.style.width, '8%', 'one second at +8/s');
    assert.ok(!classesOf(t.mark).includes('mining-noise-danger'));
    assert.match(t.mark.attributes['aria-label'] || '', /mining noise 8 percent/);

    // A second second doubles it.
    t.state.simTime = NOW + 2;
    t.hud.update(1 / 60, t.state);
    assert.equal(t.dom.noiseFill.style.width, '16%');

    // Release (real mining:stop shape): the bar retires with the beam, but the meter keeps
    // decaying underneath at −3/s — half a second idle takes it to 14.5.
    t.bus.emit('mining:stop', { minerId: 'player', targetId: 'ast_1', position: null });
    t.state.simTime = NOW + 2.5;
    t.hud.update(1 / 60, t.state);
    assert.equal(t.mark.style.display, 'none', 'idle: the whole instrument is gone');
    assert.ok(Math.abs(t.hud._noise - 14.5) < 1e-9, 'the mirror decayed while hidden');

    // Re-engage for a quarter second: the bar resumes from the decayed meter, not from 0 or 16.
    t.bus.emit('mining:start', { minerId: 'player', targetId: 'ast_1', verb: 'mine', position: { x: 120, z: 0 } });
    t.state.simTime = NOW + 2.75;
    t.hud.update(1 / 60, t.state);
    assert.equal(t.dom.noise.style.display, 'block');
    assert.equal(t.dom.noiseFill.style.width, '17%', '14.5 decayed + 2.0 of fresh beam, rounded');
  } finally {
    t.cleanup();
  }
});

test('past the danger line the fill turns, the tick explains it, and a drone beam stays silent', () => {
  const t = mountInstrument(flightState());
  try {
    // Run sim time forward in frame-sized steps, like the live loop (the mirror integrates
    // between frames, so beam edges land where the events put them, not where a jump does).
    const stepTo = (target) => {
      while (t.state.simTime < target) {
        t.state.simTime = Math.min(target, t.state.simTime + 0.05);
        t.hud.update(1 / 60, t.state);
      }
    };
    // A drone's beam is not the player's noise: the mirror never moves.
    t.bus.emit('mining:start', { minerId: 'drone_7', targetId: 'ast_9', verb: 'mine', position: { x: 10, z: 0 } });
    stepTo(NOW + 5);
    assert.equal(t.hud._noise, 0, 'only the player\u2019s beam feeds the player\u2019s bar');
    assert.equal(t.mark.style.display, 'none');
    t.bus.emit('mining:stop', { minerId: 'drone_7', targetId: 'ast_9', position: null });

    // The player beams for ten sim seconds: 80 on the meter, past the 70 danger line.
    stepTo(NOW + 10);
    t.bus.emit('mining:start', { minerId: 'player', targetId: 'ast_1', verb: 'mine', position: { x: 120, z: 0 } });
    stepTo(NOW + 15);
    assert.equal(t.dom.noiseFill.style.width, '40%', 'five seconds at +8/s, still quiet-side');
    assert.ok(!classesOf(t.mark).includes('mining-noise-danger'));

    stepTo(NOW + 20);
    assert.equal(t.dom.noiseFill.style.width, '80%', 'ten seconds at +8/s');
    assert.ok(classesOf(t.mark).includes('mining-noise-danger'),
      'past the line the fill takes the danger token');
    assert.match(t.mark.attributes['aria-label'] || '', /past the danger line/);

    // The tick on the bar is painted at the sim's danger fraction.
    const tick = t.dom.noise.children.find((c) => c.className === 'sf-mining-noise-tick');
    assert.ok(tick, 'the danger tick exists on the bar');
    assert.equal(tick.style.left, '70%');
  } finally {
    t.cleanup();
  }
});
