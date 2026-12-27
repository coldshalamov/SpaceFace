// X13 — save identity recovery: migration -> physics validation -> stunt remap.
//
// Trace (live path): readSaveVersion refuses future versions before any write
// (saveWorker.js:220); preflightSaveImport runs validatePhysicsSavePayload, a
// pure read-only gate (no assignment to the payload anywhere in
// physicsSaveValidation.js); load lanes clonePlain the parsed envelope before
// runMigrations (saveSystem.js:2285,2321; legacyFlight.js:18 migrates a fresh
// parse whose text is retained verbatim); stuntGrammar.deserialize clones raw
// before remapStuntReferences (stuntGrammar.js:128,130,131,134) and mutates
// live records only in resumeBodyReferences by design. So no refusal path
// writes into source data at base — pinned below as exact outcomes.
//
// Lookup fixes (accepted/rejected outcomes unchanged):
//  - physicsSaveValidation: per-key `allowed.includes(k)` scans become Sets
//    built once per validate call (R191). includes-vs-has on plain strings is
//    not externally countable, so this is pinned by exact verdicts, not counts.
//  - migrations.runMigrations: `MIGRATIONS.find` per step (1+2+...+7=28
//    `from` reads per full run) becomes one per-call Map built with one read
//    per step, first-match wins exactly as find (R352). Counted below.
//  - stuntSaveReferences: `remap.has(String(id)) ? remap.get(String(id))`
//    computed String(id) twice per hit; now once, has() guard kept so a
//    stored undefined still counts as a hit exactly as base (R390). Counted
//    below via toString() probes (base: 2 per hit; fixed: 1).
//  - newGamePlus (R233): NO_CHANGE. The Object.keys().sort() sites define
//    observable output order (grudge/title/flag carry order, keepsake order),
//    so the rank recipe does not apply; shouldGrantKeepsake's includes is a
//    single-decision scan where a Set would allocate per ship per call.
//    Purity (no input writes) and duplicate/missing-ref outcomes pinned below.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { validatePhysicsSavePayload } from '../src/save/physicsSaveValidation.js';
import {
  CURRENT_VERSION, MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION, runMigrations,
} from '../src/save/migrations.js';
import { readSaveVersion } from '../src/save/saveWorker.js';
import { remapStuntReferences } from '../src/combat/stuntSaveReferences.js';
import {
  buildNewGamePlusCandidate, buildNewGamePlusOverlay, shouldGrantKeepsake,
} from '../src/core/newGamePlus.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

// --- physics validation ----------------------------------------------------
// Minimal schema-5 payload passing every gate before the verdict under
// test, in validatePhysicsSavePayload order: top-level allowlist :56,
// header :57-58, body/attachment counts :61/:94-95, body rows :69-77,
// attachment identity :104-106 and state :115-118. Body rows must carry
// sleepAllowed/sourceLife explicitly (null passes :71-72; the exporter
// always writes them, bodySave.js:61-62) — omitting them fails
// physics_save_body_state before any count/identity verdict is reached.
// Fields the gate treats as optional when undefined (entityType,
// stableKey, isPlayer, tumble, massScale, contactEpisode, floor) stay out.
function physicsGood() {
  const row = () => ({
    x: 1, z: 2, vx: 0, vz: 0, yaw: 0, wy: 0, sleeping: false,
    sleepAllowed: null, sourceLife: null,
  });
  return {
    schema: 5, backend: 'rapier-dynamic', tick: 3, accumulator: 0,
    frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0,
    bodyOrder: ['1', '2'], bodies: { '1': row(), '2': row() },
    attachmentOrder: ['a1'],
    attachments: {
      a1: {
        attachmentId: 'a1', defId: 'rigid_latch', ownerId: '1', targetId: '2',
        sourceSocketId: null, targetSocketId: null,
        sourceAnchorLocal: null, targetAnchorLocal: null,
        restLength: 0, break: {}, spring: {}, forceScale: 1,
        reelRevision: 0, springState: null, tick: 3,
      },
    },
  };
}

