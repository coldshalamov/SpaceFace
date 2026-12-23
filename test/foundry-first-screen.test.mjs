import assert from 'node:assert/strict';
import test from 'node:test';
import { AmbientLight, DirectionalLight, FogExp2, Scene } from 'three';
import {
  evaluateFoundryFirstScreen, foundryFirstScreenLandmarks, readFoundryFirstScreenProjection,
} from '../scripts/lib/foundryFirstScreenEvidence.mjs';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureLoadSession } from '../src/core/loadSession.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_LIGHT, resolveLookLighting, resolveLookMood } from '../src/data/lookMoods.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import {
  resolveBackgroundPaintedSky, resolveBackgroundSky, resolveSectorVisualProfile,
} from '../src/data/sectorVisualProfiles.js';
import { arenaLookProfile, LOOK_SURFACE_UNIFORMS } from '../src/render/look.js';
import { createSectorPaletteRig, render } from '../src/render/renderer.js';

test('Helios and the Foundry change the hull finish and scene light together on entry', async t => {
  const sector = SECTOR_BY_ID.get('sector_helios_prime');
  const scene = new Scene();
  scene.fog = new FogExp2();
  const key = new DirectionalLight(), rim = new DirectionalLight();
  const rig = createSectorPaletteRig(scene, new AmbientLight(), key, rim, new DirectionalLight());
  const state = { mode: 'flight', camera: { tilt: 60 }, render: {}, settings: { video: { shadows: false } },
    playerId: 1, entities: new Map([[1, { pos: { x: 600, z: 400 } }]]) };
  ensureLoadSession(null, state);
  let sky;
  const owner = Object.assign(Object.create(render), {
    state, scene, _sectorPaletteRig: rig, _keyLight: key,
    spaceBg: { onSectorEnter(_sector, profile) { sky = profile; }, syncBackdropVisibility() {} },
    setSectorPostProfile() {}, _markShadowReceiversDirty() {}, _ensureKeyLightShadows() {},
    _syncShadowMapEnabled() {}, _updateShadowFollow() {}, _admitFoundryHallForFlight: async () => null,
  });
  owner._applySectorLook(sector);
  owner._updateSectorPaletteTransition(1.5);
  // Helios flies under one painting (the sunward limb): no accent plate rides over it.
  assert.equal(resolveBackgroundPaintedSky(sky), null);
  const backdrop = resolveBackgroundSky(sky);
  assert.equal(backdrop.plate, 'sky-helios-sunward-limb');
  assert.ok(backdrop.parallax > 0);
  assert.ok(key.color.r > key.color.b && rim.color.b > rim.color.r);
  const edge = LOOK_SURFACE_UNIFORMS.sfLookRimStrength;
  const spaceEdge = edge.value, hallEdge = resolveLookMood('foundry').surface.rimStrength;
  state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID };
  owner._syncFoundrySet('swarm:arenaEntered', state.run);
  t.after(() => owner._syncFoundrySet('sector:enter', { kind: 'adventure' }));
  await owner._foundrySet.ready;
  owner._applySectorLook(sector);
  owner._updateSectorPaletteTransition(0.75);
  assert.ok(Math.abs(edge.value - (spaceEdge + hallEdge) / 2) < 1e-6);
  assert.equal(rig.skyAngle, null, 'the port sun no longer steers the hall key');
  owner._applySectorLook(sector);
  owner._updateSectorPaletteTransition(0.75);
  assert.equal(rig.active, false, 'a repeated sector notification cannot restart the blend');
  assert.equal(edge.value, hallEdge);
  assert.equal(key.intensity, FOUNDRY_LIGHT.rig.key);
});

test('the Cryo Graveyard keeps its cold key and rim when the host sector warms its own', () => {
  const home = resolveSectorVisualProfile(SECTOR_BY_ID.get('sector_helios_prime'));
  const rig = resolveLookLighting(arenaLookProfile(home, 'cryo_drift'));
  const mood = resolveLookMood('cryo_graveyard').rig;
  assert.equal(rig.keyColor, mood.keyHex);
  assert.equal(rig.rimColor, mood.rimHex);
  assert.equal(rig.key, home.lighting.key, 'the room keeps the sector light levels');
  assert.notEqual(resolveLookLighting(home).keyColor, mood.keyHex, 'the port keeps its own warm sun');
});

