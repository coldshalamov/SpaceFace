// R018 (stuntWitnesses lookup/rank/alloc/encode sites) — census + parity pins,
// night run 20261219T000100Z. All line numbers are pre-hunk in src/combat/stuntWitnesses.js
// unless a landed hunk is named.
//
// CENSUS (from live producers):
//   Cadence: titles.update (src/systems/titles.js:695) calls observeStuntWitnesses when
//     witnessSweepDue (:30-40): production profile = every tick while a player root is inside
//     its 480-tick window, else every 30 ticks; non-production = every call. _onStuntTrick
//     (:1241) also sweeps once per trick/amendment. sweepStuntWitnesses (:140) early-returns
//     when the journal has no roots, and own.lastTick (:142) dedupes repeats within a tick.
//   lookup-1 witnessTargetsForRoot flightIds.includes (:101): flightIds is threatIds (one id,
//     stuntFlightEvidence.js:132) + needle boundaryIds (two ids, :224) — length <= 3 live.
//     The pool walk stops at 8 tracked targets. A Set would alloc per root to speed a
//     <=3-element scan. STOP-COLD.
//   lookup-2 Object.values(row.targets).some (:242): runs only inside the 2-tick escape
//     completion window (tick-completedTick<=1), targets <= ~8 (MAX_TRACKED_TARGETS),
//     ids <= 3. Cold by construction. STOP-COLD.
//   lookup-3 sampledStuntWitnesses lives.some dead (:261): per trick/amendment event only
//     (titles :1242/:368); victimLives is capped at 8 (titles :1268), observers at 8
//     (LIMITS.witnesses). STOP-COLD; semantics pinned below.
//   lookup-4/5 stuntDossierForNetwork knownNetworks/reportedNetworks .some (:398/:402):
//     called from entityResolver dossiers (:148 faction, :261 station) at UI rate, never
//     per tick. Titles <= 17 rules, incidents <= 240 (titles STUNT_INCIDENT_LIMIT), the
//     network lists are a few ids, and the query keys are already a Set. STOP-COLD;
//     exact string/number key asymmetry pinned below.
//   rank-1 roots.sort (:155): FULL order is observable — every root is processed newest-first
//     and the 16-ray LOS budget is spent in that order, aborting the pass mid-order when
//     starved (:219/:225/:233 returns). No few-winners cut exists. STOP-COLD; reverse/tie
//     order pinned below.
//   rank-2 near.sort (:164): only the first 8 ELIGIBLE profiles are consumed, but eligibility
//     is discovered by profiling in sorted order, so a bounded top-K cannot be exact without
//     profiling; repeated-minimum extraction is O(K*N) with the same candidate
//     materialization and no cheaper at census sizes (in-range candidates of the 4 witness
//     types). STOP-COLD as a rank change; the comparator itself is preserved verbatim by
//     the landed near-entities scratch sort (alloc below).
//   alloc-1 witnessTargetsFor state.entities.values() (:68): already a version-latched
//     scratch list (_witnessTargets, rebuilt only on entityIndexVersion change) and only
//     reached on the index-uncovered fallback pool. STOP-COLD.
//   alloc-2 Object.entries(own.episodes) prune (:145): LANDED as for-in. Recurs every sweep
//     that reaches the prune (any live root), <= 32 episode rows (LIMITS.episodes gate :195).
//     witnessState (:141, called first) forces the bag null-prototype (:38-41), so for-in
//     visits exactly the own enumerable keys in the same own-keys order; the body deletes
//     only the just-visited key and reads no callbacks. Zero pair allocs.
//   alloc-3 j.roots.values() (:150): a bare Map iterator is the minimal traversal; roots
//     list itself stays call-local (scratch reuse would save exactly one fixed array per
//     sweep while the list is consumed across the LOS span). STOP-COLD.
//   alloc-4 losMemo new Map() (:175): <= 16 entries (MAX_LOS_CHECKS_PER_PASS ray budget),
//     in a pass whose cost is the ray casts themselves; the template-string key's collision
//     semantics (observer|target|ignored) are load-bearing for exact memo hits. STOP-COLD.
//   alloc-5 Object.keys(own.episodes) (:195): only on the new-episode path, once per root
//     episode lifetime. STOP-COLD.
//   alloc-2b near {entity,d2} objects (:163): LANDED as one reused entity array
//     (_witnessNearEntities): length=0 then push in-range entities per sweep; the sort
//     recomputes dx*dx+dz*dz per comparison with the verbatim tie path; synchronous
//     emit-free profiling (pure observerProfile/bodyLife) never observes it mid-fill.
//   encode-1 coverageKey JSON.stringify (:505): per witness per send (event rate, <= 8
//     witnesses); the string is PERSISTED in incident.reportSources and compared across
//     sends and save/loads, so wire bytes must stay identical. STOP-COLD; bytes pinned.
//   encode-2 copy JSON.parse(JSON.stringify) (:22): callers are citationEvidence chain
//     (:415), title citations (:484), packet source (:519), reportSent emit (:522) and
//     reportDelivered emit (:560) — all event-rate transfer boundaries. Each copy is
//     independent by design (queued packet vs bus listeners vs persisted citations), and
//     JSON semantics (undefined-valued keys dropped) shape the persisted records. No
//     unchanged payload is encoded twice within one operation: source copy and emit copy
//     cross different boundaries. STOP-COLD; detachment pinned below.
//
// Seam limits: pins drive the LIVE public entries (observeStuntWitnesses,
//   sampledStuntWitnesses, witnessState/witnessPassStats reads, sendWitnessReports,
//   deliverWitnessReports, stuntDossierForNetwork) through the same constraint/release
//   journal flow as test/pq146-narrative.test.mjs. Episode-bag and dossier rows are seeded
//   in restored-save shapes (the shapes witnessState normalizes and the dossier reads);
//   visit counts come only from the file's own witnessPassStats seam and observable key
//   orders. No game boot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { bindStuntEvidence, bodyLife, observeConstraint, observeRelease, journalFor } from '../src/combat/stuntEvidence.js';
import {
  observeStuntWitnesses, sampledStuntWitnesses, witnessState, witnessPassStats,
  stuntDossierForNetwork, sendWitnessReports, deliverWitnessReports,
} from '../src/combat/stuntWitnesses.js';
import { createTitlesSystem } from '../src/systems/titles.js';

