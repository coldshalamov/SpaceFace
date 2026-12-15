import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createChaseCamera } from '../src/render/camera.js';
import { GYRE_COMPOSITION_ZOOM_MAX, GYRE_BOWL_COMPOSITION_ZOOM_MAX } from '../src/render/tabletopPolicy.js';

const DT = 1 / 60;
function fixture(axis, reduced = false, zoom = 144) {
  const player = {
    id: 1, type: 'ship', alive: true, hull: 100, team: 0, radius: 8,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, maxSpeed: 120, bank: 0, data: {},
  };
  const maw = { x: 0, z: 0 }, corePos = { x: 0, z: 0 };
  maw[axis] = 200;
  corePos[axis] = 200 + 64 * 1.2;
  const state = {
    playerId: 1, entities: new Map([[1, player]]),
    player: { cruise: null, tether: { active: false }, flybyFocus: { active: false } },
    settings: { video: { fov: 50, motionReduce: reduced } },
    camera: { zoom, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0 },
    input: { aimWorld: null }, world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    combat: { attachments: { byId: {} } },
    gyreSnare: { phase: 'holding', maw, endRadius: 86, coreId: 2, corePos, clumpRadius: 64 },
  };
  const controller = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  controller.snapToPlayer();
  return { state, controller, player };
}

function steps(controller, count) {
  for (let i = 0; i < count; i++) controller.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
}

function projectedExtent(camera, pos, radius) {
  camera.updateMatrixWorld(true);
  let largest = 0;
  for (let latitude = -4; latitude <= 4; latitude++) {
    const elevation = latitude * Math.PI / 8;
    for (let longitude = 0; longitude < 24; longitude++) {
      const heading = longitude * Math.PI / 12;
      const p = new THREE.Vector3(
        pos.x + Math.cos(heading) * Math.cos(elevation) * radius,
        Math.sin(elevation) * radius,
        pos.z + Math.sin(heading) * Math.cos(elevation) * radius,
      ).project(camera);
      largest = Math.max(largest, Math.abs(p.x), Math.abs(p.y));
    }
  }
  return largest;
}

for (const axis of ['x', 'z']) {
  for (const reduced of [false, true]) {
    test(`Gyre +${axis.toUpperCase()} fits player, mouth and orbiting radius64 payload${reduced ? ' with reduced motion' : ''}`, () => {
      const { state, controller, player } = fixture(axis, reduced);
      steps(controller, 300);
      const g = state.gyreSnare;
      for (const [name, pos, radius] of [
        ['player', player.pos, player.radius], ['mouth', g.maw, g.endRadius], ['payload', g.corePos, g.clumpRadius],
      ]) {
        const edge = projectedExtent(controller.obj, pos, radius);
        assert.ok(edge < 0.95, `${name} clipped at NDC ${edge}`);
      }
      assert.equal(state.camera.zoom, 144, 'context does not overwrite the manual zoom');
      assert.ok(controller.zoomDiagnostics().dynamicZoom <= GYRE_COMPOSITION_ZOOM_MAX);
      assert.equal(controller.zoomDiagnostics().framing.gyreFit, true, 'the framing step owns the Gyre subject');
      assert.equal(controller.zoomDiagnostics().framing.gyreBowl, false, 'holding is not the bowling fit');
    });
  }
}

test('Gyre entry and release use bounded camera motion and return to the selected manual zoom', () => {
  const { state, controller } = fixture('z', false, 260);
  const g = state.gyreSnare;
  g.phase = 'off';
  steps(controller, 240);
  const ordinary = controller.zoomDiagnostics().dynamicZoom;
  g.phase = 'holding';
  let previous = ordinary;
  for (let i = 0; i < 300; i++) {
    controller.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    const zoom = controller.zoomDiagnostics().dynamicZoom;
    assert.ok(Math.abs(zoom - previous) <= 5.501, 'entry respects existing 330 WU/s camera limit');
    previous = zoom;
  }
  const held = previous;
  g.phase = 'off';
  // Release keeps the last work area briefly, then damps home without snapping its larger cap.
  for (let i = 0; i < 600; i++) {
    controller.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
    const zoom = controller.zoomDiagnostics().dynamicZoom;
    assert.ok(Math.abs(zoom - previous) <= 5.501, 'release respects existing camera rate limit');
    if (i === 10) assert.ok(zoom >= held - 1, 'held composition survives the release beat');
    previous = zoom;
  }
  assert.ok(Math.abs(previous - ordinary) < 0.1, `returns to ordinary ${ordinary}, got ${previous}`);
  assert.equal(controller.zoomDiagnostics().framing.gyreFit, false, 'the release hold expires back to ordinary framing');
  assert.equal(state.camera.zoom, 260);
});

test('an old launched ball does not start a new Gyre camera composition', () => {
  const { state, controller } = fixture('x');
  state.gyreSnare.phase = 'off';
  state.gyreSnare.launchedId = 2;
  state.gyreSnare.ballPos = { x: 420, z: 0 };
  steps(controller, 240);
  assert.ok(controller.zoomDiagnostics().dynamicZoom < 145);
});

for (const axis of ['x', 'z']) {
  test(`the first launched +${axis.toUpperCase()} ball's payoff stays framed through its flight after the launch phase ends`, () => {
    const { state, controller, player } = fixture(axis);
    const g = state.gyreSnare;
    g.corePos[axis] = 200;
    steps(controller, 300);
    g.launchedId = g.coreId;
    g.ballPos = { ...g.corePos };
    // The real launch timeline (src/data/gyreSnare.js): a 6-tick windup coil plus a 5-tick
    // burst in phase 'launching' (<=11 ticks), then the phase drops to 'off' while the ball
    // flies on at launchSpeed 520 WU/s. The framing must track the ball through the 'off'
    // flight for the rest of the 1.6 s release window, not just while 'launching'.
    const SPEED = 520;
    let travelled = 0;
    for (let tick = 1; tick <= 11 + 48; tick++) {
      g.phase = tick <= 11 ? 'launching' : 'off';
      const moving = tick > 6; // the windup coil holds the clump; the burst ticks move it
      if (moving) travelled += SPEED * DT;
      g.ballPos[axis] = 200 + travelled;
      g.ballVx = axis === 'x' && moving ? SPEED : 0;
      g.ballVz = axis === 'z' && moving ? SPEED : 0;
      controller.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
      const offTick = tick - 11;
      if (tick === 11 || offTick === 24 || offTick === 48) {
        assert.equal(controller.zoomDiagnostics().framing.gyreBowl, true, `the launched ball owns the framing fit at tick ${tick} (phase ${g.phase})`);
        const edge = projectedExtent(controller.obj, g.ballPos, 64);
        assert.ok(edge < .98, `ball at tick ${tick} (phase ${g.phase}) must be visible: edge=${edge}, zoom=${controller.zoomDiagnostics().dynamicZoom}`);
        assert.ok(projectedExtent(controller.obj, player.pos, player.radius) < .95, 'ship remains visible');
      }
      assert.ok(controller.zoomDiagnostics().dynamicZoom <= GYRE_BOWL_COMPOSITION_ZOOM_MAX);
    }
    assert.equal(state.camera.zoom, 144);
    steps(controller, 600);
    assert.ok(controller.zoomDiagnostics().dynamicZoom < 145, 'returns home despite the old ball remaining alive');
    assert.equal(controller.zoomDiagnostics().framing.gyreBowl, false, 'the bowl fit expires with the release window');
  });
}
