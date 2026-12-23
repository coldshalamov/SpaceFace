// Quiet latch for idle massline swing-trace residual under prepareFrame / vfx.
// Soft-GPU fps not claimed. Picture unchanged while no tether latch is live.


import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createDynamicBufferCoordinator, disposeDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { vfx } from '../src/render/vfx.js';
import {
  createMasslineSwingTrace, createMasslineSwingTraceGeometry, pushMasslineSwingSample, swingTraceHeat,
  writeMasslineSwingTraceGeometry,
} from '../src/render/masslineSwingTrace.js';

const DT = 1 / 60;
const PLAYER_ID = 1;
const TARGET_ID = 42;

function makeHarness(scene = new THREE.Scene()) {
  const player = {
    id: PLAYER_ID,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 6,
  };
  const target = {
    id: TARGET_ID,
    type: 'asteroid',
    alive: true,
    pos: { x: 40, z: 0 },
    vel: { x: 0, z: 18 },
    rot: 0,
    radius: 4,
  };
  const state = {
    playerId: PLAYER_ID,
    player: {
      tether: { active: false, targetId: null },
      remoteMassline: { active: false, sourceId: null, targetId: null },
    },
    entities: new Map([[PLAYER_ID, player], [TARGET_ID, target]]),
    entityList: [player, target],
    simTime: 0,
    tick: 0,
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({
    state,
    bus,
    helpers: {
      player: () => player,
    },
  });
  return { system, state, bus, player, target };
}

test('swing-trace quiet-latches after idle empty and wakes on tether latch', () => {
  const { system, state, target } = makeHarness();
  assert.ok(system._masslineSwingTrace, 'swing-trace mesh must init');

  for (let i = 0; i < 4; i++) system._updateMasslineSwingTrace(DT);
  assert.equal(system._swingTraceQuietIdle, true, 'idle swing-trace must quiet-latch');
  assert.equal(system._masslineSwingTrace.mesh.visible, false);

  const fadeBefore = system._masslineSwingTrace.trace.fade;
  const countBefore = system._masslineSwingTrace.trace.count;
  for (let i = 0; i < 30; i++) {
    assert.equal(system._updateMasslineSwingTrace(DT), false);
  }
  assert.equal(system._swingTraceQuietIdle, true);
  assert.equal(system._masslineSwingTrace.trace.fade, fadeBefore);
  assert.equal(system._masslineSwingTrace.trace.count, countBefore);

  // Dirty wake: player tether latch with tangentially swinging target
  state.player.tether = { active: true, targetId: TARGET_ID };
  assert.equal(system._swingTraceQuietMaybeAwake(), true);
  // Target has tangential speed relative to source at rest â†’ samples push
  target.vel = { x: 0, z: 40 };
  target.pos = { x: 40, z: 0 };
  system._updateMasslineSwingTrace(DT);
  assert.equal(system._swingTraceQuietIdle, false, 'tether latch must clear quiet latch');
  assert.ok(system._masslineSwingTrace.trace.fade > 0, 'fade must rise while latched live');
});

test('swing-trace quiet-latches wake on remote massline', () => {
  const { system, state } = makeHarness();
  for (let i = 0; i < 4; i++) system._updateMasslineSwingTrace(DT);
  assert.equal(system._swingTraceQuietIdle, true);

  state.player.remoteMassline = {
    active: true,
    sourceId: PLAYER_ID,
    targetId: TARGET_ID,
  };
  assert.equal(system._swingTraceQuietMaybeAwake(), true);
  system._updateMasslineSwingTrace(DT);
  assert.equal(system._swingTraceQuietIdle, false);
});

test('swing-trace boundary reset clears quiet latch', () => {
  const { system } = makeHarness();
  for (let i = 0; i < 4; i++) system._updateMasslineSwingTrace(DT);
  assert.equal(system._swingTraceQuietIdle, true);
  system._resetMasslineSwingTrace();
  assert.equal(system._swingTraceQuietIdle, false);
});

test('a delayed release grade paints only its own presented trail and clears on relatch', () => {
  const { system, state, bus, target } = makeHarness();
  target.vel.z = 140; // a swing, not a tow
  state.player.tether = { active: true, targetId: target.id, phase: 'loaded', restLength: 30 };
  system._updateTetherCable(DT);
  system._updateMasslineSwingTrace(DT);
  target.pos.z += 6;
  system._updateMasslineSwingTrace(DT);
  const { trace, scratch } = system._masslineSwingTrace;
  const grade = { sourceId: PLAYER_ID, targetId: target.id, classification: 'messy' };
  state.player.tether.active = false;
  bus.emit('tether:released', { targetId: target.id });
  bus.emit('tether:releaseRated', { ...grade, targetId: 50 });
  assert.equal(trace.releaseColor, null);
  bus.emit('tether:releaseRated', grade);
  system._updateMasslineSwingTrace(DT);
  assert.ok(scratch.indexCount > 0 && scratch.colors[3] > scratch.colors[4], 'warm fade on the released arc');
  bus.emit('tether:attached', { actorId: PLAYER_ID, targetId: target.id });
  assert.equal(trace.releaseColor, null);
  system.destroy();
});

test('at 20 pictures a second a swung body leaves one joined, tapering curve that heats with what is aboard', () => {
  const trace = createMasslineSwingTrace();
  const radius = 90, turn = 0.2;
  for (let i = 0; i <= 14; i++) {
    pushMasslineSwingSample(trace, Math.cos(i * turn) * radius, Math.sin(i * turn) * radius, i / 20,
      swingTraceHeat(i < 7 ? 0 : 8), 1, -Math.sin(i * turn) * 360, Math.cos(i * turn) * 360);
  }
  const out = writeMasslineSwingTraceGeometry(createMasslineSwingTraceGeometry(), trace,
    { nowS: 0.7, lifeS: 0.95, fade: 1, width: 5, brightness: 1 });
  const { positions: p, colors: c } = out;
  const quads = out.indexCount / 6;
  assert.ok(quads >= 40, `${quads} quads`);
  let widest = 0, last = Infinity;
  for (let q = 0; q < quads; q += 2) {
    const o = q * 12;
    // Vertex 1 is the spine at the newer end, vertex 3 at the older end.
    assert.ok(Math.abs(Math.hypot(p[o + 3], p[o + 5]) - radius) < 0.8, 'the spine lies on the swept circle');
    if (q + 2 < quads) {
      const n = o + 24;
      for (const [older, newer] of [[6, 0], [9, 3]]) {
        assert.ok(Math.hypot(p[o + older] - p[n + newer], p[o + older + 2] - p[n + newer + 2]) < 0.15, 'no gap and no notch at a joint');
      }
    }
    const width = Math.hypot(p[o] - p[o + 3], p[o + 2] - p[o + 5]);
    widest = Math.max(widest, width);
    assert.ok(width <= last + 1e-6, 'it only narrows toward its tail');
    last = width;
    assert.equal(c[o] + c[o + 1] + c[o + 2], 0, 'the edges are dark, so the ribbon has no hard side');
  }
  assert.ok(last < widest * 0.6, 'the tail is thin');
  assert.ok(c[3] > c[5] * 3, 'a full haul is orange');
  const cold = (quads - 2) * 12;
  assert.ok(c[cold + 5] > c[cold + 3], 'the part swept before anything was aboard is still the blue of the Rope');
});

test('VFX destroy retires strip and seam owners before the next scene setup', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  try {
    const { system } = makeHarness(scene);
    system._writeWorldSegment('_routeRibbon', 0xffffff, 2, 3, 8, 3, 1);
    const slots = ['_arcPreview', '_routeRibbon', '_masslineSwingTrace', '_masslineChainReadout', '_seamMarkers'];
    const owners = slots.map(slot => system[slot].dynamicBufferOwner);
    const oldLine = system._routeRibbon.mesh;
    system.destroy();
    for (const owner of owners) assert.equal(owner.disposed, true);
    assert.equal(system._routeRibbon, null);
    assert.ok(oldLine.parent === null);
    const { system: next } = makeHarness(scene);
    next._writeWorldSegment('_routeRibbon', 0xffffff, 2, 3, 12, 3, 1);
    assert.ok(next._routeRibbon.mesh !== oldLine);
    assert.equal(oldLine.geometry.attributes.position.getX(2), 8);
    for (const slot of slots) assert.equal(next[slot].dynamicBufferOwner.disposed, false);
    next.destroy();
  } finally {
    disposeDynamicBufferCoordinator(coordinator);
  }
});
