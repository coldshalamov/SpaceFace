// inf-dock-approach-beacons — the station says where its dock is and whether it is open.
//
// A docking station's approach reads as ONE clean guide: a single vertical light card on each
// ring-gap pylon post, in the cradle's holo-green language. FRAME-QA-4 retired the old cloud of
// lane dashes, threshold bar and crossed cards: seen from the ordinary approach they were a row of
// detached green bars and `+` marks floating over empty space beside the berth. The gate pair is
// anchored to the ring posts, so nothing in this layer floats free.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { vfx as owner } from '../src/render/vfx.js';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { buildVfxWakeTable } from '../src/render/vfx/vfxWakeRegistry.js';

import {
  DOCK_APPROACH_COLORS,
  DOCK_APPROACH_FLOOR,
  DOCK_APPROACH_QUADS,
  DOCK_APPROACH_STATION_CAP,
  buildDockApproachLayout,
  createDockApproachGeometry,
  dockApproachPhase,
  resolveDockApproachPlan,
  writeDockApproachGeometry,
} from '../src/render/dockApproachBeacons.js';

// A consistent helios-scale row: scale 90 → capture outer 108, berth at 64.8 along the axis.
const ROW = {
  stationId: 'helios',
  pos: { x: 500, z: -220 },
  rot: 0.5,
  corridorBearingDeg: 135,
  berth: (() => {
    const a = 0.5 + 135 * Math.PI / 180;
    return { x: 500 + Math.cos(a) * 64.8, z: -220 + Math.sin(a) * 64.8 };
  })(),
  corridor: { mouthRadius: 121.5, captureOuterRadius: 108, captureHalfWidth: 37.8 },
};

test('a dock nobody is working runs calm green with a lit pair, never dark', () => {
  let min = 2, max = 0;
  for (let t = 0; t < 9; t += 0.05) {
    const plan = resolveDockApproachPlan(ROW, null, t, false, {});
    assert.equal(plan.mode, 'running');
    assert.equal(plan.colorHex, DOCK_APPROACH_COLORS.running);
    assert.ok(plan.gateGlow01 >= DOCK_APPROACH_FLOOR, 'the gate pair never reads as a dead light');
    min = Math.min(min, plan.gateGlow01);
    max = Math.max(max, plan.gateGlow01);
  }
  assert.ok(max > min + 0.1, 'the running pair breathes; it is not a steady floodlight');
});

test('another station being engaged leaves this dock in its calm running read', () => {
  const plan = resolveDockApproachPlan(ROW, { stationId: 'other-station', phase: 'capture' }, 12, false, {});
  assert.equal(plan.mode, 'running');
});

test('your own approach lifts the pair to the guide read', () => {
  const plan = resolveDockApproachPlan(ROW, { stationId: 'helios', phase: 'approach' }, 1.2, false, {});
  assert.equal(plan.mode, 'guide');
  assert.equal(plan.colorHex, DOCK_APPROACH_COLORS.guide);
  assert.ok(plan.gateGlow01 > DOCK_APPROACH_FLOOR + 0.4, 'a working dock is brighter than idle');
});

test('capture runs the anti-collision double-flash at the gate pair', () => {
  const readout = { stationId: 'helios', phase: 'capture' };
  let peaks = 0;
  let inPulse = false;
  for (let t = 0; t < 2.2; t += 0.005) {
    const plan = resolveDockApproachPlan(ROW, readout, t, false, {});
    assert.equal(plan.mode, 'acquire');
    assert.equal(plan.colorHex, DOCK_APPROACH_COLORS.acquire);
    const hot = plan.gateGlow01 > DOCK_APPROACH_FLOOR + 0.3;
    if (hot && !inPulse) { peaks++; inPulse = true; }
    if (!hot) inPulse = false;
  }
  // ~2.4 periods sampled; a double-flash yields two peaks per period.
  assert.ok(peaks >= 4, `capture flashes in pairs (saw ${peaks} peaks over 2.2 s)`);
});

test('berthed holds steady — no flicker', () => {
  const readout = { stationId: 'helios', phase: 'berthed' };
  const glows = new Set();
  for (let t = 0; t < 5; t += 0.1) {
    const plan = resolveDockApproachPlan(ROW, readout, t, false, {});
    assert.equal(plan.mode, 'berthed');
    glows.add(plan.gateGlow01.toFixed(4));
  }
  assert.equal(glows.size, 1, 'the held pair does not flicker');
});

