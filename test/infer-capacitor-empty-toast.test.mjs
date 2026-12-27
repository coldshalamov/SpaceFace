// One automatic recharge notice for the ship per trigger hold. A passed energy check does not re-arm it.
// Wave B (fh2-refvid-01): ordinary player guns and sustained player beams are free and never
// post this line; only cost-paying player weapons (guided ordnance, deployables, and the
// mortar/debris-orbit specials) can empty the capacitor and say so, once per hold.
import test from 'node:test';
import assert from 'node:assert/strict';

import { weapons } from '../src/systems/weapons.js';
import { admitReceipt } from '../src/ui/hudAttention.js';

function host() {
  const events = [];
  const sys = Object.assign(Object.create(weapons), {
    bus: { emit(name, payload) { events.push({ name, payload }); } },
    _byId: new Map(),
    _beamFiring: new Set(),
    _beamFiringPrev: new Set(),
    _beamActiveMeta: new Map(),
    _opticFamilies: new Map(),
    _attackLive: new Set(),
  });
  const state = {
    playerId: 1,
    simTime: 0,
    tick: 1,
    settings: { gameplay: {} },
    input: { fire: true },
    player: {},
    combat: { beams: [] },
  };
  const player = {
    id: 1, alive: true, flags: {}, pos: { x: 0, z: 0 }, rot: 0, cap: 0,
    data: { weapons: [] },
  };
  return { sys, state, player, events };
}

function toasts(events) {
  return events.filter((event) => event.name === 'toast').map((event) => event.payload.text);
}

// A cost-paying player special (the Singularity Mortar shape: a deployed shell on a fixed
// projectile mount, energyCost 14 in the shipped table).
const MORTAR_DEF = { energyCost: 4, mortarShell: { pullS: 1, pullRadius: 10, pull: 1, blastRadius: 10, blastDmg: 1, impulse: 1 } };

test('a cost-paying special at an empty capacitor says so once while fire is held', () => {
  const { sys, state, player, events } = host();
  const w = { energyCost: 4, _cooldown: 0, _heat: 0 };
  sys._serviceProjectileWeapon(player, w, MORTAR_DEF, true, 0, 1 / 60, state, 0, null);
  sys._serviceProjectileWeapon(player, w, MORTAR_DEF, true, 0, 1 / 60, state, 0, null);
  assert.deepEqual(toasts(events), ['Ordnance recharging — keep firing']);
  const receipt = events.find(event => event.name === 'toast').payload;
  for (const run of [null, { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 }]) {
    const result = admitReceipt({ ...receipt, combat: true, state: { ...state, mode: 'flight', run } });
    assert.ok(result.admit, result.reason);
  }
});

test('an ordinary player gun at zero capacitor fires free and says nothing', () => {
  const { sys, state, player, events } = host();
  let fired = 0;
  sys._emitProjectileVolley = () => { fired += 1; };
  const w = { energyCost: 4, _cooldown: 0, _heat: 0 };
  sys._serviceProjectileWeapon(player, w, { energyCost: 4 }, true, 0, 1 / 60, state, 0, null);
  assert.equal(fired, 1, 'ordinary fire is sustained at zero capacitor (owner ruling)');
  assert.deepEqual(toasts(events), []);
});

test('only a valid launch solution can report a recharge and lock changes never spam it', () => {
  const { sys, state, player, events } = host();
  sys.state = state;
  const w = { energyCost: 4, tracking: 'homing', _cooldown: 0, _heat: 0 };
  const def = { energyCost: 4, tracking: 'homing' };
  const target = { id: 42, alive: true, pos: { x: 80, z: 0 } };
  const fire = cap => sys._serviceProjectileWeapon(player, w, def, true, cap, 1 / 60, state, 0, target);
  fire(0);
  player.data.combat = { lockTarget: target.id, lockProgress: 1 };
  w.range = 50;
  fire(0);
  assert.deepEqual(toasts(events), [], 'idle and out-of-range launchers cannot cry empty');
  w.range = 100;
  fire(0);
  player.data.combat.lockProgress = 0.5;
  fire(80);
  player.data.combat.lockProgress = 1;
  fire(0);
  assert.deepEqual(toasts(events), ['Ordnance recharging — keep firing']);
  assert.equal(sys._playerCapEmptyTold, true);
  let fired = 0;
  sys._emitProjectileVolley = () => { fired += 1; };
  assert.equal(fire(4), 0, 'the same trigger hold pays the normal launch cost when it can');
  assert.equal(fired, 1);
  assert.equal(player.data.combat.lockProgress, 0, 'a new launch still needs a fresh lock');
  assert.equal(toasts(events).length, 1);
});

test('two dry paying mounts share one line', () => {
  const { sys, state, player, events } = host();
  const a = { defId: 'mortar', energyCost: 4, _cooldown: 0, _heat: 0 };
  const b = { defId: 'mortar', energyCost: 4, _cooldown: 0, _heat: 0 };
  player.data.weapons = [a, b];
  sys._byId.set('mortar', MORTAR_DEF);
  sys._serviceShip(player, true, true, 1 / 60, state, 0, null);
  assert.deepEqual(toasts(events), ['Ordnance recharging — keep firing']);
});

