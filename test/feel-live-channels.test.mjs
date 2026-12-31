// feel-live-channels — the design pin for the del-feel-zombie clean-out.
//
// The camera law (R10 / I32) refuses every camera request except the player's own hard hull
// blow and hero beats. feel.js no longer computes refused requests at all: after this change
// NOTHING in feel.js calls addTrauma, impactKick or killCam. What is left and live is pinned
// here against before-literals: the contact-size curve (which feeds payload.trauma and the
// flash size and must never move), the hit vignette ladder, the hard-blow edge pulse, the
// jump FOV punch and the boost's smaller widening, the hero holds (perfect release, Swarm boss break), the moment
// stinger, and the one DESTROYED voice (a player kill, not anyone else's).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import {
  EDGE_STATIC_TINT,
  VIG_FLASH_HOLD_S,
  VIG_FLASH_RISE_PER_S,
  VIG_REDUCED_PEAK_FLOOR,
  damageVignettePeak,
  feel,
  resolveCollisionFeel,
  resolveDamageVignetteProfile,
  resolveHullBlowFeel,
  speedLineDrive,
  streakSurge,
  traumaFromContact,
} from '../src/render/feel.js';
import * as velocityLanguage from '../src/render/velocityLanguage.js';
import * as feelModule from '../src/render/feel.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { straightOn } from '../src/core/flight/kick.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { SAUCER_DRIVE, SAUCER_ID } from '../src/data/saucer.js';

const DT = 1 / 60;
const PLAYER_ID = 1;
// VIG_HEAVY / VIG_DEATH are internal authored peaks (not exported).
const VIG_HEAVY = 0.18;
const VIG_DEATH = 0.55;

// ---- 5.1 before-literals. Captured from HEAD before the deletion; these feed
// physics.js payload.trauma and collisionImpactScale flash sizing and must not move.
const BEFORE = {
  flight: {
    7: 0,
    8: 0.0808290376865476,
    12: 0.09899494936611665,
    40: 0.18073922282301275,
    100: 0.2857738033247041,
    150: 0.35,
    400: 0.35,
  },
};
const curveCtx = (D, extra = {}) => ({
  mode: 'flight',
  deltaV: D,
  feelDeltaV: D,
  preSolveClosingSpeed: D,
  ...extra,
});

test('traumaFromContact returns the before-literals exactly (contact-size curve unchanged)', () => {
  for (const [D, expected] of Object.entries(BEFORE.flight)) {
    const got = traumaFromContact(Number(D) * 20, curveCtx(Number(D)));
    assert.equal(got, expected, `deltaV ${D}`);
  }
  for (const D of [7, 8, 12, 40, 100, 150, 400]) {
    assert.equal(traumaFromContact(D * 20, curveCtx(D, { playerContact: true })), 0,
      `deltaV ${D}: a contact the player is part of never sizes a camera-magnitude record`);
    assert.equal(traumaFromContact(D * 20, curveCtx(D, { mode: 'paused' })), 0);
    assert.equal(traumaFromContact(D * 20, curveCtx(D, { motionReduce: true })), 0);
  }
  assert.equal(traumaFromContact(160, curveCtx(7)), 0, 'below the 8 WU/s floor: touching, not a contact');
});

test('resolveCollisionFeel returns the before-literals and only contact-size fields', () => {
  const r = resolveCollisionFeel(
    { dp: 1000 },
    { mode: 'flight', deltaV: 60, feelDeltaV: 60, momentum: 1000, playerDistance: 0 },
  );
  assert.equal(r.trauma, 0.22135943621178655);
  assert.equal(r.id, 'impact.knock');
  assert.equal(r.deltaV, 60);
  assert.equal(Object.keys(r).sort().join(','), 'deltaV,id,trauma',
    'no hsDur/fov/kick fields: the camera never answers a contact');
  // id bands scrape / knock / slam stay where they were.
  const scrape = resolveCollisionFeel({ dp: 800 }, curveCtx(12));
  const slam = resolveCollisionFeel({ dp: 20000 }, curveCtx(150));
  assert.equal(scrape.id, 'impact.scrape', '12 WU/s is a scrape');
  assert.equal(slam.id, 'impact.slam');
  const touch = resolveCollisionFeel({ dp: 140 }, curveCtx(7));
  assert.equal(touch, null, 'below the floor is not a contact at all');
});

