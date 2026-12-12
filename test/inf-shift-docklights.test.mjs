// SHIFT-23/24 — berth mouth breaks the guide pattern; brightest deck pool grazes the lip.
//
// 23: the dockingCorridor owner publishes mouthRadius on the presentation row and
// distCenter on the public readout (additive, presentation-only), and
// resolveDockApproachPlan breaks the guide glow once distCenter <= mouthRadius.
// 24: StationBerthLightLayer census/readFixtures seats each modelled fixture's deck
// pool centre on the docking lip (berth + axis*mouthRadius, same manifest owners),
// so writeBerthSplatGeometry's bright centre lands on the lip.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  proxyScaleFor,
  resolveBerthWorld,
  resolveCollisionProxyManifest,
  resolveCorridorAxisWorld,
} from '../src/data/collisionProxyManifests.js';
import {
  buildDockApproachLayout,
  resolveDockApproachPlan,
} from '../src/render/dockApproachBeacons.js';
import {
  StationBerthLightLayer,
  createBerthSplatGeometry,
  writeBerthSplatGeometry,
} from '../src/render/stationBerthLights.js';
import { dockingCorridor } from '../src/systems/dockingCorridor.js';

function dockStation(overrides = {}) {
  return {
    id: 42, type: 'station', alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 90, mass: 1000, hull: 1000, hullMax: 1000,
    data: { stationId: 'dock-projection-test', dockRadius: 90, collisionProxy: 'helios_trade_hub' },
    ...overrides,
  };
}

test('SHIFT-23 owner publishes mouthRadius + distCenter and the guide breaks at the mouth', () => {
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 } };
  const station = dockStation();
  const manifest = resolveCollisionProxyManifest(station);
  const expectedMouth = manifest.docking.corridor.mouthRadius * proxyScaleFor(station, manifest);
  assert.ok(expectedMouth > 0);

  const state = {
    mode: 'flight', playerId: 1,
    entities: new Map([[1, player]]), entityList: [station],
    world: { currentSectorId: 'test-sector' },
    dockingCorridor: {
      stationId: 'dock-projection-test', proxyId: 'helios_trade_hub', phase: 'approach',
      berth: { x: 164.8, z: 0 }, distToBerth: 50, distCenter: expectedMouth + 40,
      speed: 0, speed01: 0, headingOk: true, inCorridor: false, inCapture: false,
    },
  };
  const owner = Object.create(dockingCorridor);
  owner.init({ state });
  try {
    owner._publishProxyDiagnostics(state);
    const view = state.dockingPresentation;
    assert.ok(view, 'owner publishes a presentation view');
    // Transport shape: the view is plain data a worker clone can carry whole.
    const transported = structuredClone(view);
    const row = transported.rows.find((r) => r.stationId === 'dock-projection-test');
    assert.ok(row, 'presentation row for the docking station');
    assert.equal(row.corridor.mouthRadius, expectedMouth, 'mouthRadius reaches presentation');
    assert.equal('primitives' in row, false, 'presentation row still carries no collision primitives');
    assert.equal(transported.readout.distCenter, expectedMouth + 40, 'distCenter reaches the public readout');
    assert.equal(buildDockApproachLayout(row, {}).live, true, 'layout still builds from the row');

    const readout = transported.readout;
    const outside = resolveDockApproachPlan(row, { ...readout, distCenter: expectedMouth + 1 }, 1.2, false, {});
    assert.equal(outside.mode, 'guide', 'outside the mouth the guide pattern runs');

    const atMouth = resolveDockApproachPlan(row, { ...readout, distCenter: expectedMouth }, 1.2, false, {});
    assert.equal(atMouth.mode, 'running', 'at distCenter == mouthRadius the guide pattern breaks');
    assert.equal(atMouth.live, true, 'the pair still burns at the mouth');

    const inside = resolveDockApproachPlan(row, { ...readout, distCenter: 0 }, 1.2, false, {});
    assert.equal(inside.mode, 'running', 'inside the mouth the guide pattern stays broken');

    const capture = resolveDockApproachPlan(
      row, { ...readout, phase: 'capture', distCenter: 0 }, 1.2, false, {});
    assert.equal(capture.mode, 'acquire', 'capture flash is not the guide pattern and is untouched');

    const unknown = resolveDockApproachPlan(row, { stationId: readout.stationId, phase: 'approach' }, 1.2, false, {});
    assert.equal(unknown.mode, 'guide', 'no distCenter truth keeps the old guide read');
  } finally {
    owner.destroy();
  }
});

