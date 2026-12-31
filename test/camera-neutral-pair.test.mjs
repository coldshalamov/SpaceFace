import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createChaseCamera } from '../src/render/camera.js';
import { CameraDirectorMode, createCameraDirector } from '../src/render/cameraDirector.js';
import { projectGroundPointNdc } from '../src/render/cameraFraming.js';

const VIEW = Object.freeze({
  followX: 0,
  followZ: 0,
  followZoom: 72,
  fov: 50,
  aspect: 16 / 9,
  tiltDeg: 60,
});

function frameFor(target) {
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    hull: 100,
    radius: 7,
    pos: { x: 0, z: 0 },
  };
  const state = {
    playerId: player.id,
    entities: new Map([[player.id, player], [target.id, target]]),
    player: {
      heat: 0,
      flybyFocus: { active: false, targetId: null },
      tether: { active: true, targetId: target.id },
    },
  };
  const director = createCameraDirector();
  director.syncFollow(0, 0, 72);
  let frame;
  for (let i = 0; i < 30; i++) frame = director.step(1 / 60, state, player, VIEW);
  return frame;
}

test('traffic, a patrol and an enemy on the Rope all leave the picture to the chase camera', () => {
  for (const [id, team, data] of [
    [5, 2, { ai: { passive: true, lawful: true } }], [6, 1, { ai: { lawful: true } }], [7, 1, { ai: { huntPlayer: true } }],
  ]) {
    const frame = frameFor({ id, type: 'ship', alive: true, team, hull: 100, radius: 10, pos: { x: 62, z: 0 }, data });
    assert.equal(frame.mode, CameraDirectorMode.FOLLOW);
    assert.equal(frame.targetId, null);
  }
});

// The real chase camera behind a ship at 195, one 1280x720 picture at a time.
const JUMP_PX = 20;
const LOAD = 5;
const HUNTER = { data: { ai: { huntPlayer: true } } };
const LOAD_AT = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] };

function flight({ swarm = false, reduced = false, hz = 60 } = {}) {
  const state = createGameState(4242);
  const bodies = [];
  const add = (id, x, z, vx, vz, more = {}) => {
    const body = { id, type: 'ship', alive: true, team: 1, hull: 50, hullMax: 50, radius: 10, mass: 20, rot: 0,
      pos: { x, z }, prevPos: { x, z }, vel: { x: vx, z: vz }, data: {}, flags: {}, ...more };
    state.entities.set(id, body);
    state.entityList.push(body);
    bodies.push(body);
    return body;
  };
  const player = add(1, 0, 0, 0, 195, { team: 0, radius: 13, maxSpeed: 195 });
  Object.assign(state, { mode: 'flight', playerId: 1, render: {}, input: { moveX: 0, moveZ: 0, actions: {} },
    run: swarm ? { kind: 'survival', ruleset: 'swarm', wave: 2, phase: 'active', retireToken: 1 }
      : { kind: 'adventure', phase: 'active' } });
  Object.assign(state.settings.video, { fov: 50, motionReduce: reduced });
  const bus = createBus();
  const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 }, null, bus);
  const dt = 1 / hz;
  const shots = [];
  /** One picture: where the hull stands on it, in pixels, and how far it moved since the last one. */
  const shoot = () => {
    for (const body of bodies) for (const axis of ['x', 'z']) {
      body.prevPos[axis] = body.pos[axis];
      body.pos[axis] += body.vel[axis] * dt;
    }
    state.tick++;
    state.simTime += dt;
    camera.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1);
    const { focus, displayedZoom, tilt } = state.camera;
    const at = projectGroundPointNdc(player.pos.x, player.pos.z, focus.x, focus.z, displayedZoom, 50, 16 / 9, tilt);
    const last = shots.at(-1);
    const shot = { x: (at.ndcX + 1) * 640, y: (1 - at.ndcY) * 360, zoom: displayedZoom, line: camera.zoomDiagnostics().framing.lineActive };
    shot.step = last ? Math.hypot(shot.x - last.x, shot.y - last.y) : 0;
    shots.push(shot);
    return shot;
  };
  const run = (seconds, each) => {
    const from = shots.length;
    for (let i = 0; i < Math.round(seconds * hz); i++) { each?.(i); shoot(); }
    return shots.slice(from);
  };
  const lease = (targetId) => { state.player.flybyFocus = { active: targetId != null, targetId }; };
  const letGo = () => {
    state.player.tether = { active: false, targetId: null, restLength: 0 };
    bus.emit('tether:released', { targetId: LOAD, targetGeneration: null });
  };
  /** Rope a wreck beside the ship, tow it for a second and let it go at `speed` past the ship. */
  const throwIt = ([dx, dz], speed) => {
    const load = add(LOAD, player.pos.x + dx * 90, player.pos.z + dz * 90, 0, 195, { type: 'wreck', radius: 7, hull: 1 });
    state.player.tether = { active: true, targetId: LOAD, restLength: 90 };
    run(1);
    Object.assign(load.vel, { x: dx * speed, z: 195 + dz * speed });
    letGo();
    return load;
  };
  run(1);
  return { state, bus, camera, player, add, run, lease, throwIt, shots };
}
const worst = shots => Math.max(...shots.map(shot => shot.step));
/** The pictures from the moment the camera lets the subject go. */
const afterSubject = shots => shots.slice(shots.findLastIndex(shot => shot.line) + 1);
/** Settled: from .8 s on the hull all but stands where it is. */
function assertSettles(shots, hz, label) {
  const rest = shots.slice(Math.round(0.8 * hz));
  assert.ok(rest.length > 0 && worst(rest) < 3, `${label}: the hull still slides ${worst(rest).toFixed(1)} px a frame after .8 s`);
}

