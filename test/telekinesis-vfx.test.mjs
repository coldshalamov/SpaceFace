// Telekinesis presentation (src/render/telekinesisVfx.js), driven with a hand-built state: the
// spray-painted boxes clipped to the frame-inset rectangle, the brackets on the box corners, the hands told
// to hold exactly the bodies the sim's own catch test selects, the throw vector and predicted paths, the
// slow-time grey-out uniform, and the release flash. Nothing here boots a game.
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SLOW_TIME_POST_UNIFORMS, SLOW_TIME_GREY, BOX_ENTRY_S, BOX_RELEASE_S,
  createTelekinesisVfx, slowTimeDepth,
} from '../src/render/telekinesisVfx.js';
import { frameInsetNdcRect, getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import { TELEKINESIS_SCALE, telekinesisCatches, telekinesisEligible } from '../src/data/telekinesis.js';

// The one cream and its dark under-stroke, as authored in telekinesisVfx.js.
const CREAM = [0.98, 0.94, 0.82];
const UNDER_STROKE = [0.10, 0.09, 0.07];
const near = (a, b) => Math.abs(a - b) < 1e-4;
function quadRgba(mesh, q) {
  const c = mesh.geometry.attributes.color.array;
  const o = q * 16;
  return { rgb: [c[o], c[o + 1], c[o + 2]], a: [c[o + 3], c[o + 7], c[o + 11], c[o + 15]] };
}
function isRgb(rgb, want) { return near(rgb[0], want[0]) && near(rgb[1], want[1]) && near(rgb[2], want[2]); }

const PLAYER_ID = 1;
const ent = (id, x, z, mass = 16, radius = 10, type = 'ship') => ({ id, type, mass, radius, pos: { x, z } });

function rig({ aim = { x: 0, z: 0 }, lastCast = null, raycast = null } = {}) {
  const scene = new THREE.Scene();
  const target = new EventTarget();
  const vfx = createTelekinesisVfx({ THREE, scene, eventTarget: target, raycast });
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

test('a box is a 6 percent cream fill under segmented spray strokes over a dark under-stroke', () => {
  const r = rig();
  r.state.player.telekinesis.phase = 'aim';
  r.state.player.telekinesis.boxes = [
    { x0: 0, z0: 0, x1: 100, z1: 100 }, { x0: 200, z0: 0, x1: 300, z1: 80 },
  ];
  assert.equal(r.tick(), true);
  r.tick(100); // past the 80 ms entry stencil-in: steady-state spray from here on
  assert.equal(r.mesh(GLOW).visible, true);
  const mesh = r.mesh(GLOW);
  const quads = r.quads(mesh);
  assert.ok(quads > 2 * 5, 'spray segments, not one hairline strip per edge');
  // Both batches draw over the crates and the world: depth test off, marks above the panel batch.
  assert.equal(mesh.material.depthTest, false);
  assert.equal(mesh.material.blending, THREE.NormalBlending, 'normal blending so the under-stroke reads');
  assert.equal(mesh.renderOrder, 40);
  assert.equal(r.mesh(MARKS).renderOrder, 41);
  // The fill is the first quad of the first box: 6 percent cream.
  const fill = quadRgba(mesh, 0);
  assert.ok(isRgb(fill.rgb, CREAM), 'fill is cream');
  assert.ok(near(fill.a[0], 0.06), `fill holds at 6 percent (${fill.a[0]})`);
  // Every spray quad is cream or the dark under-stroke; overspray fades to a zero-alpha vertex and
  // the core alpha varies cell to cell (the hashed rough edge).
  let dark = 0; let overspray = 0; const coreAlphas = new Set();
  for (let q = 0; q < quads; q++) {
    const { rgb, a } = quadRgba(mesh, q);
    assert.ok(isRgb(rgb, CREAM) || isRgb(rgb, UNDER_STROKE), `quad ${q} is cream or under-stroke`);
    if (isRgb(rgb, UNDER_STROKE)) dark++;
    if (a.some((v) => v === 0) && a.some((v) => v > 0)) overspray++;
    if (isRgb(rgb, CREAM) && a.every((v) => v === a[0]) && a[0] > 0.5) coreAlphas.add(Math.round(a[0] * 1000));
  }
  assert.ok(dark > 0, 'dark under-stroke segments under the cream core');
  assert.ok(overspray > 0, 'overspray falloff quads fade to zero');
  assert.ok(coreAlphas.size > 2, `rough hashed core alpha varies per segment (${coreAlphas.size} values)`);
  r.vfx.dispose();
});

test('the hands take hold of exactly the bodies the shared catch test selects, never the player', () => {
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
  const held = r.vfx.held(); // what the living pointer's hands grip (targetReticle.js)
  assert.equal(held.n, expected);
  assert.deepEqual([...held.x].slice(0, 2).sort((a, b) => a - b), [50, 108]);
  assert.equal(r.quads(r.mesh(MARKS)), 8, 'the box draws only its own corner brackets');
  r.vfx.dispose();
});

test('the drawn rock carries the grip, throw path and exit streak between box queries', t => {
  const r = rig();
  t.after(() => r.vfx.dispose());
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  const rock = ent(2, 50, 50);
  rock.pos.y = 8;
  r.entities.set(2, rock);
  let y = 28;
  r.state.render.frameRecord = { frame: 1, presented(id, out) { return Object.assign(out, { x: 54, y, z: 49 }); } };
  r.tick();
  const hand = r.vfx.held();
  assert.deepEqual([hand.x[0], hand.y[0], hand.z[0]], [54, 28, 49]);
  r.click('mousedown', 0, 50, 50);
  r.state.input.aimWorld.x = 250; r.state.input.aimWorld.z = 50;
  y = 24;
  r.tick();
  const mesh = r.mesh(MARKS), pos = mesh.geometry.attributes.position;
  assert.equal(hand.y[0], 24);
  assert.equal(r.quads(mesh), 12);
  for (let n = 40; n < 48; n++) assert.ok(near(pos.getY(n), 25.2));
  assert.ok(near(pos.getY(0), 1.2), 'the selection box stays on the control plane');
  tk.phase = 'idle';
  tk.lastCast = { tick: 1, boxes: tk.boxes, dir: { x: 1, z: 0 }, ids: [2] };
  tk.boxes = [];
  rock.vel = { x: 120, y: 60, z: 0 };
  y = 34;
  r.tick();
  assert.equal(r.quads(mesh), 1);
  assert.ok(pos.getY(1) > 28 && pos.getY(1) < 34);
  assert.ok(pos.getY(0) < pos.getY(1) - 12, 'the wake slopes behind a rising rock');
  assert.deepEqual(rock.pos, { x: 50, z: 50, y: 8 });
});

test('one cream throughout: a tiny box and a huge box spray the identical cream at the identical fill', () => {
  const sample = (box) => {
    const r = rig();
    r.state.player.telekinesis.phase = 'aim';
    r.state.player.telekinesis.boxes = [box];
    r.tick();
    r.tick(100); // entry beat complete: steady-state fill and core
    const mesh = r.mesh(GLOW);
    const fill = quadRgba(mesh, 0);
    let maxCore = 0;
    for (let q = 0; q < r.quads(mesh); q++) {
      const { rgb, a } = quadRgba(mesh, q);
      assert.ok(isRgb(rgb, CREAM) || isRgb(rgb, UNDER_STROKE), 'no heat colour at any box size');
      if (isRgb(rgb, CREAM)) maxCore = Math.max(maxCore, a[0]);
    }
    r.vfx.dispose();
    return { fill, maxCore };
  };
  const tiny = sample({ x0: 0, z0: 0, x1: 48, z1: 48 });
  const big = sample({ x0: 0, z0: 0, x1: 600, z1: 400 });
  assert.ok(isRgb(tiny.fill.rgb, CREAM) && isRgb(big.fill.rgb, CREAM), 'same cream fill');
  assert.ok(near(tiny.fill.a[0], 0.06) && near(big.fill.a[0], 0.06), 'same 6 percent fill at both sizes');
  assert.ok(tiny.maxCore > 0.5 && tiny.maxCore <= 0.9 + 1e-6, `tiny core peaks within 0.9 (${tiny.maxCore})`);
  assert.ok(big.maxCore > 0.5 && big.maxCore <= 0.9 + 1e-6, `big core peaks within 0.9 (${big.maxCore})`);
});

test('a pointer over a destination shows the shove from the catch before any left press', t => {
  const r = rig({ aim: { x: 250, z: 50 } });
  t.after(() => r.vfx.dispose());
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(PLAYER_ID, ent(PLAYER_ID, -100, -100));
  r.entities.set(2, ent(2, 50, 50));
  r.state.input.aimIntentActive = true;
  r.tick();
  const marks = r.mesh(MARKS);
  assert.equal(r.quads(marks), 10, 'eight corners, shaft and tip');
  const positions = marks.geometry.attributes.position;
  for (let i = 32; i < 40; i++) {
    assert.ok(positions.getX(i) > 50);
    assert.ok(Math.abs(positions.getZ(i) - 50) < 10, 'east from the hull, clear of the pilot bearing');
  }
  r.state.input.aimFromStick = true;
  r.tick();
  assert.equal(r.quads(marks), 8, 'the stick still supplies its own vector');
});

test('the left drag draws the vector and one path per caught body; a heavy that barely moves reads muted', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(2, ent(2, 50, 50));
  r.tick();
  const before = r.quads(r.mesh(MARKS));
  r.click('mousedown', 0, 50, 50);
  r.state.input.aimWorld.x = 250; r.state.input.aimWorld.z = 50;
  r.tick();
  // brackets 8 + stick 1 + head 1 + path 1 + head 1
  assert.equal(r.quads(r.mesh(MARKS)), before + 4);
  const colors = r.mesh(MARKS).geometry.attributes.color.array;
  const lastAlpha = colors[(r.quads(r.mesh(MARKS)) - 1) * 16 + 3];
  assert.ok(lastAlpha > 0.8, 'a light body\'s path is bright');

  // a heavy in the same boxes: its path is muted (grey, dim)
  r.entities.clear();
  r.entities.set(3, ent(3, 50, 50, 5000, 40));
  r.tick(60);
  const n = r.quads(r.mesh(MARKS));
  assert.ok(n >= 8, 'box corner brackets still drawn');
  assert.equal(r.vfx.held().heavy(0), true, 'and grey hands');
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

test('the fill holds at 6 percent while aiming, with or without reduced motion (no breathing, no heat ramp)', () => {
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
    return seen;
  };
  for (const reduced of [false, true]) {
    const seen = sample(reduced);
    assert.ok(seen.every((v) => near(v, 0.06)), `fill alpha pinned at 0.06 (${seen[0]})`);
  }
});

test('a dragged right-press shows a dimmer rubber-band; a released box stays lit until the sim box lands', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  r.click('mousedown', 2, 0, 0);
  r.state.input.aimWorld.x = 120; r.state.input.aimWorld.z = 90;
  r.tick();
  r.tick(100); // the drag's entry beat settles; steady rubber-band strength from here on
  const during = r.quads(r.mesh(GLOW));
  assert.ok(during > 5, 'the rubber band is a sprayed box, not a hairline');
  const full = r.mesh(GLOW).geometry.attributes.color.array[3];
  assert.ok(near(full, 0.06 * 0.45), `the rubber band fill is dimmed (${full})`);
  r.click('mouseup', 2, 120, 90);
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), during, 'the released drag is drawn at once, before any sim tick');
  const held = r.mesh(GLOW).geometry.attributes.color.array[3];
  assert.ok(held > full, 'a placed box is brighter than the rubber band');
  tk.boxes = [{ x0: 0, z0: 0, x1: 120, z1: 90 }];
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), during, 'no double panel once the sim box lands');
  r.vfx.dispose();
});