// ---- 2. the live feel object: recording camera, stubbed DOM seams.

function recordingCtrl() {
  const calls = { addTrauma: [], impactKick: [], killCam: [], hold: [], deathCam: [] };
  return {
    calls,
    addTrauma(...a) { calls.addTrauma.push(a); },
    impactKick(...a) { calls.impactKick.push(a); },
    killCam(...a) { calls.killCam.push(a); },
    hold(...a) { calls.hold.push(a); return true; },
    deathCam(...a) { calls.deathCam.push(a); },
  };
}

function feelHost({ motionReduce = false, swarm = false, wave = 3 } = {}) {
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, mass: 40,
    flags: {}, data: {},
  };
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: PLAYER_ID, timeScale: 1,
    entities: new Map([[PLAYER_ID, player]]),
    player: { tether: null },
    settings: { video: { fov: 50, motionReduce }, accessibility: {} },
    ui: { screenStack: [], docked: false },
    render: { cameraCtrl: recordingCtrl() },
  };
  if (swarm) state.run = { kind: 'survival', phase: 'live', ruleset: SWARM_RULESET, wave };
  const bus = createBus();
  const vig = { style: { opacity: '0', display: 'none' }, className: '', isConnected: true };
  const edge = { style: { opacity: '0', display: 'none' }, isConnected: true };
  const audioCues = [];
  bus.on('audio:cue', (p) => audioCues.push(p));
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => vig;
  host._ensureEdge = () => edge;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  host.init({ state, bus });
  return { state, bus, host, vig, edge, audioCues, ctrl: state.render.cameraCtrl };
}

const noCameraCalls = (ctrl, label) => {
  assert.equal(ctrl.calls.addTrauma.length, 0, `${label}: no addTrauma`);
  assert.equal(ctrl.calls.impactKick.length, 0, `${label}: no impactKick`);
  assert.equal(ctrl.calls.killCam.length, 0, `${label}: no killCam`);
};

test('refused channels make no camera call at all: hits, kills, collisions, fire, tether, charge', () => {
  const { state, bus, host, vig, ctrl } = feelHost();

  bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullHit: true, amount: 12 });
  bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, brokeShield: true, amount: 5 });
  noCameraCalls(ctrl, 'hits on the player');
  assert.equal(vig.className, 'sf-feel-vig sf-feel-vig--hit', 'the vignette still lands');
  assert.ok(host._vig > 0);

  bus.emit('entity:killed', {
    id: 'w1', killerId: PLAYER_ID, type: 'ship', mass: 16,
    pos: { x: 60, z: 0 }, victimClass: 'wasp',
  });
  bus.emit('entity:killed', {
    id: 'cap1', killerId: PLAYER_ID, capital: true, pos: { x: 60, z: 0 }, victimClass: 'cruiser',
  });
  bus.emit('entity:killed', { id: 'npc1', killerId: 'npc2', pos: { x: 60, z: 0 } });
  noCameraCalls(ctrl, 'kills (capital, small, off-player)');

  bus.emit('combat:damage', { attackerId: 9, targetId: 7, origin: { kind: 'collision' }, amount: 40, pos: { x: 5, z: 5 } });
  bus.emit('physics:impact', { aId: PLAYER_ID, bId: 'rock', dp: 900, pos: { x: 5, z: 5 } });
  bus.emit('emergent:contact', { aId: 'npc2', bId: 'npc3', impulse: 900 });
  bus.emit('combat:collisionConsequence', { targetId: 'npc3', otherId: 'npc2', exchangedMomentum: 900, deltaV: 45 });
  noCameraCalls(ctrl, 'collisions');

  bus.emit('combat:fire', { ownerId: PLAYER_ID, weaponId: 'gun_pulse_s' });
  bus.emit('tether:broken', { id: PLAYER_ID });
  bus.emit('charge:detonated', { pos: { x: 0, z: 0 } });
  noCameraCalls(ctrl, 'fire / tether / charge');

  assert.ok(ctrl.calls.deathCam.length === 0, 'no death cam yet');
});

