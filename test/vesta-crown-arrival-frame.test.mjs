import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  CROWN_ARRIVAL_DISTANCE_WU, CROWN_POI_ID, HELIOS_SECTOR_ID, VESTA_SECTOR_ID, vestaCrownArrivalFraming,
} from '../src/runtime/adventureArrival.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { createChaseCamera } from '../src/render/camera.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';

const DT = 1 / 60;
const moving = { gameDt: DT, wallDt: DT, steerDt: DT, lifecycleGeneration: 1 };
const GATE_FROM_HELIOS = { fromJump: true, via: 'gate', fromSectorId: HELIOS_SECTOR_ID };

function authoredCrown() {
  return SECTOR_ANCHORS[VESTA_SECTOR_ID].pois.find((poi) => poi.id === CROWN_POI_ID);
}

function boot(t) {
  const runtime = createAuthoritativeRuntime({ seed: 74119, systems: [input, world] });
  t.after(() => runtime.dispose());
  const inputHost = runtime.getSystem('input');
  const worldOwner = runtime.getSystem('world');
  const { state } = runtime;
  state.mode = 'loading';
  const player = runtime.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
  state.playerId = player.id;
  const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
  worldOwner.enterSector(HELIOS_SECTOR_ID, { opening: true });
  camera.snapToPlayer();
  return { state, camera, inputHost, worldOwner, player };
}

function project(state, camera, pos) {
  const origin = state.world.frameOrigin || { x: 0, z: 0 };
  camera.obj.updateMatrixWorld(true);
  const point = new THREE.Vector3(pos.x - origin.x, 0, pos.z - origin.z).project(camera.obj);
  return { ndcX: point.x, ndcY: point.y };
}

function crownBeat(t) {
  const ctx = boot(t);
  ctx.worldOwner.enterSector(VESTA_SECTOR_ID, GATE_FROM_HELIOS);
  ctx.camera.snapToPlayer();
  vestaCrownArrivalFraming(ctx.state, { sectorId: VESTA_SECTOR_ID, enterEpoch: ctx.state.world.enterSerial }, ctx.camera);
  return ctx;
}

