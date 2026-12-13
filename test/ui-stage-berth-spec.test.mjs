// Helios's berth window shows its own painted harbour, lit by warm bay lamps. Every other station
// keeps the shared berth spec exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import { uiStageBerthSpecFor } from '../src/render/uiStage.js';
import { SECTOR_VISUAL_PROFILES, resolveBackgroundPaintedSky } from '../src/data/sectorVisualProfiles.js';

const shared = uiStageBerthSpecFor('station_ceres');

test('stations without a look get the shared berth spec untouched', () => {
  for (const id of ['station_ceres', 'station_tethys', null, undefined]) {
    assert.equal(uiStageBerthSpecFor(id), shared);
  }
  assert.equal(shared.sky.plate, undefined);
  assert.equal(shared.lights.key.color, 0xffd8b6);
  assert.equal(shared.fog.density, 0.0055);
});

test('Helios stands its window on the painted harbour sky plate', () => {
  const helios = uiStageBerthSpecFor('station_helios');
  const painted = resolveBackgroundPaintedSky(SECTOR_VISUAL_PROFILES.helios_core);
  assert.equal(helios.sky.plate.plate, painted.plate);
  assert.match(helios.sky.plate.url, /helios-amber-estuary-x3\.png$/);
  assert.ok(helios.sky.plate.strength > 0.5, 'the painting is the window, not a faint accent');
  assert.equal(uiStageBerthSpecFor('station_helios'), helios, 'one frozen spec, built once');
});

test('Helios lights its bay warm and thins the haze, leaving the hull mark and props alone', () => {
  const helios = uiStageBerthSpecFor('station_helios');
  assert.equal(helios.lights.key.color, 0xffb46b);
  assert.ok(Math.abs(helios.lights.key.intensity - shared.lights.key.intensity * 1.3) < 1e-9);
  assert.ok(Math.abs(helios.fog.density - shared.fog.density * 0.5) < 1e-12);
  assert.equal(helios.hull, shared.hull);
  assert.equal(helios.props, shared.props);
  assert.equal(helios.camera, shared.camera);
});