// Every frame's view angle from `events` until long after the beat should be over.
function viewAngles(events, { fps = 60, again = -1, ...options } = {}) {
  const { state, bus, host, ctrl } = feelHost(options);
  const camera = { isPerspectiveCamera: true, fov: 50, updateProjectionMatrix() {} };
  state.render.camera = camera;
  const angles = [camera.fov];
  const press = () => { for (const event of events) bus.emit(event, { shipId: PLAYER_ID }); };
  press();
  for (let i = 0; i < fps * 1.5; i++) {
    if (i === again) press();
    state.simTime += 1 / fps;
    host.frame(1 / fps, state);
    angles.push(camera.fov);
  }
  noCameraCalls(ctrl, 'boost');
  return angles.map((fov) => fov - 50);
}
const biggestStep = (list) => Math.max(...list.slice(1).map((v, i) => Math.abs(v - list[i])));

test('a boost widens the view smoothly, two degrees at most, and lets it all go', () => {
  for (const events of [['ship:dash'], ['ship:boostStart'], ['ship:dash', 'ship:boostStart']]) {
    for (const fps of [30, 60, 144]) {
      const label = `${events.join(' + ')} at ${fps} fps`;
      const view = viewAngles(events, { fps });
      assert.ok(biggestStep(view) <= 0.4 + 1e-9, `${label}: ${biggestStep(view)} degrees in a frame`);
      const peak = Math.max(...view);
      assert.ok(peak > 1.7 && peak <= 2 + 1e-9, `${label}: opened ${peak}`);
      assert.ok(Math.abs(view.indexOf(peak) / fps - 0.15) <= 1.5 / fps + 1e-9, `${label}: opened by ${view.indexOf(peak) / fps} s`);
      assert.ok(Math.min(...view) >= 0 && view.at(-1) === 0, `${label}: came back to rest`);
    }
  }
  // A second press half-way through the return starts from where the view is.
  const twice = viewAngles(['ship:dash'], { again: 24 });
  assert.ok(biggestStep(twice) <= 0.4 + 1e-9 && Math.max(...twice) <= 2 + 1e-9 && twice.at(-1) === 0);
  assert.equal(Math.max(...viewAngles(['ship:dash', 'ship:boostStart'], { motionReduce: true })), 0,
    'reduced motion keeps the view still');
});

test('an empty tank opens nothing, a full kick opens the view, and a weak one opens it less', () => {
  const press = (tank) => {
    const { state, bus, host } = feelHost();
    const flight = Object.assign(Object.create(flightV3), { bus, state });
    const player = state.entities.get(PLAYER_ID);
    const boost = { dashImpulse: 150, energy: 100, max: 100, ...tank };
    player.boost = boost;
    const taken = !!flight._kick(player, boost, state, straightOn(state.simTime));
    let widest = 0;
    for (let i = 0; i < 30; i++) {
      host.frame(DT, state);
      widest = Math.max(widest, host._boostFov.deg);
    }
    return { taken, widest };
  };
  assert.deepEqual(press({ energy: 0 }), { taken: true, widest: 0 }, 'empty: the path still bends, the view does not');
  const weak = press({ energy: 5 });
  assert.ok(weak.taken && weak.widest < 0.4, `a weak kick looks weak: ${weak.widest}`);
  const paid = press({});
  assert.ok(paid.taken && paid.widest > 1.7);
});