test('Backspace while aiming clears every box at once, before the sim has ticked', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.click('mousedown', 2, 200, 0);
  r.state.input.aimWorld.x = 300; r.state.input.aimWorld.z = 80;
  r.click('mouseup', 2, 300, 80);
  r.tick();
  assert.ok(r.quads(r.mesh(GLOW)) > 10, 'one mirrored box and one released box, both sprayed');
  const key = new Event('keydown'); key.code = 'Backspace';
  r.target.dispatchEvent(key);
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 0, 'all gone on the next frame');
  tk.boxes = [];
  r.tick();
  assert.equal(r.quads(r.mesh(GLOW)), 0);
  r.vfx.dispose();
});

test('nothing draws under the HUD panels: the box is clipped to the frame-inset rectangle', () => {
  const before = { ...getFrameInsets() };
  // A camera that maps the whole NDC square onto a 1000x1000 world square, top of screen at z=0.
  const raycast = (ndc, out) => { out.x = (ndc.x + 1) / 2 * 1000; out.z = (1 - ndc.y) / 2 * 1000; return out; };
  let rect = null; let fillMaxZ = -Infinity; let maxZ = -Infinity; let crossing = 0; let below = -1;
  let bracketBodies = -1; let bracketQuads = -1; let bracketMaxZ = -Infinity;
  let collapseQuads = -1; let collapseFillAlpha = 0; let collapseMaxZ = -Infinity; let collapseBoundary = false;
  let collapseOutsideQuads = -1; let collapseOutsideMarks = -1;
  try {
    setFrameInsets({ top: 0, bottom: 0.2, left: 0.1, right: 0.1 });
    rect = frameInsetNdcRect({});
    const r = rig({ raycast });
    const tk = r.state.player.telekinesis;
    tk.phase = 'aim';
    // The uncovered world rect is x 100..900, z 0..800; this box runs 100 past the bottom inset.
    tk.boxes = [{ x0: 200, z0: 600, x1: 400, z1: 900 }];
    r.tick();
    const pos = r.mesh(GLOW).geometry.attributes.position.array;
    const n = r.quads(r.mesh(GLOW));
    for (let i = 0; i < n * 12; i += 3) if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
    for (let v = 0; v < 4; v++) fillMaxZ = Math.max(fillMaxZ, pos[v * 3 + 2]);
    crossing = n;
    // A box wholly under the bottom panel draws nothing at all.
    tk.boxes = [{ x0: 200, z0: 850, x1: 400, z1: 950 }];
    r.tick(60);
    below = r.quads(r.mesh(GLOW));
    // A caught body straddling the bottom inset (centre z=790, bracket corners at z=752.5 and
    // 827.5): only the inside corners may draw arms; the bottom box corners are outside too.
    tk.boxes = [{ x0: 200, z0: 700, x1: 400, z1: 900 }];
    r.entities.set(2, ent(2, 300, 790, 16, 28));
    r.tick(60);
    bracketBodies = r.vfx._debug.bodies.n;
    bracketQuads = r.quads(r.mesh(MARKS));
    const mpos = r.mesh(MARKS).geometry.attributes.position.array;
    for (let i = 0; i < bracketQuads * 12; i += 3) if (mpos[i + 2] > bracketMaxZ) bracketMaxZ = mpos[i + 2];
    r.vfx.dispose();
    // A release collapse crossing the inset: its bright fill is clipped at the inset line, and a
    // collapse wholly under the panel draws neither fill nor strokes.
    const c = rig({ raycast });
    const ctk = c.state.player.telekinesis;
    ctk.phase = 'aim'; ctk.boxes = [{ x0: 200, z0: 600, x1: 400, z1: 900 }];
    c.tick();
    ctk.phase = 'idle'; ctk.boxes = [];
    ctk.lastCast = { tick: 77, boxes: [{ x0: 200, z0: 600, x1: 400, z1: 900 }], dir: { x: 1, z: 0 }, ids: [] };
    c.tick(16);
    collapseQuads = c.quads(c.mesh(GLOW));
    collapseFillAlpha = c.mesh(GLOW).geometry.attributes.color.array[3];
    const cpos = c.mesh(GLOW).geometry.attributes.position.array;
    for (let i = 0; i < collapseQuads * 12; i += 3) {
      if (cpos[i + 2] > collapseMaxZ) collapseMaxZ = cpos[i + 2];
      if (near(cpos[i + 2], 800)) collapseBoundary = true;
    }
    for (let i = 0; i < 10 && c.vfx._debug.collapse.n > 0; i++) c.tick(60);
    ctk.lastCast = { tick: 78, boxes: [{ x0: 200, z0: 850, x1: 400, z1: 950 }], dir: { x: 1, z: 0 }, ids: [] };
    c.tick(16);
    collapseOutsideQuads = c.quads(c.mesh(GLOW));
    collapseOutsideMarks = c.quads(c.mesh(MARKS));
    c.vfx.dispose();
  } finally {
    setFrameInsets(before);
  }
  assert.ok(near(rect.left, -0.8) && near(rect.right, 0.8) && near(rect.bottom, -0.6) && near(rect.top, 1),
    `inset NDC rect (${JSON.stringify(rect)})`);
  assert.ok(crossing > 5, 'the visible part of the crossing box still sprays');
  assert.ok(near(fillMaxZ, 800), `the fill stops at the inset boundary (${fillMaxZ})`);
  assert.ok(maxZ < 810, `no spray runs deep under the panel (max z ${maxZ})`);
  assert.equal(below, 0, 'a box wholly under the bottom panel draws nothing');
  assert.equal(bracketBodies, 1, 'the straddling body is caught');
  // 2 inside box corners, two arms each; every outside corner gated off.
  assert.equal(bracketQuads, 4, 'no bracket arms from corners under the panel');
  assert.ok(bracketMaxZ < 800, `no bracket vertex under the panel (max z ${bracketMaxZ})`);
  assert.ok(collapseQuads > 5, 'the crossing collapse still draws its clipped fill and strokes');
  assert.ok(collapseFillAlpha > 0.3, `the crossing collapse fill still flashes (${collapseFillAlpha})`);
  assert.ok(collapseBoundary, 'the collapse fill stops at the inset line');
  assert.ok(collapseMaxZ <= 800.001, `no collapse spray under the panel (max z ${collapseMaxZ})`);
  assert.equal(collapseOutsideQuads, 0, 'a collapse wholly under the panel draws no fill or strokes');
  assert.equal(collapseOutsideMarks, 0, 'a collapse wholly under the panel draws no marks');
});