function busFor() {
  const handlers = new Map(), events = [];
  return { events, on(k, f) {
    if (!handlers.has(k)) handlers.set(k, new Set());
    handlers.get(k).add(f);
  }, off(k, f) {
    handlers.get(k)?.delete(f);
  }, emit(k, p) {
    events.push({ k, p });
    for (const f of [...handlers.get(k) || []]) f(p);
  } };
}
function hull(id, x, z, extra = {}) {
  return { id, type: 'ship', alive: true, collides: true, radius: 2, mass: 100, hull: 100, hullMax: 100, team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, data: { displayName: `Hull ${id}`, encounterId: 'encounter:1' }, ...extra };
}
function baseScene() {
  const p = hull(0, 0, 0, { team: 0 }), source = hull(1, 20, 0), target = hull(2, 50, 0), witness = hull(3, 20, 50, { factionId: 'faction_free' });
  const state = { tick: 0, simTime: 0, mode: 'flight', playerId: 0, player: {}, entities: new Map([p, source, target, witness].map((e) => [e.id, e])), meta: { seed: 17 }, world: { currentSectorId: 'sector:a' }, settings: { audio: { master: 1 }, accessibility: { captions: true } }, story: { titles: { byId: {} }, titlesSeen: [] } };
  bindStuntEvidence(state);
  const bus = busFor(), titles = createTitlesSystem();
  titles.init({ state, bus });
  return { state, bus, titles, p, source, target, witness };
}
function attachment(owner, target) {
  return { id: `rope:${target.id}`, ownerId: owner.id, owner: { entity: owner }, target: { entity: target }, springState: { lastTension: 5 }, defId: 'grapple' };
}
function driveFlow(s, attachments, lastTick = 12) {
  const { state } = s;
  for (let i = 0; i <= lastTick; i++) {
    state.tick = i;
    state.simTime = i / 60;
    if (i < 6) for (const a of attachments) observeConstraint(a, { x: i, z: 0 }, { x: i + 1, z: 0 }, i, state);
    if (i === 6) for (const a of attachments) observeRelease(a.id, 6, 'player', state);
    observeStuntWitnesses(state);
  }
}
function trickFor(s) {
  const { state, target } = s;
  const root = [...journalFor(state).roots.values()][0], life = bodyLife(target, state);
  return { trickId: 'bolas', name: 'Bolas', actorId: 0, targetId: 2, episodeId: root.id, rootId: root.id, rootTick: root.tick, tick: 12, firstPayoffTick: 12, amendmentDeadline: 192, victimLives: [{ lifeId: life.id, dead: true }], consequence: { killed: true, hullDamage: 100, hullMax: 100 }, causeChain: root.nodes.map((n) => ({ ...n, type: n.kind })), evidenceRevision: 2, sourceName: 'Thrown Hull', targetName: 'Victim Hull' };
}

