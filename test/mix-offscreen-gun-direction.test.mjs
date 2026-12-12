// fh2-mix-offscreen-gun-direction: a hostile locked onto you beyond ordinary
// hearing routes its own weapon recipe at its ship-local bearing, quieter than
// your own gun. Unknown weapons drop the shot (lock hum only); a full fire pool
// drops it too because the cue is never primary.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { admitOneShot } from '../src/audio/voiceBudget.js';
import {
  LOCKING_GUN_GAIN,
  createThreatEar,
  lockingGunBearing,
  resolveLockingGunCue,
} from '../src/audio/threatEar.js';
import { TABLE_HEARING_FAR_WU } from '../src/render/tabletopPolicy.js';

const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
function fakeCtx() {
  const sources = [];
  const node = extra => ({ connect() {}, disconnect() { this.disconnected = true; }, ...extra });
  return {
    currentTime: 1, state: 'running', sources,
    createOscillator: () => { const o = node({ frequency: param(), start() {}, stop() { this.stopped = true; } }); sources.push(o); return o; },
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () => node({ frequency: param() }),
    createPanner: () => node({ positionX: param(), positionY: param(), positionZ: param() }),
  };
}

const HEARING_FAR = 400;
const player = () => ({ id: 7, team: 'player', alive: true, rot: 0, pos: { x: 0, z: 0 } });
const hunter = (over = {}) => ({
  id: 9, team: 'enemy', alive: true, type: 'ship', pos: { x: -800, z: -600 },
  data: { combat: { lockTarget: 7 } },
  ...over,
});

test('resolver: locking shot beyond hearing pans to its bearing, quieter, with range falloff', () => {
  const cue = resolveLockingGunCue({
    player: player(), owner: hunter(), origin: { x: -800, z: -600 },
    recipeId: 'sfx_wpn_pulse_laser', hearingFarWu: HEARING_FAR,
  });
  assert.ok(cue, 'a locking hunter beyond hearing routes a cue');
  assert.equal(cue.recipeId, 'sfx_wpn_pulse_laser', 'the shooter\'s own recipe, not a generic tone');
  assert.ok(cue.pan < -0.5, `behind-left pans left (got ${cue.pan})`);
  assert.equal(cue.distance, 1000);
  assert.ok(cue.gainScale > 0 && cue.gainScale < LOCKING_GUN_GAIN, 'quieter than your own gun, softer with range');

  const otherSide = resolveLockingGunCue({
    player: player(), owner: hunter({ pos: { x: -800, z: 600 } }), origin: { x: -800, z: 600 },
    recipeId: 'sfx_wpn_autocannon', hearingFarWu: HEARING_FAR,
  });
  assert.ok(otherSide.pan > 0.5, 'behind-right pans right — opposite sides read opposite');
});

test('resolver: inside hearing, beyond the hum envelope, unlocked, own gun and unknown weapons drop', () => {
  const base = { player: player(), owner: hunter(), recipeId: 'sfx_wpn_pulse_laser', hearingFarWu: HEARING_FAR };
  assert.equal(resolveLockingGunCue({ ...base, origin: { x: -80, z: -60 } }), null, 'inside hearing the normal gun voice owns the shot');
  assert.equal(resolveLockingGunCue({ ...base, origin: { x: -1360, z: -1020 } }), null, 'beyond the lock-hum envelope there is no cue to route');
  assert.equal(
    resolveLockingGunCue({ ...base, owner: hunter({ data: { combat: { targetId: 99 } } }), origin: { x: -800, z: -600 } }),
    null, 'a ship not locking you never routes a directional shot',
  );
  assert.equal(
    resolveLockingGunCue({ ...base, owner: hunter({ id: 7 }), origin: { x: -800, z: -600 } }),
    null, 'your own gun is never the locking cue',
  );
  assert.equal(
    resolveLockingGunCue({ ...base, recipeId: 'sfx_wpn_unclassified', origin: { x: -800, z: -600 } }),
    null, 'unknown weapon: shot dropped, lock hum only',
  );
  assert.equal(
    lockingGunBearing(player(), hunter({ alive: false }), { x: -800, z: -600 }, HEARING_FAR),
    null, 'a dead hunter routes nothing',
  );
});

