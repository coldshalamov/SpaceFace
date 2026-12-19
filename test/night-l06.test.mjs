// L06 (reviewer-3 B) — destination-only release in the saved-sector preview warm.
// Live route (enumerated read-only): F9 (ui/input.js emits game:load {slot:'quick'}) and
// Continue both funnel into saveSystem.loadAsync, whose sole envelope emit
// (saveSystem.js:2093) sends {slot, data} — no generation — to
// renderer.js:16121 -> warmPaths._prefetchSaveEnvelopeVisuals(payload), which warms the
// destination sector bank stack under the 'continue' lease and the restored player
// ship through warmSaveEnvelopeEntityDecode (warmShared ledgers, content-keyed
// entries {scope, sectorId, assetKeys, promise}).
//
// Before-code verdict: retention-only. The bank 'continue' lease self-retargets on a
// destination switch (sectorArchetypeBank takeLease drops the previous lease) and
// arrival re-derives the cast from live state, so no wrong-destination cast was
// reachable; the previous destination's pin simply lingered until sector enter.
// B-lite releases that lease on a switch; there is no ledger sweep (entries are
// ~0.5KB descriptors, the loader owns decoded records — see warmPaths comment).
// Repeats deliberately retain/join: this emit's unconditional warm overwrites or
// joins entries in place by content key (sector-mismatch overwrite on switch).
// No generation is forwarded or read (activation would need saveSystem changes
// outside this write set).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// Canvas stub before the renderer graph loads (same pattern as opening-species-warm).
function makeStubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 }, fillRect() {}, strokeRect() {}, clearRect() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData() {}, measureText() { return { width: 10 }; },
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? makeStubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

const { render: renderSystem } = await import('../src/render/renderer.js');
const { sharedWarmRequest } = await import('../src/render/load/warmShared.js');
const { createSectorArchetypeBank } = await import('../src/render/sectorArchetypeBank.js');
const { preloadAuthoredPartLibrary, invalidatePartsLibraryCaches } = await import('../src/render/partsLibrary.js');
const { enemyHullDecodeKey, makeWaveHullDecodeStub } = await import('../src/world/presentationSources.js');
const { scriptedOnboardingRosterRows } = await import('../src/render/scriptedOnboardingRoster.js');

const CERES = 'sector_ceres_belt';
const HELIOS = 'sector_helios_prime';
const LEDGERS = ['_warmShipPreloadLedger', '_decodeRunwayPackagedFiles', '_decodeRunwayHulkFiles'];
const INPUT_SOURCE = readFileSync(new URL('../src/ui/input.js', import.meta.url), 'utf8');
const RENDERER_SOURCE = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

const rosterRow = scriptedOnboardingRosterRows().find((r) => r.archetype === 'reaver_pirate')
  || scriptedOnboardingRosterRows()[0];
const rosterKey = enemyHullDecodeKey(rosterRow.archetype, rosterRow.factionId || null, rosterRow.trafficRole || null);
assert.ok(rosterKey, 'roster row resolves a hull decode key');
const playerStub = makeWaveHullDecodeStub(rosterKey);
assert.ok(playerStub && playerStub.type === 'ship' && playerStub.alive === true, 'player stub shape');

function fakeStack(sectorId) {
  const files = [0, 1, 2, 3].map((i) => `wholeships/${sectorId}_${i}.glb`);
  return [
    { tier: 'mode', manifestId: 'mode:adventure', files: ['wholeships/mode_0.glb'], rows: [] },
    { tier: 'sector', manifestId: `manifest:${sectorId}`, files, rows: [{ family: 'enemy-hull', id: sectorId, files }] },
  ];
}

async function seededRenderer() {
  const renderer = { capabilities: { isWebGL2: false }, extensions: { has: () => false } };
  await preloadAuthoredPartLibrary(renderer, {
    releaseMode: true,
    loadAuthoredPart: async (url) => ({ url, assetId: 'fixture' }),
  });
  return renderer;
}

