import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { mergeDomainRoot } from '../src/sim/runtime/simFacade.js';
import { runSession } from '../src/systems/runSession.js';
import { buildWeaponList, fittingsForView } from '../src/systems/shipSpec.js';
import { installFittedGunMotion } from '../src/render/fittedGunMotion.js';
import { installFittedGuns, updateFlightGunKit } from '../src/render/fittedGuns.js';
import { pilotPylonFit } from '../src/render/ships/pilotPylons.js';
import { releaseStaticBatchGeometryTree } from '../src/render/staticBatchGeometryCache.js';
import { createPlayerWakeReader } from '../src/render/weapons/flightInk.js';

function playerKit(t, defId = 'ship_kestrel', gun = 'wpn_pulse_laser_s') {
  const ship = SHIP_BY_ID.get(defId);
  const weapons = buildWeaponList(ship, [gun], true, null, false);
  const fittings = fittingsForView(ship, [gun], weapons);
  const shipView = { type: 'ship', isPlayer: true, id: 4, alive: true, data: { defId, weapons, fittings } };
  const state = { playerId: 4, player: { pilot: { nodes: [], fitted: {} } }, run: { kind: 'adventure', phase: 'active' } };
  const root = new Group(), hull = new Group(), owned = [];
  root.add(hull);
  root.userData.hull = hull;
  installFittedGuns(root, hull, shipView);
  installFittedGunMotion(root, owned, updateFlightGunKit);
  t.after(() => {
    releaseStaticBatchGeometryTree(root);
    for (const material of owned) material.dispose();
  });
  const group = hull.getObjectByName('FittedGuns');
  const hardware = group.getObjectByName('FittedGun_Hardware');
  const wake = createPlayerWakeReader();
  let now = 0;
  function present() {
    root.userData.updateAuthoredMotion(shipView, now += .016, {}, state);
    return wake(state, shipView)?.head;
  }
  function publish(path, value) {
    const segs = path.split('.');
    state[segs[0]] = mergeDomainRoot(state[segs[0]], segs, { segs, v: value }, new Set());
  }
  return { state, group, hardware, present, publish };
}

test('a live pilot receives consecutive worker cards on both the gun and the next shot', t => {
  const { state, group, hardware, present, publish } = playerKit(t);
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', pilot: { nodes: [] }, modifiers: [] };
  const picks = [];
  const expected = [undefined, 0xbd8cff, 0x59ecff];
  assert.equal(present(), undefined);
  for (const id of ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce']) {
    picks.push(id);
    publish('run.pilot', { nodes: picks.slice() });
    assert.equal(present(), expected[picks.length - 1]);
    assert.equal(group.userData.pylonFit, pilotPylonFit(null, picks));
  }
  const shared = hardware.geometry;
  publish('run.pilot', { nodes: [...picks, 'gunner_bounce'] });
  present();
  assert.equal(hardware.geometry.id, shared.id, 'another rank uses the same castings');
  publish('run.pilot', { nodes: [] });
  assert.equal(present(), undefined);
  assert.equal(group.userData.pylonFit, 0);
  publish('run.modifiers', [['mod_piercing_core', 1]]);
  assert.equal(present(), 0x65fff4);
  assert.equal(group.userData.pylonFit, pilotPylonFit(['mod_piercing_core']));
});

test('a saved Adventure reward reaches the same living ship and stays out of Swarm', t => {
  const { state, group, present, publish } = playerKit(t);
  const session = Object.assign(Object.create(runSession), {
    state: { run: state.run, player: { pilot: { nodes: [], fitted: {} } },
      missions: { episodes: { episode_sluice_run: { clearedAt: 54, rankRewarded: false } } } },
  });
  assert.equal(present(), undefined);
  assert.equal(session.grantEpisodeRank({ id: 'episode_sluice_run', clearedAt: 54 }), true);
  publish('player.pilot', session.state.player.pilot);
  assert.equal(present(), 0xbd8cff);
  assert.equal(group.userData.pylonFit, pilotPylonFit(['mod_bank_shot']));
  state.run = { kind: 'survival', phase: 'active', pilot: { nodes: [] }, modifiers: [] };
  assert.equal(present(), undefined);
  assert.equal(group.userData.pylonFit, 0);
});

test('built-in weapon traits are visible on the first fitted model before it fires', t => {
  for (const [ship, id, traits] of [
    ['ship_kestrel', 'unique_mirrorjaw_pulse', ['mod_bank_shot', 'mod_bank_relay']],
    ['ship_ironback', 'wpn_bank_stream_m', ['mod_bank_shot']],
  ]) {
    const { group, hardware, present } = playerKit(t, ship, id);
    const initial = hardware.geometry;
    assert.equal(group.userData.pylonFit, pilotPylonFit(traits));
    assert.equal(present(), 0xbd8cff);
    assert.equal(hardware.geometry.id, initial.id);
  }
});