test('full fire pool drops a non-primary locking shot (existing admission ceiling preserved)', () => {
  const recipe = { category: 'weapon' };
  const voices = Array.from({ length: 10 }, () => ({ recipeId: 'sfx_wpn_pulse_laser', recipe, loop: false }));
  assert.equal(admitOneShot(voices, 'sfx_wpn_pulse_laser', recipe, {}).admit, false,
    'ten live gun voices admit no eleventh unprotected shot');
  assert.equal(admitOneShot(voices, 'sfx_wpn_pulse_laser', recipe, { primary: true }).admit, true,
    'only the player\'s own protected shot may displace — the locking cue never claims primary');
});

test('lock hum voice is released when the lock ends', () => {
  const ctx = fakeCtx();
  const ear = createThreatEar(ctx, { connect() {} });
  const owner = hunter();
  const state = { entityList: [owner] };
  ear.update(state, player());
  assert.equal(ear.voices.size, 1, 'locking hunter holds a hum voice');
  owner.data.combat = { targetId: 99 };
  ear.update(state, player());
  assert.equal(ear.voices.size, 0, 'lock broken: hum voice released');
  assert.ok(ctx.sources.every(o => o.stopped), 'released hum oscillator stopped');
});

function host() {
  const state = createGameState(4242), bus = createBus(), played = [];
  state.entities = new Map();
  state.entityList = [];
  state.playerId = 7;
  const h = Object.create(audio);
  h.play = (recipeId, opts) => { played.push({ recipeId, opts }); return {}; };
  h.init({ state, bus, helpers: {} });
  h.rt.ctx = fakeCtx();
  h._isCriticalSquelchActive = () => false;
  return { h, state, bus, played };
}

test('live combat:fire routes a locking hunter beyond hearing at its bearing, quieter than gun 0.85', () => {
  const { state, bus, played } = host();
  const dist = TABLE_HEARING_FAR_WU + 300; // beyond ordinary hearing, inside the 1600 hum envelope
  const p = player();
  const left = hunter({ pos: { x: -0.8 * dist, z: -0.6 * dist } });
  const right = hunter({ id: 10, pos: { x: -0.8 * dist, z: 0.6 * dist } });
  state.entities.set(7, p); state.entities.set(9, left); state.entities.set(10, right);
  state.entityList = [p, left, right];

  bus.emit('combat:fire', { ownerId: 9, weaponId: 'wpn_pulse_laser_s', origin: left.pos });
  bus.emit('combat:fire', { ownerId: 10, weaponId: 'wpn_autocannon_m', origin: right.pos });

  assert.equal(played.length, 2, 'both hunter shots routed');
  const [pulse, cannon] = played;
  assert.equal(pulse.recipeId, 'sfx_wpn_pulse_laser', 'pulse clicks keep the pulse recipe');
  assert.equal(cannon.recipeId, 'sfx_wpn_autocannon', 'cannon thumps keep the cannon recipe');
  assert.ok(pulse.opts.pan < -0.4, `behind-left shot pans left (got ${pulse.opts.pan})`);
  assert.ok(cannon.opts.pan > 0.4, `behind-right shot pans right (got ${cannon.opts.pan})`);
  assert.equal(pulse.opts.noDistanceCull, true);
  assert.notEqual(pulse.opts.primary, true, 'locking cue never claims the player\'s protected slot');
  assert.ok(pulse.opts.gain > 0 && pulse.opts.gain < 0.85, `quieter than your own gun (got ${pulse.opts.gain})`);
});

test('live combat:fire: unknown weapon beyond hearing drops the shot; inside hearing keeps the normal voice', () => {
  const { state, bus, played } = host();
  const dist = TABLE_HEARING_FAR_WU + 300;
  const p = player();
  const far = hunter({ pos: { x: -0.8 * dist, z: -0.6 * dist } });
  const near = hunter({ id: 11, pos: { x: 30, z: -40 } });
  state.entities.set(7, p); state.entities.set(9, far); state.entities.set(11, near);
  state.entityList = [p, far, near];

  bus.emit('combat:fire', { ownerId: 9, weaponId: 'wpn_zzqq_unseen', origin: far.pos });
  assert.equal(played.length, 0, 'unknown weapon beyond hearing: no routed shot, hum only');

  bus.emit('combat:fire', { ownerId: 11, weaponId: 'wpn_pulse_laser_s', origin: near.pos });
  assert.equal(played.length, 1, 'inside hearing the ordinary positional voice still plays');
  assert.equal(played[0].recipeId, 'sfx_wpn_pulse_laser');
  assert.notEqual(played[0].opts.noDistanceCull, true, 'inside hearing uses the normal distance path, not the locking route');
});