test('the streaks surge with speed over cruise, not with the boost key', () => {
  for (const [ratio, surge] of [[0, 0], [1, 0], [1.4, 0.5], [1.8, 1], [5.4, 1]]) {
    assert.ok(Math.abs(streakSurge(195 * ratio, 195) - surge) < 1e-9, `${ratio}x cruise`);
  }
  assert.equal(streakSurge(NaN, 195), 0);

  const before = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  try {
    const { state, host } = feelHost();
    delete host._updateSpeedLines; // the real one, on a stub canvas
    const player = state.entities.get(PLAYER_ID);
    player.maxSpeed = 195;
    const draw = () => {};
    host._slCanvas = { isConnected: true, style: {} };
    host._slCtx = {
      clearRect: draw, save: draw, restore: draw, transform: draw, translate: draw, beginPath: draw,
      moveTo: draw, lineTo: draw, stroke: draw, fillRect: draw, createPattern: () => null,
      createLinearGradient: () => ({ addColorStop: draw }),
    };
    const fly = (speed, boosting, seconds = 1) => {
      player.vel.x = speed;
      player.flags.boosting = boosting;
      for (let i = 0; i < seconds * 60; i++) host.frame(DT, state);
      return host._streakSurge;
    };
    assert.ok(fly(195, false) < 1e-9);
    assert.ok(fly(195, true) < 1e-9, 'the key alone draws nothing extra');
    assert.ok(fly(390, true) > 0.99, 'full by twice cruise');
    assert.ok(fly(390, false) > 0.99, 'letting go does not cut them while the speed is still there');
    const fading = [360, 320, 280, 240, 195].map((speed) => fly(speed, false, 0.3));
    for (let i = 1; i < fading.length; i++) assert.ok(fading[i] < fading[i - 1], `fades: ${fading}`);
    assert.ok(fading.at(-1) < 0.02);
    // The Saucer cruises at its own drive's speed, over the governed one.
    Object.assign(player, { isPlayer: true, data: { defId: SAUCER_ID } });
    assert.ok(fly(SAUCER_DRIVE.cruiseSpeed, false) < 0.02, 'the Saucer at cruise');
    assert.ok(fly(SAUCER_DRIVE.boostSpeed, true) > 0.99, 'and boosting');
    state.settings.video.motionReduce = true;
    assert.equal(fly(390, true), 0);
  } finally {
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
});

test('a jump moves the FOV punch', () => {
  for (const event of ['jump:chargeStart', 'jump:start', 'jump:arrive']) {
    const { state, bus, host, ctrl } = feelHost();
    bus.emit(event, {});
    assert.ok(host._fovPunch !== 0, `${event} moves the fov punch`);
    noCameraCalls(ctrl, event);
  }
  {
    const { state, bus, host, ctrl } = feelHost();
    bus.emit('jump:chargeStart', {});
    bus.emit('jump:start', {}); // same tick: the gate rate-limits, but never adds trauma
    bus.emit('jump:arrive', {});
    noCameraCalls(ctrl, 'full jump arc');
  }
});

test('a hard blow to the player paints the edge pulse; a chip does not', () => {
  {
    const { state, bus, host, edge, ctrl } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullDamage: 9 }); // 9 % of 100
    assert.equal(edge.style.display, 'block', '9 % paints the directional edge pulse');
    assert.ok(Number(edge.style.opacity) > 0);
  }
  {
    const { state, bus, host, edge, ctrl } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullDamage: 5 }); // 5 % of 100
    assert.equal(edge.style.display, 'none', '5 % is a chip: no pulse');
    assert.equal(Number(edge.style.opacity) || 0, 0);
  }
  // Reduced settings keep the same edge as a held static tint, never a pulse.
  {
    const { state, bus, edge } = feelHost({ motionReduce: true });
    const fx = resolveHullBlowFeel(0.2, 1, 0, 'reduced-motion');
    assert.equal(fx.static, true);
    assert.equal(fx.peak, EDGE_STATIC_TINT);
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullDamage: 20 });
    assert.equal(edge.style.display, 'block');
  }
});

