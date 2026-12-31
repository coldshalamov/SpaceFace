import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createGameState } from '../src/core/gameState.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import { getPropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { SHIPS } from '../src/data/ships.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createHudGeometry } from '../src/ui/hudGeometry.js';

const dt = 1 / 60;

function flight(t, shipId, width, height, panels) {
  const saved = { ...getFrameInsets() };
  t.after(() => setFrameInsets(saved));
  const viewport = { innerWidth: width, innerHeight: height };
  // Feed the geometry owner CSS rectangles through its avoid plate set; it publishes the frame
  // insets from the cached rects and viewport. Only the layout engine is absent.
  const geometry = createHudGeometry({
    doc: {
      defaultView: viewport,
      querySelectorAll: () => panels.map(([left, top, width, height]) => ({
        isConnected: true,
        hidden: false,
        getBoundingClientRect: () => ({ left, top, width, height }),
      })),
    },
    avoidSelectors: '.panel',
  });
  t.after(() => geometry.destroy());
  geometry.avoidRows();
  const insets = getFrameInsets();
  const state = createGameState(47);
  const ship = SHIPS.find(s => s.id === shipId);
  const cruise = getPropulsionProfile(ship.driveId).combatSpeed * (ship.speedControl?.speedMult ?? 1);
  const p = {
    id: 1, type: 'ship', isPlayer: true, team: 0, alive: true, hull: ship.hull,
    radius: ship.collisionRadius, combatSpeed: cruise, data: { shipId, defId: shipId },
    pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
  };
  state.mode = 'flight';
  state.run = { kind: 'adventure', phase: 'active' };
  state.playerId = p.id;
  state.entities.set(p.id, p);
  state.entityList.push(p);
  const camera = createChaseCamera(state, viewport);
  const eye = new Vector3();
  // Independent of the solver: the two rays tangent to the hull sphere in each
  // camera-space section give its exact screen bounds, including perspective.
  function checkAxis(offset, half, min, max, axis) {
    const angle = Math.atan2(offset, -eye.z);
    const span = Math.asin(p.radius / Math.hypot(offset, eye.z));
    const focal = half * camera.obj.projectionMatrix.elements[axis === 'x' ? 0 : 5];
    const lo = half + focal * Math.tan(angle - span);
    const hi = half + focal * Math.tan(angle + span);
    assert.ok(lo >= min + 24 - 1e-6 && hi <= max - 24 + 1e-6,
      `frame ${state.tick} ${axis}: hull [${lo}, ${hi}] must clear [${min}, ${max}] by 24 CSS px`);
    return half + focal * offset / -eye.z;
  }
  function tick(speed, heading, boost = false) {
    state.simTime += dt;
    state.tick++;
    Object.assign(p.prevPos, p.pos);
    p.flags.boosting = boost;
    p.rot = heading;
    p.vel.x = speed * Math.cos(heading);
    p.vel.z = speed * Math.sin(heading);
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1);
    camera.obj.updateMatrixWorld(true);
    eye.set(p.pos.x, 0, p.pos.z).applyMatrix4(camera.obj.matrixWorldInverse);
    return {
      x: checkAxis(eye.x, width / 2, width * insets.left, width * (1 - insets.right), 'x'),
      y: checkAxis(-eye.y, height / 2, height * insets.top, height * (1 - insets.bottom), 'y'),
    };
  }
  return { tick, cruise, camera };
}

const waspPanels = [
  [480, 0, 320, 50], [0, 0, 192, 216], [300, 520, 380, 180], [896, 504, 360, 200],
];

test('Wasp stays clear of the flight HUD through straight boost, a hard turn and release', t => {
  const { tick } = flight(t, 'ship_wasp', 1280, 720, waspPanels);
  assert.deepEqual(getFrameInsets(), { left: 0, right: 0, top: 0.30, bottom: 0.30 });
  const north = Math.PI / 2;
  tick(0, north);
  let atSpeed;
  for (let i = 1; i <= 180; i++) atSpeed = tick(487 * Math.min(i / 75, 1), north, true);
  assert.ok(atSpeed.y > 380, 'boost still looks ahead');
  for (let i = 1; i <= 90; i++) tick(487, north - i * Math.PI * 2 / 90, true);
  for (let i = 0; i < 300; i++) tick(487, north); // release preserves momentum as the zoom closes
});

test('a close zoom leaves no sideways snap when flying parallel to the instrument band', t => {
  for (const sign of [-1, 1]) {
    const { tick, cruise, camera } = flight(t, 'ship_wasp', 1280, 720, waspPanels);
    camera.setZoom(92);
    const angle = i => (sign > 0 ? 0 : Math.PI) + Math.min(0.4, -0.4 + i * 0.025);
    let previous;
    for (let i = 0; i < 150; i++) previous = tick(cruise, angle(0));
    for (let i = 1; i <= 60; i++) {
      const next = tick(cruise, angle(i));
      assert.ok(Math.abs(next.x - previous.x) < 3, `lateral jump at frame ${i} moving ${sign}`);
      assert.ok((next.x - 640) * sign > 60, 'keep the useful horizontal look-ahead in both directions');
      previous = next;
    }
  }
});

test('Kestrel rests in the middle and cruises 6% of the picture off it, within 2 CSS px', t => {
  const { tick, cruise } = flight(t, 'ship_kestrel', 1920, 1080, [
    [760, 0, 400, 60], [0, 0, 440, 180], [400, 810, 650, 250], [1520, 760, 380, 280],
  ]);
  const rest = tick(0, 0);
  assert.ok(Math.hypot(rest.x - 960, rest.y - 540) <= 2);
  let settled;
  for (let i = 1; i <= 300; i++) settled = tick(cruise * Math.min(i / 120, 1), 0);
  assert.ok(Math.hypot(settled.x - 1075.2, settled.y - 540) <= 2, JSON.stringify(settled));
});

for (const [width, height, panels] of [
  // Vitals with Line and one row of keys, chart with its two controls, upper notice.
  [1280, 720, [[377, 532, 526, 175], [1006, 533, 261, 174], [460, 12, 360, 52]]],
  [1920, 1080, [[636, 868, 648, 192], [1547, 838, 353, 222], [780, 20, 360, 52]]],
  // Touch status, five powers, menu, radar and thumb controls.
  [750, 340, [[14, 10, 230, 30], [498, 58, 244, 44], [694, 10, 44, 44],
    [646, 232, 96, 96], [530, 174, 76, 154]]],
]) {
  test(`${width}x${height} keeps the hull inside the open steering area while boosting and turning`, t => {
    const { tick, cruise } = flight(t, 'ship_kestrel', width, height, panels);
    const insets = getFrameInsets();
    assert.equal(insets.left, 0);
    assert.ok((1 - insets.right) * width >= width * 0.7);
    if (width > 750) {
      assert.equal(insets.right, 0, 'the chart already fits entirely below the steering area');
      assert.ok(insets.bottom < 0.27);
    } else {
      assert.equal(insets.top, 102 / height, 'reserve the entire second row of touch targets');
    }
    tick(0, 0);
    for (let i = 0; i < 120; i++) tick(cruise * 1.5, Math.PI * i / 60, true);
  });
}