test('landed prune fuse: stale/corrupt episodes drop, valid and __proto__ rows survive in own-keys order', () => {
  const s = baseScene();
  driveFlow(s, [attachment(s.p, s.source)], 0);
  const rootId = [...journalFor(s.state).roots.keys()][0];
  const own = witnessState(s.state);
  own.episodes[rootId] = { rootId, rootTick: 0, observers: {} };
  own.episodes['2'] = { rootTick: 0 };
  own.episodes['10'] = { rootTick: 5 };
  own.episodes['1'] = { rootTick: -1000 };
  own.episodes.__proto__ = { rootTick: 0 };
  own.episodes.stale = { rootTick: -500 };
  own.episodes.nully = null;
  own.episodes.prim = 7;
  own.episodes.arr = [];
  own.episodes.nan = { rootTick: NaN };
  own.episodes.str = { rootTick: 'x' };
  own.episodes.bare = {};
  s.state.tick = 10;
  observeStuntWitnesses(s.state);
  const survivors = Object.keys(own.episodes);
  assert.equal(survivors[0], '2', 'integer-like keys keep ascending own-keys order');
  assert.equal(survivors[1], '10');
  assert.ok(Object.hasOwn(own.episodes, '__proto__') && own.episodes.__proto__.rootTick === 0, '__proto__ row is an own key on the null-prototype bag');
  assert.ok(survivors.includes(rootId) && survivors.includes('2') && survivors.includes('10'));
  for (const gone of ['1', 'stale', 'nully', 'prim', 'arr', 'nan', 'str', 'bare']) {
    assert.equal(Object.hasOwn(own.episodes, gone), false, `${gone} pruned`);
  }
  // lastTick guard: a stale row inserted later in the same tick survives until the next tick.
  own.episodes.late = { rootTick: -5000 };
  observeStuntWitnesses(s.state);
  assert.ok(Object.hasOwn(own.episodes, 'late'), 'same-tick repeat sweep does not re-prune');
  s.state.tick = 11;
  observeStuntWitnesses(s.state);
  assert.equal(Object.hasOwn(own.episodes, 'late'), false, 'next tick prunes it');
});

test('no journal roots: the sweep returns before pruning (episode bag untouched)', () => {
  const s = baseScene();
  const own = witnessState(s.state);
  own.episodes.stale = { rootTick: -5000 };
  s.state.tick = 10;
  observeStuntWitnesses(s.state);
  assert.ok(Object.hasOwn(own.episodes, 'stale'));
});