test('physics: valid schema-5 accepts; null and schema-4 accept as legacy (base verdicts)', () => {
  // :121 schema-5 full pass; :12 null; :45-50 schema!==5 legacy accept.
  assert.deepEqual(validatePhysicsSavePayload(physicsGood()), { ok: true, legacy: false });
  assert.deepEqual(validatePhysicsSavePayload(null), { ok: true, legacy: true });
  assert.deepEqual(
    validatePhysicsSavePayload({ schema: 4, bodies: { 1: {} } }),
    { ok: true, legacy: true },
  );
});

test('physics: duplicate body/attachment order ids reject with the base count reasons', () => {
  // :61 keys===length holds (2) but Set size 1 !== 2 -> physics_save_count.
  const dupBody = physicsGood();
  dupBody.bodyOrder[1] = '1';
  assert.deepEqual(validatePhysicsSavePayload(dupBody), { ok: false, reason: 'physics_save_count' });
  // :94-95 same count shape for attachments (after the body loop).
  const dupAttach = physicsGood();
  dupAttach.attachmentOrder = ['a1', 'a1'];
  dupAttach.attachments.a2 = { ...dupAttach.attachments.a1, attachmentId: 'a2' };
  assert.deepEqual(
    validatePhysicsSavePayload(dupAttach),
    { ok: false, reason: 'physics_save_attachment_count' },
  );
});

test('physics: attachment referencing a missing body rejects (base attachment_identity)', () => {
  // :106 Object.hasOwn(bodies, row.targetId) fails for '9' -> attachment_identity.
  const missing = physicsGood();
  missing.attachments.a1.targetId = '9';
  assert.deepEqual(
    validatePhysicsSavePayload(missing),
    { ok: false, reason: 'physics_save_attachment_identity' },
  );
});

test('physics: validation never writes — rejecting and accepting verdicts leave payload byte-identical', () => {
  const bad = physicsGood();
  bad.bodyOrder[1] = '1';
  const badBefore = JSON.stringify(bad);
  assert.equal(validatePhysicsSavePayload(bad).ok, false);
  assert.equal(JSON.stringify(bad), badBefore, 'failed validation left the source untouched');
  const good = physicsGood();
  const goodBefore = JSON.stringify(good);
  assert.equal(validatePhysicsSavePayload(good).ok, true);
  assert.equal(JSON.stringify(good), goodBefore, 'accepted validation also writes nothing');
});

// --- migrations --------------------------------------------------------------
// Minimal v26-shaped data. Each expected value derives from one step:
// v26ToV27 strips kind==='swarm_weapon_level' receipts (both modifier lists);
// v27ToV28 swaps mod_triad_mount->mod_twin_mount in fittings, inventory
// (each duplicate occurrence, no dedupe) and entity fittings; v28ToV29 /
// v29ToV30 / v31ToV32 no-op with no player.pilot (hasOwn guards);
// v30ToV31 adds player.practiceYard={best:{}}; v32ToV33 adds
// barkDirector=null and runIds = max-observed+1 per reference kind scanned
// (claim_N/mi_N in strings, lineageId, fieldRockLife, fieldRockOrigin.life).
function syntheticOld() {
  return {
    run: { modifiers: [{ kind: 'swarm_weapon_level' }, { kind: 'other' }] },
    player: {
      ownedShips: [{ fittings: ['mod_triad_mount', 'mod_engine_ion_m'] }],
      moduleInventory: [{ defId: 'mod_triad_mount' }, { defId: 'mod_triad_mount' }],
    },
    entities: { player: { data: { fittings: ['mod_triad_mount'] } } },
    notes: [
      { text: 'claim_7 mi_41' }, { lineageId: 5 },
      { fieldRockLife: 9 }, { fieldRockOrigin: { life: 3 } },
    ],
  };
}

