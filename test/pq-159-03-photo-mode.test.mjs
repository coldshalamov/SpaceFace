// PQ-159.03 — Photo presentation: HUD hidden, free camera, exposure, no filters by default. Seed 15903.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PHOTO_EXPOSURE_DEFAULT,
  PHOTO_FILTERS_DEFAULT,
  PHOTO_MODE_SEED,
  PHOTO_STORE_ZOOM_FACTOR,
  composePhotoStoreFrame,
  createChaseCamera,
  createPhotoModeState,
  stepPhotoFreeCamera,
} from '../src/render/camera.js';
import {
  CameraDirectorMode,
  createCameraDirector,
  photoModeHoldsDirector,
} from '../src/render/cameraDirector.js';
import {
  photoModeFeelPresentation,
  resolveCollisionFeel,
} from '../src/render/feel.js';

const SEED = PHOTO_MODE_SEED;

test('free camera pans from photo inputs without chasing the hull', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 7, mass: 20, maxSpeed: 120, flags: {}, data: {},
  };
  const state = {
    playerId: 1,
    mode: 'paused',
    entities: new Map([[1, player]]),
    settings: { video: { fov: 50, bloom: true, motionReduce: false } },
    camera: { zoom: 144, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0, focus: { x: 0, z: 0 } },
    input: { aimWorld: null, axes: { x: 0, z: 0 } },
    player: {},
    ui: { screenStack: ['pause'], docked: false },
    render: {},
  };
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  const photo = createPhotoModeState(state);
  photo.inputX = 1;
  state.render.photoMode = photo;
  for (let i = 0; i < 30; i++) camera.follow(1 / 60);
  assert.ok(state.camera.focus.x > 10, `free camera must pan (focus.x=${state.camera.focus.x})`);
  player.pos.x = 80;
  const held = state.camera.focus.x;
  photo.inputX = 0;
  camera.follow(1 / 60);
  assert.ok(Math.abs(state.camera.focus.x - held) < 2, 'photo camera does not chase the hull');
  const stepped = stepPhotoFreeCamera({ ...photo, inputX: 0, inputZ: 1, focusX: 0, focusZ: 0 }, null, 1);
  assert.ok(stepped.focusZ > 0, 'WASD/step helper moves the free camera');
});

test('director holds FOLLOW on a taut line while photo presentation is live', () => {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 7,
  };
  const rock = {
    id: 2, type: 'asteroid', alive: true,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
  };
  const state = {
    playerId: 1,
    entities: new Map([[1, player], [2, rock]]),
    player: { tether: { active: true, targetId: 2, phase: 'loaded', load: 0.55, restLength: 100 } },
    render: {
      photoMode: { active: true, focusX: 12, focusZ: -8, zoom: 170 },
    },
    camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } },
  };
  assert.equal(photoModeHoldsDirector(state), true);
  const director = createCameraDirector();
  const view = { followX: 0, followZ: 0, followZoom: 144, fov: 50, aspect: 16 / 9, tiltDeg: 60 };
  const out = director.step(1 / 60, state, player, view);
  assert.equal(out.mode, CameraDirectorMode.FOLLOW);
  assert.equal(out.focusX, 12);
  assert.equal(out.focusZ, -8);
  assert.equal(out.zoom, 170);
  state.render.photoMode.active = false;
  const live = director.step(1 / 60, state, player, view);
  // A plain taut tow no longer leases the camera (owner feel verdict 2026-09-16): FOLLOW before,
  // during, and after photo mode.
  assert.equal(live.mode, CameraDirectorMode.FOLLOW);
  console.log(`SEED=${SEED} directorPhoto=FOLLOW directorLive=${live.mode}`);
});

test('feel punch is silent in photo mode so a store still is clean', () => {
  // del-feel-zombie: resolveCollisionFeel is the contact-size curve — no camera kick to punch
  // with. Ordinary flight still gets a contact answer; photo mode silences it entirely.
  const flight = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000, kickDirX: 1, kickDirZ: 0,
  });
  assert.ok(flight && flight.trauma > 0, 'ordinary flight still gets a contact-size answer');

  const silenced = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000, kickDirX: 1, kickDirZ: 0, photoMode: true,
  });
  assert.equal(silenced, null);

  const viaState = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000,
    state: { render: { photoMode: { active: true } } },
  });
  assert.equal(viaState, null);

  const flags = photoModeFeelPresentation({ render: { photoMode: { active: true } } });
  assert.equal(flags.silencePunch, true);
  assert.equal(flags.hideVignette, true);
  assert.equal(flags.hideSpeedLines, true);

  const off = photoModeFeelPresentation({ render: { photoMode: { active: false } } });
  assert.equal(off.silencePunch, false);

  const state = {
    camera: { zoom: 144 },
    render: {},
    settings: { video: { bloom: true, fov: 50 } },
  };
  const photo = createPhotoModeState(state);
  composePhotoStoreFrame(state, photo);
  assert.equal(photo.filters, false);
  // R10 (69b72e5f7ea): camera shake is gone, so there is no trauma channel to zero. The rule
  // that remains: store composition leaves the sim camera untouched and never grows a kick field.
  assert.deepEqual(state.camera, { zoom: 144 });
  const held = photo.zoom;
  composePhotoStoreFrame(state, photo);
  assert.equal(photo.zoom, held, 'store composition must not compound');
  console.log(`SEED=${SEED} feelPhoto=silent storeZoom=${held.toFixed(1)}`);
});
