// Camera director flap governor — owner feel verdict 2026-09-16: slow, purposeful zoom changes
// are welcome (speed framing, widening to hold a battle); frenetic re-takes are not. The
// governor doses takeovers by frequency: one or two family entries inside the window are
// ordinary play (an immediate same-target re-latch is a continuity contract, not a flap), but
// CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES entries inside CAMERA_DIRECTOR_FLAP_WINDOW_S is flapping
// and loses camera authority for CAMERA_DIRECTOR_GOVERNOR_LOCK_S.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES,
  CAMERA_DIRECTOR_FLAP_WINDOW_S,
  CAMERA_DIRECTOR_GOVERNOR_LOCK_S,
  CAMERA_LOOK_KINDS,
  CAMERA_LOOK_WAIT_S,
  CameraDirectorMode,
  createCameraDirector,
} from '../src/render/cameraDirector.js';
import { createBus } from '../src/core/eventBus.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { feel } from '../src/render/feel.js';
import { requestDockCameraLook } from '../src/ui/uiRoot.js';

const DT = 1 / 60;
const VIEW = Object.freeze({
  followX: 0,
  followZ: 0,
  followZoom: 144,
  fov: 50,
  aspect: 16 / 9,
  tiltDeg: 60,
});

function entity(id, x, z, extra = {}) {
  return {
    id,
    type: extra.type || 'asteroid',
    alive: true,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    radius: extra.radius ?? 10,
    ...extra,
  };
}

// TWO_BODY via the bridle seam: a discrete attachment state we can toggle to simulate a flapping
// trigger without involving the hostility oracle.
function bridled(tether) {
  tether.active = true;
  tether.bridle = true;
  tether.headId = 'twin_bridle';
  return tether;
}

function unbridled(tether) {
  tether.active = false;
  tether.bridle = false;
  return tether;
}

function scene(player, other, tether) {
  return {
    playerId: player.id,
    mode: 'flight',
    simTime: 0,
    entities: new Map([[player.id, player], [other.id, other]]),
    settings: { video: { fov: 50, motionReduce: false } },
    player: { tether },
  };
}

function freshDirector() {
  const director = createCameraDirector();
  director.syncFollow(0, 0, 144);
  return director;
}

test('a stable bridle holds TWO_BODY indefinitely and never trips the governor', () => {
  const player = entity(1, 0, 0, { radius: 8, type: 'ship' });
  const other = entity(2, 70, 20);
  const tether = bridled({ targetId: 2, phase: 'loaded', load: 0.55, restLength: 100 });
  const state = scene(player, other, tether);
  const director = freshDirector();

  for (let i = 0; i < 300; i++) {
    const frame = director.step(DT, state, player, VIEW);
    assert.equal(frame.mode, CameraDirectorMode.TWO_BODY, `tick ${i}: stable mode must hold`);
    assert.equal(frame.governorLockS, 0, `tick ${i}: a held mode is not a flap`);
  }
});

