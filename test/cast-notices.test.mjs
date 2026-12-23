// The cast notices what you did: counted by the systems that do it, remembered per person, said once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { hash32 } from '../src/core/rng.js';
import { CAST, CAST_DEED_KEYS } from '../src/data/cast/index.js';
import { grantRelic } from '../src/data/relics.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { castNotices, castPendingLine, pickCastNotice } from '../src/systems/castNotices.js';
import { claims } from '../src/systems/claims.js';
import { combat } from '../src/systems/combat.js';
import { heat } from '../src/systems/heat.js';
import { ships } from '../src/systems/ships.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import {
  mergeCrucibleProfiles, parseCrucibleMeta, readPilotDeeds, recordPilotDeed,
  resetCrucibleMetaForTests, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { fenceBarContact } from '../src/ui/station/fenceContact.js';
import { applyDomainPathUpdate, DOMAIN_COLD_TICKS } from '../src/sim/runtime/simReadModel.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

const HELIOS = 'station_helios';
const none = () => Object.fromEntries(CAST_DEED_KEYS.map((key) => [key, 0]));
const oldProfile = () => ({ schemaVersion: 1, unlocks: {}, records: { byKey: {}, lifetime: {} }, history: [] });

function freshProfile() {
  resetCrucibleMetaForTests();
  let raw = null;
  useCrucibleMetaStorage({ getItem: () => raw, setItem: (_key, value) => { raw = value; } });
}

/** A new pilot in Adventure, with the systems that really produce each deed. */
function newPilot() {
  const sim = createSimulation({ seed: 47, systems: [heat, claims, ships, combat, swarmJuice, castNotices] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 100;
  state.missions = { ...state.missions, castSeen: {} };
  state.player.credits = 5_000_000;
  const player = {
    id: 1, type: 'ship', alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 10, mass: 100, hull: 1, hullMax: 100, shield: 0, shieldMax: 0, flags: {}, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const radio = [];
  bus.on('comms:popup', (p) => { if (String(p.id).startsWith('cast:')) radio.push({ ...p, at: state.simTime }); });
  const system = (name) => sim.registry.get(name);
  const pilot = {
    sim, system, state, bus, radio, player,
    fly(seconds) {
      for (let i = 0; i < seconds * 60; i++) {
        state.simTime += 1 / 60; state.tick += 1;
        system('castNotices').update(1 / 60, state);
      }
    },
    /** Dock at Helios, read the bar, leave, and listen for half a minute. */
    visit() {
      const from = radio.length;
      bus.emit('dock:docked', { stationId: HELIOS });
      const bar = ['kessler', 'wex'].map((key) => castPendingLine(state, { canonicalKey: key }));
      bar.push(castPendingLine(state, { fenceId: CAST.maren_vell.fenceId }));
      const left = state.simTime;
      bus.emit('dock:undocked', {});
      pilot.fly(27);
      return { bar: bar.filter(Boolean), radio: radio.slice(from).map((p) => ({ ...p, after: p.at - left })) };
    },
  };
  return pilot;
}

/** The boss falls on the Pit's own census, on a run, then the pilot is back in Adventure. */
function dropPitBoss({ state, bus, system }) {
  const juice = system('swarmJuice');
  const adventure = state.run;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 47 }), {
    arenaId: 'helios_core', wave: 5, phase: 'active',
  });
  bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  const boss = { id: 50, type: 'ship', alive: true, pos: { x: 40, z: 0 }, hull: 9, hullMax: 9, data: { boss: { kind: 'swarm', wave: 5 } } };
  state.entities.set(boss.id, boss);
  juice._collectChampions(state, 5);
  boss.alive = false;
  juice._publishBossHp(state, 5);
  state.entities.delete(boss.id);
  state.run = adventure;
}

const DEEDS = {
  relics: ({ state, bus }) => grantRelic(state, bus, 'mod_resonant_massline_m', 'touch'),
  wanted: ({ system }) => system('heat')._raise(1, 'witnessed crime'),
  claims: ({ system }) => system('claims').claim({ id: 'poi_test', name: 'Test rock', size: 'M', pos: { x: 0, z: 0 } }),
  hulls: ({ system }) => system('ships').buyShip({ defId: SHIPS.find((def) => def.price > 0 && system('ships').isUnlocked(def)).id }),
  deaths: ({ player, system }) => system('combat').kill(player, null, {}),
  pitBosses: dropPitBoss,
};