test('reduced motion stretches the flash; it never silences it', () => {
  const countGatePeaks = (readout, reduced) => {
    let peaks = 0, inPulse = false;
    for (let t = 0; t < 6; t += 0.01) {
      const hot = resolveDockApproachPlan(ROW, readout, t, reduced, {}).gateGlow01 > DOCK_APPROACH_FLOOR + 0.3;
      if (hot && !inPulse) { peaks++; inPulse = true; }
      if (!hot) inPulse = false;
    }
    return peaks;
  };
  const capture = { stationId: 'helios', phase: 'capture' };
  const full = countGatePeaks(capture, false);
  const reduced = countGatePeaks(capture, true);
  assert.ok(reduced < full / 2, `reduced stretches the flash (full ${full}, reduced ${reduced})`);
  assert.ok(reduced >= 2, 'slowed, never silenced');
  for (let t = 0; t < 12; t += 0.05) {
    const plan = resolveDockApproachPlan(ROW, null, t, true, {});
    assert.ok(plan.gateGlow01 >= DOCK_APPROACH_FLOOR);
  }
});

test('plans are deterministic off station id and sim time, and stations de-phase', () => {
  const a = resolveDockApproachPlan(ROW, null, 42.5, false, {});
  const b = resolveDockApproachPlan(ROW, null, 42.5, false, {});
  assert.equal(a.gateGlow01, b.gateGlow01);
  assert.equal(dockApproachPhase('helios'), dockApproachPhase('helios'));
  assert.notEqual(dockApproachPhase('helios'), dockApproachPhase('vesta'));
});

test('the gate pair stands on the ring-gap posts, with the cradle axis convention', () => {
  const layout = buildDockApproachLayout(ROW, {});
  assert.ok(layout.live);
  const base = ROW.rot + ROW.corridorBearingDeg * Math.PI / 180;
  const gateR = ROW.corridor.captureOuterRadius * (0.8 / 1.2);
  const spread = 25 * Math.PI / 180;
  for (const [k, sign] of [[0, -1], [1, 1]]) {
    const a = base + sign * spread;
    assert.ok(Math.abs(layout.gateX[k] - (ROW.pos.x + Math.cos(a) * gateR)) < 1e-9);
    assert.ok(Math.abs(layout.gateZ[k] - (ROW.pos.z + Math.sin(a) * gateR)) < 1e-9);
  }
  // There is no lane or threshold furniture: the layout carries only the pair and its axis.
  assert.equal(layout.dashX, undefined, 'no floating lane dashes');
  assert.equal(layout.barX, undefined, 'no floating threshold bar');
});

test('rows without docking truth carry no beacons', () => {
  const out = {};
  assert.equal(buildDockApproachLayout(null, out).live, false);
  assert.equal(buildDockApproachLayout({ ...ROW, corridor: null }, out).live, false);
  assert.equal(buildDockApproachLayout({ ...ROW, berth: null }, out).live, false);
  assert.equal(buildDockApproachLayout({ ...ROW, pos: { x: NaN, z: 0 } }, out).live, false);
  assert.equal(buildDockApproachLayout({ ...ROW, corridor: { captureOuterRadius: 0.2, captureHalfWidth: 0.01 } }, out).live,
    false, 'a scale-less row cannot dress an approach');
  const plan = resolveDockApproachPlan({ ...ROW, berth: null }, null, 1, false, {});
  assert.equal(plan.live, false);
});

test('one pool draws every station within the quad budget; every card stands', () => {
  const scratch = createDockApproachGeometry();
  const rows = [ROW, { ...ROW, stationId: 'vesta', rot: 1.1, corridorBearingDeg: 20 }];
  const readout = { stationId: 'vesta', phase: 'capture' };
  let base = 0;
  for (const row of rows) {
    const layout = buildDockApproachLayout(row, {});
    const plan = resolveDockApproachPlan(row, readout, 3.3, false, {});
    writeDockApproachGeometry(scratch, layout, plan, { gain: 1, base });
    base = scratch.indexCount / 6;
  }
  const quads = scratch.indexCount / 6;
  assert.equal(quads, 4, `two stations × one card per gate post (got ${quads})`);
  assert.ok(quads <= DOCK_APPROACH_QUADS, 'both stations fit the pool');
  for (let v = 0; v < (scratch.indexCount / 6) * 4; v++) {
    const o = v * 3;
    assert.ok(Number.isFinite(scratch.positions[o]), 'no NaN positions reach the mesh');
  }
  for (let q = 0; q < quads; q++) {
    const ys = [0, 3, 6, 9].map((i) => scratch.positions[q * 12 + i + 1]);
    assert.ok(Math.max(...ys) - Math.min(...ys) > 1, 'every card is a standing vertical marker');
  }
});

test('an exhausted pool stops emitting instead of overrunning the buffers', () => {
  const tight = createDockApproachGeometry(2);
  const layout = buildDockApproachLayout(ROW, {});
  const plan = resolveDockApproachPlan(ROW, null, 1, false, {});
  writeDockApproachGeometry(tight, layout, plan, { gain: 1 });
  assert.ok(tight.indexCount / 6 <= 2, 'emits stop at the capacity');
  assert.ok(tight.indexCount > 0);
});

test('gain zero draws nothing (accessibility can dim the dressing to silence)', () => {
  const scratch = createDockApproachGeometry();
  const layout = buildDockApproachLayout(ROW, {});
  const plan = resolveDockApproachPlan(ROW, null, 1, false, {});
  writeDockApproachGeometry(scratch, layout, plan, { gain: 0 });
  assert.equal(scratch.indexCount, 0);
});