test('rapid re-takes trip the lock; the first re-latch stays a legitimate acquisition', () => {
  const player = entity(1, 0, 0, { radius: 8, type: 'ship' });
  const other = entity(2, 70, 20);
  const tether = bridled({ targetId: 2, phase: 'loaded', load: 0.55, restLength: 100 });
  const state = scene(player, other, tether);
  const director = freshDirector();

  // Acquisition 1.
  for (let i = 0; i < 90; i++) {
    assert.equal(director.step(DT, state, player, VIEW).mode, CameraDirectorMode.TWO_BODY);
  }

  // Drop and re-fire once inside the window: an ordinary re-latch, still allowed.
  unbridled(tether);
  for (let i = 0; i < 6; i++) director.step(DT, state, player, VIEW);
  bridled(tether);
  const relatch = director.step(DT, state, player, VIEW);
  assert.equal(relatch.mode, CameraDirectorMode.TWO_BODY,
    'a single immediate re-latch is continuity, not flapping');
  assert.equal(relatch.governorLockS, 0);
  for (let i = 0; i < 30; i++) {
    assert.equal(director.step(DT, state, player, VIEW).mode, CameraDirectorMode.TWO_BODY);
  }

  // Drop and re-fire again: this re-take reaches the trip count inside the window.
  unbridled(tether);
  for (let i = 0; i < 6; i++) director.step(DT, state, player, VIEW);
  bridled(tether);
  const locked = director.step(DT, state, player, VIEW);
  assert.notEqual(locked.mode, CameraDirectorMode.TWO_BODY,
    `entry ${CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES} inside the window must not take the camera`);
  assert.ok(locked.governorLockS > 0, 'the lock must be published for diagnostics');
  assert.ok(locked.governorLockS <= CAMERA_DIRECTOR_GOVERNOR_LOCK_S + 1e-9);

  // The lock runs its full window even while the trigger stays live, then admits exactly one
  // entry from that live trigger.
  const lockTicks = Math.ceil(CAMERA_DIRECTOR_GOVERNOR_LOCK_S / DT);
  let sawRecovery = false;
  for (let i = 0; i < lockTicks + 5; i++) {
    const frame = director.step(DT, state, player, VIEW);
    if (i < lockTicks - 1) {
      assert.notEqual(frame.mode, CameraDirectorMode.TWO_BODY, `tick ${i}: lock must hold`);
      assert.ok(frame.governorLockS > 0, `tick ${i}: lock readout must be live`);
    } else if (frame.mode === CameraDirectorMode.TWO_BODY) {
      sawRecovery = true;
      assert.equal(frame.governorLockS, 0, 'recovery only happens once the lock is spent');
    }
  }
  assert.ok(sawRecovery, 'after the lock expires the live trigger takes the camera again');

  // And the recovered entry is ordinary: a later drop/re-latch is a fresh, allowed acquisition.
  unbridled(tether);
  for (let i = 0; i < 30; i++) director.step(DT, state, player, VIEW);
  bridled(tether);
  const released = director.step(DT, state, player, VIEW);
  assert.equal(released.mode, CameraDirectorMode.TWO_BODY,
    'after the lock episode a stable trigger takes the camera again');
  assert.equal(released.governorLockS, 0);
});

test('an entry after the window has fully elapsed never accumulates flap count', () => {
  const player = entity(1, 0, 0, { radius: 8, type: 'ship' });
  const other = entity(2, 70, 20);
  const tether = bridled({ targetId: 2, phase: 'loaded', load: 0.55, restLength: 100 });
  const state = scene(player, other, tether);
  const director = freshDirector();

  for (let i = 0; i < 90; i++) director.step(DT, state, player, VIEW);
  unbridled(tether);
  const gapTicks = Math.ceil((CAMERA_DIRECTOR_FLAP_WINDOW_S + 0.5) / DT);
  for (let i = 0; i < gapTicks; i++) director.step(DT, state, player, VIEW);

  bridled(tether);
  const frame = director.step(DT, state, player, VIEW);
  assert.equal(frame.mode, CameraDirectorMode.TWO_BODY,
    'a fresh acquisition outside the window takes the camera normally');
  assert.equal(frame.governorLockS, 0);
});

// ---- fh2-feel-frame-10: the one camera request queue, through the live director ----

function lookScene() {
  const player = entity(1, 0, 0, { radius: 8, type: 'ship' });
  const other = entity(2, 120, 0, { radius: 20, type: 'ship' });
  const tether = { active: false, targetId: null };
  const state = scene(player, other, tether);
  return { player, other, state };
}

function stepN(director, n, state, player, view = VIEW) {
  let frame = null;
  for (let i = 0; i < n; i++) frame = director.step(DT, state, player, view);
  return frame;
}

