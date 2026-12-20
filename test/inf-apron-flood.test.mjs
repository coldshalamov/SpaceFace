// inf-apron-flood — a docking station's apron is a lit PLACE, not a dark mouth.
//
// The windows glow and the approach speaks holo-green (dockApproachBeacons), but the apron needs
// its own warm sodium work lights. FRAME-QA-4 moved them onto the ring-gap pylon posts: the old
// berth-flank cards and the flat beige pad/taxi pools hung over open space and read as detached
// pillows and bars. Two standing rigs on station structure are the whole layer now.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';

import {
  APRON_FLOOD_FLOOR,
  APRON_FLOOD_INDICES_PER_QUAD,
  APRON_FLOOD_QUADS_PER_STATION,
  APRON_FLOOD_RIG_HEX,
  APRON_FLOOD_VERTICES_PER_QUAD,
  buildApronFloodLayout,
  createApronFloodGeometry,
  resolveApronFloodPlan,
  writeApronFloodGeometry,
} from '../src/render/apronFloodlights.js';

function row(overrides = {}) {
  return {
    stationId: 'st_apron_test',
    entityId: 77,
    pos: { x: 900, z: 200 },
    rot: 0.3,
    corridorBearingDeg: 90,
    berth: { x: 1030, z: 200 },
    corridor: { captureOuterRadius: 120, captureHalfWidth: 18 },
    ...overrides,
  };
}

test('the layout stands a rig pair on the ring-gap posts, not over the open berth', () => {
  const layout = buildApronFloodLayout(row());
  assert.equal(layout.live, true);
  // Scale reconstruction: captureOuterRadius = 1.2 x scale -> scale 100; rig height 16, halfW 2.8.
  assert.ok(Math.abs(layout.rigY - 16) < 1e-9);
  assert.ok(Math.abs(layout.rigHalfW - 2.8) < 1e-9);
  // Both rigs sit on the ring radius, at the two pylon bearings either side of the corridor axis.
  const gateR = 120 * (0.8 / 1.2);
  for (let k = 0; k < 2; k++) {
    const d = Math.hypot(layout.rigX[k] - 900, layout.rigZ[k] - 200);
    assert.ok(Math.abs(d - gateR) < 1e-6, `rig ${k} stands on the ring (${d.toFixed(2)} vs ${gateR})`);
  }
  assert.notEqual(layout.rigX[0], layout.rigX[1], 'the rig pair is a pair');
  assert.equal(layout.padX, undefined, 'no floating pad diamond');
  assert.equal(layout.poolAX, undefined, 'no floating taxi pools');
});

test('an idle dock holds the work floor and breathes on its own phase', () => {
  const r = row();
  const a = resolveApronFloodPlan(r, null, 100, false, {});
  const b = resolveApronFloodPlan(r, null, 101.7, false, {});
  assert.equal(a.live, true);
  assert.equal(a.mode, 'running');
  assert.ok(a.rigGlow01 >= APRON_FLOOD_FLOOR, 'the work floor never goes dark');
  assert.notEqual(a.rigGlow01, b.rigGlow01, 'the idle apron still breathes');
  // Deterministic: same clock, same glow — no wall time.
  assert.equal(a.rigGlow01, resolveApronFloodPlan(r, null, 100, false, {}).rigGlow01);
});

test('the apron works when the corridor works, and holds while berthed', () => {
  const r = row();
  const readout = { stationId: 'st_apron_test', phase: 'approach' };
  const working = resolveApronFloodPlan(r, readout, 100, false, {});
  assert.equal(working.mode, 'working');
  assert.ok(working.rigGlow01 > APRON_FLOOD_FLOOR + 0.4, 'a working apron steps the rig up');
  const idle = resolveApronFloodPlan(r, null, 100, false, {});
  assert.ok(working.rigGlow01 > idle.rigGlow01, 'working outranks idle');
  const berthed = resolveApronFloodPlan(r, { stationId: 'st_apron_test', phase: 'berthed' }, 100, false, {});
  assert.equal(berthed.mode, 'berthed');
  assert.ok(berthed.rigGlow01 > 0.85, 'an occupied pad holds lit');
  // Another station's corridor says nothing about this apron.
  const other = resolveApronFloodPlan(r, { stationId: 'st_other', phase: 'capture' }, 100, false, {});
  assert.equal(other.mode, 'running');
});

test('reduced motion stretches the period and keeps the floor lit', () => {
  const r = row();
  const idle = resolveApronFloodPlan(r, null, 100, true, {});
  assert.ok(idle.rigGlow01 >= APRON_FLOOD_FLOOR);
  const normal = resolveApronFloodPlan(r, null, 100, false, {});
  assert.notEqual(normal.rigGlow01, idle.rigGlow01, 'reduced motion shifts the clock, never the floor');
});

test('missing rows or corridors fail closed — no apron without docking truth', () => {
  assert.equal(buildApronFloodLayout(null).live, false);
  assert.equal(buildApronFloodLayout({ pos: { x: 0, z: 0 } }).live, false);
  assert.equal(buildApronFloodLayout(row({ corridor: null })).live, false);
  assert.equal(buildApronFloodLayout(row({ corridor: { captureOuterRadius: 0, captureHalfWidth: 0 } })).live, false);
});

