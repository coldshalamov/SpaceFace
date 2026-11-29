import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, PerspectiveCamera, Scene } from 'three';
import { createPictureWeapons } from '../src/render/worker/pictureWeapons.js';
import { flightColorsForEntity, resolveWeaponRecipe } from '../src/render/weapons/recipes.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import { createProjectileDrawView, createProjectileDrawWriter, PROJECTILE_DRAW_SCOPE } from '../src/runtime/projectileDrawFrames.js';

const pose = (x, z = 0) => ({ x, y: 0.32, z });

test('worker weapons publish authored cards and committed beams with exact shot membership', () => {
  const scene = new Scene();
  const graph = { sceneTarget: {} };
  let renderTarget = graph.sceneTarget;
  const renderer = { getRenderTarget: () => renderTarget, info: { render: { calls: 0 } } };
  const picture = createPictureWeapons(scene, { renderer, graph });
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  camera.position.set(0, 80, 80);
  camera.updateMatrixWorld(true);
  const observation = { epoch: 3, sequence: 1, lifecycleGeneration: 1, coverageTick: 60, playerId: 1 };
  const player = { id: 1, alive: true, occupantGeneration: 14, worldEpoch: 3, factionId: 'faction_free', pos: pose(0) };
  const shot = {
    type: 'projectile', alive: true, id: 11, occupantGeneration: 19, worldEpoch: 3, team: 1,
    pos: pose(22), prevPos: pose(20), vel: pose(60),
    visualRecipe: resolveWeaponRecipe('wpn_pulse_laser_m'),
  };
  const beam = {
    beamKey: '1:0', ownerId: 1, ownerGeneration: 14, beamBurst: 1, continuous: true,
    weaponId: 'wpn_beam_laser_m', hardpointIdx: 0,
    sequence: 1, tick: 60, from: pose(8, 2), to: pose(30, 2),
  };
  const snapshot = {
    observation,
    actors: { byId: new Map([[player.id, player]]) },
    projectiles: { entities: [shot] },
    beams: { epoch: 3, sequence: 1, tick: 60, beams: [beam] },
  };
  const bolts = scene.getObjectByName('SF_WeaponEnergyBolts');
  const ribbons = scene.getObjectByName('SF_WeaponRibbons');
  const pool = scene.getObjectByName('sf-persistent-combat-beams');
  const apply = () => picture.apply(snapshot, { camera, viewportHeight: 720 });
  function draw(mesh, { calls = 1, drawCamera = camera, drawScene = scene, material = mesh.material } = {}) {
    const args = [renderer, drawScene, drawCamera, mesh.geometry, material, null];
    mesh.onBeforeRender(...args);
    renderer.info.render.calls += calls;
    mesh.onAfterRender(...args);
  }
  function publish(tick) {
    observation.coverageTick = snapshot.beams.tick = beam.tick = tick;
    snapshot.beams.sequence = beam.sequence = ++observation.sequence;
  }
  try {
    assert.equal(apply(), true);
    assert.equal(bolts.count, 1);
    assert.equal(bolts.geometry.getAttribute('aBoltPos').getX(0), shot.pos.x);
    const expected = new Color(flightColorsForEntity(shot.visualRecipe, shot).core);
    const actual = bolts.geometry.getAttribute('aBoltColor');
    assert.ok(Math.abs(actual.getX(0) - expected.r) < 1e-5);
    assert.ok(Math.abs(actual.getY(0) - expected.g) < 1e-5);
    assert.ok(Math.abs(actual.getZ(0) - expected.b) < 1e-5);
    const vertices = pool.children[0].geometry.getAttribute('position');
    assert.equal(vertices.getX(0), beam.from.x);
    assert.equal(vertices.getX(2), beam.to.x);
    assert.equal(pool.visible, true);

    draw(bolts);
    draw(ribbons);
    draw(pool.children[0]);
    assert.equal(picture.confirmColorDraw(), false, 'the other beam layer was skipped');
    assert.deepEqual(picture.lastFailure, { reason: 'weapon-color-draw', expectedLayers: 15, drawnLayers: 11 });
    assert.equal(apply(), true);
    renderTarget = {};
    draw(bolts);
    draw(ribbons);
    draw(pool.children[0]);
    draw(pool.children[1]);
    assert.equal(picture.confirmColorDraw(), false, 'draws aimed at another target do not count');

    renderTarget = graph.sceneTarget;
    const layers = [bolts, ribbons, ...pool.children];
    const invalidDraws = [{ calls: 0 }, { material: {} }, { drawCamera: camera.clone() }, { drawScene: new Scene() }];
    for (const [invalidIndex, params] of invalidDraws.entries()) {
      assert.equal(apply(), true);
      for (const [index, layer] of layers.entries()) draw(layer, index === invalidIndex ? params : undefined);
      assert.equal(picture.confirmColorDraw(), false, 'each layer must make its own matching color draw');
    }
    assert.equal(apply(), true);
    for (const layer of layers) draw(layer);
    assert.equal(picture.confirmColorDraw(), true);
    assert.equal(picture.confirmColorDraw(), false, 'receipt is consumed');

    assert.equal(apply(), true);
    for (const layer of layers) draw(layer);
    picture.retryColorDraw();
    for (const layer of layers.slice(0, -1)) draw(layer);
    assert.equal(picture.confirmColorDraw(), false, 'a rejected world cannot satisfy a retried beam layer');
    assert.equal(apply(), true);
    picture.retryColorDraw();
    for (const layer of layers) draw(layer);
    assert.equal(picture.confirmColorDraw(), true, 'the complete redraw meets the original layer requirements');

    for (const complete of [true, false]) {
      assert.equal(apply(), true);
      for (const layer of layers) draw(layer);
      const observationSequence = snapshot.observation.sequence;
      assert.equal(picture.confirmColorDraw({ retainForRetry: true, observationSequence }), true);
      picture.retryColorDraw();
      for (const layer of complete ? layers : layers.slice(0, -1)) draw(layer);
      assert.equal(picture.confirmColorDraw({ observationSequence }), complete,
        'only new draws satisfy the retained packet on retry');
      assert.equal(picture.confirmColorDraw({ observationSequence }), false, 'final proof consumes the packet');
    }
    assert.equal(apply(), true);
    for (const layer of layers) draw(layer);
    assert.equal(picture.confirmColorDraw({ observationSequence: snapshot.observation.sequence + 1 }), false);
    assert.equal(picture.lastFailure.reason, 'weapon-packet-sequence');

    publish(61);
    shot.occupantGeneration++;
    shot.pos.x = shot.prevPos.x = 27;
    snapshot.beams.beams = [];
    assert.equal(apply(), true);
    assert.equal(bolts.geometry.getAttribute('aBoltPos').getX(0), 27);
    assert.equal(pool.visible, true, 'release cooling uses the displayed beam');
    publish(80);
    snapshot.projectiles.entities = [];
    assert.equal(apply(), true);
    assert.equal(bolts.count, 0);
    assert.equal(pool.visible, false);
    assert.equal(picture.confirmColorDraw(), true, 'quiet packets require no weapon layers');

    publish(81);
    snapshot.beams.beams = [beam];
    player.occupantGeneration++;
    assert.equal(apply(), null);
    assert.equal(pool.visible, false);
    assert.equal(picture.confirmColorDraw(), false, 'rejected packets cannot confirm');

    snapshot.beams.beams = [];
    snapshot.projectiles.entities = [shot];
    shot.visualRecipe = resolveWeaponRecipe('wpn_missile_rack_m');
    assert.equal(apply(), null);
    assert.equal(picture.lastFailure.reason, 'projectile-recipe');
    assert.equal(bolts.count, 0);
  } finally {
    picture.dispose();
  }
  assert.equal(scene.children.length, 0);
});