test('a cast flashes and collapses the panels in about 120 ms and streaks the thrown bodies, then goes quiet', () => {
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
  assert.ok(r.quads(r.mesh(GLOW)) > 5, 'the collapsing sprayed panel and its strokes');
  assert.equal(r.quads(r.mesh(MARKS)), 1, 'one streak on the thrown body');
  assert.equal(r.vfx.held().n, 0, 'the hands let go');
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

test('entry beat: a new box stencils in over 80 ms, brackets from 1.6x and fading, reaching full at 80 ms', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.tick(16);
  const earlyFill = r.mesh(GLOW).geometry.attributes.color.array[3];
  assert.ok(earlyFill > 0 && earlyFill < 0.06, `still stencil-ing in at 16 ms (${earlyFill})`);
  const earlyAge = r.vfx._debug.entryAge[0];
  assert.ok(earlyAge < BOX_ENTRY_S, 'entry age running');
  const mpos = r.mesh(MARKS).geometry.attributes.position.array;
  const mn = r.quads(r.mesh(MARKS));
  let earlyMinX = Infinity; let earlyMaxX = -Infinity;
  for (let i = 0; i < mn * 12; i += 3) {
    if (mpos[i] < earlyMinX) earlyMinX = mpos[i];
    if (mpos[i] > earlyMaxX) earlyMaxX = mpos[i];
  }
  assert.ok(earlyMinX < -5 && earlyMaxX > 105, `brackets start scaled out past the box (${earlyMinX}..${earlyMaxX})`);
  const earlyBracketAlpha = r.mesh(MARKS).geometry.attributes.color.array[3];
  assert.ok(earlyBracketAlpha > 0 && earlyBracketAlpha < 0.95, `brackets fade in (${earlyBracketAlpha})`);
  r.tick(64); // 80 ms of wall time since first sight
  assert.ok(Math.abs(r.vfx._debug.entryAge[0] - BOX_ENTRY_S) < 1e-6, 'entry age reaches the beat length');
  assert.ok(near(r.mesh(GLOW).geometry.attributes.color.array[3], 0.06), 'fill at full strength at 80 ms');
  assert.ok(near(r.mesh(MARKS).geometry.attributes.color.array[3], 0.95), 'brackets at full alpha at 80 ms');
  const pos2 = r.mesh(MARKS).geometry.attributes.position.array;
  let minX = Infinity; let maxX = -Infinity;
  for (let i = 0; i < mn * 12; i += 3) {
    if (pos2[i] < minX) minX = pos2[i];
    if (pos2[i] > maxX) maxX = pos2[i];
  }
  assert.ok(minX > -1 && maxX < 101, `brackets settled onto the corners (${minX}..${maxX})`);
  r.vfx.dispose();
});

test('entry beat on the real right-press drag: a moving rubber band finishes its stencil-in and a released box inherits it', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  r.click('mousedown', 2, 0, 0);
  r.state.input.aimWorld.x = 120; r.state.input.aimWorld.z = 90;
  r.tick(16);
  const early = r.mesh(GLOW).geometry.attributes.color.array[3];
  assert.ok(early > 0 && early < 0.06 * 0.45, `the drag stencils in dimmed (${early})`);
  r.state.input.aimWorld.x = 160; r.state.input.aimWorld.z = 110; // the box moves: entry must not restart
  r.tick(64);
  assert.ok(near(r.mesh(GLOW).geometry.attributes.color.array[3], 0.06 * 0.45), 'moving drag reaches full rubber-band strength at 80 ms');
  r.click('mouseup', 2, 160, 110);
  r.tick(16);
  assert.ok(near(r.mesh(GLOW).geometry.attributes.color.array[3], 0.06), 'the placed box inherits the finished entry at full strength');
  r.vfx.dispose();
});