test('a throw that misses or hits never jumps the picture, and the ship is back in its place within .8 s', t => {
  for (const reduced of [false, true]) for (const [way, dir] of Object.entries(LOAD_AT)) for (const hitAt of [null, 0.3, 1]) {
    for (const swarm of [false, true]) {
      const view = flight({ swarm, reduced });
      const load = view.throwIt(dir, 260);
      const shots = view.run(4, i => {
        if (hitAt == null || i !== Math.round(hitAt * 60)) return;
        view.bus.emit('combat:damage', { impactorId: LOAD, targetId: 99, amount: 10 });
        Object.assign(load.vel, { x: 0, z: 0 });
      });
      const label = `${swarm ? 'Swarm' : 'Adventure'}, thrown ${way}, ${hitAt == null ? 'missed' : `hit after ${hitAt} s`}${reduced ? ', reduced motion' : ''}`;
      t.diagnostic(`${label}: ${worst(view.shots).toFixed(1)} px`);
      assert.ok(worst(view.shots) <= JUMP_PX, `${label}: ${worst(view.shots).toFixed(1)} px in one frame`);
      if (!reduced) assertSettles(afterSubject(shots), 60, label);
    }
  }
});

test('a missed throw never opens the view past the distance where the wreck can still be read', () => {
  const view = flight();
  view.throwIt([1, 0], 260);
  const zoom = Math.max(...view.run(4).map(shot => shot.zoom));
  const wreckPx = 7 * 720 / (zoom * Math.tan(25 * Math.PI / 180));
  assert.ok(wreckPx > 27, `the wreck is drawn ${wreckPx.toFixed(1)} px wide at ${zoom.toFixed(0)}`);
});

test('ship and wreck are both in the picture until .4 s after the hit', () => {
  for (const swarm of [false, true]) for (const reduced of [false, true]) for (const [way, dir] of Object.entries(LOAD_AT)) {
    const view = flight({ swarm, reduced });
    const load = view.throwIt(dir, 260);
    let hit = false;
    for (let i = 0; i < 42; i++) { // a hit .3 s after letting go, and .4 s more
      if (i === 18) {
        view.bus.emit('combat:damage', { impactorId: LOAD, targetId: 99, amount: 10 });
        Object.assign(load.vel, { x: 0, z: 195 });
        hit = true;
      }
      const [shot] = view.run(1 / 60);
      const label = `${swarm ? 'Swarm' : 'Adventure'}${reduced ? ', reduced motion' : ''}, thrown ${way}, frame ${i}`;
      const { focus, displayedZoom, tilt } = view.state.camera;
      const at = projectGroundPointNdc(load.pos.x, load.pos.z, focus.x, focus.z, displayedZoom, 50, 16 / 9, tilt);
      assert.ok(Math.abs(at.ndcX) <= 1 && Math.abs(at.ndcY) <= 1, `${label}: the wreck is at ${at.ndcX.toFixed(2)}, ${at.ndcY.toFixed(2)}`);
      assert.ok(shot.x > 0 && shot.x < 1280 && shot.y > 0 && shot.y < 720, `${label}: the ship is at ${shot.x.toFixed(0)}, ${shot.y.toFixed(0)}`);
      assert.ok(view.camera.zoomDiagnostics().framing.throwTailActive, `${label}: the throw has the picture`);
    }
    assert.ok(hit);
    view.run(4 / 60);
    assert.equal(view.camera.zoomDiagnostics().framing.throwTailActive, false, 'and then the view goes home');
  }
});

