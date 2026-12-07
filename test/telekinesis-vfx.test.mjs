// Telekinesis presentation (src/render/telekinesisVfx.js), driven with a hand-built state: the lit
// boxes, the brackets on exactly the bodies the sim's own catch test selects, the throw vector and
// predicted paths, the slow-time grey-out uniform, and the release flash. Nothing here boots a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SLOW_TIME_POST_UNIFORMS, SLOW_TIME_GREY, createTelekinesisVfx, slowTimeDepth, telekinesisHeat,
  telekinesisHeatColor,
} from '../src/render/telekinesisVfx.js';
import { TELEKINESIS_SCALE, telekinesisCatches, telekinesisEligible, telekinesisDensity } from '../src/data/telekinesis.js';

const PLAYER_ID = 1;
const ent = (id, x, z, mass = 16, radius = 10, type = 'ship') => ({ id, type, mass, radius, pos: { x, z } });

function rig({ aim = { x: 0, z: 0 }, lastCast = null } = {}) {
  const scene = new THREE.Scene();
  const target = new EventTarget();
  const vfx = createTelekinesisVfx({ THREE, scene, eventTarget: target });
  const entities = new Map();
  const state = {
    playerId: PLAYER_ID,
    entities,
    input: { aimWorld: { x: aim.x, z: aim.z } },
    render: {},
    player: { telekinesis: { phase: 'idle', boxes: [], level: 1, vectorFrom: null, lastCast } },
  };
  // the physical query reads the live list; keep it in step with the id map
  Object.defineProperty(state, 'entityList', { get: () => [...entities.values()] });
  const click = (type, button, x, z) => {
    state.input.aimWorld.x = x; state.input.aimWorld.z = z;
    const e = new Event(type); e.button = button;
    target.dispatchEvent(e);
  };
  vfx.update(state); // the first frame hands the module its state, as the live loop does before any click
  return {
    scene, vfx, state, entities, click, target,
    // The frame clock's record (worldFrame.js frameClock): wall seconds and the eased rate.
    tick(ms = 16, opts = null) {
      const rate = Number.isFinite(state.render.pacingScale) ? state.render.pacingScale : NaN;
      return vfx.update(state, null, { ...opts, wallDt: ms / 1000, rate });
    },
    quads(mesh) { return mesh.geometry.drawRange.count / 6; },
    mesh(i) { return vfx.group.children[i]; },
  };
}

const GLOW = 0; const MARKS = 1;

test('idle telekinesis draws nothing, leaves the grey-out at zero and allocates no meshes beyond its two batches', () => {
  const r = rig();
  assert.equal(r.tick(), false);
  assert.equal(r.vfx.group.visible, false);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  assert.equal(r.vfx.group.children.length, 2, 'one additive batch, one mark batch');
  r.vfx.dispose();
});

test('a lit panel and four edge strips per box; the box counts are the sim mirror', () => {
  const r = rig();
  r.state.player.telekinesis.phase = 'aim';
  r.state.player.telekinesis.boxes = [
    { x0: 0, z0: 0, x1: 100, z1: 100 }, { x0: 200, z0: 0, x1: 300, z1: 80 },
  ];
  assert.equal(r.tick(), true);
  assert.equal(r.mesh(GLOW).visible, true);
  assert.equal(r.quads(r.mesh(GLOW)), 2 * 5, 'a panel plus four strips each');
  r.vfx.dispose();
});

test('brackets land on exactly the bodies the shared catch test selects, never the player', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  const inside = ent(2, 50, 50); const edge = ent(3, 108, 50, 16, 12); const far = ent(4, 400, 400);
  const player = ent(PLAYER_ID, 40, 40); const station = ent(5, 60, 60, 9000, 90, 'station');
  for (const e of [inside, edge, far, player, station]) r.entities.set(e.id, e);
  r.tick();
  const expected = [inside, edge, far, player, station]
    .filter((b) => telekinesisEligible(b, PLAYER_ID) && telekinesisCatches(tk.boxes, b)).length;
  assert.equal(expected, 2);
  assert.equal(r.vfx._debug.bodies.n, expected);
  assert.equal(r.quads(r.mesh(MARKS)), expected * 8, 'four corners, two strokes each, no ring');
  r.vfx.dispose();
});