test('one station writes two standing rig cards into the shared pool, capped', () => {
  const out = createApronFloodGeometry();
  assert.equal(out.quadCapacity, APRON_FLOOD_QUADS_PER_STATION * 4);
  const layout = buildApronFloodLayout(row());
  const plan = resolveApronFloodPlan(row(), null, 100, false, {});
  writeApronFloodGeometry(out, layout, plan, { gain: 1, base: 0 });
  assert.equal(out.indexCount, 2 * APRON_FLOOD_INDICES_PER_QUAD, 'rig x2, no floor cards');
  // A second station appends; the pool total grows.
  writeApronFloodGeometry(out, buildApronFloodLayout(row({ stationId: 'st_b' })),
    resolveApronFloodPlan(row({ stationId: 'st_b' }), null, 100, false, {}),
    { gain: 1, base: out.indexCount / APRON_FLOOD_INDICES_PER_QUAD });
  assert.equal(out.indexCount, 2 * 2 * APRON_FLOOD_INDICES_PER_QUAD);
  // Rig cards are vertical: two corners at y 0, two at rigY.
  const ys = [out.positions[1], out.positions[4], out.positions[7], out.positions[10]];
  assert.deepEqual(ys, [0, 0, layout.rigY, layout.rigY]);
});

test('capacity holds: extra stations stop emitting instead of overrunning the pool', () => {
  const out = createApronFloodGeometry();
  let base = 0;
  for (let i = 0; i < 8; i++) {
    const r = row({ stationId: `st_${i}` });
    writeApronFloodGeometry(out, buildApronFloodLayout(r), resolveApronFloodPlan(r, null, 100, false, {}),
      { gain: 1, base });
    base = out.indexCount / APRON_FLOOD_INDICES_PER_QUAD;
  }
  assert.ok(base <= out.quadCapacity);
});

test('the rig tint is warm sodium — a different language from the holo-green guide', () => {
  const out = createApronFloodGeometry();
  const layout = buildApronFloodLayout(row());
  const plan = resolveApronFloodPlan(row(), null, 100, false, {});
  writeApronFloodGeometry(out, layout, plan, { gain: 1, base: 0 });
  // Rig card 0, vertex 0: warm white-amber at the plan's brightness, red dominant, blue lowest.
  const r = out.colors[0], g = out.colors[1], b = out.colors[2];
  const bright = plan.rigGlow01;
  const cr = ((APRON_FLOOD_RIG_HEX >> 16) & 255) / 255;
  const cg = ((APRON_FLOOD_RIG_HEX >> 8) & 255) / 255;
  assert.ok(Math.abs(r - cr * bright) < 1e-6);
  assert.ok(Math.abs(g - cg * bright) < 1e-6);
  assert.ok(r > g && g > b);
  assert.equal(out.colors.slice(APRON_FLOOD_VERTICES_PER_QUAD * 3).reduce((s, v) => s + v, 0) > 0, true,
    'the second rig card is drawn too');
});

test('cards are deleted where modelled berth fixtures carry the light', () => {
  const out = createApronFloodGeometry();
  const layout = buildApronFloodLayout(row());
  const plan = resolveApronFloodPlan(row(), null, 100, false, {});
  writeApronFloodGeometry(out, layout, plan, { gain: 1, base: 0, hasBerthFixtures: true });
  assert.equal(out.indexCount, 0, 'no rig cards at a station with Light_Berth fixtures');
  // A station without fixtures keeps its cards — the suppression is per-station.
  const plain = createApronFloodGeometry();
  writeApronFloodGeometry(plain, layout, plan, { gain: 1, base: 0 });
  assert.equal(plain.indexCount, 2 * APRON_FLOOD_INDICES_PER_QUAD);
});

test('live apron rigs retain their strip across breathing, occupancy and origin shifts', () => {
  const first = row({ entityId: null });
  const rows = [first];
  const state = { playerId: 1, entities: new Map([[1, { pos: { x: 850, z: 150 } }]]),
    world: { currentSectorId: 'a' }, entityList: [], simTime: 0, settings: {},
    dockingPresentation: { sectorId: 'a', rows, readout: { stationId: first.stationId, phase: 'none' } } };
  const host = Object.assign(Object.create(vfx), { state, _scene: new THREE.Scene(),
    _frameMembrane: createRenderFrameMembrane().reset(state) });
  assert.equal(host._updateApronFlood(), true);
  const { mesh } = host._apronFlood;
  const { position, color } = mesh.geometry.attributes;
  const bytes = position.array.slice(), version = position.version, initial = color.array.slice();
  state.simTime += .6;
  host._updateApronFlood();
  assert.notDeepEqual(color.array, initial);
  state.dockingPresentation.readout.phase = 'berthed';
  state.world.frameOrigin = { x: 800, z: 100 };
  state.world.frameOriginSeq = 1;
  host._syncFrameMembrane();
  host._updateApronFlood();
  assert.deepEqual(mesh.position.toArray(), [100, 0, 100]);
  assert.equal(position.version, version);
  assert.equal(mesh.geometry.attributes.position, position);
  assert.deepEqual(position.array, bytes);
  rows.push(row({ entityId: null, stationId: 'b', pos: { x: 500, z: 0 } }));
  host._updateApronFlood();
  assert.equal(mesh.geometry.drawRange.count, 4 * APRON_FLOOD_INDICES_PER_QUAD);
  assert.equal(position.version, version + 1);
  rows.shift();
  host._updateApronFlood();
  host._updateApronFlood();
  assert.equal(mesh.geometry.drawRange.count, 2 * APRON_FLOOD_INDICES_PER_QUAD);
  assert.equal(position.version, version + 2);
  assert.equal(mesh.position.x, -300);
  state.world.currentSectorId = 'b';
  assert.equal(host._updateApronFlood(), false);
  assert.equal(mesh.visible, false);
  assert.equal(host._apronFlood.layouts.size, 0);
});