// Real sector bank (lease logic is production) behind a counting loadItem and a
// counting releaseSector wrapper; the wrapper injects the fixture loader the
// live seam does not pass.
function makeOwner(renderer) {
  const calls = [];
  const releases = [];
  const pins = new Set();
  const bank = createSectorArchetypeBank({
    residency: {
      pinSectorResidency: (id) => { pins.add(id); return true; },
      unpinSectorResidency: (id) => pins.delete(id),
    },
    stackFor: ({ sectorId, mode }) => (mode === 'adventure' && sectorId ? fakeStack(sectorId) : [fakeStack('x')[0]]),
    getPresetId: () => 'medium',
    fileBytesEstimate: 50 * 1024 * 1024,
    warn: () => {},
  });
  const loadItem = async (item, ctx) => { calls.push(`${ctx.sectorId}:${item.key}`); return {}; };
  const owner = Object.assign(Object.create(renderSystem), {
    renderer,
    state: { mode: 'menu', contextRestoreSeq: 0, world: { currentSectorId: 'sector_live_nowhere' } },
    _sectorArchetypeBank: {
      loadSector: (sid, opts = {}) => bank.loadSector(sid, { owner: opts.owner || 'continue', loadItem }),
      releaseSector: (sid, opts = {}) => { releases.push(`${sid}:${opts.owner || 'charge'}`); return bank.releaseSector(sid, opts); },
      leaseTable: () => bank.leaseTable(),
    },
  });
  return { owner, bank, calls, releases, pins };
}

// Live payload shape only: saveSystem emits {slot, data} (no generation anywhere).
function envelope({ slot = '1', dest = CERES, fittings = ['wpn_pulse_laser_s'], arenaId = null } = {}) {
  const playerData = { ...playerStub.data, fittings: [...fittings] };
  const player = { ...playerStub, data: playerData };
  return {
    slot,
    data: {
      world: { currentSectorId: dest },
      run: { kind: 'adventure', ruleset: null, arenaId },
      entities: { player },
      player: { ownedShips: [{ defId: playerData.defId, fittings: [...fittings] }], activeShipIndex: 0 },
    },
  };
}

function ledgerEntries(owner) {
  const out = new Map();
  for (const name of LEDGERS) for (const [k, e] of owner[name] || []) out.set(`${name}:${k}`, e);
  return out;
}

function entriesWithSector(owner, sectorId) {
  return [...ledgerEntries(owner).values()].filter((e) => e.sectorId === sectorId);
}

async function settle(owner) {
  for (let i = 0; i < 200; i++) {
    const pending = LEDGERS.flatMap((n) => [...(owner[n]?.values() || [])].map((e) => e.promise).filter(Boolean));
    if (!pending.length) return;
    await Promise.allSettled(pending);
  }
}

test('L06 (a) preview -> Continue same slot/destination: no release, warm entries joined in place', async (t) => {
  // Before B: PASS on the join itself (content-keyed ledgers/bank join) — B keeps it
  // and adds the destination record; the pin is zero releases on a same-destination emit.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, calls, releases } = makeOwner(renderer);
  try {
    assert.equal(owner._prefetchSaveEnvelopeVisuals(envelope()), undefined,
      'seam returns undefined (the live caller discards any receipt)');
    const previewEntries = ledgerEntries(owner);
    assert.ok(previewEntries.size > 0, 'preview posted warm ledger entries');

    assert.equal(owner._prefetchSaveEnvelopeVisuals(envelope()), undefined);
    assert.deepEqual(releases, [], 'same-destination Continue releases nothing');
    const promoteEntries = ledgerEntries(owner);
    assert.deepEqual([...promoteEntries.keys()].sort(), [...previewEntries.keys()].sort(),
      'same-destination emit re-warms the same content keys');
    for (const [k, e] of previewEntries) {
      assert.equal(promoteEntries.get(k), e, `warm entry joined in place, not re-requested: ${k}`);
    }
    await settle(owner);
    assert.equal(calls.filter((c) => c.startsWith(CERES)).length, 4,
      'sector stack decoded once across preview+Continue (second emit requested zero missing files)');
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: CERES },
      'continue lease retained on same-destination Continue');
  } finally { invalidatePartsLibraryCaches(renderer); }
});