test('brightness follows density on a log scale: tiny is hot white-amber, big is a faint cool wash', () => {
  const tiny = telekinesisHeat(telekinesisDensity([{ x0: 0, z0: 0, x1: 48, z1: 48 }]));
  const ref = telekinesisHeat(telekinesisDensity([{ x0: 0, z0: 0, x1: 160, z1: 160 }]));
  const big = telekinesisHeat(telekinesisDensity([{ x0: 0, z0: 0, x1: 600, z1: 400 }]));
  assert.ok(tiny > ref && ref > big);
  assert.ok(tiny > 0.95 && big < 0.2);
  const hot = telekinesisHeatColor(tiny, [0, 0, 0]); const wash = telekinesisHeatColor(big, [0, 0, 0]);
  assert.ok(hot[0] > 0.9 && hot[1] > 0.85, 'hot reads white-amber');
  assert.ok(hot[0] + hot[1] + hot[2] > wash[0] + wash[1] + wash[2], 'the wash is dimmer than the hot box');
});

test('holding right with a box draws the throw arrow and one path per caught body; a heavy that barely moves reads muted', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(2, ent(2, 50, 50));
  r.tick();
  const before = r.quads(r.mesh(MARKS));
  r.entities.set(PLAYER_ID, ent(PLAYER_ID, 0, 0));
  r.click('mousedown', 2, 50, 50);
  r.state.input.aimWorld.x = 250; r.state.input.aimWorld.z = 50;
  r.tick();
  // brackets 8 + stick 1 + head 1 + path 1 + head 1
  assert.equal(r.quads(r.mesh(MARKS)), before + 4);
  const colors = r.mesh(MARKS).geometry.attributes.color.array;
  const lastAlpha = colors[(r.quads(r.mesh(MARKS)) - 1) * 16 + 3];
  assert.ok(lastAlpha > 0.8, 'a light body\'s path is bright');

  // a heavy in the same boxes: its path is muted (grey, dim)
  r.entities.clear();
  r.entities.set(PLAYER_ID, ent(PLAYER_ID, 0, 0));
  r.entities.set(3, ent(3, 50, 50, 5000, 40));
  r.tick(60);
  const arrowAlpha = r.mesh(MARKS).geometry.attributes.color.array;
  const n = r.quads(r.mesh(MARKS));
  assert.ok(n >= 8, 'brackets still drawn');
  const bracketAlpha = arrowAlpha[3];
  assert.ok(bracketAlpha < 0.6, 'a heavy that barely moves is muted');
  r.vfx.dispose();
});

test('the grey-out follows the eased pacing scale: about 65% at full slow time, zero when idle', () => {
  const r = rig();
  r.state.player.telekinesis.phase = 'aim';
  r.state.render.pacingScale = TELEKINESIS_SCALE;
  r.tick();
  assert.ok(Math.abs(SLOW_TIME_POST_UNIFORMS.uSlowTime.value - SLOW_TIME_GREY) < 1e-6);
  r.state.render.pacingScale = 1 - 0.5 * (1 - TELEKINESIS_SCALE);
  r.tick();
  assert.ok(SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0.2 && SLOW_TIME_POST_UNIFORMS.uSlowTime.value < 0.45);
  assert.equal(slowTimeDepth(1), 0);
  r.state.player.telekinesis.phase = 'idle';
  r.state.render.pacingScale = 1;
  for (let i = 0; i < 5; i++) r.tick();
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  assert.equal(r.vfx.group.visible, false);
  r.vfx.dispose();
});

test('without an exposed pacing scale the grey-out eases in about 0.2 s and out about 0.12 s, never a snap', () => {
  const r = rig();
  r.state.player.telekinesis.phase = 'aim';
  r.tick(0);
  r.tick(50);
  const early = SLOW_TIME_POST_UNIFORMS.uSlowTime.value;
  assert.ok(early > 0 && early < SLOW_TIME_GREY * 0.5, `eased, not snapped (${early})`);
  r.tick(100); r.tick(100); r.tick(100);
  assert.ok(Math.abs(SLOW_TIME_POST_UNIFORMS.uSlowTime.value - SLOW_TIME_GREY) < 1e-6);
  r.state.player.telekinesis.phase = 'idle';
  r.tick(40);
  assert.ok(SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0, 'still easing back');
  r.tick(100);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  r.vfx.dispose();
});