for (const deed of CAST_DEED_KEYS) {
  test(`a new pilot's first of ${deed} is heard at Helios within two docks`, () => {
    freshProfile();
    const pilot = newPilot();
    try {
      DEEDS[deed](pilot);
      assert.equal(readPilotDeeds()[deed], 1, 'the system that does it is what counts it');
      const visits = [pilot.visit(), pilot.visit()];
      assert.deepEqual(visits[0].bar, ['kessler', 'wex', 'maren_vell'].map((key) => CAST[key].notices[deed][0]));
      assert.deepEqual(visits[0].radio.map((p) => [p.sender, p.text]), [
        ['HELIOS DOCKMASTER', CAST.helios_dockmaster.notices[deed][0]], ['KAEL', CAST.kael.notices[deed][0]],
      ]);
      assert.ok(visits[0].radio.every((p) => p.category === 'personal'), 'the speaker card shows the face');
      assert.ok(Math.abs(visits[0].radio[0].after - 3) < 0.1 && Math.abs(visits[0].radio[1].after - 25) < 0.1);
      assert.deepEqual(visits[1], { bar: [], radio: [] }, 'said once, then let go');
    } finally { pilot.sim.dispose?.(); resetCrucibleMetaForTests(); }
  });
}

test('the pick: silent stranger, opener first, then a walk with no repeats; the rarer deed wins', () => {
  const kael = CAST.kael;
  assert.equal(pickCastNotice(kael, none(), null).text, null);
  let seen = { deeds: none(), used: none() };
  const heard = [];
  for (let n = 1; n <= 12; n++) {
    const pick = pickCastNotice(kael, { ...none(), relics: n, deaths: n }, seen);
    assert.equal(pick.deed, 'relics');
    seen = pick.nextSeen;
    heard.push(pick.text);
  }
  assert.equal(heard[0], kael.notices.relics[0]);
  assert.equal(heard[1], kael.notices.relics[1 + (hash32('kael', 'relics') % 11)]);
  assert.equal(new Set(heard).size, 12);
  assert.equal(seen.deeds.deaths, 12, 'the deed they passed over is let go');
});

test('ordinary events are not deeds, a double death is one, and a second undock says nothing twice', () => {
  freshProfile();
  const pilot = newPilot();
  try {
    pilot.bus.emit('heat:changed', { wanted: true, wantedCrossed: false });
    pilot.bus.emit('ship:purchased', { defId: 'ship_mule', price: 0 });
    pilot.bus.emit('player:death', {});
    pilot.bus.emit('player:death', {});
    assert.deepEqual(readPilotDeeds(), { ...none(), deaths: 1 });
    pilot.bus.emit('dock:docked', { stationId: HELIOS });
    pilot.bus.emit('dock:undocked', {});
    pilot.bus.emit('dock:undocked', {});
    assert.equal(castPendingLine(pilot.state, { canonicalKey: 'kessler' }), '', 'an unread bar line leaves with the ship');
    pilot.fly(60);
    assert.equal(pilot.radio.length, 2);
  } finally { pilot.sim.dispose?.(); resetCrucibleMetaForTests(); }
});

test('quitting at the berth keeps what the bar had not said yet, for the next dock', () => {
  freshProfile();
  const pilot = newPilot();
  try {
    DEEDS.claims(pilot);
    const waiting = () => castPendingLine(pilot.state, { canonicalKey: 'kessler' });
    pilot.bus.emit('dock:docked', { stationId: HELIOS });
    const line = waiting();
    assert.equal(line, CAST.kessler.notices.claims[0]);
    // The save holds the visit; a load always wakes in flight, outside the berth.
    pilot.state.missions = JSON.parse(JSON.stringify(pilot.state.missions));
    pilot.bus.emit('save:loaded', {});
    pilot.bus.emit('dock:docked', { stationId: HELIOS });
    assert.equal(waiting(), line);
    pilot.bus.emit('dock:undocked', {});
    pilot.bus.emit('dock:docked', { stationId: HELIOS });
    assert.equal(waiting(), '', 'and once they have had their visit it is spent');
  } finally { pilot.sim.dispose?.(); resetCrucibleMetaForTests(); }
});

test('a pilot who comes from the Pit is met by people who watched; older deeds stay in the old campaign', () => {
  freshProfile();
  recordPilotDeed('pitBosses');
  recordPilotDeed('claims');
  const pilot = newPilot();
  try {
    const first = pilot.visit();
    assert.equal(first.bar[0], CAST.kessler.notices.pitBosses[0]);
    assert.equal(first.radio[0].text, CAST.helios_dockmaster.notices.pitBosses[0]);
    assert.deepEqual(pilot.visit(), { bar: [], radio: [] });
  } finally { pilot.sim.dispose?.(); resetCrucibleMetaForTests(); }
});