function fakeHeliosStation(fixturePos) {
  const nodes = [{
    name: 'LOD0_Light_Berth_1_Beacon_Amber_floodlamp', isMesh: true,
    getWorldPosition(v) { v.set(fixturePos.x, fixturePos.y, fixturePos.z); return v; },
  }];
  const root = { traverse(cb) { for (const n of nodes) cb(n); } };
  return {
    id: 'entity_station_helios', type: 'station', alive: true,
    pos: { x: 0, z: 0 }, rot: 0, radius: 90,
    data: {
      stationId: 'station_helios', dockRadius: 90,
      collisionProxy: 'helios_trade_hub', corridorBearingDeg: 0,
    },
    view: { root },
  };
}

test('SHIFT-24 census seats the splat bright centre on the docking lip', () => {
  const station = fakeHeliosStation({ x: 40, y: 18, z: -30 });
  const manifest = resolveCollisionProxyManifest(station);
  assert.ok(manifest && manifest.docking, 'fake station resolves the helios docking manifest');
  const berth = resolveBerthWorld(station, manifest);
  const axis = resolveCorridorAxisWorld(station, manifest);
  const mouthWu = manifest.docking.corridor.mouthRadius * proxyScaleFor(station, manifest);
  const lip = { x: berth.x + axis.x * mouthWu, z: berth.z + axis.z * mouthWu };

  const layer = new StationBerthLightLayer();
  try {
    layer.census([station], 10);
    const reads = layer.readFixtures([]);
    assert.equal(reads.length, 1, 'one modelled fixture read, no new lights');
    const [read] = reads;
    assert.deepEqual([read.x, read.y, read.z], [40, 18, -30], 'the light seat stays on the mast');
    assert.ok(Math.abs(read.poolX - lip.x) < 1e-9, `pool centre x grazes the lip (${read.poolX} vs ${lip.x})`);
    assert.ok(Math.abs(read.poolZ - lip.z) < 1e-9, `pool centre z grazes the lip (${read.poolZ} vs ${lip.z})`);

    const out = createBerthSplatGeometry();
    writeBerthSplatGeometry(out, reads.map((r) => ({ ...r, level: 1 })), { gain: 1 });
    assert.ok(out.indexCount > 0, 'a deck pool is written');
    // Centre vertex (vertex 4) is the bright one; it sits on the lip.
    assert.ok(Math.abs(out.positions[12] - lip.x) < 1e-3, 'splat centre x is on the lip (float32)');
    assert.ok(Math.abs(out.positions[14] - lip.z) < 1e-3, 'splat centre z is on the lip (float32)');
    assert.ok(out.colors[12] > 0, 'the centre carries the pool brightness');
    assert.deepEqual([out.colors[0], out.colors[1], out.colors[2]], [0, 0, 0], 'corners stay dark');
    const centreDist = Math.hypot(out.positions[12] - lip.x, out.positions[14] - lip.z);
    assert.ok(centreDist < 1, `bright centre near lip (dist ${centreDist})`);
  } finally {
    layer.dispose();
  }
});

test('SHIFT-24 a station with no docking truth keeps its fixture-centred pool', () => {
  const root = {
    traverse(cb) {
      cb({
        name: 'LOD0_Light_Berth_2_Beacon_Amber_floodlamp', isMesh: true,
        getWorldPosition(v) { v.set(10, 5, 20); return v; },
      });
    },
  };
  const plain = { id: 'entity_plain', type: 'station', alive: true, data: { stationId: 'st_plain' }, view: { root } };
  const layer = new StationBerthLightLayer();
  try {
    layer.census([plain], 10);
    const reads = layer.readFixtures([]);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].poolX, undefined, 'no lip truth, no lip offset');
    assert.equal(reads[0].poolZ, undefined);
    const out = createBerthSplatGeometry();
    writeBerthSplatGeometry(out, reads.map((r) => ({ ...r, level: 1 })), { gain: 1 });
    assert.deepEqual([out.positions[12], out.positions[14]], [10, 20], 'pool centres under the mast as before');
  } finally {
    layer.dispose();
  }
});
