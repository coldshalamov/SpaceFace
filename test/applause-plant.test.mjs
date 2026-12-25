// Station sight helper used by the plant family (PL-08 applause, PL-360 rain check),
// plus the renderer's dock-lamp flash presentation. The old traffic-mixin copy of the
// applause reaction was deleted; pl08Applause owns the surviving station-side event.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  APPLAUSE_PLANT_TUNING,
  findStationsInSight,
} from '../src/systems/applausePlant.js';
import {
  computeStationDockLampFlash,
  applyStationDockLampFlash,
} from '../src/render/shipEffectPools.js';

function makeStation(id = 'station_helios', { x = 0, z = 0, name = 'Helios Prime', isGate = false } = {}) {
  return { id, type: 'station', alive: true, pos: { x, z }, radius: 72, data: { stationId: id, name, dockRadius: 72, isGate } };
}

test('findStationsInSight: 1500 WU range, ignores gates', () => {
  const state = {
    entities: new Map([
      ['station_near', makeStation('station_near', { x: 1000, z: 0 })],
      ['station_far', makeStation('station_far', { x: 2000, z: 0 })],
      ['gate_near', makeStation('gate_near', { x: 120, z: 120, isGate: true })],
    ]),
  };
  const inSight = findStationsInSight(state, { x: 0, z: 0 });
  assert.equal(APPLAUSE_PLANT_TUNING.maxSightRangeWu, 1500);
  assert.deepEqual(inSight.map((r) => r.station.id), ['station_near']);
});

test('findStationsInSight reads the live station lane and skips dead or gate rows', () => {
  const live = makeStation('station_live', { x: 300, z: 40 });
  const dead = { ...makeStation('station_dead', { x: 60, z: 0 }), alive: false };
  const gate = makeStation('gate_live', { x: 20, z: 0, isGate: true });
  const entityList = [dead, gate, live];
  const entities = new Map([[dead.id, dead], [gate.id, gate], [live.id, live]]);
  const state = {
    entities,
    entityList,
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      _sourceList: entityList,
      _sourceLength: entityList.length,
      byType: new Map(),
      byTag: new Map(),
      _indexedIds: new Set(entities.keys()),
      laneVersions: {},
      stations: [dead, gate, live],
    },
  };
  const rows = findStationsInSight(state, { x: 0, z: 0 }, 400);
  assert.deepEqual(rows.map((r) => r.station.id), ['station_live']);
  assert.ok(Math.abs(rows[0].distanceWu - Math.hypot(300, 40)) < 1e-6);
});

test('station dock lamp presentation: on 0.15, off 0.15, on 0.15, then off', () => {
  const station = makeStation('station_flash_test');
  station.data.dockLampsFlashing = true;
  station.data.dockLampFlashUntil = 100.45;
  assert.equal(computeStationDockLampFlash(makeStation('calm'), 100.0, false), 1.0);
  const flash1 = computeStationDockLampFlash(station, 100.10, false);
  assert.ok(flash1 >= 4.0, 'pulse 1');
  assert.equal(computeStationDockLampFlash(station, 100.22, false), 1.0, 'off beat');
  assert.ok(computeStationDockLampFlash(station, 100.38, false) >= 4.0, 'pulse 2');
  const reduced = computeStationDockLampFlash(station, 100.10, true);
  assert.ok(reduced < flash1 && reduced > 1.4, 'reduced flash dimmer but visible');
  assert.equal(computeStationDockLampFlash(station, 100.45, false), 1.0);
  assert.equal(station.data.dockLampsFlashing, true, 'render does not write the sim lamp flag');

  // Presentation latch path (worker lane): a keyed render-owned record drives the
  // window identically and is pruned on expiry — entity.data is never written.
  const drawnStation = makeStation('station_latch');
  drawnStation.occupantGeneration = 3;
  const flashes = new Map([['station_latch', { generation: 3, until: 100.45 }]]);
  assert.ok(computeStationDockLampFlash(drawnStation, 100.10, false, flashes) >= 4.0, 'latch drives pulse 1');
  assert.equal(computeStationDockLampFlash(drawnStation, 100.46, false, flashes), 1.0);
  assert.equal(flashes.has('station_latch'), false, 'expired latch pruned');
  const recycled = new Map([['station_latch', { generation: 2, until: 100.45 }]]);
  assert.equal(computeStationDockLampFlash(drawnStation, 100.10, false, recycled), 1.0, 'stale-generation latch ignored');
  assert.equal(recycled.has('station_latch'), false, 'stale latch pruned');
});

test('applyStationDockLampFlash modulates mesh blinker emissiveIntensity', () => {
  const group = new THREE.Group();
  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0x5fffa0, emissive: new THREE.Color(0x5fffa0), emissiveIntensity: 3.4 }),
  );
  lens.userData.blink = { phase: 0, hz: 1.0, base: 3.4 };
  group.add(lens);
  const station = makeStation('station_mesh_test');
  station.data.dockLampsFlashing = true;
  station.data.dockLampFlashUntil = 100.45;
  assert.ok(applyStationDockLampFlash(group, station, 100.10, false) >= 4.0);
  assert.ok(lens.material.emissiveIntensity > 12.0);
  assert.equal(applyStationDockLampFlash(group, station, 100.22, false), 1.0);
  assert.equal(lens.material.emissiveIntensity, 3.4);
  assert.ok(applyStationDockLampFlash(group, station, 100.38, false) >= 4.0);
  assert.equal(applyStationDockLampFlash(group, station, 100.46, false), 1.0);
  assert.equal(lens.material.emissiveIntensity, 3.4);
  assert.equal(station.data.dockLampsFlashing, true, 'render does not write the sim lamp flag');
});