test('entry beat: a settled box whose coords shift slightly at the same slot (sim mirror after a flick release) does not re-stencil', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.tick(100); // entry beat complete: full strength
  assert.ok(near(r.mesh(GLOW).geometry.attributes.color.array[3], 0.06), 'settled at full fill');
  // The sim mirror lands the same box with slightly different floats (cursor/camera moved at release).
  tk.boxes = [{ x0: 3, z0: 2, x1: 103, z1: 102 }];
  r.tick(16);
  assert.ok(r.vfx._debug.entryAge[0] > BOX_ENTRY_S, `entry age carried over the shift (${r.vfx._debug.entryAge[0]})`);
  assert.ok(near(r.mesh(GLOW).geometry.attributes.color.array[3], 0.06), 'no strength dip on the shifted handoff');
  const mpos = r.mesh(MARKS).geometry.attributes.position.array;
  const mn = r.quads(r.mesh(MARKS));
  let minX = Infinity;
  for (let i = 0; i < mn * 12; i += 3) if (mpos[i] < minX) minX = mpos[i];
  assert.ok(minX > 2, `brackets stay settled on the shifted corners, no 1.6x jump (minX ${minX})`);
  r.vfx.dispose();
});

test('release beat: the box collapses onto its caught body bracket square, and hides at 120 ms', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(2, ent(2, 80, 50));
  r.tick(100);
  tk.phase = 'idle'; tk.boxes = [];
  tk.lastCast = { tick: 77, boxes: [{ x0: 0, z0: 0, x1: 100, z1: 100 }], dir: { x: 1, z: 0 }, ids: [2] };
  r.tick(16);
  const tgt = r.vfx._debug.collapse.box[0];
  assert.ok(tgt.has && (tgt.tx0 + tgt.tx1) / 2 === 80 && (tgt.tz0 + tgt.tz1) / 2 === 50, 'release target is the caught body bracket square');
  r.tick(44);
  const gpos = r.mesh(GLOW).geometry.attributes.position.array;
  const gn = r.quads(r.mesh(GLOW));
  let minX = Infinity; let maxX = -Infinity;
  for (let i = 0; i < gn * 12; i += 3) {
    if (gpos[i] < minX) minX = gpos[i];
    if (gpos[i] > maxX) maxX = gpos[i];
  }
  assert.ok(maxX - minX < 100 && minX > 10, `mid-release the box has shrunk toward the body (${minX}..${maxX})`);
  r.tick(60); // 120 ms since the cast
  assert.equal(r.vfx._debug.collapse.n, 0, 'the release beat ends the collapse');
  assert.equal(r.quads(r.mesh(GLOW)), 0, 'the box is hidden at 120 ms');
  r.vfx.dispose();
});

