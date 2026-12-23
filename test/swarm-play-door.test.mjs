// The Swarm front's PLAY (04_SWARM.md §1, §5, §7): one press reaches round 1 in flight with the
// chosen hull, its free starting gun fitted, zero Scrap and the room's Course seed — through the
// ordinary New Game route the setup screen uses, never a side channel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import {
  buildSwarmAgainRequest, clearCrucibleSetup, crucibleHullChoices, lastCrucibleSetup, lastSwarmDoorPick, rememberSwarmDoorPick,
  requestCrucibleRun, swarmDoorGunFor, swarmOpeningGuns, swarmPlaySetup,
  SWARM_OPENING_GUN_LINES,
} from '../src/ui/crucibleLaunch.js';
import { swarmArcadeSeedFor } from '../src/data/swarmLadder.js';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { installPageProfile } from '../src/save/store/saveFileStore.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('every hull the front offers has the three free starting guns, in one stable order with one line each', () => {
  for (const choice of crucibleHullChoices()) {
    if (choice.hullId === 'ship_saucer') continue; // built-in emitters
    const guns = swarmOpeningGuns(choice.hullId);
    assert.deepEqual(guns.map((g) => g.defId), Object.keys(SWARM_OPENING_GUN_LINES), choice.hullId);
    const play = swarmPlaySetup({ hullId: choice.hullId });
    assert.ok(guns.some(g => g.defId === play.loadout[0]?.defId && g.slotIndex === play.loadout[0].slotIndex));
    for (const gun of guns) {
      assert.ok(gun.offerId && Number.isInteger(gun.slotIndex), `${choice.hullId} ${gun.defId}`);
      assert.ok(gun.line.split(/\s+/).length <= 8, `one short line: ${gun.line}`);
    }
  }
  assert.deepEqual(swarmOpeningGuns('no_such_hull'), []);
});

test('the front remembers room, hull and the gun per hull; unknown ids fall back', () => {
  const storage = memoryStorage();
  const prior = installPageProfile(storage);
  try {
    assert.deepEqual(lastSwarmDoorPick(), { arenaId: null, hullId: null, guns: {} });
    rememberSwarmDoorPick({ arenaId: 'lagrange_crucible', hullId: 'ship_atlas', gunDefId: 'wpn_concussion_cannon_s' });
    rememberSwarmDoorPick({ hullId: 'ship_wasp', gunDefId: 'wpn_pulse_laser_s' });
    const pick = lastSwarmDoorPick();
    assert.equal(pick.arenaId, 'lagrange_crucible');
    assert.equal(pick.hullId, 'ship_wasp');
    assert.equal(swarmDoorGunFor('ship_atlas', pick).defId, 'wpn_concussion_cannon_s');
    assert.equal(swarmDoorGunFor('ship_wasp', pick).defId, 'wpn_pulse_laser_s');
    assert.equal(swarmDoorGunFor('ship_hornet', pick).defId, 'wpn_autocannon_s', 'a hull never flown gets the default');
    storage.setItem('sf.swarm.doorPick.v1', JSON.stringify({ arenaId: 'nowhere', hullId: 'ship_saucer' }));
    assert.deepEqual(lastSwarmDoorPick(), { arenaId: null, hullId: null, guns: {} }, 'an unearned hull is not remembered');
    // PLAY builds from the same remembered picks (the front's own swarmPlaySetup call).
    rememberSwarmDoorPick({ arenaId: 'helios_core', hullId: 'ship_mule', gunDefId: 'wpn_pulse_laser_s' });
    const play = swarmPlaySetup({ stake: 'veteran' });
    assert.equal(play.hullId, 'ship_mule');
    assert.equal(play.loadout.length, 1);
    assert.equal(play.zeroScrapOpening, true);
    assert.equal(play.loadout[0].defId, 'wpn_pulse_laser_s');
    assert.equal(play.swarmStake, 'veteran');
    assert.equal(play.seed, swarmArcadeSeedFor('helios_core'), 'a ladder room plays its Course');
  } finally { installPageProfile(prior, { clearMemory: true }); }
});