test('restored plain-proto episodes bag: cold sweep normalizes prototype, prunes stale, keeps __proto__/integer rows', () => {
  // Derivation (witnessState :37-39): a restored plain-prototype episodes bag must be
  // re-homed onto Object.create(null) via Object.assign during the sweep itself
  // (sweepStuntWitnesses calls witnessState first, :147). The prune test above cannot
  // see a dropped proto check: its bag is born null-prototype on the :36 creation path.
  // Here the bag is seeded JSON-shaped (JSON.parse makes '__proto__' an own key on a
  // plain-proto object) by direct field replacement, bypassing witnessState, so only
  // the cold sweep's normalization can produce a null-prototype bag. Dropping :37
  // leaves the Object.prototype bag in place and fails the prototype asserts below
  // even though the prune/keep key outcomes happen to coincide.
  const s = baseScene();
  driveFlow(s, [attachment(s.p, s.source)], 0);
  const rootId = [...journalFor(s.state).roots.keys()][0];
  s.state.story.titles.stuntWitnessing = {
    version: 1,
    episodes: JSON.parse('{"__proto__":{"rootTick":0},"10":{"rootTick":5},"2":{"rootTick":0},"stale":{"rootTick":-500},"1":{"rootTick":-1000}}'),
    reports: [], lastTick: -1, sequence: 0,
  };
  s.state.tick = 10;
  observeStuntWitnesses(s.state);
  const bag = s.state.story.titles.stuntWitnessing.episodes;
  assert.equal(Object.getPrototypeOf(bag), null, 'cold sweep normalized the plain-proto restored bag (:37-39)');
  assert.ok(Object.hasOwn(bag, '__proto__') && bag.__proto__.rootTick === 0, '__proto__ row survives as an own key');
  assert.equal(Object.hasOwn(bag, 'stale'), false, 'stale row pruned');
  assert.equal(Object.hasOwn(bag, '1'), false, 'expired row pruned');
  assert.deepEqual(Object.keys(bag), ['2', '10', '__proto__', rootId], 'integer-like keys ascending, then __proto__, then the root episode the sweep creates');
  // Behavioral consequence of the null prototype: a '__proto__' write stays an own key
  // instead of replacing the bag's prototype (the :31 read seam the check exists for).
  bag.__proto__ = { rootTick: 99 };
  assert.equal(Object.getPrototypeOf(bag), null);
  assert.ok(Object.hasOwn(bag, '__proto__') && bag.__proto__.rootTick === 99);
});

test('landed near scratch: tied distances order by String(id).localeCompare, profiling capped in that order', () => {
  const build = () => {
    const s = baseScene();
    // All three candidates sit at d2 = 40000 from the player; numeric order would be 9,10,20
    // but String locale order is "10" < "20" < "9".
    s.state.entities.set(9, hull(9, 0, -200));
    s.state.entities.set(10, hull(10, 200, 0));
    s.state.entities.set(20, hull(20, 0, 200));
    driveFlow(s, [attachment(s.p, s.source)]);
    const rootId = [...journalFor(s.state).roots.keys()][0];
    return { s, keys: Object.keys(witnessState(s.state).episodes[rootId].observers) };
  };
  assert.deepEqual(build().keys, ['entity:1', 'entity:2', 'entity:3', 'entity:10', 'entity:20', 'entity:9']);
});

test('near entities scratch: monotonic, prime and prime-to-far sweeps sort by recomputed d2 only', () => {
  // Derivation: entities scratch is length=0+push per sweep, then sorted by recomputed
  // dx*dx+dz*dz with the verbatim tie path. Forgotten clear is killed by prime alone:
  // after monotonic leaves 6 sorted entities, prime ghosts would survive and break it.
  const build = (extras) => {
    const s = baseScene();
    for (const [id, x, z] of extras) s.state.entities.set(id, hull(id, x, z));
    driveFlow(s, [attachment(s.p, s.source)]);
    const rootId = [...journalFor(s.state).roots.keys()][0];
    return Object.keys(witnessState(s.state).episodes[rootId].observers);
  };
  assert.deepEqual(build([[9, 100, 0], [10, 200, 0], [20, 300, 0]]),
    ['entity:1', 'entity:2', 'entity:3', 'entity:9', 'entity:10', 'entity:20']);
  assert.deepEqual(build([[40, 300, 0], [50, 200, 0], [60, 100, 0]]),
    ['entity:1', 'entity:2', 'entity:3', 'entity:60', 'entity:50', 'entity:40'],
    'prime: near extra 60 inserted last sorts first among extras');
  assert.deepEqual(build([[30, 300, 0]]),
    ['entity:1', 'entity:2', 'entity:3', 'entity:30'],
    'prime-to-far shrink: only the far extra survives, no ghost slots');
});

