import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import { RAILGUN_SPOOL, railgunSpoolSags } from '../src/audio/minimalActionAudio.js';
import { createBus } from '../src/core/eventBus.js';
import { RECIPES } from '../src/data/audioRecipes.js';

// Real host, spied play(): voices are stubs the spool release can stop and the test can read.
function makeHost() {
  const bus = createBus();
  const player = { id: 'player', alive: true, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100, cap: 50, flags: {},
    data: { weapons: [{ slotIndex: 0, defId: 'wpn_railgun', mountClass: 'spinal', _cooldown: 1.25, energyCost: 8, heat: 0, heatMax: 100 }], combat: {} } };
  const state = { playerId: 'player', simTime: 10, tick: 5, entities: new Map([['player', player]]),
    input: { fire: false }, settings: { audio: { muted: false } }, ui: {}, audioRuntime: {} };
  const plays = [];
  const host = Object.create(audio);
  host.play = (recipeId, opts = {}) => {
    const voice = { recipeId, sources: [{ stopped: false, stop() { this.stopped = true; } }] };
    plays.push({ recipeId, opts, voice });
    return voice;
  };
  host.init({ state, bus, helpers: {} });
  host.rt.ctx = { currentTime: 10, state: 'running' };
  return { host, bus, state, plays };
}
const fireRailgun = (bus) => bus.emit('combat:fire',
  { ownerId: 'player', weaponId: 'wpn_railgun', hardpointIdx: 0, origin: { x: 0, z: 0 } });
const spoolPlays = (plays) => plays.filter((p) => p.recipeId === RAILGUN_SPOOL.recipeId && p.opts.rate === RAILGUN_SPOOL.spoolRate);

test('railgun fire: full recipe releases now, reduced-rate spool + pitch climb charge the next shot', () => {
  const { host, bus, plays } = makeHost();
  fireRailgun(bus);
  const full = plays.filter((p) => p.recipeId === 'sfx_wpn_railgun' && (p.opts.rate == null || p.opts.rate === 1));
  assert.equal(full.length, 1, 'the firing shot releases the full-rate recipe');
  const spool = spoolPlays(plays);
  assert.equal(spool.length, 1, 'the railgun recipe spools at a reduced rate while charging');
  assert.ok(spool[0].opts.startTime > host.rt.ctx.currentTime, 'spool is scheduled ahead, before the next shot');
  assert.equal(spool[0].opts.captionOwned, true, 'fire caption stays on the release, not the charge');
  assert.ok(plays.some((p) => p.recipeId === 'sfx_wpn_capacitor_charge'), 'pitch climb sounds over the spool');
  assert.equal(host.rt._railgunSpoolVoices.length, 3, 'spool voices are tracked for release on exit');
  assert.equal(host.rt._railgunSpoolOwnerId, 'player');
});

test('next combat:fire releases the pending spool voices', () => {
  const { host, bus, plays } = makeHost();
  fireRailgun(bus);
  const voices = host.rt._railgunSpoolVoices.slice();
  fireRailgun(bus);
  assert.ok(voices.every((v) => v._stopped), 'prior spool voices released on firing');
  assert.equal(host.rt._railgunSpoolVoices, null, 'no stale spool survives the release shot');
  assert.equal(spoolPlays(plays).length, 1, 'the shared spool gate still admits one spool at a time');
});

test('vented railgun charge sags flat and never plays the release body', () => {
  const { host, bus, plays } = makeHost();
  fireRailgun(bus);
  const voices = host.rt._railgunSpoolVoices.slice();
  bus.emit('weapons:vent', { ownerId: 'player', weaponId: 'wpn_pulse_laser', phase: 'start' });
  assert.ok(voices.every((v) => !v._stopped), 'another mount venting leaves the railgun spool alone');
  const fullBefore = plays.filter((p) => p.recipeId === 'sfx_wpn_railgun' && (p.opts.rate == null || p.opts.rate === 1)).length;
  bus.emit('weapons:vent', { ownerId: 'player', weaponId: 'wpn_railgun', phase: 'start' });
  assert.ok(plays.some((p) => p.recipeId === RAILGUN_SPOOL.sagRecipeId), 'cancelled charge sags');
  assert.ok(voices.every((v) => v._stopped), 'sag releases every spool voice');
  assert.equal(plays.filter((p) => p.recipeId === 'sfx_wpn_railgun' && (p.opts.rate == null || p.opts.rate === 1)).length, fullBefore,
    'a fizzled charge never sounds like a fired round');
});

test('dry press on a spooling railgun sags instead of cresting to ready', () => {
  const { host, bus, state, plays } = makeHost();
  fireRailgun(bus);
  const voices = host.rt._railgunSpoolVoices.slice();
  state.input.fire = true;
  host._updateDryFire();
  assert.ok(plays.some((p) => p.recipeId === 'sfx_wpn_dry_fire'), 'dead trigger still clacks');
  assert.ok(plays.some((p) => p.recipeId === RAILGUN_SPOOL.sagRecipeId), 'dry charge sags flat');
  assert.ok(voices.every((v) => v._stopped), 'pending spool is released, ready tick included');
});

test('light gun fire schedules no spool; sag law and recipes are well-formed', () => {
  const { host, plays } = makeHost();
  host.play = () => null;
  assert.equal(railgunSpoolSags({ ownerId: 'a', weaponId: 'wpn_railgun', phase: 'start' }, 'b', 'wpn_railgun'), false);
  assert.equal(railgunSpoolSags({ ownerId: 'a', weaponId: 'wpn_railgun', phase: 'end' }, 'a', 'wpn_railgun'), false);
  const sag = RECIPES.find((r) => r.id === RAILGUN_SPOOL.sagRecipeId);
  assert.ok(sag && sag.freqSweep[0] > sag.freqSweep[1], 'sag recipe falls in pitch');
  assert.ok(RECIPES.some((r) => r.id === RAILGUN_SPOOL.recipeId), 'spool reuses the existing railgun recipe');
  assert.equal(plays.length, 0);
});