test('L06 (b) overwrite same slot, same destination (changed fit): joined by content key, lease unchanged, no releases', async (t) => {
  // B accepts same-destination retention deliberately (reviewer-3): the unconditional
  // warm overwrites/joins by content key. Derived fixture fact: for this whole-ship
  // stub the authored preload plan is hull-only (partsLibrary authoredPreloadPlan:
  // a wholeships/ file bakes the silhouette, fittings never enter the plan), so a
  // fit change re-warms the identical key set and joins the same entries.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, calls, releases } = makeOwner(renderer);
  try {
    owner._prefetchSaveEnvelopeVisuals(envelope({ fittings: ['wpn_pulse_laser_s'] }));
    const firstEntries = ledgerEntries(owner);
    assert.ok(firstEntries.size > 0);

    owner._prefetchSaveEnvelopeVisuals(envelope({ fittings: ['wpn_other'] }));
    assert.deepEqual(releases, [], 'same-destination overwrite releases nothing under B');
    const secondEntries = ledgerEntries(owner);
    assert.deepEqual([...secondEntries.keys()].sort(), [...firstEntries.keys()].sort(),
      'overwritten envelope re-warms the same content keys (fit-independent whole-ship plan)');
    for (const [k, e] of firstEntries) {
      assert.equal(secondEntries.get(k), e, `entry joined/overwritten in place by key: ${k}`);
    }
    assert.ok(entriesWithSector(owner, CERES).length > 0, 'entries remain stamped with the destination sector');
    assert.equal(entriesWithSector(owner, HELIOS).length, 0, 'no stale other-destination entries');
    await settle(owner);
    assert.equal(calls.filter((c) => c.startsWith(CERES)).length, 4,
      'shared sector packages retained below the warm layer (decoded once)');
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: CERES }, 'lease unchanged');
  } finally { invalidatePartsLibraryCaches(renderer); }
});

test('L06 (c) switch preview A->B releases A lease; same-key overwrite forces fresh entries; switch back re-warms fresh, bank packages retained', async (t) => {
  // Before B: FAIL — the A pin survived the switch (bank lease retargeted inside
  // loadSector, but no explicit release ran). Under B-lite there is no sweep:
  // B re-posts the SAME content keys under HELIOS, the sector check
  // (warmShared.js:75) mismatches the CERES-stamped entries, and ledger.set
  // (:114-115) overwrites them in place — freshness is overwrite-forced.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, calls, releases, pins } = makeOwner(renderer);
  try {
    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: '1', dest: CERES }));
    const aEntries = ledgerEntries(owner);
    assert.ok(aEntries.size > 0);
    await settle(owner);

    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: '2', dest: HELIOS }));
    assert.deepEqual(releases, [`${CERES}:continue`], 'A continue lease released explicitly on switch to B');
    const bEntries = ledgerEntries(owner);
    for (const e of bEntries.values()) {
      assert.notEqual(e.sectorId, CERES, 'no ledger entry retains the A sector stamp after switch');
    }
    assert.ok(entriesWithSector(owner, HELIOS).length > 0, 'B entries present after switch');
    for (const [k, e] of aEntries) {
      assert.notEqual(bEntries.get(k), e, `A warm entry overwritten on switch (sector-mismatch re-post of same content key for B): ${k}`);
    }
    await settle(owner);
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: HELIOS });
    assert.equal(pins.has(CERES), false, 'A sector unpinned once its preview lease is gone');
    assert.equal(pins.has(HELIOS), true);

    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: '1', dest: CERES }));
    assert.deepEqual(releases, [`${CERES}:continue`, `${HELIOS}:continue`],
      'switch back releases B lease explicitly');
    const a2Entries = ledgerEntries(owner);
    assert.equal(entriesWithSector(owner, HELIOS).length, 0, 'no B-stamped entries remain after switch back');
    for (const k of aEntries.keys()) {
      assert.ok(a2Entries.has(k), `A warm key re-requested on switch-back: ${k}`);
      assert.notEqual(a2Entries.get(k), aEntries.get(k), `A warm entry is fresh, not the overwritten object (sector mismatch forces re-post): ${k}`);
    }
    await settle(owner);
    assert.equal(calls.filter((c) => c.startsWith(CERES)).length, 4,
      'shared A sector packages retained in the bank across A->B->A (decoded once)');
    assert.equal(calls.filter((c) => c.startsWith(HELIOS)).length, 4);
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: CERES });
  } finally { invalidatePartsLibraryCaches(renderer); }
});