test('roots rank: same-tick roots process id-descending (episodes created root:2 before root:1)', () => {
  // Derivation (sweepStuntWitnesses, current lines): roots are collected from
  // j.roots.values() in Map insertion order (:160-163), sorted b.tick-a.tick ||
  // String(b.id).localeCompare(String(a.id)) (:165), then each episode is created by
  // defineProperty into the null-prototype bag in that loop order (:200/:210). 'root:N'
  // keys are not integer-like, so Object.keys preserves creation order exactly.
  // The live constraint flow cannot mint root:1/root:2 in this fixture: the journal
  // sequence is shared across lives, roots and edges (stuntEvidence.js bodyLife :64
  // takes :1 for the first target, the first root mint :155 takes :2, the player life
  // inside that literal takes :3, its edge node :4, the second target life :5, the
  // second root :6) — so seed restored-shape roots with explicit ids, inserted
  // ascending, where only the sort can overturn the order. Every body sits outside
  // witness range, so no observer is profiled and no LOS ray is spent: both episodes
  // are created (:216 empty-observers continue) instead of a starved pass returning
  // mid-loop (:231/:236/:244) before the second root is ever reached.
  const s = baseScene();
  for (const e of s.state.entities.values()) if (e.id !== 0) e.pos = { x: 10000, z: 10000 };
  const j = journalFor(s.state);
  const mkRoot = (id, sourceId) => ({ id, actorId: 0, sourceId, sourceLife: bodyLife(s.state.entities.get(sourceId), s.state).id, tick: 0, nodes: [], truncated: false });
  j.roots.set('root:1', mkRoot('root:1', 1));
  j.roots.set('root:2', mkRoot('root:2', 2));
  s.state.tick = 0;
  observeStuntWitnesses(s.state);
  assert.deepEqual(Object.keys(witnessState(s.state).episodes), ['root:2', 'root:1']);
});

test('near empty and all-ineligible: episode is created empty, profiles counted honestly', () => {
  const far = baseScene();
  for (const e of far.state.entities.values()) if (e.id !== 0) e.pos = { x: 10000, z: 10000 };
  driveFlow(far, [attachment(far.p, far.source)]);
  const farRoot = [...journalFor(far.state).roots.keys()][0];
  assert.deepEqual(Object.keys(witnessState(far.state).episodes[farRoot].observers), []);
  assert.equal(witnessPassStats.profiles, 0, 'no in-range candidates to profile');

  const jammed = baseScene();
  for (const e of jammed.state.entities.values()) if (e.id !== 0) e.data.sensorsEnabled = false;
  driveFlow(jammed, [attachment(jammed.p, jammed.source)]);
  const jamRoot = [...journalFor(jammed.state).roots.keys()][0];
  assert.deepEqual(Object.keys(witnessState(jammed.state).episodes[jamRoot].observers), []);
  assert.equal(witnessPassStats.profiles, 3, 'source, target and witness are each profiled once and rejected (source/target/witness are the near set)');
});

test('profiles cap: sensor-jammed nearest never consume the 8-observer cap; eligible beyond the 8-nearest are recruited', () => {
  // Derivation (profiling loop :178-182): candidates are profiled in near order until
  // observers.length reaches LIMITS.witnesses (8, :12) — an ineligible profile
  // (observerProfile null, e.g. sensorsEnabled=false :119) does not consume the cap.
  // No earlier scene exceeds 6 candidates, so a mutant that slices nearOrder to the
  // first 8 BEFORE profiling passes them all. Here the 9 nearest candidates are
  // sensor-jammed (base source/target/witness at d2 400/2500/2900 plus six added at
  // 3600..12100), so a pre-profile slice(0,8) recruits nobody, while correct code
  // profiles past all 9 jammed and stops exactly at the 8th eligible observer:
  // witnessPassStats.profiles === 9 + 8 === 17 on the last sweep.
  const s = baseScene();
  for (const e of [s.source, s.target, s.witness]) e.data.sensorsEnabled = false;
  for (let i = 0; i < 6; i++) {
    const jammed = hull(11 + i, 60 + i * 10, 0);
    jammed.data.sensorsEnabled = false;
    s.state.entities.set(jammed.id, jammed);
  }
  for (let i = 0; i < 8; i++) s.state.entities.set(21 + i, hull(21 + i, -250 - i * 10, 0));
  driveFlow(s, [attachment(s.p, s.source)]);
  const rootId = [...journalFor(s.state).roots.keys()][0];
  const keys = Object.keys(witnessState(s.state).episodes[rootId].observers);
  assert.deepEqual(keys, [21, 22, 23, 24, 25, 26, 27, 28].map((id) => `entity:${id}`), 'exactly the 8 eligible observers beyond the 9 jammed nearest, nearest first');
  assert.equal(witnessPassStats.profiles, 17, '9 jammed + 8 eligible profiled before the cap breaks');
});

