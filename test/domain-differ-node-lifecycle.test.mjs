import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyDomainPathUpdate,
  configureDomainMirroring,
  createDomainDiffer,
  createDomainProbeChecker,
} from '../src/sim/runtime/simReadModel.js';

const DOMAIN_ENUM_TICKS = 10;

test('shared-store status reaches the next reply without the save metadata cadence', () => {
  const state = { save: { sharedStoreStatus: { syncPending: true, mirrorHealthy: false } } };
  const differ = createDomainDiffer();
  const mirror = new Map();
  const apply = (tick) => {
    const result = differ.diff(state, tick);
    for (const update of result.updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    return result;
  };
  apply(0);
  state.save.sharedStoreStatus = { syncPending: false, mirrorHealthy: true };
  const settled = apply(1);
  assert.ok(settled.updates.some((update) => update.segs[0] === 'save.sharedStoreStatus'));
  assert.deepEqual(mirror.get('save.sharedStoreStatus'), { syncPending: false, mirrorHealthy: true });
  state.save.sharedStoreStatus.mirrorHealthy = false;
  apply(2);
  assert.equal(mirror.get('save.sharedStoreStatus').mirrorHealthy, false,
    'in-place health changes also publish on the next reply');
});

test('a collapsed nested path can expand off its previous enumeration slot', (t) => {
  const expansion = { segs: ['economy'], depth: 3 };
  const config = { expandPaths: [expansion] };
  configureDomainMirroring(config);
  t.after(() => configureDomainMirroring({}));
  const state = { economy: { markets: { station_a: { mineral: { price: 5 } } } } };
  const differ = createDomainDiffer();
  differ.diff(state, 0);
  const station = differ.paths.get('economy.markets.station_a');
  assert.ok(station.kids?.has('mineral'));

  configureDomainMirroring({});
  differ.diff(state, 1);
  assert.equal(station.kids, null);

  // Restore through a mutable config rule, with no reset of the original differ.
  expansion.depth = 2;
  configureDomainMirroring(config);
  expansion.depth = 3;
  const tick = station.slot % DOMAIN_ENUM_TICKS === 2 ? 3 : 2;
  const result = differ.diff(state, tick);
  assert.ok(station.kids?.has('mineral'));
  assert.ok(result.updates.some(update => pathIs(update, 'economy', 'markets', 'station_a', 'mineral')));
});

function pathIs(update, ...segs) {
  return update && update.segs.length === segs.length
    && update.segs.every((segment, index) => segment === segs[index]);
}

function nextTickWhere(tick, predicate) {
  let next = tick + 1;
  while (!predicate(next)) next++;
  return next;
}

test('domain node cache preserves live children, structural cadence, and probe parity', (t) => {
  configureDomainMirroring({});
  t.after(() => configureDomainMirroring({}));

  const state = {
    economy: {
      markets: {
        station_a: { price: 10, revision: 0 },
        station_b: { price: 20, revision: 0 },
      },
    },
    fuel: { current: 0, max: 100 },
    survivalDraftPublic: { revision: 0, phase: 'base' },
    run: null,
  };
  const differ = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);

  function applyPass(result, tick) {
    for (const update of result.updates) {
      applyDomainPathUpdate(mirror, update, new WeakSet());
    }
    assert.deepEqual(checker.consume(result.probe).events, [], `probe parity at tick ${tick}`);
    assert.equal(mirror.get('fuel').current, state.fuel.current, `hot fuel at tick ${tick}`);
  }

  applyPass(differ.diff(state, 0), 0);
  const marketsNode = differ.paths.get('economy.markets');
  const stationANode = differ.paths.get('economy.markets.station_a');
  const originalStationBNode = differ.paths.get('economy.markets.station_b');
  assert.ok(marketsNode && stationANode && originalStationBNode,
    'expanded market nodes are created on the first pass');

  const offEnum = (tick) => tick % DOMAIN_ENUM_TICKS !== marketsNode.slot % DOMAIN_ENUM_TICKS;
  const stationAIsDue = (tick) => tick % DOMAIN_ENUM_TICKS === stationANode.slot % DOMAIN_ENUM_TICKS;
  const firstOffEnumTick = nextTickWhere(0, (tick) => offEnum(tick) && stationAIsDue(tick));
  const deleteTick = nextTickWhere(firstOffEnumTick, offEnum);
  const readdTick = nextTickWhere(deleteTick, offEnum);
  const enumTick = nextTickWhere(readdTick, (tick) => !offEnum(tick));
  const runObjectTick = enumTick + 1;
  const runNullTick = runObjectTick + 1;
  const runReplacementTick = runNullTick + 1;
  const finalTick = runReplacementTick + 1;

  for (let tick = 1; tick <= finalTick; tick++) {
    state.fuel.current = tick;
    if (tick === firstOffEnumTick) {
      state.economy.markets.station_a.revision = 1;
      state.survivalDraftPublic = { revision: 1, phase: 'urgent' };
    }
    if (tick === deleteTick) delete state.economy.markets.station_b;
    if (tick === readdTick) state.economy.markets.station_b = { price: 21, revision: 1 };
    if (tick === runObjectTick) {
      state.run = { kind: 'arena', phase: 'active', wave: 1, score: 0 };
    }
    if (tick === runNullTick) state.run = null;
    if (tick === runReplacementTick) {
      state.run = { kind: 'arena', phase: 'draft', wave: 2, score: 4 };
    }
    if (tick === finalTick) state.run = null;

    const result = differ.diff(state, tick);
    applyPass(result, tick);

    if (tick === firstOffEnumTick) {
      assert.ok(result.updates.some((update) => pathIs(
        update, 'economy', 'markets', 'station_a',
      )), 'known market changes are walked between enumerations');
      assert.ok(result.updates.some((update) => pathIs(update, 'survivalDraftPublic')),
        'fresh urgent snapshots bypass the normal cadence');
      assert.equal(mirror.get('survivalDraftPublic').revision, 1);
    }
    if (tick === deleteTick) {
      assert.ok(result.updates.some((update) => update.del
        && pathIs(update, 'economy', 'markets', 'station_b')),
      'known market deletion is emitted before the next enumeration');
      assert.equal(Object.hasOwn(mirror.get('economy').markets, 'station_b'), false);
      assert.equal(differ.paths.has('economy.markets.station_b'), false,
        'deleted child leaves both the path and probe tables');
    }
    if (tick === readdTick) {
      assert.equal(result.updates.some((update) => pathIs(
        update, 'economy', 'markets', 'station_b',
      )), false, 'new market waits for its parent enumeration cadence');
      assert.equal(Object.hasOwn(mirror.get('economy').markets, 'station_b'), false);
    }
    if (tick === enumTick) {
      assert.ok(result.updates.some((update) => pathIs(
        update, 'economy', 'markets', 'station_b',
      )), 'new market is admitted on the enumeration pass');
      assert.deepEqual(mirror.get('economy').markets.station_b,
        state.economy.markets.station_b);
      assert.notEqual(differ.paths.get('economy.markets.station_b'), originalStationBNode,
        'delete and re-add receives a fresh cadence node');
    }
    if (tick === runObjectTick) {
      assert.deepEqual(mirror.get('run'), state.run, 'run object expands and ships its leaves');
    }
    if (tick === runNullTick) {
      assert.equal(mirror.get('run'), null, 'run collapse removes children before shipping null');
    }
    if (tick === runReplacementTick) {
      assert.deepEqual(mirror.get('run'), state.run, 'run reset re-expands with fresh children');
    }
    if (tick === finalTick) assert.equal(mirror.get('run'), null);
  }
});