test('forcing the guns quiet while the button is down does not re-arm the line', () => {
  const { sys, state, player, events } = host();
  const w = { defId: 'mortar', energyCost: 4, _cooldown: 0, _heat: 0 };
  player.data.weapons = [w];
  sys._byId.set('mortar', MORTAR_DEF);
  sys._playerCapEmptyTold = true;
  sys._serviceShip(player, false, true, 1 / 60, state, 0, null);
  assert.equal(sys._playerCapEmptyTold, true);
  sys._serviceProjectileWeapon(player, w, MORTAR_DEF, true, 0, 1 / 60, state, 0, null);
  assert.deepEqual(toasts(events), []);
});

test('releasing the trigger lets the next empty press speak again', () => {
  const { sys, state, player, events } = host();
  const w = { defId: 'mortar', energyCost: 4, _cooldown: 0, _heat: 0, _mineBankTold: true };
  player.data.weapons = [w];
  sys._byId.set('mortar', MORTAR_DEF);
  sys._playerCapEmptyTold = true;
  state.input.fire = false;
  sys._releasePlayerOrdnanceNotices(player);
  assert.equal(sys._playerCapEmptyTold, false);
  assert.equal(w._mineBankTold, false);
  sys._serviceProjectileWeapon(player, w, MORTAR_DEF, true, 0, 1 / 60, state, 0, null);
  assert.deepEqual(toasts(events), ['Ordnance recharging — keep firing']);
});

test('the quiet idle skip clears the latch when the trigger is up', () => {
  const { sys, state, player } = host();
  const w = { _mineBankTold: true };
  player.data.weapons = [w];
  sys._playerCapEmptyTold = true;
  state.input.fire = false;
  state.entities = new Map([[1, player]]);
  sys.helpers = { getEntity() { return player; } };
  sys._tickPlayerWeaponsOnly = () => {};
  sys._emitStoppedBeams = () => {};
  sys._runWeaponsNpcQuietIdle(1 / 60, state);
  assert.equal(sys._playerCapEmptyTold, false);
  assert.equal(w._mineBankTold, false);
});

test('another ship stays silent, and a cooked player gun fires free with no heat receipt', () => {
  const { sys, state, player, events } = host();
  let fired = 0;
  sys._emitProjectileVolley = () => { fired += 1; };
  const npc = { id: 9, pos: { x: 0, z: 0 }, rot: 0, data: {} };
  sys._serviceProjectileWeapon(npc, { energyCost: 4, _cooldown: 0, _heat: 0 }, { energyCost: 4 }, false, 0, 1 / 60, state, 0, null);
  const cooked = { energyCost: 4, _cooldown: 0, _heat: 100, heat: 8, heatMax: 100 };
  sys._serviceProjectileWeapon(player, cooked, { energyCost: 4, heatPerShot: 8, heatMax: 100 }, true, 0, 1 / 60, state, 0, null);
  assert.equal(fired, 1, 'player heat is deleted: the cooked stamp cannot silence or tax the gun');
  assert.deepEqual(toasts(events), []);
});

test('holding fire on a cooked player gun posts no receipt (there is no vent to announce)', () => {
  const { sys, state, player, events } = host();
  let fired = 0;
  sys._emitProjectileVolley = () => { fired += 1; };
  const cooked = { energyCost: 4, _cooldown: 0, _heat: 100, heat: 8, heatMax: 100 };
  sys._serviceProjectileWeapon(player, cooked, { energyCost: 4, heatPerShot: 8, heatMax: 100 }, true, 0, 1 / 60, state, 0, null);
  cooked._cooldown = 0;
  sys._serviceProjectileWeapon(player, cooked, { energyCost: 4, heatPerShot: 8, heatMax: 100 }, true, 0, 1 / 60, state, 0, null);
  assert.equal(fired, 2);
  assert.deepEqual(toasts(events), []);
});

test('a cooked empty paying special explains its automatic recharge', () => {
  const { sys, state, player, events } = host();
  const w = { energyCost: 8, _cooldown: 0, _heat: 100, heat: 6, heatMax: 100 };
  sys._serviceDeployWeapon(player, w, { energyCost: 8, heatPerShot: 6, heatMax: 100 }, true, 0, state, 0);
  assert.deepEqual(toasts(events), ['Ordnance recharging — keep firing']);
});

test('a player beam cuts free at zero capacitor; an NPC beam still holds and stays silent', () => {
  const { sys, state, player, events } = host();
  const w = { energyCost: 60, heatPerSec: 0, heatMax: 100, range: 400, _heat: 0 };
  const def = { energyCost: 60, continuous: true, range: 400 };
  sys._serviceBeam(player, w, def, true, 0, 1 / 60, state, 0, null, null);
  assert.equal(state.combat.beams.length, 1, 'the player beam is sustained ordinary fire');
  assert.deepEqual(toasts(events), []);
  const npc = { id: 9, alive: true, pos: { x: 0, z: 0 }, rot: 0, data: { weapons: [] } };
  sys._serviceBeam(npc, { energyCost: 60, heatPerSec: 0, heatMax: 100, range: 400, _heat: 0 }, def, true, 0, 1 / 60, state, 0, null, null);
  assert.equal(state.combat.beams.length, 1, 'the NPC beam still holds at zero capacitor');
  assert.deepEqual(toasts(events), []);
});
