// R033 trial: faction_choir roster/alloc sites. Line numbers below are
// PRE-edit (snapshot .devshots/ember-night/20261219T000100Z/R033/before/);
// landed hunks shift later lines (import+lane consts +5, init +1, relics
// phase comments/lazy builds ~+16, pilgrims +2, sites +5).
//
// Owner/cadence census (choirResonance.update, pre-edit L1728-L1742):
//   _tickSites (flight only, L1730) -> _tickBells (L1731, all modes) ->
//   _shatterCrystal -> _bellHeads -> _tickBlessings (L1734, all modes) ->
//   flight gate (L1737) -> _tickRelics -> _tickSanctuary -> _tickOfferings ->
//   _tickPilgrims -> _tickHeresy. _tickSites is itself gated to sector entry
//   plus CHOIR_SITES.scanGapS=1s (data/factions/choir.js:101, reraiseS 900
//   at :100); shrines 2 + bells 2 + relic 1 per the sole sector table
//   (choir.js:102-126). Bells pulse every pulsePeriodS=6s (choir.js:37);
//   relic pingPeriodS=3s (choir.js:63), alarm latches once ever (L688).
//
// ROSTER _tickRelics LANDED (tests A-C,H): three of the entityList walks
// (outer relics, crack bodies, per-relic _nearestShrine) now read type lanes
// via queryTypes(..., 'list'): payloads (outer), asteroid+wreck+debris
// (crack), station (shrines) — solids/stations inline per relic (round 4).
// Ping/hunt retain the exact entityList walk (round-3 repair): the old
// ship+drone+station choir lane was NOT a superset of the stamped set.
// Every lane loop keeps its original data predicate.
// entityQuery contract (src/core/entityQuery.js:12-23): lanes serve live
// members only in entityList order, and a stale/unpublished index answers
// with the full filtered walk — so no published-index assumption is
// load-bearing (test A pins the fallback counts, test B the fresh gather).
// Data-tagged lanes are refused (entityQuery.js:70-73), which is why the
// lanes are type supersets + the original predicates, not choir tags.
//
// Direction of exactness, by producer census (src-wide):
//   · Outer payload lane exact: carriedRelic only from _tickSites
//     (type payload, no faction stamp).
//   · Crack solids lane exact: the pre-R033 crack predicate enumerated
//     exactly asteroid/wreck/debris (test H: debris cracks, dead rock does
//     not, whatever sits before the winner in the list).
//   · Shrine station lane exact: choirShrine only from _tickSites
//     (type station); the lane still filters on choirShrine, so a nearer
//     non-shrine station decoy cannot win _nearestShrine (test H).
//   · Ping/hunt: NO type lane is provably a superset. faction_choir stamps
//     span ship specs (pilgrims, heretics, choirReliefBerth,
//     eighthBellRuntime) and _tickSites stations — but also fx POIs
//     (world._spawnPOIs spawns type 'fx' with factionId from the POI
//     record; poi_vesta_slag_relay / poi_vesta_resonant_cathedral carry
//     faction_choir), wrecks (uniqueWrecks defs with faction_choir
//     materialize as type 'wreck' with factionId: def.factionId), payloads
//     and other generic data-driven spawns, plus type flips
//     (setEntityType ship->wreck re-keys the type lanes but keeps the
//     faction stamp). ship+drone+station therefore silently dropped fx /
//     wreck / payload / flipped stamps the pre-R033 walk wrote — the
//     stamps are write-only today, but exact-parity orders forbid the
//     silent narrowing, and widening would need a brittle all-types
//     census that drifts with every new type. Simplest exact form: ping
//     and hunt walk state.entityList directly, as before R033 (test A
//     pins an fx-type choir body stamped by the ping).
// Immutable phase: _tickRelics and its callees (_relicMuted, _standing,
// _noteSacrilege/_setStanding) spawn/remove no bodies, and the choir emits
// in this phase (relicCracked/relicPing/relicAlarm/tribute) have no
// subscribers in src at all. Lists are call-local: a re-entrant listener
// builds its own instead of refilling the outer loop's. A body spawned
// after a lane list is built is seen next tick by that lane (test A late
// spawn); ping/hunt read the live list at stamp time. Bodies from
// _tickSites earlier in the same update are seen this tick (test B).
//
// ROSTER _tickBells STOP-COLD (test D): the loop (L622) acts on DEAD bodies —
// a corpse bell's _pulseAt/_bellSpoke rows are pruned when seen (L627) —
// and lane queries never serve the dead (entityQuery.js:12-15), so a lane
// conversion is inexact by the contract's own warning (:15-17): a bell
// dying with its corpse resident (removeEntity without immediate defers
// list removal, coreSystem.js:636-655) would keep a stale throttle/spoke
// row for a recycled id. The >512 clear-all (L630-632) bounds the maps but
// does not restore first-pulse timing parity. Pinned as-is.
//
// ALLOC landed:
//   _tickBells spoke guard deleted (round 4): init-bound _bellSpoke is
//     assumed by every lifecycle path (_clearBellHistory clears it and
//     _pulseAt unguarded; the loop's _pulseAt uses precede any spoke
//     need), so tick-head recreation served only hand-undefined states.
//   _tickBlessings Object.keys (L826): for-in (test E). Every tick, all
//     modes; blessings are <=3 authored kinds (vigil/chorister/sanctum
//     grants L1129-L1143) on a plain JSON bag forced by _obj (L333), so
//     for-in visits exactly the own keys in the same order and deleting
//     the just-visited key is safe. A blessing granted by an
//     expiry listener has until > simTime (grantBlessing L816), so even
//     if visited it is skipped exactly as the snapshot skipped it.
//   _tickPilgrims Set (L1263) + Object.keys(pl.live) (L1271): both gone
//     (test F). Flight-only, every tick, even with zero pilgrims. Live
//     records cap at pilgrimLiveRows=6 (L128, _capKeyed) and pilgrim
//     bodies are the sole-producer _spawnPilgrim gated below
//     pilgrimMaxLive=2 (L102), so the sweep is a <=6x<=2 string scan over
//     the bodies just collected; the sweep loop emits nothing, so the
//     for-in delete-current cannot be re-entered.
//   _tickSites Set: call-local snapshot per scan (round 4; test G pins
//     raise/shrink/down/reraise behavior, not set identity/contents).
//     At most 1 scan/sec + sector entry, <=5 ids; no src reader outside
//     the scan and the gate latched _siteScanAt before any spawn emit.
// Limits: stub tests (A/C) drive _tickRelics on an index-less state, so
// they pin the fallback-walk counts and outcomes; the fresh-index gather
// zero-walk claim is test B on a real sim, mirroring night-r031 A/B.
// Mid-phase listener spawns (no such subscriber exists in src) would be
// seen next tick, not this one — stated, not pinned.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { entityListWalkCount, queryTypes } from '../src/core/entityQuery.js';
import { occupantGenerationOf } from '../src/core/entity.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { choirResonance, ensureChoirState } from '../src/systems/faction_choir.js';
import {
  CHOIR_CARRIED_RELIC, CHOIR_SITES,
} from '../src/data/factions/choir.js';