test('Hale mentions it at the weir, on a crossing he filed himself', () => {
  freshProfile();
  const pilot = newPilot();
  try {
    DEEDS.relics(pilot);
    for (const row of [{ outcome: 'evaded' }, { outcome: 'blind' }]) pilot.bus.emit('gateThree:logged', { row });
    pilot.fly(4);
    assert.equal(pilot.radio.length, 0);
    pilot.bus.emit('gateThree:logged', { row: { inspected: false, outcome: 'clean' } });
    pilot.fly(4);
    assert.deepEqual(pilot.radio.map((p) => [p.sender, p.text]), [['HALE', CAST.hale.notices.relics[0]]]);
  } finally { pilot.sim.dispose?.(); resetCrucibleMetaForTests(); }
});

test('an older profile gains the counts at zero, and two copies keep the higher side', () => {
  const old = parseCrucibleMeta(oldProfile());
  assert.deepEqual(old.pilotDeeds, none());
  assert.deepEqual(old.kilnSeen, { deeds: none(), used: none() });
  const a = parseCrucibleMeta({ ...oldProfile(), pilotDeeds: { relics: 3 }, kilnSeen: { deeds: { relics: 2 }, used: { relics: 1 } } });
  const b = parseCrucibleMeta({ ...oldProfile(), pilotDeeds: { relics: 1, claims: 2 } });
  const merged = mergeCrucibleProfiles(a, b);
  assert.deepEqual(merged.pilotDeeds, { ...none(), relics: 3, claims: 2 });
  assert.deepEqual(merged.kilnSeen, { deeds: { ...none(), relics: 2 }, used: { ...none(), relics: 1 } });
  freshProfile();
  assert.equal(recordPilotDeed('gold'), false);
  assert.deepEqual(readPilotDeeds(), none());
  resetCrucibleMetaForTests();
});

test('Maren Vell asks for her own face at the Helios bar', () => {
  const contact = fenceBarContact(HELIOS, {
    economyContracts: { massScale: { completed: { eco_mass_scale_weight_audit_station_helios: true } } },
    player: { heat: 0 }, missions: {},
  });
  assert.equal(contact.name, 'Maren Vell');
  assert.equal(contact.portraitKey, 'maren_vell');
  const bar = readFileSync(new URL('../src/ui/station/screens/bar.js', import.meta.url), 'utf8');
  assert.ok(bar.includes('castPendingLine(state, c) || barRegularStoryLine('), 'the opener takes the noticed line first');
});

test('the bar line reaches the page in the reply after the dock, with the simulation paused', async () => {
  freshProfile();
  const host = await createSimTestHost({ seed: 47, boot: null,
    initExtra: { scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) } });
  const { lane } = host;
  let directive = 0;
  const tick = () => lane.tick({ tick: ++directive, steps: 0, commands: [] });
  try {
    // The lane installs its own profile storage at init; this test reads and writes through that one.
    const { state, bus, domainDiffer } = lane.host;
    state.timeScale = 0;
    state.ui.docked = true; state.ui.dockedStationId = HELIOS;
    bus.emit('dock:undocked', {});
    await tick();
    const node = domainDiffer.paths.get('missions');
    while ((node.slot - lane.host.domainDiffSeq + DOMAIN_COLD_TICKS) % DOMAIN_COLD_TICKS < 5) await tick();
    recordPilotDeed('relics');
    bus.emit('dock:docked', { stationId: HELIOS });
    const reply = await tick();
    const update = reply.domainUpdates.find((row) => row.segs[0] === 'missions');
    assert.ok(update, 'the missions root publishes at once');
    const page = new Map();
    applyDomainPathUpdate(page, update, new Set());
    assert.equal(castPendingLine({ missions: page.get('missions') }, { canonicalKey: 'kessler' }), "Scale's fine. Scale's always fine.");
  } finally { host.dispose(); resetCrucibleMetaForTests(); }
});

test('Kiln mentions an Adventure deed once, at the first breath of a Foundry run', () => {
  freshProfile();
  const sim = createSimulation({ seed: 47, systems: [castNotices] });
  const said = [];
  sim.bus.on('voice:say', (p) => said.push(p.text));
  const clear = (wave, arenaId = 'helios_core', telemetry = {}) => {
    sim.state.run = { kind: 'survival', ruleset: 'swarm', arenaId, telemetry };
    sim.bus.emit('run:draftResolved', { wave, reason: 'swarm_continuous' });
  };
  clear(1);
  assert.deepEqual(said, [], 'nothing done, nothing said');
  recordPilotDeed('relics');
  clear(2);
  clear(1, 'cryo_drift');
  clear(1, 'helios_core', { kilnSilentUntilWave: 3 });
  assert.deepEqual(said, []);
  clear(1);
  clear(1);
  assert.deepEqual(said, ['New toy. Does it bleed?']);
});