test('release beat with zero caught bodies collapses to the pointer', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.tick(100);
  r.state.input.aimWorld.x = 200; r.state.input.aimWorld.z = 50; // the pointer at the cast
  tk.phase = 'idle'; tk.boxes = [];
  tk.lastCast = { tick: 78, boxes: [{ x0: 0, z0: 0, x1: 100, z1: 100 }], dir: { x: 1, z: 0 }, ids: [] };
  r.tick(16);
  const tgt = r.vfx._debug.collapse.box[0];
  assert.ok(tgt.has && (tgt.tx0 + tgt.tx1) / 2 === 200 && (tgt.tz0 + tgt.tz1) / 2 === 50, 'release target is the pointer');
  r.tick(84); // 100 ms in: most of the way onto the pointer
  const gpos = r.mesh(GLOW).geometry.attributes.position.array;
  const gn = r.quads(r.mesh(GLOW));
  let minX = Infinity; let maxX = -Infinity;
  for (let i = 0; i < gn * 12; i += 3) {
    if (gpos[i] < minX) minX = gpos[i];
    if (gpos[i] > maxX) maxX = gpos[i];
  }
  assert.ok(maxX - minX < 50 && (minX + maxX) / 2 > 140, `the empty box has collapsed toward the pointer (${minX}..${maxX})`);
  r.tick(20); // 120 ms
  assert.equal(r.vfx._debug.collapse.n, 0);
  assert.equal(r.quads(r.mesh(GLOW)), 0, 'hidden at 120 ms');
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


test('real orbit springs leave separate occupied tracks and retire a removed life before ID reuse', async () => {
  const sim = createSimulation({ seed: 733, systems: [telekinesis, physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, pos: { x: 0, z: 0 }, mass: 30, radius: 9, hull: 100 });
  state.playerId = pilot.id;
  const plate = (x,z,mass,id) => sim.spawn({ id, type: 'wreck', pos: { x,z }, vel: { x: 0,z: 0 },
    mass, radius: 5, hull: 50, hullMax: 50, collides: true, physicsBody: { radius: 5, mass, dynamic: true },
    data: { fracturePiece: 'seam' } });
  const a = plate(65,-30,10), b = plate(65,30,20);
  const boxed = sim.spawn({ type: 'asteroid', pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 },
    radius: 6, mass: 40, hull: 100, collides: true, physicsBody: { radius: 6, mass: 40, dynamic: true } });
  const view = createTelekinesisVfx({ THREE, scene: new THREE.Scene(), eventTarget: null });
  const owner = sim.registry.get('physics');
  const step = (...edges) => {
    state.input.telekinesisEdges = edges;
    sim.step();
    view.update(state, null, { wallDt: SIM_DT, reduced: true });
  };
  const track = id => view._debug.tracks.slots.find(t => t.id === id);
  try {
    assert.equal(await owner.prepareBackend(state), true);
    step({ kind: 'right', pressed: true, x: 30, z: -70 });
    step({ kind: 'right', pressed: false, x: 175, z: 70 });
    assert.equal(track(a.id).n, 1);
    assert.equal(track(b.id).n, 1);
    step({ kind: 'cancel', pressed: true, x: 0, z: 0 });
    assert.equal(state.player.telekinesis.lastCast, null);
    assert.ok(view._debug.streaks.every(s => s.id == null));
    assert.equal(view.held().n, 0, 'cancel lets the boxed rock go without a throw');
    for (let i = 0; i < 24; i++) step();
    assert.ok(track(a.id).n > 2 && track(b.id).n > 2);
    assert.equal(track(a.id).x[0], a.pos.x);
    assert.equal(track(b.id).z[0], b.pos.z);
    assert.notEqual(track(a.id).z[0], track(b.id).z[0]);
    const id = a.id, generation = a.occupantGeneration;
    sim.helpers.removeEntity(id);
    step();
    assert.equal(track(id), undefined);
    assert.ok(track(b.id).n > 2);
    const next = plate(310,180,10,id);
    assert.equal(next.id, id);
    assert.notEqual(next.occupantGeneration, generation);
    step();
    assert.equal(track(next.id), undefined);
    assert.ok(track(b.id).n > 2);
  } finally {
    view.dispose();
    owner._disableSg02DynamicAuthority();
    sim.registry.get('telekinesis').destroy();
    sim.dispose();
  }
});