test('a flyby glides in and out at any picture rate', () => {
  for (const hz of [30, 60, 144]) for (const swarm of [false, true]) for (const [x, z] of [[0, 130], [130, 60], [-140, 0], [40, -130]]) {
    const view = flight({ swarm, hz });
    view.add(7, view.player.pos.x + x, view.player.pos.z + z, 0, 195, HUNTER);
    const plain = flight({ swarm, hz });
    plain.add(7, plain.player.pos.x + x, plain.player.pos.z + z, 0, 195, HUNTER);
    const label = `${swarm ? 'Swarm' : 'Adventure'} at ${hz} pictures a second, contact at ${x}, ${z}`;
    view.lease(7);
    const held = view.run(1.2);
    assert.ok(held.at(-1).line, 'the lease has the picture');
    view.lease(null);
    const home = view.run(2.5);
    assert.ok(worst([...held, ...home]) <= JUMP_PX * 60 / hz, `${label}: ${worst([...held, ...home]).toFixed(1)} px in one frame`);
    assertSettles(home, hz, label);
    // It ends where a camera that never had the lease stands.
    const [end, own] = [home.at(-1), plain.run(3.7).at(-1)];
    assert.ok(Math.hypot(end.x - own.x, end.y - own.y) < 1, `${label}: comes home`);
  }
});

test('catching a wreck or an enemy at 195 slides the ship across the picture and never throws it', () => {
  for (const swarm of [false, true]) for (const [way, [dx, dz]] of Object.entries(LOAD_AT)) for (const away of [60, 100, 150, 200]) for (const foe of [false, true]) {
    const view = flight({ swarm });
    view.add(LOAD, view.player.pos.x + dx * away, view.player.pos.z + dz * away, 0, 195, foe ? HUNTER : { type: 'wreck', radius: 7, hull: 1 });
    view.state.player.tether = { active: true, targetId: LOAD, restLength: away };
    const shots = view.run(2);
    const label = `${swarm ? 'Swarm' : 'Adventure'}, ${foe ? 'enemy' : 'wreck'} ${away} ${way}`;
    assert.ok(worst(shots) <= JUMP_PX, `${label}: ${worst(shots).toFixed(1)} px in one frame`);
    assert.ok(worst(shots) > 3, `${label}: the view does turn to the wreck`);
    assertSettles(shots, 60, label);
  }
});

test('a subject that comes in while the hull still glides takes the picture from where it stands', () => {
  const locked = { data: { ai: { huntPlayer: true }, combat: { targetId: 1, lockTarget: 1 } } };
  // Way of the throw, seconds after letting go, and who comes in: the lesson's trainer, or a pack.
  for (const [label, swarm, dir, wait, enter] of [
    ['the pair shot', false, [0, 1], 1.3, view => {
      view.add(7, view.player.pos.x, view.player.pos.z + 70, 0, 195,
        { type: 'drone', team: 0, data: { onboardingTraining: true, trainingFocusEligible: true, ai: { passive: true } } });
      view.lease(7);
    }],
    ['the pack', true, [1, 0], 1.1, view => [2.04, 3.14, 4.24].forEach((angle, i) => view.add(20 + i,
      view.player.pos.x + 200 * Math.cos(angle), view.player.pos.z + 200 * Math.sin(angle), 0, 195, locked))],
  ]) {
    const view = flight({ swarm });
    view.throwIt(dir, 260);
    view.run(wait);
    enter(view);
    const owns = () => (swarm ? view.camera.zoomDiagnostics().framing.groupFit : view.camera.composition().mode !== CameraDirectorMode.FOLLOW);
    let taken = null;
    view.run(1, () => { if (taken == null && owns()) taken = view.shots.length - 1; });
    assert.ok(taken != null, `${label} takes the picture`);
    const [before, at, later] = [view.shots[taken - 1], view.shots[taken], view.shots[taken + 8]];
    assert.ok(before.step > 5, `${label}: the hull was still gliding`);
    const far = Math.hypot(later.x - before.x, later.y - before.y);
    const along = ((at.x - before.x) * (later.x - before.x) + (at.y - before.y) * (later.y - before.y)) / far;
    assert.ok(along > -3, `${label}: the hull was thrown back ${(-along).toFixed(1)} px`);
  }
});