test('dotted mirrors reuse expanded parent nodes across scheduled collapse and re-add', (t) => {
  configureDomainMirroring({ expandPaths: [{ segs: [], depth: 2 }] });
  t.after(() => configureDomainMirroring({}));

  const makeMissions = () => ({
    active: { questId: 'a', stage: 0 },
    completed: { done: 0 },
    failed: { count: 0 },
  });
  const state = {
    missions: makeMissions(),
    fuel: { current: 0, max: 100 },
  };
  const differ = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);

  function applyPass(result, tick) {
    for (const update of result.updates) {
      applyDomainPathUpdate(mirror, update, new WeakSet());
    }
    assert.deepEqual(checker.consume(result.probe).events, [], `probe parity at tick ${tick}`);
  }

  applyPass(differ.diff(state, 0), 0);
  const missionsNode = differ.paths.get('missions');
  assert.strictEqual(missionsNode.kids.get('active'), differ.paths.get('missions.active'),
    'a dotted root reuses the child created by its expanded parent');

  const enumTick = (tick) => tick % 10 === missionsNode.slot % 10;
  const parentReaddTick = 1 + ((missionsNode.slot - 1) % 10);
  const activeReaddTick = parentReaddTick + 10;
  for (let tick = 1; tick <= activeReaddTick; tick++) {
    state.fuel.current = tick;
    if (tick === 1) state.missions = null;
    if (tick === parentReaddTick) state.missions = makeMissions();
    if (tick === parentReaddTick + 1) delete state.missions.active;
    if (tick === activeReaddTick) {
      state.missions.active = { questId: 'b', stage: 1 };
    }
    const result = differ.diff(state, tick);
    applyPass(result, tick);
    if (tick === parentReaddTick || tick === activeReaddTick) {
      assert.ok(enumTick(tick), 're-add is tested on the parent enumeration slot');
      assert.strictEqual(missionsNode.kids.get('active'), differ.paths.get('missions.active'),
        `parent and dotted root share one node after re-add at tick ${tick}`);
    }
  }
});