test('migration: supported old fixture v26 migrates accepted with exact carried values', () => {
  const envelope = JSON.parse(readFileSync(
    new URL('./fixtures/save-migrations/v26.json', import.meta.url), 'utf8',
  ));
  assert.equal(envelope.version, 26);
  const data = clone(envelope.data);
  assert.equal(runMigrations(data, envelope.version), true);
  // v30ToV31 (player exists, practiceYard absent) and v32ToV33 (barkDirector
  // absent; raw fixture text contains no claim_/mi_/lineageId/rootAttackId/
  // fieldRockLife/fieldRockOrigin, so runIds stays at the {1,1,'1',1} floor).
  assert.deepEqual(data.player.practiceYard, { best: {} });
  assert.equal(data.barkDirector, null);
  assert.deepEqual(data.runIds, { claim: 1, lineage: 1, module: '1', rock: 1 });
  assert.equal(Object.hasOwn(data.player, 'pilot'), false, 'pilot-less v26 record stays pilot-less');
  // No migration step touches data.physics: schema-4 payload still passes the
  // physics gate as legacy after the walk (migration -> validation).
  assert.deepEqual(
    validatePhysicsSavePayload(data.physics),
    { ok: true, legacy: true },
  );
});

test('migration: synthetic v26 data lands each step\'s exact output, duplicates swapped per occurrence', () => {
  const data = syntheticOld();
  assert.equal(runMigrations(data, OLDEST_SUPPORTED_SAVE_VERSION), true);
  assert.deepEqual(data.run.modifiers, [{ kind: 'other' }]);
  assert.deepEqual(data.player.ownedShips[0].fittings, ['mod_twin_mount', 'mod_engine_ion_m']);
  assert.deepEqual(
    data.player.moduleInventory,
    [{ defId: 'mod_twin_mount', stationGear: true }, { defId: 'mod_twin_mount', stationGear: true }],
    'duplicate triad spares each swap; migration does not dedupe',
  );
  assert.deepEqual(data.player.gearCollection, ['mod_twin_mount', 'mod_engine_ion_m'],
    'v41 registers each catalog entitlement once across fitted and spare instances');
  assert.deepEqual(data.entities.player.data.fittings, ['mod_twin_mount']);
  assert.deepEqual(data.player.practiceYard, { best: {} });
  assert.equal(data.barkDirector, null);
  // claim_7->8, mi_41->'42', lineageId 5->6, max(fieldRockLife 9, origin 3)->10.
  assert.deepEqual(data.runIds, { claim: 8, lineage: 6, module: '42', rock: 10 });
  assert.deepEqual(data.notes, syntheticOld().notes, 'scanned references are read, not rewritten');
});

test('migration: future version refused with no writes; version reader names newer_version', () => {
  // runMigrations: while loop never runs for fromVer>CURRENT, returns false
  // (migrations.js:107); cinderglass gate before it is read-only.
  const data = syntheticOld();
  const before = clone(data);
  assert.equal(runMigrations(data, CURRENT_VERSION + 1), false);
  assert.deepEqual(data, before, 'future-version refusal wrote nothing');
  // saveWorker.js:220 version>current -> newer_version; :223 below floor ->
  // older_version. Both refuse before migrations run at every live caller.
  assert.deepEqual(readSaveVersion(CURRENT_VERSION + 1), { ok: false, reason: 'newer_version' });
  assert.deepEqual(
    readSaveVersion(OLDEST_SUPPORTED_SAVE_VERSION - 1),
    { ok: false, reason: 'older_version' },
  );
});

test('migration: cinderglass gate refuses before any step writes (failed validation leaves source identical)', () => {
  // migrations.js:93 gate runs first; only then do steps mutate. Bad phase
  // fails persistence.js:35 -> 'cinderglass_invalid_save' -> false.
  const data = syntheticOld();
  data.world = { cinderglassJob: { version: 1, phase: 'nope', custody: 'carried' } };
  const before = clone(data);
  assert.equal(runMigrations(data, OLDEST_SUPPORTED_SAVE_VERSION), false);
  assert.deepEqual(data, before, 'no step ran: triad fitting and swarm receipt untouched');
});