test('the hit vignette ladder: shield break full, armor 0.6, heavy amount full, player-caused none', () => {
  {
    const { state, bus, host } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, brokeShield: true, amount: 4 });
    assert.ok(Math.abs(host._vig - VIG_HEAVY) < 1e-9, `shield break carries the full wash (got ${host._vig})`);
  }
  {
    const { state, bus, host } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, armorHit: true, amount: 12 });
    assert.ok(Math.abs(host._vig - VIG_HEAVY * 0.6) < 1e-9, 'every armor hit carries 0.6');
  }
  {
    const { state, bus, host } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullHit: true, amount: 12 });
    assert.ok(Math.abs(host._vig - VIG_HEAVY * 0.6) < 1e-9, 'every hull hit carries 0.6');
  }
  {
    const { state, bus, host } = feelHost();
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, amount: 30 });
    assert.ok(Math.abs(host._vig - VIG_HEAVY) < 1e-9, 'a heavy blow carries the full wash');
  }
  {
    const { state, bus, host, vig } = feelHost();
    bus.emit('combat:damage', { attackerId: PLAYER_ID, targetId: 9, amount: 30 });
    assert.equal(host._vig, 0, 'the player-caused hit lands with no wash');
    assert.equal(vig.className, '', 'no vignette class was ever set');
  }
});

test('player death sets the death wash and calls deathCam once', () => {
  const { state, bus, host, vig, ctrl } = feelHost();
  bus.emit('player:death', {});
  assert.ok(Math.abs(host._vig - VIG_DEATH) < 1e-9, `death wash (got ${host._vig})`);
  assert.equal(vig.className, 'sf-feel-vig sf-feel-vig--death');
  assert.equal(ctrl.calls.deathCam.length, 1, 'deathCam once');
  noCameraCalls(ctrl, 'death (trauma channels)');
});

test('razor releases and boss defeats never ask feel to hold the camera', () => {
  const { state, bus, host, ctrl } = feelHost({ swarm: true, wave: 3 });
  bus.emit('tether:releaseRated', { classification: 'razor' });
  bus.emit('swarm:bossDown', { wave: 3 });
  host.frame(DT, state);
  assert.deepEqual(ctrl.calls.hold, []);
});

test('moment:holyShit emits exactly one audio stinger; the stunt grammar owns its own voice', () => {
  {
    const { state, bus, audioCues, ctrl } = feelHost();
    bus.emit('moment:holyShit', { score: 5 });
    assert.equal(audioCues.length, 1);
    assert.equal(audioCues[0].id, 'moment.stinger');
    assert.equal(audioCues[0].importance, 0.9);
    noCameraCalls(ctrl, 'moment');
    assert.equal(ctrl.calls.hold.filter(([, c]) => c === 'moment').length, 0, 'no moment hold');
  }
  {
    const { state, bus, audioCues } = feelHost();
    bus.emit('moment:holyShit', { score: 5, presentationOwner: 'stuntGrammar' });
    assert.equal(audioCues.length, 0, 'the stunt grammar keeps its silence');
  }
  {
    const { state, bus, audioCues } = feelHost({ motionReduce: true });
    bus.emit('moment:holyShit', { score: 5 });
    assert.equal(audioCues.length, 0, 'reduced motion silences the stinger');
  }
});

// ---- 3. reduced profiles carry over from a11y-hit-vignette.

const FLASH_SETTINGS = { video: { motionReduce: false, fov: 50 }, accessibility: { flashReduce: true } };

test('reduced-motion keeps both washes (stretched, never silenced) and the static edge tint', () => {
  {
    const { state, bus, host, vig } = feelHost({ motionReduce: true });
    bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, hullHit: true, amount: 12 });
    host.frame(DT, state);
    const profile = resolveDamageVignetteProfile(state.settings);
    const expected = damageVignettePeak(VIG_HEAVY * 0.6, profile);
    assert.ok(Math.abs(host._vig - expected) < 1e-9, `the wash still lands (got ${host._vig})`);
    assert.equal(vig.className, 'sf-feel-vig sf-feel-vig--hit');
    assert.equal(host._fovPunch, 0, 'no FOV punch under reduced motion');
  }
  {
    const { state, bus, host, vig, ctrl } = feelHost({ motionReduce: true });
    bus.emit('player:death', {});
    host.frame(DT, state);
    const expected = damageVignettePeak(VIG_DEATH, resolveDamageVignetteProfile(state.settings));
    assert.ok(Math.abs(host._vig - expected) < 1e-9, 'the death wash still lands');
    assert.equal(vig.className, 'sf-feel-vig sf-feel-vig--death');
    assert.equal(ctrl.calls.deathCam.length, 1);
  }
});