// fh2-feel-frame camera-look-callers: every look kind below is requested the way the
// game requests it — through its live producer (feel's bus subscriptions for the
// entrance/hero/break/death beats, uiRoot's dock beat) into a real director — never
// by calling requestLook by hand. The fake controller captures each producer's verbatim
// request and forwards it to the real queue, so producer wiring and queue answers are
// both under test. DOM seams are stubbed exactly as cx-019's feel rig stubs them.
function producerRig({ withBoss = true } = {}) {
  const player = entity(1, 0, 0, { radius: 8, type: 'ship' });
  const boss = entity(2, 120, 0, { radius: 20, type: 'ship' });
  boss.data = { boss: { kind: 'swarm', wave: 3 } };
  const director = createCameraDirector();
  director.syncFollow(0, 0, 144);
  const requests = [];
  let pushes = 0;
  const ctrl = {
    requestLook(req) { requests.push(req); return director.requestLook(req); },
    hold() { return true; },
    pushZoom() { pushes++; },
  };
  const entities = new Map([[player.id, player]]);
  if (withBoss) entities.set(boss.id, boss);
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 0,
    tick: 0,
    run: { kind: 'survival', ruleset: 'swarm', wave: 3 },
    entities,
    settings: { video: { fov: 50, motionReduce: false }, accessibility: { flashReduce: false } },
    ui: { screenStack: [], docked: false },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    player: {
      targetId: null,
      tether: { active: false, targetId: null },
      telekinesis: { phase: 'idle' },
      masslineImpacts: null,
    },
    camera: { zoom: 144, tilt: 60 },
    input: {},
    render: { cameraCtrl: ctrl },
  };
  const bus = createBus();
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  const edge = { style: {}, isConnected: true };
  host._ensureEdge = () => edge;
  host.init({ state, bus });
  host._edgeEl = edge;
  return { state, player, boss, bus, host, director, requests, pushes: () => pushes };
}

test('look kinds: the brief priorities and holds are the table defaults', () => {
  assert.equal(CAMERA_LOOK_KINDS.bossEntrance.priority, 3);
  assert.equal(CAMERA_LOOK_KINDS.heroBeat.priority, 2);
  assert.equal(CAMERA_LOOK_KINDS.dock.priority, 2);
  assert.equal(CAMERA_LOOK_KINDS.scripted, undefined,
    'the scripted row had no named producer in any brief, so the row goes');
  assert.equal(CAMERA_LOOK_KINDS.death.priority, 3);
  assert.equal(CAMERA_LOOK_KINDS.death.holdS, 1.2);
  assert.equal(CAMERA_LOOK_KINDS.death.sticky, true);
  assert.equal(CAMERA_LOOK_KINDS.rest.priority, 3);
  assert.equal(CAMERA_LOOK_KINDS.rest.returnS, 0.35, 'rest eases over followSettleS');
  assert.equal(CAMERA_LOOK_KINDS.rest.sticky, true);
  assert.equal(CAMERA_LOOK_WAIT_S, 1.5);
});

test('a boss break look is answered verbatim, holds on the subject fit, then returns', () => {
  const { player, boss, state, bus, host, director, requests } = producerRig();
  boss.alive = false; // bossDown fires once every boss body is dead
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  state.entities.delete(boss.id); // may be reaped before the next presented frame
  host.frame(DT, state, DT);
  assert.equal(requests.length, 1, 'the break producer asks exactly once');
  assert.equal(requests[0].kind, 'bossBreak');
  assert.equal(requests[0].subject, boss, 'the subject is captured at emit time, before the reap');
  assert.equal(requests[0].priority, 3);
  assert.equal(requests[0].holdS, CAMERA_FRAMING_CONFIG.bossFraming.breakHoldS);
  assert.equal(requests[0].returnS, CAMERA_FRAMING_CONFIG.bossFraming.breakReturnS);
  const other = boss;
  let frame = director.step(DT, state, player, VIEW);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  const active = director.lookState().active;
  assert.equal(active.kind, 'bossBreak');
  assert.equal(active.priority, 3);
  assert.equal(active.holdS, 0.9);
  assert.equal(active.returnS, 0.6);
  assert.equal(active.subjectId, other.id);

  frame = stepN(director, 40, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.ok(frame.focusX > 40, `the look settles on the player+subject fit (focusX ${frame.focusX.toFixed(1)})`);

  // Hold 0.9 s + return 0.6 s, then the frame is the player's again.
  let sawFollow = false;
  for (let i = 0; i < 160 && !sawFollow; i++) {
    frame = director.step(DT, state, player, VIEW);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow, 'the look returns instead of sticking');
  assert.equal(frame.focusX, VIEW.followX);
  assert.equal(frame.zoom, VIEW.followZoom);
  assert.equal(director.lookState().active, null);
});

test('a null-subject boss break widens by the kind factor and returns', () => {
  // No boss body in the graph at bossDown: the producer asks with a null subject.
  const { player, state, bus, host, director, requests } = producerRig({ withBoss: false });
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].subject, null);
  let frame = stepN(director, 30, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.ok(frame.zoom > VIEW.followZoom * 1.04,
    `the break beat widens the shot (zoom ${frame.zoom.toFixed(1)} vs follow ${VIEW.followZoom})`);
  let sawFollow = false;
  for (let i = 0; i < 160 && !sawFollow; i++) {
    frame = director.step(DT, state, player, VIEW);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow, 'the widening returns to the follow zoom');
  assert.equal(frame.zoom, VIEW.followZoom);
});

