import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, DirectionalLight, FogExp2, PerspectiveCamera, Scene } from 'three';
import { resolveLookLighting, resolveLookMood } from '../src/data/lookMoods.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { resolveBackgroundComposition, resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { arenaLookProfile, resolveLookSkyAngle } from '../src/render/look.js';
import { createSectorPaletteRig, render } from '../src/render/renderer.js';

const helios = SECTOR_BY_ID.get('sector_helios_prime');
const vesta = SECTOR_BY_ID.get('sector_vesta_forge');

function rendererForSectorLook() {
  const scene = new Scene();
  scene.fog = new FogExp2();
  const key = new DirectionalLight();
  key.position.set(60, 140, 40);
  const rim = new DirectionalLight();
  rim.position.set(-70, 50, -60);
  const fill = { color: new Color(), intensity: 0.35 };
  const ambient = { color: new Color(), intensity: 0.85 };
  return Object.assign(Object.create(render), {
    scene,
    state: { mode: 'flight', camera: { tilt: 60 }, entities: new Map(), render: {} },
    _sectorPaletteRig: createSectorPaletteRig(scene, ambient, key, rim, fill),
    _keyLight: key,
    setSectorPostProfile() {},
  });
}

function keyDirection(owner) {
  const { key } = owner._sectorPaletteRig.lights;
  return key.position.clone().sub(key.target.position);
}

function screenAngle(owner) {
  const view = new PerspectiveCamera();
  view.position.set(0, Math.sqrt(3), -1);
  view.lookAt(0, 0, 0);
  const direction = keyDirection(owner).applyQuaternion(view.quaternion.invert());
  return Math.atan2(direction.y, direction.x);
}

function assertAngle(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-12, 'the hull key uses the sky terminator angle');
}

function skyHero(sector) {
  return resolveBackgroundComposition(resolveSectorVisualProfile(sector)).signatureHero;
}

function fillColor(owner) {
  return owner._sectorPaletteRig.lights.fill.color;
}

function colorDistanceSquared(a, b) {
  return (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2;
}

test('Adventure sector entry aims from the sky and eases the key and nebula fill in 1.5 seconds', () => {
  const owner = rendererForSectorLook();
  owner._applySectorLook(helios);
  assertAngle(screenAngle(owner), resolveLookSkyAngle(resolveSectorVisualProfile(helios)));
  assert.equal(fillColor(owner).getHex(), helios.palette.nebulaTint);

  const arrival = rendererForSectorLook();
  arrival._applySectorLook(vesta);
  const targetKey = keyDirection(arrival);
  const targetFill = new Color(vesta.palette.nebulaTint);
  const targetAngle = skyHero(vesta).lightAngle;
  assertAngle(screenAngle(arrival), targetAngle);

  const previousKey = keyDirection(owner);
  const previousFill = fillColor(owner).clone();
  owner._applySectorLook(vesta);
  assert.deepEqual(keyDirection(owner), previousKey);
  assert.ok(fillColor(owner).equals(previousFill));

  const turn = () => Math.abs(screenAngle(owner) - targetAngle);
  let previousTurn = turn();
  let fillDistance = colorDistanceSquared(previousFill, targetFill);
  for (let frame = 0; frame < 3; frame++) {
    owner._updateSectorPaletteTransition(0.375);
    assert.ok(turn() < previousTurn && turn() > 0);
    previousTurn = turn();
    const distance = colorDistanceSquared(fillColor(owner), targetFill);
    assert.ok(distance > 0 && distance < fillDistance);
    fillDistance = distance;
  }
  owner._updateSectorPaletteTransition(0.375);
  assert.deepEqual(keyDirection(owner), targetKey);
  assert.ok(fillColor(owner).equals(targetFill));

  owner.renderer = { shadowMap: { enabled: true } };
  owner._shadowOrthoExtent = 300;
  assert.equal(owner._updateShadowFollow(), true);
  assertAngle(screenAngle(owner), targetAngle);
});

function assertAuthoredRig(owner, sector) {
  const ndc = skyHero(sector)?.screenNdc;
  const direction = keyDirection(owner);
  if (ndc) {
    assert.ok(Math.abs(direction.x - ndc[0] * 160) < 1e-12);
    assert.ok(Math.abs(direction.z + ndc[1] * 160) < 1e-12);
  } else {
    assert.deepEqual(direction.toArray(), [60, 140, 40]);
  }
  assert.equal(fillColor(owner).getHex(), resolveLookLighting(resolveSectorVisualProfile(sector)).fillColor);
}

test('authored-light Adventure moods keep their rig and fill', () => {
  for (const id of ['sector_pallas_drift', 'sector_sker_haven', 'sector_veil_nebula']) {
    const sector = SECTOR_BY_ID.get(id);
    const owner = rendererForSectorLook();
    owner._applySectorLook(sector);
    owner._updateSectorPaletteTransition(1.5);
    assertAuthoredRig(owner, sector);
  }

  const charon = SECTOR_BY_ID.get('sector_charon_expanse');
  const owner = rendererForSectorLook();
  owner._applySectorLook(vesta);
  const departing = keyDirection(owner);
  owner._applySectorLook(charon);
  assert.deepEqual(keyDirection(owner), departing);
  owner._updateSectorPaletteTransition(0.75);
  assert.notDeepEqual(keyDirection(owner), departing);
  owner._updateSectorPaletteTransition(0.75);
  assertAuthoredRig(owner, charon);
});

test('Cryo aims its star without replacing its cold fill on entry or return through Helios', () => {
  const owner = rendererForSectorLook();
  const stage = { spaceLevel: true, arenaId: 'cryo_drift' };
  const cryo = arenaLookProfile(resolveSectorVisualProfile(helios), stage.arenaId);
  const lighting = resolveLookLighting(cryo);
  assert.ok(lighting.fill > 0);
  assert.notEqual(lighting.fillColor, helios.palette.nebulaTint);
  for (const room of [stage, null, stage]) {
    owner._arenaStageSet = room;
    owner._applySectorLook(helios);
    owner._updateSectorPaletteTransition(1.5);
    assert.equal(fillColor(owner).getHex(), room ? lighting.fillColor : helios.palette.nebulaTint);
    if (room) {
      assert.equal(owner._sectorPaletteRig.lights.fill.intensity, lighting.fill);
      assertAngle(screenAngle(owner), resolveLookMood(cryo.look).keyAngle);
    }
  }
});

test('a Swarm arena sharing Helios keeps the arena rig when its backdrop has a sky angle', async (t) => {
  const owner = rendererForSectorLook();
  owner._applySectorLook(helios);
  // tethys_hub was retired in 7f9e528e3b; lagrange_crucible is the stage
  // arena sharing sector_helios_prime (adventureArenaSites.js).
  const run = arenaStageRunForEntry('swarm:arenaEntered', 'lagrange_crucible', null);
  assert.equal(owner._syncArenaStageSet('swarm:arenaEntered', run), true);
  t.after(() => owner._syncArenaStageSet('sector:enter', null));
  await owner._arenaStageSet.ready;
  owner._applySectorLook(helios);
  owner._updateSectorPaletteTransition(1.5);
  assertAuthoredRig(owner, helios);
});