test('the Ricochet Runner loadout publishes its first weapon bodies and wake after a quiet packet', () => {
  const scene = new Scene();
  const picture = createPictureWeapons(scene);
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  camera.position.set(0, 80, 80);
  camera.updateMatrixWorld(true);
  const observation = { epoch: 3, sequence: 0, lifecycleGeneration: 1, coverageTick: 59, playerId: 1 };
  const projectiles = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE * 2), capacity: 2 };
  const source = { entityList: [] };
  const beams = { beams: [], epoch: 3, sequence: 0, tick: 59 };
  const player = { id: 1, alive: true, occupantGeneration: 14, worldEpoch: 3, pos: pose(0) };
  const snapshot = { observation, projectiles, beams, actors: { byId: new Map([[player.id, player]]) } };
  function publish() {
    beams.tick = source.tick = ++observation.coverageTick;
    beams.sequence = ++observation.sequence;
    assert.equal(projectiles.apply({
      ...columns, ...fill(source, columns), scope: PROJECTILE_DRAW_SCOPE,
      epoch: observation.epoch, sequence: observation.sequence, coverageTick: observation.coverageTick,
    }), true);
    return picture.apply(snapshot, { camera, viewportHeight: 720 });
  }
  try {
    assert.equal(publish(), true);
    source.entityList = ['wpn_bank_stream_m', 'wpn_concussion_cannon_m'].map((weaponId, index) => ({
      type: 'projectile', alive: true, id: index + 2, occupantGeneration: 1, ownerId: 1,
      team: 0, radius: 0.7, pos: pose(8 + index), vel: pose(200), data: { weaponId, damageType: 'kinetic' },
    }));
    assert.equal(publish(), true);
    assert.equal(picture.lastFailure, null);
    assert.equal(scene.getObjectByName('SF_WeaponEnergyBolts').count, 2);
    assert.equal(scene.getObjectByName('SF_WeaponRibbons').visible, true);
    for (const shot of source.entityList) assert.equal(picture.hasVisibleProjectile(shot.id, shot.occupantGeneration), true);
  } finally {
    picture.dispose();
  }
});