test('a higher priority look preempts a lower active one and the loser never resumes', () => {
  const { player, boss, state, bus, host, director } = producerRig();
  bus.emit('combat:shattered', { pos: { x: -150, z: 0 }, count: 6 });
  let frame = stepN(director, 30, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'heroBeat');
  assert.ok(frame.focusX < -10, 'the hero look is on the shatter position');

  boss.alive = false;
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  frame = stepN(director, 30, state, player);
  assert.equal(director.lookState().active.kind, 'bossBreak', 'priority 3 preempts priority 2');
  assert.ok(frame.focusX > 10, `the frame moved to the boss-break subject (focusX ${frame.focusX.toFixed(1)})`);

  let sawFollow = false;
  for (let i = 0; i < 200 && !sawFollow; i++) {
    frame = director.step(DT, state, player, VIEW);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow);
  frame = stepN(director, 30, state, player);
  assert.equal(frame.mode, CameraDirectorMode.FOLLOW, 'the preempted hero look does not resume');
  assert.equal(director.lookState().active, null);
});

test('a held lock outranks a hero look: it queues, activates on unlock, and drops after the wait', () => {
  // Activates once the lock drops, inside the wait window.
  {
    const { player, boss, state, bus, director, requests } = producerRig();
    state.player.targetId = boss.id;
    bus.emit('combat:shattered', { pos: { x: 150, z: 30 }, count: 6 });
    assert.equal(requests.length, 1, 'the shatter producer asks for the hero beat');
    assert.equal(requests[0].kind, 'heroBeat');
    assert.deepEqual(requests[0].subject.pos, { x: 150, z: 30 }, 'subject is the kill position');
    let frame = stepN(director, 30, state, player);
    assert.equal(frame.mode, CameraDirectorMode.FOLLOW, 'the lock keeps the frame');
    assert.equal(director.lookState().active, null);
    assert.equal(director.lookState().waiting, 1, 'the look waits behind the lock');
    state.player.targetId = null;
    frame = stepN(director, 5, state, player);
    assert.equal(frame.mode, CameraDirectorMode.LOOK, 'the queued look activates on unlock');
  }
  // Still locked past the wait: the look drops instead of ambushing a later fight.
  {
    const { player, boss, state, bus, director } = producerRig();
    state.player.targetId = boss.id;
    bus.emit('combat:shattered', { pos: { x: 150, z: 30 }, count: 6 });
    stepN(director, Math.ceil((CAMERA_LOOK_WAIT_S + 0.2) / DT), state, player);
    assert.equal(director.lookState().waiting, 0, 'a look waits at most the brief window, then drops');
    state.player.targetId = null;
    const frame = stepN(director, 10, state, player);
    assert.equal(frame.mode, CameraDirectorMode.FOLLOW, 'the dropped look never fires');
  }
});