test('reduce flashing swells the wash with no snap, holds it, and releases slowly', () => {
  const { state, bus, host, vig } = feelHost();
  state.settings = structuredClone(FLASH_SETTINGS);
  bus.emit('combat:damage', { attackerId: 8, targetId: PLAYER_ID, brokeShield: true, amount: 5 });
  const expectedPeak = damageVignettePeak(VIG_HEAVY, resolveDamageVignetteProfile(state.settings));
  const maxStep = VIG_FLASH_RISE_PER_S * DT + 1e-9;
  const samples = [];
  for (let f = 0; f < 300; f++) { host.frame(DT, state); samples.push(Number(vig.style.opacity) || 0); }
  assert.ok(samples[0] <= maxStep, 'no first-frame snap');
  const peak = Math.max(...samples);
  assert.ok(Math.abs(peak - expectedPeak) < 1e-9, `softened to the profile peak (got ${peak})`);
  const holdFrames = Math.floor(VIG_FLASH_HOLD_S * 60);
  assert.ok(samples[holdFrames - 2] >= peak - 1e-9, 'held at peak');
  assert.equal(samples.at(-1), 0, 'then releases fully');
});

// ---- 4. one DESTROYED voice (floatingText).

function floatHost(t) {
  const previousDocument = globalThis.document;
  const elements = [];
  const doc = {
    createElement() {
      const el = {
        id: '', style: {}, className: '', textContent: '', children: [],
        appendChild(child) { this.children.push(child); return child; },
      };
      elements.push(el);
      return el;
    },
    getElementById(id) { return elements.find((el) => el.id === id) || null; },
  };
  doc.head = doc.createElement();
  doc.body = doc.createElement();
  globalThis.document = doc;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  const player = makeEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100 });
  player.id = 1;
  const enemy = makeEntity({ type: 'ship', team: 1, pos: { x: 20, z: 0 }, hull: 50, hullMax: 50 });
  enemy.id = 2;
  const state = {
    playerId: 1,
    entities: new Map([[1, player], [2, enemy]]),
    settings: { showDamageNumbers: true, gameplay: { damageNumbers: true } },
  };
  const bus = createBus();
  const floating = createFloatingText({
    state,
    bus,
    helpers: { worldToScreen(pos) { return { x: 100 + pos.x, y: 100 + pos.z, onScreen: true }; } },
  });
  const destroyed = () => elements.filter((el) => el.textContent === 'DESTROYED');
  return { state, bus, enemy, elements, destroyed };
}

test('a single player kill has no generic DESTROYED text or toast', (t) => {
  const { bus, enemy, destroyed } = floatHost(t);
  const toasts = [];
  bus.on('toast', (p) => toasts.push(p));
  // The lock only decides which ship dies and by whose hand; floatingText sees the same
  // entity:killed receipt either way, so a locked-target player kill is this exact shape.
  bus.emit('entity:killed', { id: enemy.id, killerId: 1, pos: { x: 20, z: 0 } });
  assert.equal(destroyed().length, 0, 'the body-local word waits for a multi-kill or hero beat');
  assert.equal(toasts.length, 0, 'no TARGET DESTROYED toast: the second voice is deleted');
});

test('DESTROYED does not spawn for a wingman kill, an NPC-on-NPC kill, or the player death', (t) => {
  const { bus, enemy, destroyed } = floatHost(t);
  bus.emit('entity:killed', { id: enemy.id, killerId: 7, pos: { x: 20, z: 0 } });
  bus.emit('entity:killed', { id: enemy.id, killerId: 'npc9', pos: { x: 20, z: 0 } });
  bus.emit('entity:killed', { id: 1, killerId: 'npc9', pos: { x: 20, z: 0 } });
  bus.emit('entity:killed', { id: enemy.id, pos: { x: 20, z: 0 } });
  assert.equal(destroyed().length, 0);
});