// Seam (round-2 repair): createSimulation forks each system (Object.create)
// and init() binds bus/helpers/_pulseAt/_bellSpoke on the FORK —
// sim.registry.get('choirResonance') — never on the imported singleton.
// Calling choirResonance._tickX directly therefore ran with undefined
// bus/helpers/maps and threw identically before and after R033 (the lands
// diff never touches those bindings), masking every later assert. A/C
// survive because stubRig binds the singleton by hand; B/D/E/F/G drive sys.
function boot(sectorId = 'sector_choir_fixture', seed = 4242) {
  const bus = createBus();
  const sim = createSimulation({ seed, bus, systems: [choirResonance] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  const origin = sectorId === 'sector_vesta_forge'
    ? sectorGlobalOrigin(sectorId) : { x: 0, z: 0 };
  const player = sim.spawn({
    type: 'ship', team: 0,
    pos: { x: origin.x + 9000, z: origin.z + 9000 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true, data: { name: 'PLAYER' },
  });
  state.playerId = player.id;
  return { sim, state, bus, player, sys: sim.registry.get('choirResonance') };
}

// Index-less stub rig: _tickRelics reads only state + this.bus here, so the
// fallback-walk counts are exact (entityIndexFresh false -> one walk per query).
function stubRig(list, simTime = 100) {
  const events = [];
  const prev = { bus: choirResonance.bus, helpers: choirResonance.helpers, state: choirResonance.state };
  choirResonance.bus = { emit: (t, p) => events.push({ t, p }), on: () => () => {} };
  choirResonance.helpers = { removeEntity: () => {}, spawnEntity: () => null };
  const entities = new Map(list.map((e) => [e.id, e]));
  const state = {
    entityList: list, entities, simTime, tick: 7, playerId: 999,
    mode: 'flight', world: { currentSectorId: 'sector_choir_fixture' }, rng: () => 0.5,
  };
  return {
    state, events, entities,
    restore() {
      choirResonance.bus = prev.bus; choirResonance.helpers = prev.helpers; choirResonance.state = prev.state;
    },
  };
}

const body = (o) => ({ alive: true, vel: { x: 0, z: 0 }, data: {}, ...o });

test('A R033 roster stub: shuffled fallback counts, ping parity incl. shrine stamp, late spawn seen next tick, lazy no-relic tick', () => {
  const shrine = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 60, data: { choirShrine: true } });
  const chorus = body({ id: 2, type: 'ship', factionId: 'faction_choir', pos: { x: 5000, z: 5000 }, radius: 12 });
  const deadChorus = body({ id: 3, type: 'ship', factionId: 'faction_choir', alive: false, pos: { x: 5100, z: 5000 }, radius: 12 });
  const outsider = body({ id: 4, type: 'ship', factionId: 'faction_other', pos: { x: 5200, z: 5000 }, radius: 12 });
  // fx-type choir body (a live POI shape): outside ship+drone+station, so
  // only the retained direct walk stamps it — pins the round-3 exact form.
  const fxChoir = body({ id: 10, type: 'fx', factionId: 'faction_choir', pos: { x: 5300, z: 5000 }, radius: 28 });
  const rock = body({ id: 6, type: 'asteroid', pos: { x: 9000, z: 9000 }, radius: 14 });
  const relic = body({
    id: 5, type: 'payload', pos: { x: CHOIR_CARRIED_RELIC.pingRadius - 100, z: 0 }, radius: 5,
    data: { carriedRelic: true },
  });
  // Shuffled: deliberately not id order — outcomes must match the walk oracle.
  const list = [relic, rock, outsider, chorus, deadChorus, fxChoir, shrine];
  const rig = stubRig(list);
  try {
    const oracle = new Set(list.filter((e) => e.alive !== false && e.factionId === 'faction_choir').map((e) => e.id));
    assert.deepEqual([...oracle].sort((a, b) => a - b), [1, 2, 10],
      'census: choir targets span the shrine station, the chorus ship and an fx POI body');
    const walks = entityListWalkCount();
    choirResonance._tickRelics(rig.state);
    assert.equal(entityListWalkCount() - walks, 3,
      'fallback walks: payloads + solids + stations (ping/hunt are the retained direct entityList walk, not a query walk)');
    assert.equal(chorus.data.relicPing.x, relic.pos.x, 'chorus heard the ping after shuffle');
    assert.ok(shrine.data.relicPing, 'the shrine station itself is stamped, exactly as the full walk did');
    assert.equal(fxChoir.data.relicPing.x, relic.pos.x, 'fx-type choir body stamped by ping (round-3 exact pin)');
    assert.equal(fxChoir.data.relicPing.at, rig.state.simTime, 'fx choir stamp carries the ping time');
    assert.equal(deadChorus.data.relicPing, undefined, 'dead choir body never stamped');
    assert.equal(outsider.data.relicPing, undefined, 'non-choir body never stamped');
    assert.equal(rig.events.filter((e) => e.t === 'choir:relicPing').length, 1);
    assert.equal(rig.events.filter((e) => e.t === 'choir:relicAlarm').length, 0, 'outside shrineRadius: no alarm');

    // Late spawn: a chorus joining after the phase is seen on the next tick.
    const late = body({ id: 7, type: 'ship', factionId: 'faction_choir', pos: { x: 5300, z: 5000 }, radius: 12 });
    list.push(late); rig.entities.set(late.id, late);
    rig.state.simTime += CHOIR_CARRIED_RELIC.pingPeriodS;
    const walks2 = entityListWalkCount();
    choirResonance._tickRelics(rig.state);
    assert.equal(entityListWalkCount() - walks2, 3, 'second ping tick: same three fallback lane walks');
    assert.equal(late.data.relicPing.at, rig.state.simTime, 'late-spawned chorus stamped on the next tick');
    assert.equal(rig.events.filter((e) => e.t === 'choir:relicPing').length, 2);
  } finally { rig.restore(); }

  // No relic in the sector: only the payloads lane is ever queried.
  const rig2 = stubRig([body({ id: 1, type: 'ship', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 12 })]);
  try {
    const walks = entityListWalkCount();
    choirResonance._tickRelics(rig2.state);
    assert.equal(entityListWalkCount() - walks, 1, 'relic-less tick: payloads fallback only, lazy lists never built');
  } finally { rig2.restore(); }
});

test('B R033 roster fresh sim: lane gathers walk nothing, foreign splice falls back with ping parity', () => {
  const { sim, state, sys } = boot();
  try {
    sim.spawn({
      type: 'station', team: 1, factionId: 'faction_choir', pos: { x: 0, z: 0 },
      radius: 60, mass: 1e6, hull: 1e6, hullMax: 1e6, collides: true, data: { choirShrine: true },
    });
    const chorus = sim.spawn({
      type: 'ship', team: 1, factionId: 'faction_choir', pos: { x: 5000, z: 5000 },
      radius: 12, mass: 30, hull: 100, hullMax: 100, collides: true, data: {},
    });
    for (let i = 0; i < 3; i++) {
      sim.spawn({ type: 'asteroid', team: 0, pos: { x: 9000 + i * 100, z: 9000 }, radius: 14, mass: 200, hull: 100, hullMax: 100, collides: true, data: {} });
    }
    const relic = sim.spawn({
      type: 'payload', team: 0, pos: { x: CHOIR_CARRIED_RELIC.pingRadius - 100, z: 0 },
      radius: 5, mass: 4, hull: 10, hullMax: 10, collides: true, data: { carriedRelic: true },
    });
    sim.step(); // warm: the published index reconciles and the first ping fires
    assert.ok(chorus.data.relicPing, 'first tick pings through the lanes');
    assert.deepEqual(queryTypes(state, 'payload', [], 'list').map((e) => e.id), [relic.id],
      'payload lane equals the typed walk on a fresh index');

    relic.data.lastPingAt = null; // due again without hand-advancing simTime
    const walks = entityListWalkCount();
    sys._tickRelics(state);
    assert.equal(entityListWalkCount() - walks, 0, 'fresh published index: every lane gathers, zero list walks');

    // Foreign splice bypasses the upkeep hooks: positions go stale and the
    // affected lanes answer by fallback walk with the same outcome; the
    // ping itself reads the retained direct entityList walk, so parity
    // holds whether or not any lane had to fall back.
    state.entityList.splice(state.entityList.indexOf(chorus), 1);
    state.entityList.push(chorus);
    relic.data.lastPingAt = null;
    const walks2 = entityListWalkCount();
    sys._tickRelics(state);
    assert.ok(entityListWalkCount() - walks2 >= 1, 'stale position after foreign splice: fallback walk(s) answer');
    assert.equal(chorus.data.relicPing.x, relic.pos.x, 'ping parity after splice');
  } finally { sim.dispose(); }
});

test('C R033 roster stub: crack winner skips slow solids, sealed alarm latches once, cracked tribute is lazy', () => {
  const shrine = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 60, data: { choirShrine: true } });
  const slowWreck = body({ id: 8, type: 'wreck', pos: { x: 120, z: 0 }, radius: 20 });
  const fastRock = body({
    id: 9, type: 'asteroid', pos: { x: 90, z: 0 }, radius: 14,
    vel: { x: CHOIR_CARRIED_RELIC.crackImpactSpeed + 20, z: 0 },
  });
  const relic = body({ id: 5, type: 'payload', pos: { x: 100, z: 0 }, radius: 5, data: { carriedRelic: true } });
  const rig = stubRig([slowWreck, relic, fastRock, shrine], 50);
  try {
    const walks = entityListWalkCount();
    choirResonance._tickRelics(rig.state);
    assert.equal(entityListWalkCount() - walks, 3, 'crack tick: payloads + solids + stations, choir never needed');
    assert.equal(relic.data.casingCracked, true, 'slow touching wreck skipped, fast rock cracks the casing');
    assert.equal(rig.events.filter((e) => e.t === 'choir:relicCracked').length, 1);

    // Delivered cracked: tribute lands, solids/choir lanes never build.
    relic.vel = { x: 0, z: 0 };
    relic.pos = { x: CHOIR_CARRIED_RELIC.shrineRadius - 50, z: 0 };
    const walks2 = entityListWalkCount();
    choirResonance._tickRelics(rig.state);
    assert.equal(entityListWalkCount() - walks2, 2, 'tribute tick: payloads + stations only (cracked skips solids)');
    assert.equal(relic.data.tributed, true);
    assert.equal(ensureChoirState(rig.state).tribute.length, 1, 'the shrine keeps the cracked relic');
    assert.equal(ensureChoirState(rig.state).alarms, 0, 'cracked relics never raise the alarm');
  } finally { rig.restore(); }

  const shrine2 = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 60, data: { choirShrine: true } });
  const chorus2 = body({ id: 2, type: 'ship', factionId: 'faction_choir', pos: { x: 5000, z: 5000 }, radius: 12 });
  const sealed = body({
    id: 5, type: 'payload', pos: { x: CHOIR_CARRIED_RELIC.shrineRadius - 50, z: 0 }, radius: 5,
    data: { carriedRelic: true },
  });
  const rig2 = stubRig([chorus2, sealed, shrine2], 60);
  try {
    const walks = entityListWalkCount();
    choirResonance._tickRelics(rig2.state);
    assert.equal(entityListWalkCount() - walks, 3,
      'alarm tick: payloads + solids + stations (ping+hunt retained direct walks are not query walks)');
    assert.ok(chorus2.data.relicPing && chorus2.data.relicHunt, 'chorus pinged, then hunted, in one phase');
    assert.ok(shrine2.data.relicHunt, 'hunt stamps the shrine station too, as the full walk did');
    assert.equal(ensureChoirState(rig2.state).alarms, 1);
    assert.equal(ensureChoirState(rig2.state).sacrilege[0]?.kind, 'sealed_relic');
    choirResonance._tickRelics(rig2.state);
    assert.equal(ensureChoirState(rig2.state).alarms, 1, 'alarmRaised latch: no second alarm on repeat tick');
    assert.equal(rig2.events.filter((e) => e.t === 'choir:relicAlarm').length, 1);
  } finally { rig2.restore(); }
});