test('L06 (d) switch to the live sector: previous lease released even though loadSector is skipped', async (t) => {
  // Before B: FAIL — loadSector is skipped when dest == live sector, so the bank
  // self-retarget never ran and the previous preview lease/pin lingered.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, calls, releases } = makeOwner(renderer);
  try {
    owner._prefetchSaveEnvelopeVisuals(envelope({ dest: HELIOS }));
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: HELIOS });
    await settle(owner);

    owner.state.world.currentSectorId = CERES;
    owner._prefetchSaveEnvelopeVisuals(envelope({ dest: CERES }));
    assert.deepEqual(releases, [`${HELIOS}:continue`],
      'explicit release is the only release path when loadSector is skipped (dest == live)');
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), {},
      'no continue lease remains: CERES is live (loadSector skipped), HELIOS released');
    assert.equal(entriesWithSector(owner, HELIOS).length, 0, 'HELIOS ledger entries overwritten by the CERES re-post (none HELIOS-stamped)');
    assert.ok(entriesWithSector(owner, CERES).length > 0, 'CERES player warm still posted');
    await settle(owner);
    assert.equal(calls.filter((c) => c.startsWith(CERES)).length, 0,
      'bank loadSector never ran for the live destination (before-code guard preserved)');
  } finally { invalidatePartsLibraryCaches(renderer); }
});

test('L06 (e) F9 route (game:load quick -> envelopePrepared -> same seam) repeats join with zero releases', async (t) => {
  // Route derivation pins: F9 emits game:load {slot:'quick'} in ui/input.js; the renderer
  // consumes save:envelopePrepared through _prefetchSaveEnvelopeVisuals. loadAsync is the
  // single emit site for both Continue and F9, so both inherit this seam's behavior.
  assert.ok(INPUT_SOURCE.includes("key === 'F9'"),
    'F9 route derivation: input has the F9 key branch');
  assert.ok(INPUT_SOURCE.includes("bus.emit('game:load', { slot: 'quick' })"),
    'F9 route derivation: F9 emits game:load quick');
  assert.match(RENDERER_SOURCE, /onBus\('save:envelopePrepared', \(p\) => this\._prefetchSaveEnvelopeVisuals\(p\)\)/,
    'envelopePrepared (Continue and F9) lands on _prefetchSaveEnvelopeVisuals');
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, releases } = makeOwner(renderer);
  try {
    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: 'quick' }));
    const firstEntries = ledgerEntries(owner);
    assert.ok(firstEntries.size > 0);

    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: 'quick' }));
    assert.deepEqual(releases, [], 'F9 repeat same destination: zero releases');
    const secondEntries = ledgerEntries(owner);
    for (const [k, e] of firstEntries) {
      assert.equal(secondEntries.get(k), e, `F9 repeat joins the in-flight/settled warm: ${k}`);
    }
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: CERES });
    await settle(owner);
  } finally { invalidatePartsLibraryCaches(renderer); }
});

test('L06 (f) concurrent preview+promote same slot joins one in-flight warm (no duplicate request)', async () => {
  // Before B: PASS (sharedWarmRequest in-flight join) — regression guard.
  let made = 0;
  const owner = { renderer: {}, _rendererGeneration: 1, state: { contextRestoreSeq: 0 } };
  const make = async () => { made += 1; return { ok: true }; };
  const p1 = sharedWarmRequest(owner, '_nightL06Ledger', 'k', make, { sectorId: CERES });
  const p2 = sharedWarmRequest(owner, '_nightL06Ledger', 'k', make, { sectorId: CERES });
  assert.equal(p1, p2, 'concurrent same-key warm returns the same in-flight promise');
  await p1;
  assert.equal(made, 1, 'makeRequest ran exactly once for concurrent preview+promote');
});

test('L06 legacy call shape {slot, data:{world}} unchanged; missing releaseSector guard holds on a switch', () => {
  // Before B: PASS (this is the old behavior) — B must not break the existing
  // opening-species-warm call shape, and the guarded release must tolerate a
  // bank without releaseSector.
  const renderer = { capabilities: { isWebGL2: false }, extensions: { has: () => false } };
  const state = { mode: 'menu', contextRestoreSeq: 0, world: { currentSectorId: 'sector_live_nowhere' } };
  const loads = [];
  const owner = Object.assign(Object.create(renderSystem), {
    state, renderer,
    _sectorArchetypeBank: { loadSector(...args) { loads.push(args); } },
  });
  assert.equal(owner._prefetchSaveEnvelopeVisuals({ slot: 1, data: { world: { currentSectorId: 'saved-sector' } } }),
    undefined, 'legacy route returns undefined as before');
  assert.deepEqual(loads, [['saved-sector', { owner: 'continue', state }]],
    'legacy call shape preserved exactly (bank loadSector args unchanged)');

  assert.equal(owner._prefetchSaveEnvelopeVisuals({ slot: 1, data: { world: { currentSectorId: 'other-sector' } } }),
    undefined, 'destination switch against a releaseSector-less bank does not throw');
  assert.deepEqual(loads, [
    ['saved-sector', { owner: 'continue', state }],
    ['other-sector', { owner: 'continue', state }],
  ], 'switch still warms the new destination through the same bank call');
});