const raster = { width: 1280, height: 720 };
const point = (x, y, onScreen = true, behind = false) => ({ screen: { x, y, onScreen, behind } });

function projectionFixture() {
  return {
    viewport: raster,
    worldRaster: raster,
    points: {
      gatehouse: point(1232, 440),
      pressThroat: point(48, 132),
      throwables: [point(160, 230), point(200, 260), point(220, 280), point(220, 441)],
      hearthRim: [point(180, 435), point(460, 435), point(460, 490), point(180, 490)],
    },
  };
}

test('Foundry first control requires all four landmark classes in the clear 720p region', () => {
  const projection = projectionFixture();
  assert.deepEqual(evaluateFoundryFirstScreen(projection).checks,
    { gatehouse: true, pressThroat: true, throwables: true, hearthRim: true });
  assert.equal(evaluateFoundryFirstScreen(projection).pass, true);

  const failures = {
    gatehouse: point(1233, 440),
    pressThroat: point(48, 131),
    throwables: [point(160, 230), point(200, 260), point(220, 280, false, true), point(220, 441)],
    hearthRim: [point(180, 441), point(460, 441), point(460, 490), point(180, 490)],
  };
  for (const [kind, failedPoints] of Object.entries(failures)) {
    const receipt = evaluateFoundryFirstScreen({ ...projection, points: { ...projection.points, [kind]: failedPoints } });
    assert.equal(receipt.pass, false, kind);
    assert.deepEqual(Object.entries(receipt.checks).filter(([, pass]) => !pass).map(([name]) => name), [kind]);
  }
});

test('a visible rim edge can cross the clear region even with every corner outside', () => {
  const projection = projectionFixture();
  projection.points.hearthRim = [point(20, 300), point(1260, 300), point(1260, 490), point(20, 490)];
  assert.equal(evaluateFoundryFirstScreen(projection).checks.hearthRim, true);
});

test('matching viewport without matching world raster cannot qualify', () => {
  const projection = projectionFixture();
  assert.equal(evaluateFoundryFirstScreen({ ...projection, worldRaster: { width: 1920, height: 1080 } }).pass, false);
  assert.equal(evaluateFoundryFirstScreen({ ...projection, viewport: { width: 1024, height: 576 } }).pass, false);
});

test('the browser observation projects the mounted hall and only actual live throwable bodies', () => {
  const landmarks = foundryFirstScreenLandmarks();
  const center = { x: 1420, z: -950 };
  const hall = planFoundryHall({ at: center });
  const scene = {};
  const owner = {
    scene,
    _foundrySet: { root: { parent: scene }, center },
    worldToScreen(world) {
      assert.equal(this, owner, 'the browser uses the actual render owner');
      return { x: world.x - center.x + 640, y: world.z - center.z + 360, onScreen: true, behind: false };
    },
  };
  const [at] = hall.openingRocks;
  const rock = { id: 1, type: 'asteroid', alive: true, pos: { x: at.x + 3, z: at.z + 1 },
    mass: 220, data: { openingPocket: true } };
  const state = { mode: 'flight', run: { arenaId: landmarks.arenaId, wave: 1 }, tick: 2,
    render: { readWorldRaster: () => raster },
    entityList: [rock, { ...rock, id: 2, alive: false }, { ...rock, id: 3, data: {} },
      { ...rock, id: 4, mass: landmarks.anchorMass, data: { openingPocket: true, throwable: true } },
      { ...rock, id: 5, mass: 0 }] };
  const browser = { innerWidth: 1280, innerHeight: 720, performance: { now: () => 5 },
    SF: { state, registry: new Map([['render', owner]]) } };
  const receipt = readFoundryFirstScreenProjection(landmarks, browser);
  assert.deepEqual(receipt.hallCenter, center);
  assert.deepEqual(receipt.points.gatehouse.world, { ...hall.gateDoor.pos, y: 0 });
  const press = hall.presses.find(press => press.id === receipt.points.pressThroat.id);
  assert.deepEqual(receipt.points.pressThroat.world, { ...press.pos, y: 0 });
  assert.deepEqual(receipt.points.throwables.map(({ id, world }) => ({ id, world })),
    [{ id: rock.id, world: { ...rock.pos, y: 0 } }]);
  assert.equal(receipt.points.hearthRim.length, 4);

  state.run.wave = 2;
  assert.match(readFoundryFirstScreenProjection(landmarks, browser).error, /Round 1/);
});