test('a Helios gate arrival holds one framing look on the Crown, then returns to chase', (t) => {
  const { state, camera, worldOwner } = crownBeat(t);

  // The Crown keeps its authored place; the beat moves the camera, never the landmark.
  const authored = authoredCrown();
  assert.deepEqual(authored.pos, { x: 1640, z: -500 });
  const crown = state.entityList.find((entity) => entity.data?.poiId === CROWN_POI_ID);
  assert.ok(crown, 'the Crown POI materializes in Vesta');
  const expectedGlobal = sectorLocalToGlobalForSector(authored.pos, VESTA_SECTOR_ID);
  assert.ok(Math.abs(crown.pos.x - expectedGlobal.x) < 1 && Math.abs(crown.pos.z - expectedGlobal.z) < 1,
    `Crown stays at its authored global place, got ${JSON.stringify(crown.pos)}`);

  // Ordinary flight framing from the arrival seat cannot see it. 0289e5032d
  // (SIM-GATES-COME-CLOSER) deliberately seats gate arrivals at the gate itself
  // instead of the sector rim, so the old ~3300 WU rim separation is now ~1400 WU.
  const player = state.entities.get(state.playerId);
  const separation = Math.hypot(crown.pos.x - player.pos.x, crown.pos.z - player.pos.z);
  assert.ok(separation > 1000, `gate arrival seats the pilot far from the Crown, got ${separation}`);

  assert.equal(state.render.vestaCrownGateArrivalEpoch, state.world.enterSerial,
    'the gate arrival stamps its enter epoch for the beat');

  camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
  const firstLook = camera.lookState().active;
  assert.equal(firstLook?.kind, 'framing');
  assert.equal(firstLook.holdS, 4);
  assert.equal(state.camera.displayedZoom, CROWN_ARRIVAL_DISTANCE_WU);

  // ...and during the beat the whole Crown sits inside the real camera's frame.
  const center = project(state, camera, crown.pos);
  assert.ok(Math.abs(center.ndcX) < 0.1 && Math.abs(center.ndcY) < 0.15,
    `Crown centre is framed, got ${JSON.stringify(center)}`);
  const r = authored.visualRadius;
  for (const [name, pos] of [
    ['west edge', { x: crown.pos.x - r, z: crown.pos.z }],
    ['east edge', { x: crown.pos.x + r, z: crown.pos.z }],
    ['near edge', { x: crown.pos.x, z: crown.pos.z - r }],
    ['far edge', { x: crown.pos.x, z: crown.pos.z + r }],
  ]) {
    const edge = project(state, camera, pos);
    assert.ok(Math.abs(edge.ndcX) <= 0.92 && Math.abs(edge.ndcY) <= 0.92,
      `${name} projects inside the frame, got ${JSON.stringify(edge)}`);
  }

  state.mode = 'flight';
  for (let frame = 0; frame < 239; frame++) camera.follow(moving);
  assert.equal(camera.lookState().active?.phase, 'hold');
  for (let frame = 0; frame < 48; frame++) camera.follow(moving);
  assert.equal(camera.lookState().active?.phase, 'return', 'the beat eases back instead of cutting');
  for (let frame = 0; frame < 100; frame++) camera.follow(moving);
  assert.equal(camera.lookState().active, null, 'ordinary flight camera owns the frame again');
  // The chase zoom spring still settles home from the beat distance for a few frames.
  for (let frame = 0; frame < 240 && state.camera.displayedZoom >= 200; frame++) camera.follow(moving);
  assert.ok(state.camera.displayedZoom < 200,
    `chase distance restored after the beat, got ${state.camera.displayedZoom}`);

  // A later Helios gate arrival earns the reveal again.
  worldOwner.enterSector(HELIOS_SECTOR_ID);
  worldOwner.enterSector(VESTA_SECTOR_ID, GATE_FROM_HELIOS);
  camera.snapToPlayer();
  vestaCrownArrivalFraming(state, { sectorId: VESTA_SECTOR_ID, enterEpoch: state.world.enterSerial }, camera);
  camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
  assert.equal(camera.lookState().active?.kind, 'framing');
});

test('only the Helios gate arrival earns the beat — plain enters, drive jumps and other gates do not', (t) => {
  const cases = [
    ['plain enter from Helios', (worldOwner) => worldOwner.enterSector(VESTA_SECTOR_ID)],
    ['drive jump from Helios', (worldOwner) => worldOwner.enterSector(VESTA_SECTOR_ID,
      { fromJump: true, via: 'drive', fromSectorId: HELIOS_SECTOR_ID })],
    ['gate arrival from Tethys', (worldOwner) => {
      worldOwner.enterSector('sector_tethys_junction');
      worldOwner.enterSector(VESTA_SECTOR_ID,
        { fromJump: true, via: 'gate', fromSectorId: 'sector_tethys_junction' });
    }],
  ];
  for (const [name, arrive] of cases) {
    const { state, camera, worldOwner } = boot(t);
    arrive(worldOwner);
    camera.snapToPlayer();
    assert.notEqual(state.render.vestaCrownGateArrivalEpoch, state.world.enterSerial,
      `${name} never stamps the beat`);
    camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
    assert.deepEqual(camera.lookState(), { active: null, waiting: 0 },
      `${name} keeps the ordinary chase camera`);
  }
});

test('a real flight key cancels the Crown look on the next presented frame', (t) => {
  const { state, camera, inputHost } = crownBeat(t);
  state.mode = 'flight';
  camera.follow(moving);
  assert.equal(camera.lookState().active?.kind, 'framing');
  inputHost.ingestLaneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
  inputHost.update(DT, state);
  camera.follow(moving);
  assert.deepEqual(camera.lookState(), { active: null, waiting: 0 });
});
