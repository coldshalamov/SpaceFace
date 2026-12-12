import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFoundryFirstScreen, foundryFirstScreenLandmarks, readFoundryFirstScreenProjection,
} from '../scripts/lib/foundryFirstScreenEvidence.mjs';
import { planFoundryHall } from '../src/data/foundryHall.js';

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
