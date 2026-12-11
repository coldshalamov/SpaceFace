// fh2-u-mining-noise-meter — the mining HUD's noise bar, driven through the real producer.
//
// The bar draws the sim's own meter (state.player.miningNoise, written by mining.update's
// _updateMiningNoise: +8/s beaming, −3/s idle, danger past 70). These tests hold a REAL beam
// through the REAL mining.update (seed 4242, mk1 beam on a common rock — the
// mining-beam-heat-no-lockout harness) and assert the rendered bar equals the sim's value:
// while rising, past the danger line, after beam edges that happen between HUD updates, and
// after a simulated load/sector reset that restores residual noise into state.player.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { SIM_DT } from '../src/core/sim.js';
import {
  MINING_HUD_CSS,
  miningHud,
  resolveNoiseBar,
  simMiningNoise,
} from '../src/ui/miningHud.js';
import {
  MINING_NOISE_DANGER,
  MINING_NOISE_DECAY_PER_S,
  MINING_NOISE_GAIN_PER_S,
  mining as miningBase,
} from '../src/systems/mining.js';

const SEED = 4242;

test('the sim rates stand, and the bar reads the sim value: clamped, danger past 70', () => {
  assert.equal(MINING_NOISE_GAIN_PER_S, 8);
  assert.equal(MINING_NOISE_DECAY_PER_S, 3);
  assert.equal(MINING_NOISE_DANGER, 70);
  // The reader is a pure pass-through of state.player.miningNoise (the domain mirror ships
  // the whole player root), clamped to the meter and quiet when the field is absent.
  assert.equal(simMiningNoise({ player: { miningNoise: 55 } }), 55);
  assert.equal(simMiningNoise({ player: { miningNoise: 140 } }), 100, 'clamped at the meter top');
  assert.equal(simMiningNoise({ player: { miningNoise: -4 } }), 0, 'clamped at quiet');
  assert.equal(simMiningNoise({ player: {} }), 0, 'an absent meter reads quiet');
  assert.equal(simMiningNoise({}), 0);
  assert.equal(simMiningNoise(null), 0);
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

test('forced-colors: the fill is Highlight against a CanvasText track, never both CanvasText', () => {
  assert.match(MINING_HUD_CSS, /\.sf-mining-noise \{ background: CanvasText;/,
    'the track stays CanvasText in forced-colors');
  assert.match(MINING_HUD_CSS, /\.sf-mining-noise-fill \{ background: Highlight;/,
    'the fill takes Highlight so the filled level stays readable');
});

// ── rig: real mining system + real HUD instrument on one shared bus/state ─────────────────────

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

function makeRig() {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = fakeDocument();
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };

  const playerEnt = {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 6,
    flags: { docked: false },
    data: { miningBeam: { tierId: 'beam_mk1', directToCargo: false } },
  };
  // A deep rock: a ten-second hold must not empty it (the beam keeps biting through the peg).
  const asteroid = {
    id: 2,
    type: 'asteroid',
    alive: true,
    pos: { x: 60, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    mass: 400,
    hull: 100000,
    hullMax: 100000,
    data: { typeId: 'ast_common_rock', oreHP: 100000, oreHPMax: 100000, commodityId: 'cmdty_silicate' },
  };
  const state = {
    mode: 'flight',
    playerId: playerEnt.id,
    simTime: 0,
    tick: 0,
    meta: { seed: SEED },
    rng: mulberry32(SEED),
    player: {
      cargo: { items: {}, capVolume: 500, capMass: 1000, usedVolume: 0, usedMass: 0 },
      miningNoise: 0,
    },
    input: { aimAngle: 0, fireGroup: 0, actions: {} },
    entities: new Map([[playerEnt.id, playerEnt], [asteroid.id, asteroid]]),
    entityList: [playerEnt, asteroid],
    world: { currentSectorId: 'sector_test' },
    ui: { docked: false },
    settings: { video: { motionReduce: false }, accessibility: {} },
  };
  const bus = createBus();
  let nextId = 10;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, ...spec, data: spec.data || {} };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const mining = { ...miningBase };
  mining.init({ state, bus, helpers, registry: { get: () => null } });

  const hud = Object.create(miningHud);
  hud.init({
    state,
    bus,
    helpers: {
      worldToScreen: (v) => ({ x: 700 + (v.x || 0) * 2, y: 300, onScreen: true }),
    },
  });

  const rig = {
    state,
    bus,
    hud,
    dom: null,
    mark: null,
    // Run the REAL sim producer; deliberately does NOT render the HUD, so tests can put
    // beam edges between HUD updates exactly as a skipped frame would.
    simTick(count, firing) {
      state.input.fireGroup = firing ? 2 : 0;
      for (let i = 0; i < count; i++) {
        mining.update(SIM_DT, state);
        state.simTime += SIM_DT;
        state.tick += 1;
      }
    },
    hudFrame() {
      hud.update(SIM_DT, state);
    },
    barPct() {
      const width = rig.dom && rig.dom.noiseFill.style.width;
      return width ? Number.parseFloat(width) : Number.NaN;
    },
    assertBarEqualsSim(label) {
      const sim = state.player.miningNoise;
      assert.equal(rig.dom.noise.style.display, 'block', `${label}: the bar exists while beaming (sim ${sim})`);
      assert.equal(rig.barPct(), Math.round(sim), `${label}: bar equals the sim meter`);
      assert.match(rig.mark.attributes['aria-label'] || '', new RegExp(`mining noise ${Math.round(sim)} percent`),
        `${label}: aria speaks the sim value`);
    },
    cleanup() {
      hud.destroy();
      bus.clear();
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    },
  };
  rig.hudFrame();
  rig.dom = hud._dom;
  rig.mark = hud._dom.mark;
  return rig;
}

const classesOf = (node) => node.className.split(/\s+/).filter(Boolean);

test('a real held beam: the bar equals the sim meter at every step, into the danger colours', () => {
  const rig = makeRig();
  try {
    // ~1 s of real beam on the rock: the sim meter climbs at +8/s and the bar tracks it.
    rig.simTick(60, true);
    rig.hudFrame();
    assert.ok(rig.state.player.miningNoise > 6, `the sim meter rose (got ${rig.state.player.miningNoise})`);
    rig.assertBarEqualsSim('after ~1 s of beam');
    assert.ok(!classesOf(rig.mark).includes('mining-noise-danger'), 'still quiet-side of the line');

    // Hold to ~10 s total: past the 70 danger line the fill turns and the aria says why.
    rig.simTick(540, true);
    rig.hudFrame();
    assert.ok(rig.state.player.miningNoise > 70,
      `the sim meter crossed danger (got ${rig.state.player.miningNoise})`);
    rig.assertBarEqualsSim('past the danger line');
    assert.ok(classesOf(rig.mark).includes('mining-noise-danger'),
      'past the line the fill takes the danger token');
    assert.match(rig.mark.attributes['aria-label'] || '', /past the danger line/);

    // The tick on the bar is painted at the sim's danger fraction.
    const tick = rig.dom.noise.children.find((c) => c.className === 'sf-mining-noise-tick');
    assert.ok(tick, 'the danger tick exists on the bar');
    assert.equal(tick.style.left, '70%');
  } finally {
    rig.cleanup();
  }
});

test('beam edges between HUD updates cannot drift the bar: it always equals the sim meter', () => {
  const rig = makeRig();
  try {
    // One second of beam with NO HUD frame in between: the start edge lands on the bus, the
    // sim integrates every tick, and the first rendered frame must already show the truth.
    rig.simTick(60, true);
    rig.hudFrame();
    rig.assertBarEqualsSim('edges skipped: first frame after 1 s of beam');

    // Release for a second and re-engage for half a second, again with no HUD frame: the sim
    // decays idle then climbs; a sheet integrating elapsed time at the final rate would read
    // ~20 here. The real meter sits near 9.
    rig.simTick(60, false);
    rig.simTick(30, true);
    rig.hudFrame();
    const sim = rig.state.player.miningNoise;
    assert.ok(sim > 6 && sim < 13, `release+re-engage landed near 9 on the sim meter (got ${sim})`);
    rig.assertBarEqualsSim('edges skipped: release and re-engage between frames');
  } finally {
    rig.cleanup();
  }
});

test('after a simulated load (and sector reset) the bar shows the restored residual, not zero', () => {
  const rig = makeRig();
  try {
    rig.simTick(30, true);
    rig.simTick(30, false);
    rig.hudFrame();

    // A save carries the whole player object: restore one with residual noise near danger,
    // fire the real load reset the sim itself listens for, and beam again on the SAME HUD
    // instance (no remount to hide behind).
    rig.state.player.miningNoise = 55;
    rig.bus.emit('save:loaded', {});
    rig.simTick(30, true);
    rig.hudFrame();
    assert.ok(rig.state.player.miningNoise > 50,
      `the restored residual survived the load (sim ${rig.state.player.miningNoise})`);
    rig.assertBarEqualsSim('after save load with residual noise');

    // Same story across a sector change: residual in, real reset event, beam — bar equals sim.
    rig.simTick(30, false);
    rig.state.player.miningNoise = 20;
    rig.bus.emit('sector:enter', {});
    rig.simTick(30, true);
    rig.hudFrame();
    assert.ok(rig.state.player.miningNoise > 15,
      `the residual survived the sector reset (sim ${rig.state.player.miningNoise})`);
    rig.assertBarEqualsSim('after sector reset with residual noise');
  } finally {
    rig.cleanup();
  }
});