test('Play again draws its seed like Launch: the Course on a ladder room', () => {
  clearCrucibleSetup();
  const bus = createBus();
  const ladder = swarmPlaySetup({ arenaId: 'helios_core', hullId: 'ship_hornet' });
  assert.equal(requestCrucibleRun(bus, ladder, 'swarm'), true);
  const course = buildSwarmAgainRequest(null);
  assert.equal(course.setup.seed, ladder.seed);
  assert.equal(course.sameSeed, null, 'the Course has nothing to offer as a second seed');
  // A cut room id (no catalog row, no Course) falls back to the Foundry Course
  // rather than launching a room that does not exist.
  const stale = swarmPlaySetup({ arenaId: 'ceres_belt', hullId: 'ship_hornet' });
  assert.equal(stale.seed, swarmArcadeSeedFor('helios_core'), 'a stale room pick plays the Foundry Course');
  clearCrucibleSetup();
});

test('Again before the result arrives carries the fitted PLAY gun into Round 1', () => {
  clearCrucibleSetup();
  const bus = createBus();
  const requests = [];
  bus.on('game:new', (options) => requests.push(options));
  try {
    const play = swarmPlaySetup({ arenaId: 'helios_core', hullId: 'ship_hornet', gunDefId: 'wpn_pulse_laser_s' });
    assert.equal(requestCrucibleRun(bus, play, 'swarm'), true);
    const opening = requests[0].crucibleSetup.survivalSetup.loadout;
    assert.equal(opening[0].defId, 'wpn_pulse_laser_s');

    // Run Over's first frame has the remembered launch but no result yet.
    const again = buildSwarmAgainRequest(null, lastCrucibleSetup(), 'swarm');
    assert.equal(requestCrucibleRun(bus, again.setup, again.ruleset), true);
    assert.equal(requests[1].crucibleSetup.zeroScrapOpening, true);
    assert.deepEqual(requests[1].crucibleSetup.survivalSetup.loadout, opening,
      'Again keeps the gun');
  } finally { clearCrucibleSetup(); }
});

test('PLAY boots round 1 in flight: chosen hull, its free gun fitted, zero Scrap, no armory', async () => {
  for (const [hullId, gunDefId] of [
    ['ship_hornet', 'wpn_concussion_cannon_s'],
    ['ship_kestrel', 'wpn_pulse_laser_s'],
    ['ship_colossus', 'wpn_pulse_laser_s'],
  ]) {
    const bus = createBus(); let opts;
    bus.on('game:new', (value) => { opts = structuredClone(value); });
    const setup = swarmPlaySetup({ arenaId: 'helios_core', hullId, gunDefId, stake: 'contender' });
    assert.ok(setup, hullId);
    assert.equal(setup.seed, swarmArcadeSeedFor('helios_core'));
    assert.equal(requestCrucibleRun(bus, setup, 'swarm'), true);
    assert.equal(opts.crucibleSetup.zeroScrapOpening, true);
    const lane = createSimHost();
    try {
      const init = await lane.init({ profile: 'production', seed: 4242,
        scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
      const { state } = lane.host;
      const ring = createSimCommandRing();
      pushLaneCommand(ring, { kind: 'mode', mode: 'loading' });
      pushLaneCommand(ring, { kind: 'rpc', id: 'play', op: 'newGameBoot', args: { opts } });
      const reply = await lane.tick({ tick: 1, steps: 0, ackEnd: init.initRebuild?.end ?? 0, commands: structuredClone(ring.drain()) });
      const ack = reply.rpcAcks.find((row) => row.id === 'play');
      assert.equal(ack.ok, true, JSON.stringify(ack));
      assert.notEqual(state.run.phase, 'draft', `${hullId}: PLAY never stops in the armory`);
      assert.ok(['arena_intro', 'wave_intro', 'active'].includes(state.run.phase), `${hullId}: ${state.run.phase}`);
      assert.equal(state.run.credits, 0, 'every run starts at zero Scrap');
      assert.equal(state.run.telemetry.zeroScrapOpening, true, 'rounds pay the floor budget');
      const hull = state.player.ownedShips[state.player.activeShipIndex];
      assert.equal(hull.defId, hullId);
      assert.deepEqual(hull.fittings.filter(Boolean), [gunDefId], 'exactly the chosen gun, fitted before round 1');
      assert.equal(state.entities.get(state.playerId).data.weapons.length, 1);
      assert.ok(state.run.modifiers.some((row) => row.startingEquipment && row.defId === gunDefId));
    } finally { lane.shutdown(); }
  }
});
