// What Telekinesis tells the friend (src/render/telekinesisVfx.js), driven with a hand-built state: the boxes as
// drawn, exactly the bodies the sim's own catch test selects, the throw and how far each would go, the
// slow-time grey-out, and the release. Nothing here boots a game. The friend's side is friend-grip.test.mjs.
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SLOW_TIME_POST_UNIFORMS, SLOW_TIME_GREY, BOX_RELEASE_S,
  createTelekinesisVfx, slowTimeDepth,
} from '../src/render/telekinesisVfx.js';
import { frameInsetNdcRect, getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import { TELEKINESIS_SCALE, telekinesisCatches, telekinesisEligible } from '../src/data/telekinesis.js';

const near = (a, b) => Math.abs(a - b) < 1e-4;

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

const box = (b) => [b.x0, b.z0, b.x1, b.z1];

test('idle telekinesis draws nothing, leaves the grey-out at zero and keeps one batch, for the plates in orbit', () => {
  const r = rig();
  assert.equal(r.tick(), false);
  assert.equal(r.vfx.group.visible, false);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  assert.equal(r.vfx.group.children.length, 1);
  assert.equal(r.vfx.held().aiming, false);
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
  assert.equal(held.life(0), null);
  assert.equal(r.quads(r.mesh(0)), 0, 'no paint of its own');
  r.vfx.dispose();
});

test('the friend is told where the rock is drawn, and how far it would really go, between box queries', t => {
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
  assert.deepEqual([hand.x[0], hand.y[0], hand.z[0], hand.ids[0]], [54, 28, 49, 2]);
  assert.equal(hand.aimed, false);
  r.click('mousedown', 0, 50, 50);
  r.state.input.aimWorld.x = 250; r.state.input.aimWorld.z = 50;
  y = 24;
  r.tick();
  assert.equal(hand.y[0], 24);
  assert.deepEqual([hand.aimed, hand.way.x, hand.way.z, hand.windup.on, hand.windup.x], [true, 1, 0, true, 50]);
  assert.equal(hand.reach(0), Math.min(420, r.vfx._debug.bodies.dv[0] * 0.5), 'the first half second of the real throw');
  assert.deepEqual(rock.pos, { x: 50, z: 50, y: 8 });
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
  const held = r.vfx.held();
  assert.ok(held.aimed && held.way.x > 0.99 && Math.abs(held.way.z) < 0.1, 'east from the hull, clear of the pilot bearing');
  assert.equal(held.windup.on, false);
  assert.ok(held.reach(0) <= 10 * 1.25 + 55, 'a short word of it until the stroke is drawn');
  r.state.input.aimFromStick = true;
  r.tick();
  assert.equal(held.aimed, false, 'the stick still supplies its own vector');
});

test('a heavy that barely moves is said to be heavy, once there is a way to throw it', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(3, ent(3, 50, 50, 5000, 40));
  r.tick();
  assert.equal(r.vfx.held().heavy(0), false);
  r.click('mousedown', 0, 50, 50);
  r.state.input.aimWorld.x = 250; r.state.input.aimWorld.z = 50;
  r.tick(60);
  assert.equal(r.vfx.held().heavy(0), true);
  assert.ok(r.vfx.held().reach(0) < 40);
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

test('the box under the hand is there at once; let go, it stays until the sim has it, and is never there twice', () => {
  const r = rig(), held = r.vfx.held();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  r.click('mousedown', 2, 0, 0);
  r.state.input.aimWorld.x = 120; r.state.input.aimWorld.z = 90;
  r.tick();
  assert.deepEqual([held.aiming, held.drawing, held.boxes.length, ...box(held.boxes[0])], [true, true, 1, 0, 0, 120, 90]);
  r.click('mouseup', 2, 120, 90);
  r.tick();
  assert.deepEqual([held.drawing, held.boxes.length, ...box(held.boxes[0])], [false, 1, 0, 0, 120, 90], 'before any sim tick');
  tk.boxes = [{ x0: 0, z0: 0, x1: 120, z1: 90 }];
  r.tick();
  assert.equal(held.boxes.length, 1);
  r.vfx.dispose();
});

test('Backspace while aiming clears every box at once, before the sim has ticked', () => {
  const r = rig(), held = r.vfx.held();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.click('mousedown', 2, 200, 0);
  r.state.input.aimWorld.x = 300; r.state.input.aimWorld.z = 80;
  r.click('mouseup', 2, 300, 80);
  r.tick();
  assert.equal(held.boxes.length, 2, 'one mirrored box and one released box');
  const key = new Event('keydown'); key.code = 'Backspace';
  r.target.dispatchEvent(key);
  r.tick();
  assert.equal(held.boxes.length, 0, 'all gone on the next frame');
  tk.boxes = [];
  r.tick();
  assert.equal(held.boxes.length, 0);
  r.vfx.dispose();
});

test('the friend is told where the HUD panels are, and never draws under them', () => {
  const before = { ...getFrameInsets() };
  // A camera that maps the whole NDC square onto a 1000x1000 world square, top of screen at z=0.
  const raycast = (ndc, out) => { out.x = (ndc.x + 1) / 2 * 1000; out.z = (1 - ndc.y) / 2 * 1000; return out; };
  try {
    setFrameInsets({ top: 0, bottom: 0.2, left: 0.1, right: 0.1 });
    const rect = frameInsetNdcRect({});
    assert.ok(near(rect.left, -0.8) && near(rect.right, 0.8) && near(rect.bottom, -0.6) && near(rect.top, 1));
    const r = rig({ raycast });
    r.state.player.telekinesis.phase = 'aim';
    r.tick();
    const { clip } = r.vfx.held();
    assert.ok(clip.ok && near(clip.x0, 100) && near(clip.x1, 900) && near(clip.z0, 0) && near(clip.z1, 800), JSON.stringify(clip));
    r.vfx.dispose();
  } finally { setFrameInsets(before); }
});

test('a throw: the boxes stay in colour for 120 ms, the cast is passed on, and it all goes quiet', () => {
  const r = rig();
  const tk = r.state.player.telekinesis;
  tk.phase = 'aim';
  tk.boxes = [{ x0: 0, z0: 0, x1: 100, z1: 100 }];
  r.entities.set(2, ent(2, 50, 50));
  r.state.render.pacingScale = TELEKINESIS_SCALE;
  r.tick();
  assert.equal(r.vfx.slowTimeMaskInputs().boxCount, 1);
  tk.phase = 'idle'; tk.boxes = [];
  tk.lastCast = { tick: 77, boxes: [{ x0: 0, z0: 0, x1: 100, z1: 100 }], dir: { x: 1, z: 0 }, ids: [2] };
  r.tick(16);
  const held = r.vfx.held();
  assert.deepEqual([held.aiming, held.n, held.boxes.length, held.cast.tick], [false, 0, 0, 77]);
  assert.equal(r.vfx.slowTimeMaskInputs().boxCount, 1);
  for (let t = 0; t <= BOX_RELEASE_S; t += 0.03) r.tick(30);
  assert.equal(r.vfx.slowTimeMaskInputs().boxCount, 0);
  r.state.render.pacingScale = 1;
  for (let i = 0; i < 12; i++) r.tick(60);
  assert.equal(r.tick(60), false);
  assert.equal(r.vfx.group.visible, false);
  r.vfx.dispose();
});

test('a cast already in the state when first seen (a load) is not a throw', () => {
  const r = rig({ lastCast: { tick: 5, boxes: [{ x0: 0, z0: 0, x1: 50, z1: 50 }], dir: { x: 0, z: 1 }, ids: [2] } });
  assert.equal(r.tick(), false);
  assert.equal(r.vfx._debug.thrown.n, 0);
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