test('migration: retry after refusal on a fresh candidate equals the fresh attempt exactly', () => {
  const refused = syntheticOld();
  assert.equal(runMigrations(refused, CURRENT_VERSION + 1), false);
  assert.deepEqual(refused, syntheticOld(), 'refused candidate carries no partial state');
  const first = syntheticOld();
  assert.equal(runMigrations(first, OLDEST_SUPPORTED_SAVE_VERSION), true);
  const second = syntheticOld();
  assert.equal(runMigrations(second, OLDEST_SUPPORTED_SAVE_VERSION), true);
  assert.deepEqual(second, first, 'two fresh attempts land byte-identical');
  // Cinderglass refusal retry: fix the job on a fresh clone, chain succeeds.
  const badFixed = syntheticOld();
  badFixed.world = { cinderglassJob: { version: 1, phase: 'nope', custody: 'carried' } };
  assert.equal(runMigrations(clone(badFixed), OLDEST_SUPPORTED_SAVE_VERSION), false);
  const fixed = clone(badFixed);
  // Minimal passing job per persistence.js:34-35: version 1, phase/custody in
  // the definition tables ('offer'/'carried' are PHASES.OFFER / CUSTODY.CARRIED
  // in definition.js:147,158).
  fixed.world.cinderglassJob = { version: 1, phase: 'offer', custody: 'carried' };
  assert.equal(runMigrations(fixed, OLDEST_SUPPORTED_SAVE_VERSION), true);
});

test('migration: step index built once per run — one from-read per step, not find-per-step', () => {
  // Base MIGRATIONS.find per step reads .from 1+2+3+4+5+6+7=28 times over a
  // full v26 run; the per-call Map reads each .from once (7). Getter probes
  // make the reads directly countable; first-match semantics preserved.
  const original = MIGRATIONS.slice();
  let reads = 0;
  const wrapped = original.map((m) => ({
    get from() { reads++; return m.from; }, to: m.to, fn: m.fn,
  }));
  MIGRATIONS.splice(0, MIGRATIONS.length, ...wrapped);
  try {
    const data = syntheticOld();
    assert.equal(runMigrations(data, OLDEST_SUPPORTED_SAVE_VERSION), true);
    assert.equal(reads, MIGRATIONS.length, 'one from-read per step to build the index');
  } finally {
    MIGRATIONS.splice(0, MIGRATIONS.length, ...original);
  }
});

// --- stunt reference remap ---------------------------------------------------
// Base outcomes per stuntSaveReferences.js: IDS scalars remap via
// String(value) key (numeric 7 hits '7'); unmapped refs stay byte-identical;
// LISTS map element-wise (duplicates preserved, entity: fallthrough via
// mappedIdentity); only identity/speakerIdentity strings take the entity:
// path; other strings stay; nested objects traverse via the stack; an
// 'entity:N' KEY renames to the mapped identity (lines 24-25).
test('stunt remap: hits, missing refs, duplicates and key rename land exactly as base', () => {
  const remap = new Map([['7', 70]]);
  const at = {
    entityId: '7', actorId: '404', ownerId: 7,
    witnessIds: ['7', '7', '404'],
    threatIds: ['entity:7', 'entity:404'],
    identity: 'entity:7', speakerIdentity: 'entity:404', speakerId: '7',
    plain: 'entity:7',
    nested: { entityId: '7', deep: { targetId: '404' } },
    'entity:7': 'keyed',
  };
  assert.equal(remapStuntReferences(at, remap), at, 'returns the mutated candidate, as base');
  assert.equal(at.entityId, 70);
  assert.equal(at.actorId, '404', 'missing reference unchanged');
  assert.equal(at.ownerId, 70, 'numeric id keys via String(value)');
  assert.deepEqual(at.witnessIds, [70, 70, '404'], 'duplicates preserved; missing stays');
  assert.deepEqual(at.threatIds, ['entity:70', 'entity:404']);
  assert.equal(at.identity, 'entity:70');
  assert.equal(at.speakerIdentity, 'entity:404');
  assert.equal(at.speakerId, 70);
  assert.equal(at.plain, 'entity:7', 'non-identity string key never takes the entity: path');
  assert.equal(at.nested.entityId, 70, 'nested object traversed');
  assert.equal(at.nested.deep.targetId, '404');
  assert.equal(at['entity:70'], 'keyed', 'entity: key renamed to mapped identity');
  assert.equal(Object.hasOwn(at, 'entity:7'), false);
});