test('expanded profiles keep station projections atomic through docking and departure', (t) => {
  configureDomainMirroring({ expandPaths: [{ segs: [], depth: 8 }] });
  t.after(() => configureDomainMirroring({}));
  const helios = 'station_helios';
  const other = 'station_ceres';
  const slipId = 'mass-slip:eco_mass_scale_weight_audit_station_helios:0';
  const paths = ['stationServices', 'factionPresence.servicesByStation', 'economyContracts.massScale.slips'];
  const state = { ui: { docked: false } };
  const differ = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);
  function publish(tick) {
    const result = differ.diff(state, tick);
    for (const update of result.updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    assert.deepEqual(checker.consume(result.probe).events, [], `probe parity at tick ${tick}`);
    const stationUpdates = result.updates.filter(update => paths.includes(update.segs[0]));
    assert.ok(stationUpdates.every(update => update.segs.length === 1));
  }

  publish(0);
  assert.deepEqual(mirror.get(paths[0]), { player: null, stations: {} });
  assert.deepEqual(mirror.get(paths[1]), {});
  assert.deepEqual(mirror.get(paths[2]), {});

  state.ui = { docked: true, dockedStationId: helios };
  state.stationServices = {
    player: { stationId: helios, padIdx: 2,
      jobs: [{ type: 'repair', status: 'active', total: 18, applied: 3, internalJob: true }] },
    stations: { [helios]: { waitingClients: 1, busyCrews: 2, internalYard: true }, [other]: {} },
  };
  state.factionPresence = {
    servicesByStation: { [helios]: { factionId: 'faction_scn', services: ['market'], internalService: true }, [other]: {} },
  };
  state.economyContracts = { massScale: { slips: {
    [slipId]: { slipId, internalSlip: true, filedAtStations: {
      [helios]: { outcome: 'accepted', internalFiling: true }, [other]: { outcome: 'accepted' },
    } },
    unrelated: { slipId: 'unrelated' },
  } } };
  for (let tick = 1; tick <= 10; tick++) publish(tick);
  assert.deepEqual(mirror.get(paths[0]).player.summary, { count: 1,
    head: { type: 'repair', status: 'active', total: 18, applied: 3 },
    hasRepair: true, hasRefuel: false, repairHull: 15, repairArmor: 0 });
  assert.deepEqual(mirror.get(paths[0]).stations, { [helios]: { waitingClients: 1, busyCrews: 2 } });
  assert.deepEqual(mirror.get(paths[1]), { [helios]: { factionId: 'faction_scn', services: ['market'] } });
  assert.deepEqual(mirror.get(paths[2]), { [slipId]: { slipId, filedAtStations: { [helios]: { outcome: 'accepted' } } } });

  state.ui.docked = false;
  for (let tick = 11; tick <= 20; tick++) publish(tick);
  assert.deepEqual(mirror.get(paths[0]), { player: null, stations: {} });
  assert.deepEqual(mirror.get(paths[1]), {});
  assert.equal(mirror.get(paths[2])[slipId].filedAtStations[helios].outcome, 'accepted');
});