test('D R033 roster bells STOP pin: corpse prune happens on the full walk; lanes never serve the dead', () => {
  const { sim, state, bus, sys } = boot();
  try {
    const bell = sim.spawn({
      type: 'ship', team: 1, factionId: 'faction_choir', pos: { x: 0, z: 0 },
      radius: 22, mass: 90, hull: 500, hullMax: 500, collides: true,
      data: { choirBell: true, name: 'Choir Bell' },
    });
    const pulses = [];
    bus.on('choir:bellPulse', (p) => pulses.push(p));
    sim.step();
    assert.equal(pulses.length, 1, 'live bell pulses on the beat');
    assert.ok(sys._pulseAt.has(bell.id) && sys._bellSpoke.has(bell.id),
      'throttle + spoke rows armed for the live bell');

    bell.alive = false; // corpse stays resident in entityList (deferred removal)
    sys._tickBells(state);
    assert.equal(sys._pulseAt.has(bell.id), false, 'corpse seen: throttle row pruned');
    assert.equal(sys._bellSpoke.has(bell.id), false, 'corpse seen: spoke row pruned');
    assert.ok(!queryTypes(state, 'ship', [], 'list').some((e) => e.id === bell.id),
      'STOP derivation: the ship lane cannot serve the corpse, so it cannot prune it');
  } finally { sim.dispose(); }
});