test('stunt remap: String(id) computed once per hit, not twice (counted probes)', () => {
  // Base: has(String(id)) ? get(String(id)) evaluates String() twice on every
  // hit (scalar and list paths). Fixed: once. Misses pay one String() either
  // way. toString counters make the evaluations directly observable.
  const counted = (s) => ({ n: 0, toString() { this.n++; return s; } });
  const scalarHit = counted('7');
  const listHit = counted('7');
  const listMiss = counted('404');
  const row = { entityId: scalarHit, witnessIds: [listHit, listMiss] };
  remapStuntReferences(row, new Map([['7', 70]]));
  assert.equal(row.entityId, 70);
  assert.equal(row.witnessIds[0], 70);
  assert.equal(row.witnessIds[1], listMiss, 'missed object element passes through unchanged');
  assert.equal(scalarHit.n, 1, 'scalar hit: one String() (base: two)');
  assert.equal(listHit.n, 1, 'list hit: one String() (base: two)');
  assert.equal(listMiss.n, 1, 'list miss: one String() as base');
});

// --- new game plus (R233 NO_CHANGE, outcomes pinned) ---------------------------
// Candidate inputs derive from newGamePlus.js: ownedKeepsakeOptions dedupes
// via Set and drops defIds missing from ITEM_BY_ID (:275-282);
// unresolvedHunterGrudges skips ace ids aceById cannot resolve (:305) and
// keeps fled+undefeated records (:306) with clamped counters (:309-311).
function ngpData() {
  return {
    player: {
      activeShipIndex: 0,
      moduleInventory: [
        { instanceId: 'a', defId: 'unique_veil_cutter' },
        { instanceId: 'b', defId: 'unique_veil_cutter' },
        { instanceId: 'c', defId: 'mod_does_not_exist' },
      ],
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
    },
    story: {
      endgameChoice: 'E', endgameResolved: true,
      titlesSeen: [], titles: { byId: {} }, flags: {},
    },
    aceMemory: {
      ace_yara_no_cut: { fled: true, defeated: false, returnTier: 2, fleeCount: 3, encounterCount: 4 },
      not_an_ace: { fled: true, defeated: false, returnTier: 1, fleeCount: 1, encounterCount: 1 },
    },
  };
}

test('new game plus: duplicate keepsake dedupes, ghost item/ace refs drop, input never written', () => {
  const data = ngpData();
  const before = clone(data);
  const candidate = buildNewGamePlusCandidate(data, { slot: 'legacy' });
  assert.ok(candidate, 'completed ending + one owned keepsake yields a candidate');
  assert.equal(candidate.sourceEnding, 'E');
  assert.deepEqual(
    candidate.keepsakes.map((k) => k.defId),
    ['unique_veil_cutter'],
    'duplicate inventory entries dedupe to one option; unknown defId excluded',
  );
  assert.equal(candidate.grudgeCount, 1, 'unresolvable ace id skipped, fled ace kept');
  assert.equal(candidate.scarCount, 0);
  assert.equal(candidate.titleCount, 0);
  const overlay = buildNewGamePlusOverlay(data, {}, { slot: 'legacy' });
  assert.deepEqual(overlay.grudges, [
    { aceId: 'ace_yara_no_cut', returnTier: 2, fleeCount: 3, encounterCount: 4 },
  ]);
  assert.deepEqual(data, before, 'candidate and overlay builds write nothing into source data');
});

test('new game plus: no completed ending refuses to null and writes nothing; keepsake grant gate', () => {
  const data = ngpData();
  data.story.endgameChoice = '';
  const before = clone(data);
  assert.equal(buildNewGamePlusCandidate(data), null);
  assert.deepEqual(data, before, 'refusal path also leaves source identical');
  // shouldGrantKeepsake (:211-219): already held in inventory or fitted -> false.
  assert.equal(shouldGrantKeepsake({ moduleInventory: [], ownedShips: [{ fittings: ['mod_x'] }] }, 'mod_x'), false);
  assert.equal(shouldGrantKeepsake({ moduleInventory: [{ defId: 'mod_x' }], ownedShips: [] }, 'mod_x'), false);
  assert.equal(shouldGrantKeepsake({ moduleInventory: [], ownedShips: [{ fittings: ['other'] }] }, 'mod_x'), true);
  assert.equal(shouldGrantKeepsake(null, 'mod_x'), false);
  assert.equal(shouldGrantKeepsake({}, null), false);
});