test('boss entrance is the one fight look a held lock does not outrank', () => {
  // bossIntro fires at plan time, before the hull lands: the producer arms, and
  // frame() fires the look the moment the champion hull exists.
  const { player, boss, state, bus, host, director, requests } = producerRig({ withBoss: false });
  bus.emit('swarm:bossIntro', { name: 'Champion', line: 'Here comes the champion.', wave: 3 });
  host.frame(DT, state, DT);
  assert.equal(requests.length, 0, 'no entrance look before the hull lands');
  state.entities.set(boss.id, boss);
  state.player.targetId = boss.id; // even locked on it, the entrance takes its beat
  host.frame(DT, state, DT);
  assert.equal(requests.length, 1, 'the landing fires exactly one entrance look');
  assert.equal(requests[0].kind, 'bossEntrance');
  assert.equal(requests[0].subject, boss, 'subject is the champion hull');
  const frame = stepN(director, 10, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'bossEntrance');
  assert.equal(director.lookState().active.priority, 3, 'the kind table supplies the brief priority');

  // An arm whose wave moves on dies with its wave instead of ambushing a later round.
  const stale = producerRig({ withBoss: false });
  stale.bus.emit('swarm:bossIntro', { name: 'Champion', line: '', wave: 3 });
  stale.state.run.wave = 4;
  stale.host.frame(DT, stale.state, DT);
  stale.state.entities.set(stale.boss.id, stale.boss);
  stale.host.frame(DT, stale.state, DT);
  assert.equal(stale.requests.length, 0, 'a stale entrance arm never fires');
});

test('death holds the last composition exactly, then stays held until cancelled', () => {
  const { player, state, bus, director, requests } = producerRig();
  stepN(director, 5, state, player);
  bus.emit('player:death', {});
  assert.equal(requests.length, 1, 'the death producer asks for the death look');
  assert.equal(requests[0].kind, 'death');
  assert.equal(requests[0].priority, 3);
  const moved = { ...VIEW, followX: 500, followZ: 300, followZoom: 200 };
  const frame = stepN(director, 180, state, player, moved);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'death');
  assert.ok(Math.abs(frame.focusX) < 1e-9 && Math.abs(frame.focusZ) < 1e-9,
    `no pull toward the dead ship or the new follow pose (focus ${frame.focusX}, ${frame.focusZ})`);
  assert.equal(frame.zoom, VIEW.followZoom, 'no fit change while death holds');

  director.cancelLookKind('death');
  const released = director.step(DT, state, player, moved);
  assert.equal(released.mode, CameraDirectorMode.FOLLOW);
  assert.equal(released.focusX, moved.followX);
});

test('rest recentres on the ship over followSettleS while the hand is open, then returns', () => {
  const { player, state } = lookScene();
  const director = freshDirector();
  const view = {
    ...VIEW, followX: 80, followZ: 40, playerLocalX: 0, playerLocalZ: 0, wallDt: DT,
  };
  state.run = { phase: 'active' };
  stepN(director, 3, state, player, view); // settle the follow pose the rest ease starts from
  state.run.phase = 'draft';
  let frame = stepN(director, 12, state, player, view);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'rest');
  assert.ok(frame.focusX > 5 && frame.focusX < 80,
    `the recentre eases instead of cutting (focusX ${frame.focusX.toFixed(1)})`);
  frame = stepN(director, 60, state, player, view);
  assert.equal(frame.mode, CameraDirectorMode.LOOK, 'rest stays while the hand is open');
  assert.ok(Math.abs(frame.focusX) < 2 && Math.abs(frame.focusZ) < 2,
    `rest settles on the ship (focusX ${frame.focusX.toFixed(1)}, focusZ ${frame.focusZ.toFixed(1)})`);

  state.run.phase = 'active';
  let sawFollow = false;
  for (let i = 0; i < 120 && !sawFollow; i++) {
    frame = director.step(DT, state, player, view);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow, 'closing the hand returns the frame');
  assert.equal(frame.focusX, view.followX);
});