test('a boost while another shot has the picture still slides the ship no further than its limit', () => {
  const PACK = { data: { ai: { huntPlayer: true }, combat: { targetId: 1, lockTarget: 1 } } };
  // The same flight with and without the press, a moment before the shot changes or in the middle of it.
  for (const [label, shot, change] of [
    ['a held look', view => view.camera.requestLook({ kind: 'dock', subject: null }), () => {}],
    ['a pack that leaves', view => [0, 1.25, 2.5, 3.75, 5].forEach((angle, i) => view.add(20 + i,
      view.player.pos.x + 230 * Math.cos(angle), view.player.pos.z + 230 * Math.sin(angle), 0, 195, PACK)),
    view => { for (let id = 20; id < 25; id++) view.state.entities.get(id).alive = false; }],
    ['a lesson that lets go', view => {
      view.add(7, view.player.pos.x, view.player.pos.z + 70, 0, 195,
        { type: 'drone', team: 0, data: { onboardingTraining: true, trainingFocusEligible: true, ai: { passive: true } } });
      view.lease(7);
    }, view => view.lease(null)],
  ]) {
    const [boosted, plain] = [true, false].map(press => {
      const view = flight();
      shot(view);
      view.run(0.5);
      if (press) view.bus.emit('ship:dash', { shipId: 1, impulse: 100, swung: false });
      const rows = view.run(0.15);
      change(view);
      return [...rows, ...view.run(1.2)];
    });
    const pushed = boosted.map((at, i) => Math.hypot(at.x - plain[i].x, at.y - plain[i].y));
    // The lesson's own shot holds still, so most of that push is over before the ship has the picture again.
    const least = label === 'a lesson that lets go' ? 5 : 40;
    assert.ok(Math.max(...pushed) >= least && Math.max(...pushed) <= 90, `${label}: pushed ${Math.max(...pushed).toFixed(1)} px`);
    assert.ok(pushed.at(-1) < 2, `${label}: and home again`);
  }
});

test('a Rope caught after an enemy held the ship on its line is framed at its own length', () => {
  const zoomOn50 = held => {
    const view = flight();
    const attachments = (view.state.combat.attachments ??= {});
    attachments.byId ??= {};
    if (held) {
      const foe = view.add(9, view.player.pos.x + 160, view.player.pos.z, 0, 195, HUNTER);
      attachments.byId.line = { id: 'line', state: 'active', ownerId: 9, targetId: 1 };
      view.run(1.5);
      delete attachments.byId.line;
      foe.alive = false;
    }
    view.add(LOAD, view.player.pos.x + 50, view.player.pos.z, 0, 195, { type: 'wreck', radius: 7, mass: 10 });
    view.state.player.tether = { active: true, targetId: LOAD, restLength: 50 };
    return view.run(1.5).at(-1).zoom;
  };
  const [after, alone] = [zoomOn50(true), zoomOn50(false)];
  assert.ok(after < alone * 1.15, `${after.toFixed(0)} after the enemy's line, ${alone.toFixed(0)} without`);
});

test('the wheel still moves the picture at once', () => {
  const view = flight();
  const before = view.shots.at(-1);
  view.state.camera.zoom *= 1.5;
  const [after] = view.run(1 / 60);
  assert.ok(after.zoom > before.zoom * 1.45, `${before.zoom} to ${after.zoom}`);
  const settled = view.run(1).at(-1);
  assert.ok(Math.hypot(after.x - settled.x, after.y - settled.y) < 40, 'and the hull with it');
});

test('the wheel never pushes a ship that stands off centre past the clamp, at the zoom limits too', () => {
  for (const swarm of [false, true]) for (const turn of [1.12, 1 / 1.12, 1.5, 1 / 1.5, 1 / 8, 1 / 40]) {
    const view = flight({ swarm });
    view.throwIt([1, 0], 260);
    const before = view.run(0.8).at(-1);
    assert.ok(before.x - 640 > 350, 'the ship stands off centre');
    view.state.camera.zoom *= turn;
    const [after] = view.run(1 / 60);
    // From where the zoom alone puts it, out to the pilot's clamp at .64 of the half picture.
    const clampX = 640 + 0.64 * 640;
    const zoomed = Math.min(clampX, 640 + (before.x - 640) * before.zoom / after.zoom);
    const label = `${swarm ? 'Swarm' : 'Adventure'}, turned by ${turn.toFixed(2)}`;
    assert.ok(after.x > zoomed - 20 && after.x < clampX + 1, `${label}: the ship is at ${after.x.toFixed(0)}, not from ${zoomed.toFixed(0)} to ${clampX.toFixed(0)}`);
    assert.ok(after.y > 0 && after.y < 720, `${label}: the ship is at height ${after.y.toFixed(0)}`);
  }
});