test('E R033 alloc blessings: for-in expiry order, retained rows untouched, listener grant survives, empty stable', () => {
  const { sim, state, bus, sys } = boot();
  try {
    sys.grantBlessing(state, 'vigil', 10);
    sys.grantBlessing(state, 'chorister', 10);
    sys.grantBlessing(state, 'sanctum', 100);
    const vigilRow = ensureChoirState(state).blessings.vigil;
    const sanctumRow = ensureChoirState(state).blessings.sanctum;
    assert.deepEqual(Object.keys(ensureChoirState(state).blessings), ['vigil', 'chorister', 'sanctum'],
      'census: the three authored blessing kinds');

    const ended = [];
    let regranted = false;
    bus.on('choir:blessingEnded', (p) => {
      ended.push(p.kind);
      if (!regranted) { regranted = true; sys.grantBlessing(state, 'chorister', 50); }
    });
    state.simTime = 11;
    sys._tickBlessings(state);
    assert.deepEqual(ended, ['vigil'], 'vigil expires; the listener-granted chorister row is read fresh and survives');
    const bag = ensureChoirState(state).blessings;
    assert.deepEqual(Object.keys(bag), ['chorister', 'sanctum'], 'expired deleted, fresh grant kept in place');
    assert.equal(bag.sanctum, sanctumRow, 'surviving row identity retained across the tick');
    assert.equal(vigilRow.until, 10, 'retained pre-tick row object is never mutated by deletion');

    sys._tickBlessings(state);
    assert.deepEqual(ended, ['vigil'], 'repeat tick expires nothing twice');
    state.simTime = 101;
    sys._tickBlessings(state);
    assert.deepEqual(ended, ['vigil', 'chorister', 'sanctum'], 'both remaining rows expire in bag order');
    assert.deepEqual(Object.keys(ensureChoirState(state).blessings), [], 'bag empties');
    sys._tickBlessings(state);
    assert.equal(ended.length, 3, 'empty bag is a no-op');
  } finally { sim.dispose(); }
});