test('the live owner is wired: one mesh, one frame walk, the cradle readout as its truth', () => {
  const vfx = readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8');
  assert.match(vfx, /import \{\s*buildDockApproachLayout,/, 'the adapter imports the layout builder');
  assert.match(vfx, /this\._initDockApproach\(\);/, 'the layer allocates once at vfx init');
  const { updaters } = buildVfxWakeTable();
  const beacons = updaters.filter(({ id }) => id === 'dockApproachBeacons');
  assert.equal(beacons.length, 1);
  assert.equal(updaters.indexOf(beacons[0]), updaters.findIndex(({ id }) => id === 'dockingCradle') + 1);
  let calls = 0;
  const host = { _vfxSubsystemLast: {}, _updateDockApproach() { return ++calls === 1; } };
  for (const expected of [1, 0]) {
    assert.equal(beacons[0].run(host), expected);
    assert.equal(host._vfxSubsystemLast.dockApproachBeacons, expected);
  }
  assert.equal(calls, 2, 'one approach walk per awake frame');
  assert.match(vfx, /resolveDockApproachPlan\(row, readout, now, reduced, entry\.plan\)/,
    'the plan consumes the same dockingCorridor readout the cradle does');
  assert.match(vfx, /disposeVfxRoot\(this\._dockApproach && this\._dockApproach\.mesh, disposeState\);/,
    'the mesh is disposed with the scene');
});

test('the station cap and quad budget are bounded for one draw call', () => {
  assert.ok(DOCK_APPROACH_STATION_CAP >= 1 && DOCK_APPROACH_STATION_CAP <= 6,
    'a handful of docking stations per sector is the honest population');
  assert.ok(DOCK_APPROACH_QUADS >= DOCK_APPROACH_STATION_CAP * 2,
    'the pool fits every capped station full budget');
  assert.ok(DOCK_APPROACH_QUADS <= 32, 'the pool stays a single small draw');
});

test('registered capture posts keep local vertices while both triangles follow the authored flare', () => {
  const row = structuredClone(ROW);
  const readout = { stationId: row.stationId, phase: 'capture', berth: row.berth };
  const state = { world: {}, settings: {}, playerId: 1, entities: new Map([[1, { pos: row.pos }]]),
    dockingPresentation: { rows: [row], readout } };
  const host = Object.assign(Object.create(owner), { state, _scene: new THREE.Scene(),
    _vfxSubsystemLast: {}, _frameMembrane: createRenderFrameMembrane().reset(state) });
  host._initDockApproach();
  const run = buildVfxWakeTable().updaters.find(u => u.id === 'dockApproachBeacons').run;
  const { mesh } = host._dockApproach;
  const { position, color } = mesh.geometry.attributes;
  const array = position.array;
  const ref = createDockApproachGeometry();
  let bytes, version;
  for (const t of [0, .1, .4]) {
    state.simTime = (1 + t - dockApproachPhase(row.stationId)) * .9;
    if (t === .4) {
      state.world.frameOrigin = { x: 400, z: -300 };
      state.world.frameOriginSeq = 1;
      host._syncFrameMembrane();
    }
    assert.equal(run(host), 1);
    bytes ??= array.slice();
    version ??= position.version;
    assert.equal(position.version, version);
    assert.equal(mesh.geometry.attributes.position.array, array);
    assert.deepEqual(array, bytes);
    mesh.updateMatrixWorld(true);
    const plan = resolveDockApproachPlan(row, readout, state.simTime);
    writeDockApproachGeometry(ref, buildDockApproachLayout(row), plan, { gain: .62 });
    assert.equal(mesh.children.length, 4);
    for (const part of mesh.children) {
      const start = part.geometry.drawRange.start;
      for (let i = start; i < start + 3; i++) {
        const n = ref.indices[i];
        const p = new THREE.Vector3().fromBufferAttribute(position, n).applyMatrix4(part.matrixWorld);
        assert.ok(Math.abs(p.x + (state.world.frameOrigin?.x || 0) - ref.positions[n*3]) < .0001);
        assert.ok(Math.abs(p.z + (state.world.frameOrigin?.z || 0) - ref.positions[n*3+2]) < .0001);
        assert.ok(Math.abs(p.y - ref.positions[n*3+1]) < .0001);
        assert.ok(Math.abs(color.array[n*3] - ref.colors[n*3]) < .00001);
      }
    }
  }
  readout.phase = 'berthed';
  row.berth.x++;
  row.pos.x += 20;
  run(host);
  run(host);
  assert.equal(mesh.children.length, 0);
  assert.equal(mesh.position.x, 120);
  assert.equal(position.version, version + 1);
  state.dockingPresentation.rows.length = 0;
  assert.equal(run(host), 0);
  assert.equal(mesh.geometry.drawRange.count, 0);
});