test('a full queue drops the weakest waiting look for a stronger one', () => {
  const { player, boss, state, bus, host, director } = producerRig({ withBoss: false });
  state.player.targetId = boss.id; // lock queues every producer's look below the entrance
  const shatter = () => bus.emit('combat:shattered', { pos: { x: 10, z: 0 }, count: 1 });
  shatter();
  shatter();
  assert.equal(requestDockCameraLook(state, false), true);
  assert.equal(requestDockCameraLook(state, false), true);
  assert.equal(director.lookState().waiting, 4);
  shatter();
  assert.equal(director.lookState().waiting, 4,
    'a fifth equal-priority look is refused, not allocated');
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  assert.equal(director.lookState().waiting, 4,
    'priority 3 evicts the weakest waiting look');
  state.player.targetId = null;
  const frame = director.step(DT, state, player, VIEW);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'bossBreak', 'the strongest waiter promotes first');
});

test('with an empty queue a held lock frames exactly as before (follow pose untouched)', () => {
  const { player, other, state } = lookScene();
  const director = freshDirector();
  state.player.targetId = other.id;
  for (let i = 0; i < 60; i++) {
    const frame = director.step(DT, state, player, VIEW);
    assert.equal(frame.mode, CameraDirectorMode.FOLLOW, `tick ${i}: no look, no takeover`);
    assert.equal(frame.focusX, VIEW.followX);
    assert.equal(frame.focusZ, VIEW.followZ);
    assert.equal(frame.zoom, VIEW.followZoom);
  }
});

test('a look suppressed mid-ease by a lock resumes from the lock pose, never the stale entry', () => {
  const { player, boss: other, state, bus, host, director } = producerRig();
  other.alive = false;
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  let frame = stepN(director, 12, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  const midBlend = director.lookState().active.blend;
  assert.ok(midBlend > 0.2 && midBlend < 0.85, `mid-ease before the lock (blend ${midBlend.toFixed(2)})`);
  assert.ok(frame.focusX > 5 && frame.focusX < 60, `mid-ease pose (focusX ${frame.focusX.toFixed(1)})`);

  // The lock takes the frame at its own pose; the look freezes behind it.
  const lockView = { ...VIEW, followX: 200, followZ: 0 };
  state.player.targetId = other.id;
  frame = stepN(director, 6, state, player, lockView);
  assert.equal(frame.mode, CameraDirectorMode.FOLLOW, 'the lock framing owns the frame');
  assert.equal(frame.focusX, 200);
  assert.equal(director.lookState().active.kind, 'bossBreak', 'the look waits behind the lock, not dropped');

  // Unlock: the first resumed frame eases from the lock pose (200), it must not
  // teleport back toward the stale pre-lock interpolation (~30 WU one frame).
  state.player.targetId = null;
  frame = director.step(DT, state, player, lockView);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.ok(frame.focusX > 150,
    `no snap back to the stale entry on resume (focusX ${frame.focusX.toFixed(1)} vs lock pose 200)`);

  let sawFollow = false;
  for (let i = 0; i < 220 && !sawFollow; i++) {
    frame = director.step(DT, state, player, lockView);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow, 'the resumed look still holds and returns normally');
  assert.equal(frame.focusX, 200);
});

test('mutual kill: death queued behind a boss break promotes on the completion tick, not expiry', () => {
  const { player, boss: other, state, bus, host, director } = producerRig();
  // Both looks are queued at t=0: the boss break (hold 0.9 + return 0.6 = 1.5 s)
  // completes on the very step (91 at 60 Hz) where the death waiter's 1.5 s expiry
  // first trips — expiry must be judged after promotion, or death dies that tick.
  other.alive = false;
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  bus.emit('player:death', {});
  assert.equal(director.lookState().waiting, 2);

  let frame = null;
  let promoted = false;
  for (let i = 0; i < 220 && !promoted; i++) {
    frame = director.step(DT, state, player, VIEW);
    promoted = director.lookState().active?.kind === 'death';
  }
  assert.ok(promoted, 'death promotes when the boss break completes instead of expiring that tick');
  assert.equal(frame.mode, CameraDirectorMode.LOOK);

  // And it holds the composition it captured at promotion while follow moves on.
  const moved = { ...VIEW, followX: 500, followZ: 300, followZoom: 200 };
  frame = stepN(director, 30, state, player, moved);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'death');
  assert.ok(Math.abs(frame.focusX) < 1 && Math.abs(frame.focusZ) < 1e-9,
    `death holds the composition it captured at promotion (focus ${frame.focusX}, ${frame.focusZ})`);
  assert.ok(Math.abs(frame.zoom - VIEW.followZoom) < 1, 'no fit change while death holds');
});