test('F R033 alloc pilgrims + bell-spoke: sweep keeps present records by identity, shrinks/recycles/re-enters; first pulse spoke once', () => {
  const { sim, state, sys } = boot();
  try {
    const shrineA = sim.spawn({
      type: 'station', team: 1, factionId: 'faction_choir', pos: { x: 0, z: 0 },
      radius: 60, mass: 1e6, hull: 1e6, hullMax: 1e6, collides: true, data: { choirShrine: true, shrineId: 'a' },
    });
    const shrineB = sim.spawn({
      type: 'station', team: 1, factionId: 'faction_choir', pos: { x: 5000, z: 0 },
      radius: 60, mass: 1e6, hull: 1e6, hullMax: 1e6, collides: true, data: { choirShrine: true, shrineId: 'b' },
    });
    const pilgrim = sim.spawn({
      type: 'ship', team: 2, factionId: 'faction_choir', pos: { x: 200, z: 0 },
      radius: 12, mass: 24, hull: 100, hullMax: 100, collides: true,
      data: {
        choirPilgrim: true, pilgrimName: 'PILGRIM · LAUDS',
        pilgrimDestId: shrineB.id, pilgrimDestGen: occupantGenerationOf(shrineB), pilgrimDestKey: 'b',
      },
    });
    const pl = ensureChoirState(state).pilgrims;
    pl.sectorId = 'sector_choir_fixture'; // avoid the sector-reset wipe on first call
    pl.sent = 3; // park the spawner at pilgrimSentPerSector (faction_choir.js rites)
    pl.nextSpawnAt = 1e9;
    const key = `${pilgrim.id}:${occupantGenerationOf(pilgrim) ?? 'x'}`;
    const presentRec = { escortT: 3, name: 'PILGRIM · LAUDS', requested: false, paid: false };
    pl.live[key] = presentRec;
    pl.live['9999:x'] = { escortT: 1, name: 'GHOST', requested: false, paid: false };
    pl.live[`${pilgrim.id}:stale-gen`] = { escortT: 2, name: 'STALE', requested: false, paid: false };

    sys._tickPilgrims(state, 1 / 60);
    assert.equal(pl.live[key], presentRec, 'present pilgrim record retained by identity');
    assert.equal(presentRec.escortT, 3, 'retained record fields untouched by the sweep');
    assert.equal(pl.live['9999:x'], undefined, 'absent-key record swept');
    assert.equal(pl.live[`${pilgrim.id}:stale-gen`], undefined, 'recycled-generation record swept');
    assert.equal(Object.keys(pl.live).length, 1, 'census: one live record for one live pilgrim');

    pilgrim.alive = false;
    sys._tickPilgrims(state, 1 / 60);
    assert.deepEqual(Object.keys(pl.live), [], 'shrink to empty: dead pilgrim record swept, next tick spawns nothing (parked)');

    const pilgrim2 = sim.spawn({
      type: 'ship', team: 2, factionId: 'faction_choir', pos: { x: 300, z: 0 },
      radius: 12, mass: 24, hull: 100, hullMax: 100, collides: true,
      data: {
        choirPilgrim: true, pilgrimName: 'PILGRIM · PRIME',
        pilgrimDestId: shrineB.id, pilgrimDestGen: occupantGenerationOf(shrineB), pilgrimDestKey: 'b',
      },
    });
    sys._tickPilgrims(state, 1 / 60);
    const key2 = `${pilgrim2.id}:${occupantGenerationOf(pilgrim2) ?? 'x'}`;
    assert.ok(pl.live[key2], 're-entered pilgrim gets a fresh live record');
    assert.equal(shrineA.data.choirShrine, true);

    // Bell-spoke: init-bound retained set; first pulse speaks once.
    const bell = sim.spawn({
      type: 'ship', team: 1, factionId: 'faction_choir', pos: { x: -5000, z: -5000 },
      radius: 22, mass: 90, hull: 500, hullMax: 500, collides: true, data: { choirBell: true },
    });
    sys._tickBells(state);
    const spoke1 = sys._bellSpoke;
    assert.ok(spoke1 instanceof Set && spoke1.has(bell.id), 'first pulse spoke once');
    sys._tickBells(state);
    assert.equal(sys._bellSpoke, spoke1, 'same set retained across ticks');
  } finally { sim.dispose(); }
});