test('L06 (g) B-lite differing keys: A entries retained across B, switch-back joins A warm, retention bounded by distinct keys', async (t) => {
  // Derivation (reviewer-3 B-lite pin, harness branch as coded — not force-fit):
  // Ship A is the shared playerStub: reaver_pirate -> ship_drifter/pirate_swoop
  // (enemies.js:151-153, roster scriptedOnboardingRoster.js:6-13), whole file
  // wholeships/ashline_rig.glb (wholeShipVisualIdentity.js:145). Ship B below:
  // patrol_lawman -> ship_hornet/patrol_interdict (enemies.js:204-206), whole
  // file wholeships/hornet_scn_interdictor.glb (wholeShipVisualIdentity.js:139).
  // Preload ledger keys differ (plan hull file differs — partsLibrary.js
  // authoredPreloadPlanForEntityUncached:1358-1365; key = sorted assetKeys join,
  // warmShared.js warmShipPreloadRequest:140-148) and hulk keys differ (file path,
  // warmShared.js:210-214). Fragments are null for both defs (WRECK_FRAGMENT_FILES
  // holds only ship_wasp, bodyAdmissionFamilies.js:69-82), so each preview posts
  // exactly 2 ledger entries (1 preload + 1 hulk) and A-keys ∩ B-keys = ∅.
  // No settle between emits: in this harness settled entries self-delete (fetch
  // throws; the fixture loader seeds only the kestrel bootstrap library,
  // partsLibrary.js:1024-1026, so entity plans miss and makeRequest settles
  // !ok -> warmShared.js:120-124 deletes the entry). The settled peek-join
  // branch (:91-95) is therefore not harness-observable; in-flight entries are
  // the observable branch (settled=false skips the peek, :91; sharedWarmRequest
  // returns the existing promise/entry, :108-115). Bank counts are NOT 4/sector
  // as in (c) — derivation, no force-fit: the warmPaths.js:428 loadSector guard
  // passes for BOTH dests (makeOwner stub state.world.currentSectorId is
  // 'sector_live_nowhere', :100, != CERES and != HELIOS), so loadSector IS called
  // on every emit below; entries are counted only when a bank lane invokes the
  // injected loadItem (:97 pushes ctx.sectorId:item.key, called at
  // sectorArchetypeBank.js:853). Lanes are async — the worker awaits pacedTurn
  // (:844) before the isActive gate (:841) and loadItem — so nothing decodes
  // synchronously inside loadSector. In (c) await settle(owner) between emits
  // (:215/:227) suspends the test while the continue lease is held, queued lanes
  // resume with isActive true, decode all 4 pending items to DECODED, and the
  // later release keeps them resident (switch-back pending filter finds none,
  // :828/:831) — hence 4+4 there. Here the three emits are back-to-back
  // synchronous statements: on each switch dropLease detaches the departed run
  // (entry.run=null, sectorArchetypeBank.js:783, leases empty) BEFORE its lanes
  // ever resume, so isActive (entry.run===run, :841) fails at :845-848 and that
  // run decodes nothing. CERES gets a fresh run on switch-back (current run is
  // null after detach; its 4 keys are REQUESTED, never DECODED, so pending=4)
  // and decodes 4 during the final settle; HELIOS is never re-emitted, so its
  // count stays 0. That 0 is the bank's departed-while-queued cancellation —
  // not B-lite (warmPaths.js:422-424 releases only the continue lease) and not
  // the warmShared.js:123 !ok self-delete (that removes ledger descriptors on
  // settle; bank keys here simply never leave REQUESTED). Retention is therefore
  // pinned pre-settle on the in-flight ledger entries above, where it is
  // observable in this fixture.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const renderer = await seededRenderer();
  const { owner, calls, releases } = makeOwner(renderer);
  try {
    const rowB = scriptedOnboardingRosterRows().find((r) => r.archetype === 'patrol_lawman');
    assert.ok(rowB, 'second roster row present');
    const keyB = enemyHullDecodeKey(rowB.archetype, rowB.factionId || null, rowB.trafficRole || null);
    const playerStubB = makeWaveHullDecodeStub(keyB);
    assert.ok(playerStubB && playerStubB.type === 'ship' && playerStubB.alive === true, 'second player stub shape');
    assert.notEqual(playerStubB.data.defId, playerStub.data.defId,
      `differing ship defs (${playerStubB.data.defId} vs ${playerStub.data.defId})`);
    const envelopeB = ({ dest = HELIOS } = {}) => ({
      slot: '2',
      data: {
        world: { currentSectorId: dest },
        run: { kind: 'adventure', ruleset: null, arenaId: null },
        entities: { player: { ...playerStubB, data: { ...playerStubB.data, fittings: ['wpn_pulse_laser_s'] } } },
        player: { ownedShips: [{ defId: playerStubB.data.defId, fittings: ['wpn_pulse_laser_s'] }], activeShipIndex: 0 },
      },
    });

    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: '1', dest: CERES }));
    const aEntries = ledgerEntries(owner);
    assert.equal(aEntries.size, 2, 'derived A count: 1 preload + 1 hulk entry (fragments null for ship_drifter)');

    owner._prefetchSaveEnvelopeVisuals(envelopeB({ dest: HELIOS }));
    assert.deepEqual(releases, [`${CERES}:continue`], 'only the A continue lease is released on switch to B');
    const abEntries = ledgerEntries(owner);
    for (const [k, e] of aEntries) {
      assert.equal(abEntries.get(k), e, `A entry retained in place across differing-key B (no sweep, no overwrite): ${k}`);
    }
    const bNewKeys = [...abEntries.keys()].filter((k) => !aEntries.has(k));
    assert.equal(bNewKeys.length, 2, 'derived B count: 1 preload + 1 hulk entry (fragments null for ship_hornet)');
    assert.equal(bNewKeys.filter((k) => aEntries.has(k)).length, 0, 'A∩B ledger keys empty');
    assert.equal(abEntries.size, 4, 'retention bound: 2+2 distinct content keys, descriptors only');

    owner._prefetchSaveEnvelopeVisuals(envelope({ slot: '1', dest: CERES }));
    assert.deepEqual(releases, [`${CERES}:continue`, `${HELIOS}:continue`],
      'switch back releases the B continue lease');
    const backEntries = ledgerEntries(owner);
    assert.equal(backEntries.size, 4, 'switch-back adds no entries: joined in place, still 2+2 distinct keys');
    for (const [k, e] of aEntries) {
      assert.equal(backEntries.get(k), e, `switch-back joins A in-flight warm identity: ${k}`);
    }
    for (const k of bNewKeys) {
      assert.equal(backEntries.get(k), abEntries.get(k), `B entry retained across switch-back: ${k}`);
    }

    await settle(owner);
    // CERES=4 by a DIFFERENT mechanism than (c) (see header derivation): run 1
    // was detached pre-resume by the B switch and decoded nothing; the switch-back
    // loadSector found entry.run=null with 4 REQUESTED-not-resident keys
    // (sectorArchetypeBank.js:828), started a fresh run, and its lanes decoded 4
    // during this settle while continue=CERES was held. Guard warmPaths.js:428
    // passed on every emit (stub live sector 'sector_live_nowhere' != dest).
    assert.equal(calls.filter((c) => c.startsWith(CERES)).length, 4,
      'A stack decoded exactly once: detached run 1 fired zero loadItem, fresh switch-back run fired 4 during settle');
    // HELIOS=0 derived, not a sweep: loadSector WAS called (guard :428 passed,
    // lease taken synchronously in prefetchSector/takeLease), but the switch-back
    // emit released HELIOS synchronously before any lane resumed (no await
    // between emits); dropLease nulled entry.run (:783) so isActive (:841)
    // failed when lanes finally resumed in this settle and they returned before
    // loadItem (:853). No later HELIOS emit re-runs the pending keys.
    assert.equal(calls.filter((c) => c.startsWith(HELIOS)).length, 0,
      'B stack decoded zero times: its only run was lease-detached before its queued lanes resumed (departed-while-queued), never re-emitted');
    // Lease tail is independent of lane execution: takeLease records
    // leaseSector['continue']=CERES synchronously at the switch-back loadSector,
    // no later switch emit fires the warmPaths.js:422-424 release, and settle
    // only drains ledger promises (!ok self-delete, warmShared.js:123) — it
    // never touches bank leases. HELIOS=0 above therefore cannot move this.
    assert.deepEqual(owner._sectorArchetypeBank.leaseTable(), { continue: CERES });
  } finally { invalidatePartsLibraryCaches(renderer); }
});