test('sampled lookup pins: duplicate dead observer life excludes, unrelated dead does not, respawn/removal exclude', () => {
  const s = baseScene();
  driveFlow(s, [attachment(s.p, s.source)]);
  const trick = trickFor(s);
  const observerLife = bodyLife(s.witness, s.state).id;
  const baseline = sampledStuntWitnesses(s.state, trick);
  assert.ok(baseline.some((w) => w.id === 3), 'live witness sampled');

  const duplicateDead = { ...trick, victimLives: [...trick.victimLives, { lifeId: observerLife, dead: true }, { lifeId: observerLife, dead: true }] };
  assert.equal(sampledStuntWitnesses(s.state, duplicateDead).some((w) => w.id === 3), false, 'observer whose own life is listed dead (twice) is excluded');

  const unrelatedDead = { ...trick, victimLives: [...trick.victimLives, { lifeId: 'life:unrelated', dead: true }] };
  assert.ok(sampledStuntWitnesses(s.state, unrelatedDead).some((w) => w.id === 3), 'a dead unrelated life does not trip the gate');

  // Retained-list ownership: mutating a sampled result must not reach the episode rows.
  const ret = sampledStuntWitnesses(s.state, trick);
  const cleanCoverage = { ...ret[0].transferCoverage }, cleanLives = [...ret[0].terminalLives];
  const coverKey = Object.keys(ret[0].transferCoverage)[0];
  ret[0].transferCoverage[coverKey] = 999;
  ret[0].terminalLives.push('bogus');
  ret[0].sourceTicks = 0;
  const again = sampledStuntWitnesses(s.state, trick);
  assert.equal(again[0].sourceTicks, 6);
  assert.deepEqual(again[0].transferCoverage, cleanCoverage);
  assert.deepEqual(again[0].terminalLives, cleanLives);

  const respawn = baseScene();
  driveFlow(respawn, [attachment(respawn.p, respawn.source)]);
  respawn.state.entities.set(3, hull(3, 20, 50, { factionId: 'faction_free' }));
  assert.equal(sampledStuntWitnesses(respawn.state, trickFor(respawn)).some((w) => w.id === 3), false, 'same id, new life: row life gate excludes');

  const removed = baseScene();
  driveFlow(removed, [attachment(removed.p, removed.source)]);
  removed.state.entities.delete(3);
  assert.deepEqual(sampledStuntWitnesses(removed.state, trickFor(removed)), [], 'removed observer entity samples nothing');
});