test('expanded profiles keep bounded Orchard projections atomic across source replacement', (t) => {
  configureDomainMirroring({ expandPaths: [{ segs: [], depth: 2 }] });
  t.after(() => configureDomainMirroring({}));
  const state = {};
  const differ = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);
  const rawPlanet = () => ({
    active: false,
    ships: { 7: { heat: 0.8, privateAuthority: { nativeHandle: 123 } } },
    orchardForecast: { privateAuthority: { nativeHandle: 456 } },
  });

  for (const [tick, planet] of [[0, undefined], [1, rawPlanet()], [2, null], [60, rawPlanet()]]) {
    state.planet = planet;
    const result = differ.diff(state, tick);
    for (const update of result.updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    assert.deepEqual(checker.consume(result.probe).events, [], `probe parity at tick ${tick}`);
    assert.deepEqual(mirror.get('planet.ships'), {}, 'inactive source cannot expose raw ship authority');
    assert.equal(mirror.get('planet.orchardForecast'), null, 'raw forecast cannot replace derived facts');
  }
});

test('expanded profiles preserve atomic boss presentation and probe parity through absent, live and retired fights', (t) => {
  configureDomainMirroring({ expandPaths: [{ segs: [], depth: 8 }] });
  t.after(() => configureDomainMirroring({}));
  const state = {}, differ = createDomainDiffer({ probe: true });
  const mirror = new Map(), checker = createDomainProbeChecker(mirror);
  const publish = tick => {
    const result = differ.diff(state, tick);
    for (const update of result.updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    assert.deepEqual(checker.consume(result.probe).events, [], `probe parity at tick ${tick}`);
    return result.updates.filter(update => update.segs[0] === 'capitalBossEncounters');
  };
  publish(0);
  assert.deepEqual(mirror.get('capitalBossEncounters'), { fights: {} });
  const fight = { fightId: 'live', encounterId: 'fixture', bossId: 7, targetId: 1, started: true,
    terminal: null, phase: 'windup', clock: 2, plates: [{ id: 9, attached: true, strainTicks: 4, nativeHandle: 123 }],
    cast: { id: 'cast', beatId: 'beat', startedAt: 1, locked: false, shapes: [{ kind: 'circle', radius: 10 }], privateOwner: {} },
    privateNative: { handle: 999 } };
  state.capitalBossEncounters = { fights: { live: fight, inactive: { started: false } }, privateOwner: state };
  const updates = publish(1);
  assert.ok(updates.some(update => update.segs.length === 1), 'the projected root stays on one atomic path');
  const shown = mirror.get('capitalBossEncounters');
  assert.equal(shown.fights.live.phase, 'windup');
  assert.equal(shown.fights.live.plates[0].attached, true);
  assert.equal(shown.fights.live.plates[0].nativeHandle, undefined);
  assert.equal(shown.fights.live.cast.privateOwner, undefined);
  assert.equal(shown.fights.live.privateNative, undefined);
  assert.equal(shown.fights.inactive, undefined);assert.equal(shown.privateOwner, undefined);
  fight.phase = 'active';fight.clock = 3;publish(2);
  assert.equal(shown.fights.live.phase, 'active', 'the next reply carries the current tell');
  assert.equal(shown.fights.live.clock, 3);
  fight.terminal = 'defeated';publish(3);
  assert.deepEqual(shown.fights, {});
  state.capitalBossEncounters = null;publish(4);
  assert.deepEqual(mirror.get('capitalBossEncounters'), { fights: {} });
});