test('the panel breathes while aiming and holds still under reduced motion', () => {
  const sample = (reduced) => {
    const r = rig();
    r.state.player.telekinesis.phase = 'aim';
    r.state.player.telekinesis.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
    const seen = [];
    for (let i = 0; i < 8; i++) {
      r.tick(250, { reduced });
      seen.push(r.mesh(GLOW).geometry.attributes.color.array[3]);
    }
    r.vfx.dispose();
    return Math.max(...seen) - Math.min(...seen);
  };
  assert.ok(sample(false) > 0.005, 'breathing moves the brightness');
  assert.equal(sample(true), 0, 'reduced motion holds it');
});

test('a left drag shows a dimmer rubber-band; a released box stays lit until the sim box lands', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  r.click('mousedown', 0, 0, 0);
  r.state.input.aimWorld.x = 120; r.state.input.aimWorld.z = 90;
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 5);
  const full = r.mesh(GLOW).geometry.attributes.color.array[3];
  r.click('mouseup', 0, 120, 90);
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 5, 'the released drag is drawn at once, before any sim tick');
  const held = r.mesh(GLOW).geometry.attributes.color.array[3];
  assert.ok(held > full, 'a placed box is brighter than the rubber band');
  tk.boxes = [{ x0: 0, z0: 0, x1: 120, z1: 90 }];
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 5, 'no double panel once the sim box lands');
  r.vfx.dispose();
});

test('Backspace while aiming clears every box at once, before the sim has ticked', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.click('mousedown', 0, 200, 0);
  r.state.input.aimWorld.x = 300; r.state.input.aimWorld.z = 80;
  r.click('mouseup', 0, 300, 80);
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 10, 'one mirrored box and one released box');
  const key = new Event('keydown'); key.code = 'Backspace';
  r.target.dispatchEvent(key);
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 0, 'all gone on the next frame');
  tk.boxes = [];
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 0);
  r.vfx.dispose();
});

test('a cast flashes and collapses the panels in about 150 ms and streaks the thrown bodies, then goes quiet', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(2, ent(2, 50, 50));
  r.tick();
  // fire: the sim leaves aim and records the cast
  tk.phase = 'idle'; tk.boxes = [];
  tk.lastCast = { tick: 77, boxes: [{ x0: 0, z0: 0, x1: 100, z1: 100 }], dir: { x: 1, z: 0 }, ids: [2] };
  assert.equal(r.tick(16), true);
  assert.equal(r.vfx._debug.collapse.n, 1);
  assert.equal(r.quads(r.mesh(GLOW)), 5, 'the collapsing panel and its strips');
  assert.equal(r.quads(r.mesh(MARKS)), 1, 'one streak on the thrown body');
  for (let i = 0; i < 4; i++) r.tick(60);
  assert.equal(r.vfx._debug.collapse.n, 0);
  for (let i = 0; i < 12; i++) r.tick(60);
  assert.equal(r.tick(60), false);
  assert.equal(r.vfx.group.visible, false);
  r.vfx.dispose();
});

test('a cast already in the state when first seen (a load) never flashes', () => {
  const r = rig({ lastCast: { tick: 5, boxes: [{ x0: 0, z0: 0, x1: 50, z1: 50 }], dir: { x: 0, z: 1 }, ids: [2] } });
  assert.equal(r.tick(), false);
  assert.equal(r.vfx._debug.collapse.n, 0);
  r.vfx.dispose();
});

test('nothing allocates per frame while aiming: the batches keep their buffers and meshes', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  for (let i = 0; i < 6; i++) r.entities.set(i + 2, ent(i + 2, 10 + i * 12, 40));
  r.tick();
  const pos = r.mesh(MARKS).geometry.attributes.position.array;
  const col = r.mesh(GLOW).geometry.attributes.color.array;
  const kids = r.vfx.group.children.length;
  for (let i = 0; i < 50; i++) r.tick();
  assert.equal(r.mesh(MARKS).geometry.attributes.position.array, pos);
  assert.equal(r.mesh(GLOW).geometry.attributes.color.array, col);
  assert.equal(r.vfx.group.children.length, kids);
  r.vfx.dispose();
});

test('dispose removes the root from the scene and clears the grey-out', () => {
  const r = rig();
  r.state.player.telekinesis.phase = 'aim';
  r.tick();
  r.tick(300);
  assert.ok(SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0);
  r.vfx.dispose();
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  assert.equal(r.scene.children.length, 0);
});