test('encode pins: retry dedupe, persisted coverageKey bytes, altered/short packets detached from later mutation', () => {
  const s = baseScene();
  s.state.entities.set(8, hull(8, 100, 100, { type: 'station', factionId: 'faction_free' }));
  const sentPayloads = [];
  s.bus.on('stunt:reportSent', (p) => { sentPayloads.push(p); if (p?.source) p.source.sourceTicks = 999; });
  s.bus.on('stunt:reportDelivered', (p) => { if (p?.source) p.source.sourceTicks = 999; });
  driveFlow(s, [attachment(s.p, s.source)]);
  const trick = trickFor(s);
  s.bus.emit('stunt:trickDetected', trick);
  const incident = s.state.story.titles.stuntIncidents[0];
  const own = witnessState(s.state);
  assert.equal(own.reports.length, 1, 'titles send queued one packet to the station');
  const w0 = incident.witnesses.find((w) => w.id === 3);
  assert.ok(w0, 'the factioned witness is among the sampled incident witnesses');
  const expectedKey = JSON.stringify([w0.identity, w0.sourceTicks, w0.transferCoverage, w0.payoffTicks, w0.terminalLives]);
  assert.equal(incident.reportSources[0], expectedKey, 'persisted coverageKey is the exact JSON wire form');
  assert.equal(own.reports[0].source.sourceTicks, w0.sourceTicks, 'bus listener mutation of the emit copy never reached the queue');
  assert.equal(sentPayloads.length, 1);

  sendWitnessReports(s.state, incident, s.bus);
  assert.equal(own.reports.length, 1, 'unchanged retry is deduped by coverageKey');
  assert.equal(own.sequence, 1);

  const packet1CoverageKeys = Object.keys(own.reports[0].source.transferCoverage);
  const droppedKey = packet1CoverageKeys[0];
  delete w0.transferCoverage[droppedKey];
  w0.sourceTicks = 5;
  sendWitnessReports(s.state, incident, s.bus);
  assert.equal(own.reports.length, 2, 'altered coverage queues a second packet');
  assert.equal(own.reports[1].id, 'report:2');
  assert.equal(own.reports[1].source.sourceTicks, 5);
  assert.equal(Object.keys(own.reports[1].source.transferCoverage).length, packet1CoverageKeys.length - 1, 'short packet after long');
  assert.ok(Object.hasOwn(own.reports[0].source.transferCoverage, droppedKey), 'first packet retains the long coverage (detached copy)');

  w0.transferCoverage.bogus = 6;
  assert.equal(Object.hasOwn(own.reports[1].source.transferCoverage, 'bogus'), false, 'later witness mutation does not reach queued packets');

  s.state.tick = 100;
  deliverWitnessReports(s.state, s.bus);
  assert.equal(own.reports.length, 0);
  assert.equal(incident.reports.length, 2);
  assert.equal(incident.visibility, 'reported');
  assert.ok(incident.reports.every((r) => r.source.sourceTicks !== 999), 'delivered emit mutation never reached the incident reports');
  assert.equal(incident.reports[0].source.sourceTicks, 6, 'first delivered report keeps the original long-packet ticks');
});

test('dossier lookup pins: duplicate keys, other networks, and the string/number asymmetry', () => {
  const s = baseScene();
  s.witness.factionId = 'faction_scn';
  s.state.entities.set(8, hull(8, 100, 100, { type: 'station', factionId: 'faction_scn' }));
  driveFlow(s, [attachment(s.p, s.source)]);
  s.bus.emit('stunt:trickDetected', trickFor(s));
  const incident = s.state.story.titles.stuntIncidents[0];
  sendWitnessReports(s.state, incident, s.bus);
  s.state.tick = 100;
  deliverWitnessReports(s.state, s.bus);
  const rap = stuntDossierForNetwork(s.state, 'faction_scn');
  assert.equal(rap.titles[0].title, 'Knotmaker');
  assert.equal(rap.incidents[0].id, incident.id);
  assert.deepEqual(stuntDossierForNetwork(s.state, ['faction_scn', 'faction_scn']), rap, 'duplicate query keys collapse in the key Set');
  assert.equal(stuntDossierForNetwork(s.state, 'faction_dmc'), null);
  assert.equal(stuntDossierForNetwork(s.state, []), null);
  assert.equal(stuntDossierForNetwork(s.state, null), null);

  // Persisted-shape rows: query keys are String()-mapped into a Set, but the stored
  // network lists are compared raw — a numeric stored id never matches.
  const bare = baseScene();
  bare.state.story.titles.byId = { title_x: { titleId: 'title_x', title: 'X Title', trickId: 'bolas', status: 'held', knownNetworks: [42] } };
  bare.state.story.titles.stuntIncidents = [{ id: 'inc:1', trickId: 'bolas', name: 'Bolas', tick: 5, shipName: 'S', reportedNetworks: [43], reports: [] }];
  assert.equal(stuntDossierForNetwork(bare.state, 42), null);
  assert.equal(stuntDossierForNetwork(bare.state, 43), null);
  bare.state.story.titles.byId.title_x.knownNetworks = ['42'];
  bare.state.story.titles.stuntIncidents[0].reportedNetworks = ['43'];
  const hit = stuntDossierForNetwork(bare.state, 42);
  assert.equal(hit.titles[0].title, 'X Title');
  assert.equal(stuntDossierForNetwork(bare.state, '43').incidents[0].id, 'inc:1');
});