test('a waiter queued behind a suppressed active ages out during the suppression, no resurrection on unlock', () => {
  const { player, boss: other, state, bus, host, director } = producerRig();
  other.alive = false;
  bus.emit('swarm:bossDown', { wave: 3, name: 'Champion' });
  host.frame(DT, state, DT);
  stepN(director, 5, state, player);
  assert.equal(director.lookState().active.kind, 'bossBreak');
  bus.emit('combat:shattered', { pos: { x: 120, z: 0 }, count: 6 });
  stepN(director, 30, state, player); // 0.5 s unsuppressed: the waiter is 0.5 s old
  assert.equal(director.lookState().waiting, 1);

  // Lock holds the frame 1.17 s: the active break is suppressed (not yet aged out
  // itself) while the waiter's 1.5 s budget expires behind it.
  state.player.targetId = other.id;
  stepN(director, 70, state, player);
  assert.equal(director.lookState().active?.kind, 'bossBreak',
    'the active look is still suppressed-alive behind the lock');
  assert.equal(director.lookState().waiting, 0,
    'the stale waiter aged out during suppression instead of ambushing the unlock');

  state.player.targetId = null;
  let frame = null;
  let sawHeroBeat = false;
  let sawFollow = false;
  for (let i = 0; i < 240 && !sawFollow; i++) {
    frame = director.step(DT, state, player, VIEW);
    if (director.lookState().active?.kind === 'heroBeat') sawHeroBeat = true;
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.equal(sawHeroBeat, false, 'the aged-out waiter never resurrects after unlock');
  assert.ok(sawFollow, 'the resumed break still returns to follow');
  assert.equal(director.lookState().active, null);
});

test('dock through its producer: widens by the dock factor, returns, and reduced motion skips it', () => {
  const { player, state, director, requests, pushes } = producerRig();
  assert.equal(requestDockCameraLook(state, false), true, 'the dock beat queues');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].kind, 'dock');
  assert.equal(requests[0].subject, null);
  assert.equal(pushes(), 0, 'no second zoom writer: the queue owns the dock look');
  let frame = stepN(director, 30, state, player);
  assert.equal(frame.mode, CameraDirectorMode.LOOK);
  assert.equal(director.lookState().active.kind, 'dock');
  assert.ok(frame.zoom > VIEW.followZoom * 1.1,
    `the dock beat widens by the kind factor (zoom ${frame.zoom.toFixed(1)} vs follow ${VIEW.followZoom})`);
  let sawFollow = false;
  for (let i = 0; i < 160 && !sawFollow; i++) {
    frame = director.step(DT, state, player, VIEW);
    sawFollow = frame.mode === CameraDirectorMode.FOLLOW;
  }
  assert.ok(sawFollow, 'the dock look returns to the follow frame');
  assert.equal(frame.zoom, VIEW.followZoom);

  // Reduced motion: uiRoot's beat is skipped entirely, as the old push-zoom was.
  const reduced = producerRig();
  assert.equal(requestDockCameraLook(reduced.state, true), false);
  assert.equal(reduced.requests.length, 0);
});

test('trip count sanity: the constants leave ordinary double-takes untouched', () => {
  assert.ok(CAMERA_DIRECTOR_FLAP_TRIP_ENTRIES >= 3,
    'a single re-latch must never trip the governor');
  assert.ok(CAMERA_DIRECTOR_FLAP_WINDOW_S >= 3 * CAMERA_DIRECTOR_GOVERNOR_LOCK_S / 4,
    'the window must be long enough that real flapping is caught by the count');
});