test('G R033 alloc sites: snapshot scan across raise/shrink/down-latch/reraise', () => {
  const { sim, state, bus, sys } = boot('sector_vesta_forge');
  try {
    const liveCount = (pred) => state.entityList.filter((e) => e && e.alive !== false && pred(e)).length;
    sim.runTicks(3);
    const table = CHOIR_SITES.sectors.sector_vesta_forge;
    assert.equal(liveCount((e) => e.data?.choirShrine === true), table.shrines.length, 'census: 2 shrines raised');
    assert.equal(liveCount((e) => e.data?.choirBell === true), table.bells.length, 'census: 2 bells raised');
    assert.equal(liveCount((e) => e.data?.carriedRelic === true), table.relics.length, 'census: 1 relic raised');

    // forceScan must latch the FORK's gate (sys._siteScanAt): the singleton's
    // stamps are never read by the stepped fork, so scans were never due.
    const forceScan = () => { sys._siteScanAt = state.simTime - CHOIR_SITES.scanGapS - 1; sim.step(); };
    forceScan();

    // Shrink: a removed shrine (no down latch) is re-raised on the next scan.
    const shrine = state.entityList.find((e) => e.alive !== false && e.data?.choirShrine === true);
    const shrineId = shrine.data.choirSiteId;
    sim.helpers.removeEntity(shrine.id, { reason: 'test' });
    forceScan();
    assert.ok(liveCount((e) => e.data?.choirSiteId === shrineId) === 1, 'removed shrine re-raised next scan');

    // Down latch: a slain bell is not re-raised inside the re-raise window.
    const bell = state.entityList.find((e) => e.alive !== false && e.data?.choirBell === true);
    const bellId = bell.data.choirSiteId;
    bell.alive = false;
    bus.emit('entity:killed', { id: bell.id, killerId: null, factionId: 'faction_choir', pos: bell.pos });
    sim.helpers.removeEntity(bell.id, { reason: 'test' });
    const down = ensureChoirState(state).sites.down[bellId];
    assert.ok(down > state.simTime, 'the fall is booked');
    forceScan();
    assert.equal(liveCount((e) => e.data?.choirSiteId === bellId), 0, 'down bell not re-raised inside the window');

    state.simTime = down + 1;
    forceScan();
    assert.equal(liveCount((e) => e.data?.choirSiteId === bellId), 1, 'bell re-raised after the window');
  } finally { sim.dispose(); }
});