// ---- 5. speed lines: one vocabulary everywhere.

test('speedLineDrive returns the band drive under node with no flag set', () => {
  const cruise = speedLineDrive(100, 100, false, false, false, {});
  assert.ok(cruise.count > 0 && cruise.targetOpacity > 0, 'ordinary fast flight shows the wake');
  assert.ok(Number.isFinite(cruise.flowSpeed));
  const extreme = speedLineDrive(1200, 100, false, false, false, {});
  assert.equal(extreme.band, 3, 'past 5x governed speed is the extreme band');
  assert.ok(extreme.grain > 0, 'the extreme band carries the grain channel');
  assert.ok(extreme.targetOpacity > cruise.targetOpacity, 'the wake builds with speed');
  const reduced = speedLineDrive(1200, 100, true, true, false, {});
  assert.ok(reduced.targetOpacity < extreme.targetOpacity, 'motion reduce dims the drive');
  assert.equal(reduced.cameraLeadWU, 0, 'motion reduce drops the camera lead');
});

test('velocityLanguage exports neither flag name — the flags are gone', () => {
  assert.equal('VELOCITY_LANGUAGE_FLAGS' in velocityLanguage, false);
  assert.equal('velocityLanguageFlag' in velocityLanguage, false);
  assert.equal('IS_BROWSER' in velocityLanguage, false);
});

// ---- 6. the export contract (brief §3, exact; extended by fh2-feel-verbs-flight-never-ignores
// with the stun-spark cadence/status list and the gun-family hull nudge, and by
// bc15703227 [FX-HIT-WEIGHT] with KILL_HOLD_S / damageLayer / strikeAxes).

test('feel.js exports exactly the section-3 list plus the flight-honesty additions', () => {
  const expected = [
    'COLLISION_DELTA_V_FLOOR',
    'COLLISION_DELTA_V_REF',
    'DEATH_BELL_FRAME_HOLD_S',
    'EDGE_PULSE_DECAY_PER_S',
    'EDGE_PULSE_PEAK',
    'EDGE_STATIC_HOLD_S',
    'EDGE_STATIC_TINT',
    'FOV_PUNCH_CAP',
    'FOV_PUNCH_RISE_RATE',
    'GUN_HULL_NUDGE_BY_FAMILY',
    'KILL_HOLD_S',
    'SL_ALPHA_MAX',
    'SL_FLOW_MAX',
    'SL_LEN_SCALE_MAX',
    'SL_OPACITY_MAX',
    'SL_STREAK_MAX',
    'STUN_SPARK_INTERVAL_S',
    'STUN_STATUS_IDS',
    'VIG_FLASH_DECAY',
    'VIG_FLASH_HOLD_S',
    'VIG_FLASH_RISE_PER_S',
    'VIG_MOTION_DECAY',
    'VIG_MOTION_HOLD_S',
    'VIG_REDUCED_PEAK_FLOOR',
    'addFovPunch',
    'damageLayer',
    'damageVignettePeak',
    'feel',
    'isStunStatusId',
    'photoModeFeelPresentation',
    'resolveCollisionFeel',
    'resolveDamageVignetteProfile',
    'resolveGunHullNudge',
    'resolveHullBlowFeel',
    'screenShakeScale',
    'speedLineCenterGate',
    'speedLineDrive',
    'stepBoostFov',
    'stepDamageVignette',
    'stepFovPunch',
    'stepStunSparkCadence',
    'streakSurge',
    'strikeAxes',
    'traumaFromContact',
  ];
  assert.deepEqual(Object.keys(feelModule).sort(), expected);
  assert.equal(feelModule.FOV_PUNCH_CAP, 8, 'the cap is the literal (old death punch + 1)');
});