test('H R033 round-3 cheap pins: fast debris cracks, dead fast rock excluded, decoy station loses _nearestShrine (fx ping pin is in A)', () => {
  // Debris is a crack solid (the lane is the pre-R033 predicate): a slow
  // touching rock ahead of the winner is skipped, the fast debris cracks.
  const shrine1 = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 60, data: { choirShrine: true } });
  const slowRock = body({ id: 8, type: 'asteroid', pos: { x: 3010, z: 0 }, radius: 14 });
  const fastDebris = body({
    id: 9, type: 'debris', pos: { x: 3020, z: 0 }, radius: 20,
    vel: { x: CHOIR_CARRIED_RELIC.crackImpactSpeed + 20, z: 0 },
  });
  const relic1 = body({ id: 5, type: 'payload', pos: { x: 3000, z: 0 }, radius: 5, data: { carriedRelic: true } });
  const rig1 = stubRig([slowRock, fastDebris, relic1, shrine1], 50);
  try {
    choirResonance._tickRelics(rig1.state);
    assert.equal(relic1.data.casingCracked, true, 'fast debris wins the crack (slow touching rock skipped)');
    assert.equal(rig1.events.filter((e) => e.t === 'choir:relicCracked').length, 1);
  } finally { rig1.restore(); }

  // A dead fast rock never cracks, even with a live slow solid touching.
  const shrine2 = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 0, z: 0 }, radius: 60, data: { choirShrine: true } });
  const deadFastRock = body({
    id: 9, type: 'asteroid', alive: false, pos: { x: 3020, z: 0 }, radius: 20,
    vel: { x: CHOIR_CARRIED_RELIC.crackImpactSpeed + 20, z: 0 },
  });
  const liveSlowDebris = body({ id: 11, type: 'debris', pos: { x: 3010, z: 0 }, radius: 14 });
  const relic2 = body({ id: 5, type: 'payload', pos: { x: 3000, z: 0 }, radius: 5, data: { carriedRelic: true } });
  const rig2 = stubRig([deadFastRock, liveSlowDebris, relic2, shrine2], 60);
  try {
    choirResonance._tickRelics(rig2.state);
    assert.notEqual(relic2.data.casingCracked, true, 'dead fast rock excluded from the crack');
    assert.equal(rig2.events.filter((e) => e.t === 'choir:relicCracked').length, 0);
  } finally { rig2.restore(); }

  // The station lane serves the decoy, but _nearestShrine's choirShrine
  // predicate still wins: nearer non-shrine station does not become shrine.
  const shrine3 = body({ id: 1, type: 'station', factionId: 'faction_choir', pos: { x: 500, z: 0 }, radius: 60, data: { choirShrine: true } });
  const decoy = body({ id: 2, type: 'station', pos: { x: 10, z: 0 }, radius: 60 });
  const rig3 = stubRig([decoy, shrine3], 70);
  try {
    const lane = queryTypes(rig3.state, 'station', [], 'list');
    assert.deepEqual(lane.map((e) => e.id), [2, 1], 'station lane includes the nearer decoy in list order');
    assert.equal(choirResonance._nearestShrine(rig3.state, { x: 0, z: 0 }, lane), shrine3,
      'decoy non-shrine station nearer than the shrine does not win _nearestShrine');
    assert.equal(choirResonance._nearestShrine(rig3.state, { x: 0, z: 0 }), shrine3,
      'default-walk _nearestShrine also returns the shrine, not the decoy');
  } finally { rig3.restore(); }
});
