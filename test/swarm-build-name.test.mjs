// fh2-content-first-hour-build-name: the ranked commitment gets a sayable name
// (pickBuildName in swarmRanks.js), and share codes carry it — the v2 door
// envelope and the v1 finished-run payload alike (runShareCode.js).
//
// Picker rows come from the landed ranked families only — gun, mind, body.
// Ties settle gun > mind > body. The rope family is out until its cards land
// ranked. Share compat is pinned on fixture strings generated from the code
// as it stood before this change (HEAD at capture time): a pre-change v1 and
// a pre-change v2 code must still decode to the identical spec, name or not.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createRunState } from '../src/core/runState.js';
import {
  SWARM_RANK_BOUNCE_ID,
  SWARM_RANK_PLATING_ID,
  SWARM_RANK_SHIELD_ID,
  SWARM_RANK_SHOT_ID,
  pickBuildName,
  swarmRunRank,
} from '../src/data/swarmRanks.js';
import { SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import {
  RUN_SHARE_PREFIX,
  compareChallengeCodes,
  decodeRunShareCode,
  decodeShareBlock,
  encodeRunShareCode,
  encodeShareBlock,
  runShareSpecFields,
} from '../src/core/runShareCode.js';
import { clearCrucibleSetup, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { applyRunShareCode, doorRunShareCode, runShareCodeForRun } from '../src/ui/screens/shareCode.js';
import { fakeDom, findButtons } from './helpers/fake-dom.mjs';

/** A real run record carrying the given pilot nodes — the one rank ledger. */
function runWith(nodes) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  run.pilot = { points: {}, nodes: [...nodes], banked: 0, offer: null };
  return run;
}
const times = (id, n) => Array.from({ length: n }, () => id);

test('build name: bare and single-family builds', () => {
  assert.equal(pickBuildName(runWith([])), 'Bare Hull');
  assert.equal(pickBuildName(null), 'Bare Hull');
  assert.equal(pickBuildName(undefined), 'Bare Hull');
  assert.equal(pickBuildName({}), 'Bare Hull');
  assert.equal(pickBuildName(runWith([SWARM_RANK_SHOT_ID])), 'Gunline');
  assert.equal(pickBuildName(runWith(times(SWARM_RANK_BOUNCE_ID, 3))), 'Gunline');
  assert.equal(pickBuildName(runWith(times(SWARM_RANK_MIND_ID, 2))), 'Mindful');
  assert.equal(pickBuildName(runWith([SWARM_RANK_PLATING_ID])), 'Bulwark');
  assert.equal(pickBuildName(runWith(times(SWARM_RANK_SHIELD_ID, 2))), 'Bulwark');
  // A bare pilot record (no run wrapper) reads the same ledger.
  assert.equal(pickBuildName({ nodes: [SWARM_RANK_SHOT_ID] }), 'Gunline');
  // Unranked nodes never count: the unlanded rope/wide cards stay out.
  assert.equal(
    pickBuildName(runWith(['conjurer_wide_mind', 'rigger_long_reel', 'gunner_spin_up', 'gunner_steady_hands'])),
    'Bare Hull',
  );
});

test('build name: pair rows for the landed families', () => {
  // gun + mind
  assert.equal(pickBuildName(runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID])), 'Hail of Knives');
  assert.equal(pickBuildName(runWith([...times(SWARM_RANK_BOUNCE_ID, 2), SWARM_RANK_MIND_ID])), 'Hail of Knives');
  // gun + body
  assert.equal(pickBuildName(runWith([SWARM_RANK_BOUNCE_ID, SWARM_RANK_SHIELD_ID])), 'Iron Rain');
  assert.equal(pickBuildName(runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_PLATING_ID])), 'Iron Rain');
  // mind + body
  assert.equal(pickBuildName(runWith([SWARM_RANK_MIND_ID, SWARM_RANK_PLATING_ID])), 'Calm Hull');
  assert.equal(pickBuildName(runWith([...times(SWARM_RANK_MIND_ID, 3), SWARM_RANK_SHIELD_ID])), 'Calm Hull');
});

test('build name: top two families by capped total, ties gun > mind > body', () => {
  // Equal totals everywhere: gun and mind take the two slots over body.
  assert.equal(
    pickBuildName(runWith([SWARM_RANK_BOUNCE_ID, SWARM_RANK_MIND_ID, SWARM_RANK_PLATING_ID])),
    'Hail of Knives',
  );
  // Gun clear first; mind and body tied for second: mind wins the slot.
  assert.equal(
    pickBuildName(runWith([...times(SWARM_RANK_BOUNCE_ID, 3), ...times(SWARM_RANK_MIND_ID, 2), ...times(SWARM_RANK_PLATING_ID, 2)])),
    'Hail of Knives',
  );
  // Body tied with gun at the top, mind behind: the pair is gun + body.
  assert.equal(
    pickBuildName(runWith([...times(SWARM_RANK_BOUNCE_ID, 3), SWARM_RANK_MIND_ID, ...times(SWARM_RANK_PLATING_ID, 3)])),
    'Iron Rain',
  );
  // A clear body lead with gun second names gun + body, not the trailing mind.
  assert.equal(
    pickBuildName(runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID, ...times(SWARM_RANK_PLATING_ID, 3)])),
    'Iron Rain',
  );
});

test('build name: per-card caps (Shot 3, Wide 2, the rest 3) bound the totals', () => {
  const shotHeavy = runWith([
    ...times(SWARM_RANK_SHOT_ID, 9), ...times(SWARM_RANK_PLATING_ID, 3), ...times(SWARM_RANK_MIND_ID, 3),
  ]);
  assert.equal(swarmRunRank(shotHeavy, SWARM_RANK_SHOT_ID), 9, 'the raw record really holds nine Shot picks');
  // 738db425f4 raised the Shot cap 2 -> 3 (four bolts): capped, gun ties mind and body
  // at 3 and wins the tie, so the pair is gun+mind.
  assert.equal(pickBuildName(shotHeavy), 'Hail of Knives');

  const platingHeavy = runWith([
    ...times(SWARM_RANK_BOUNCE_ID, 3), ...times(SWARM_RANK_MIND_ID, 3), ...times(SWARM_RANK_PLATING_ID, 9),
  ]);
  // Capped, all three families total 3 and gun + mind win the tie; uncapped body would lead.
  assert.equal(pickBuildName(platingHeavy), 'Hail of Knives');

  // At-cap ranks still name their family plainly.
  assert.equal(pickBuildName(runWith(times(SWARM_RANK_SHOT_ID, 2))), 'Gunline');
  assert.equal(pickBuildName(runWith(times(SWARM_RANK_BOUNCE_ID, 9))), 'Gunline');
});

/* Pre-change fixtures, generated from HEAD code before this change landed:
 * v1 through the finished-run caller, v2 through the door's zero-Scrap path. */
const PRECHANGE_V1 = 'SFC1-eyJhIjoiaGVsaW9zX2NvcmUiLCJnIjowLCJoIjoic2hpcF9ob3JuZXQiLCJrIjoicGh5c2ljc190b29sa2l0IiwibCI6W1swLCJ3cG5fY29uY3Vzc2lvbl9jYW5ub25fbSJdLFsxLCJ3cG5fZ3Jhdml0eV9tYXJrZXJfcyJdLFsyLCJ3cG5fbW9tZW50dW1fc2lua19zIl1dLCJtIjpbImhlYXZpZXNfb25seSJdLCJyIjoic3dhcm0iLCJzIjo0MjQyLCJ2IjoxfQ-04943f56';
const PRECHANGE_V1_SPEC = {
  v: 1, s: 4242, r: 'swarm', a: 'helios_core', k: 'physics_toolkit', h: 'ship_hornet',
  l: [[0, 'wpn_concussion_cannon_m'], [1, 'wpn_gravity_marker_s'], [2, 'wpn_momentum_sink_s']],
  m: ['heavies_only'], g: 0,
};
const PRECHANGE_V2 = 'SFC1-eyJhIjoiaGVsaW9zX2NvcmUiLCJoIjoic2hpcF9rZXN0cmVsIiwiayI6Imh1bGw6c2hpcF9rZXN0cmVsIiwibyI6dHJ1ZSwicSI6WyJmYXN0X2xhbmUiLCJ0aGlja19wYWNrIl0sInIiOiJzd2FybSIsInMiOjQyNDI0MiwidCI6ImNvbnRlbmRlciIsInYiOjJ9-5e2bbe7d';
const PRECHANGE_V2_SPEC = {
  v: 2, s: 424242, r: 'swarm', a: 'helios_core', k: 'hull:ship_kestrel', h: 'ship_kestrel',
  t: 'contender', q: ['fast_lane', 'thick_pack'], o: true,
};

const V2_BASE = {
  v: 2, s: 424242, r: 'swarm', a: 'helios_core', k: 'hull:ship_kestrel', h: 'ship_kestrel',
  t: 'contender', q: ['fast_lane', 'thick_pack'], o: true,
};

test('share codes: pre-change v1 and v2 fixtures still decode identically, with no name', () => {
  const v1 = decodeRunShareCode(PRECHANGE_V1);
  assert.equal(v1.ok, true);
  assert.deepEqual(v1.spec, PRECHANGE_V1_SPEC);
  assert.equal(v1.spec.buildName, undefined);

  const v2 = decodeRunShareCode(PRECHANGE_V2);
  assert.equal(v2.ok, true);
  assert.deepEqual(v2.spec, PRECHANGE_V2_SPEC);
  assert.equal(v2.spec.buildName, undefined);
  assert.equal(runShareSpecFields(v2.spec).buildName, undefined);
  assert.equal(applyRunShareCode(PRECHANGE_V2).buildName, undefined);
});

test('share codes: a v2 name round-trips and the checksum covers it', () => {
  const name = pickBuildName(runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID]));
  assert.equal(name, 'Hail of Knives');
  const code = encodeRunShareCode({ ...V2_BASE, buildName: name });
  assert.equal(typeof code, 'string');

  const decoded = decodeRunShareCode(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.spec.buildName, 'Hail of Knives');
  assert.equal(decoded.spec.s, V2_BASE.s);
  assert.equal(decoded.spec.k, V2_BASE.k);
  assert.deepEqual(decoded.spec.q, V2_BASE.q);
  assert.equal(runShareSpecFields(decoded.spec).buildName, 'Hail of Knives');
  assert.equal(applyRunShareCode(code).buildName, 'Hail of Knives');

  // The name is inside the checksummed payload: swapping it under the old
  // checksum fails closed, and a differently-named twin code differs.
  const raw = decodeShareBlock(code, RUN_SHARE_PREFIX);
  assert.equal(raw.ok, true);
  const mutated = encodeShareBlock(RUN_SHARE_PREFIX, { ...raw.payload, buildName: 'Iron Rain' });
  const parts = (text) => [text.slice(0, text.indexOf('-') + 1), text.slice(text.indexOf('-') + 1, text.lastIndexOf('-')), text.slice(text.lastIndexOf('-') + 1)];
  const [, , checksum] = parts(code);
  const [head, , tail] = parts(mutated);
  assert.notEqual(parts(mutated)[2], checksum, 'a different name checksums differently');
  const forged = `${head}${parts(mutated)[1]}-${checksum}`;
  const rejected = decodeRunShareCode(forged);
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /checksum/);
  void tail;
});

test('share codes: absent, blank or corrupt names read as no name and never refuse the code', () => {
  const absent = decodeRunShareCode(encodeRunShareCode({ ...V2_BASE }));
  assert.equal(absent.ok, true);
  assert.equal(absent.spec.buildName, undefined);
  assert.deepEqual(absent.spec, PRECHANGE_V2_SPEC);

  for (const bad of ['', '   ', 42, null, ['Hail of Knives'], { name: 'Hail of Knives' }, true]) {
    const encoded = encodeRunShareCode({ ...V2_BASE, buildName: bad });
    assert.equal(typeof encoded, 'string', `encode tolerates buildName ${JSON.stringify(bad)}`);
    const decoded = decodeRunShareCode(encoded);
    assert.equal(decoded.ok, true, `decode tolerates buildName ${JSON.stringify(bad)}`);
    assert.equal(decoded.spec.buildName, undefined);
    assert.equal(decoded.spec.s, V2_BASE.s, 'other fields are untouched');
    assert.deepEqual(decoded.spec.q, V2_BASE.q);
  }

  // A pasted code carrying a corrupt name (valid checksum, wrong type) still lands.
  for (const bad of [42, null, ['x']]) {
    const pasted = encodeShareBlock(RUN_SHARE_PREFIX, { ...V2_BASE, buildName: bad });
    const decoded = decodeRunShareCode(pasted);
    assert.equal(decoded.ok, true, `pasted corrupt name ${JSON.stringify(bad)} decodes`);
    assert.equal(decoded.spec.buildName, undefined);
    assert.equal(decoded.spec.s, V2_BASE.s);
  }
});

test('share codes: the v1 finished-run payload carries the name like v2 does', () => {
  const v1spec = { seed: 777, ruleset: 'swarm', arenaId: 'helios_core', starterId: 'physics_toolkit', hullId: 'ship_hornet' };
  const plain = encodeRunShareCode({ ...v1spec });
  const named = encodeRunShareCode({ ...v1spec, buildName: 'Hail of Knives' });
  assert.notEqual(named, plain, 'a named v1 code differs from the nameless twin');
  const decoded = decodeRunShareCode(named);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.spec.v, 1);
  assert.equal(decoded.spec.buildName, 'Hail of Knives');
  assert.equal(decoded.spec.s, 777);
  assert.equal(runShareSpecFields(decoded.spec).buildName, 'Hail of Knives');
  assert.equal(applyRunShareCode(named).buildName, 'Hail of Knives');
  // Without a name the v1 bytes are exactly what they were before names existed.
  assert.equal(decodeRunShareCode(plain).spec.buildName, undefined);
  // A corrupt name on a pasted v1 code reads as no name, never a refusal.
  for (const bad of [42, null, ['x'], '']) {
    const pasted = encodeShareBlock(RUN_SHARE_PREFIX, { v: 1, s: 777, r: 'swarm', buildName: bad });
    const landed = decodeRunShareCode(pasted);
    assert.equal(landed.ok, true, `pasted corrupt v1 name ${JSON.stringify(bad)} decodes`);
    assert.equal(landed.spec.buildName, undefined);
    assert.equal(landed.spec.s, 777);
  }
  // Name-only differences stay comparable on v1 too.
  assert.equal(compareChallengeCodes(plain, named).comparable, true);
});

test('share codes: names past 64 chars read as no name; exactly 64 survive', () => {
  const atCap = 'x'.repeat(64);
  const overCap = 'x'.repeat(65);
  for (const base of [V2_BASE, { seed: 777, ruleset: 'swarm', arenaId: 'helios_core', starterId: 'physics_toolkit', hullId: 'ship_hornet' }]) {
    const kept = decodeRunShareCode(encodeRunShareCode({ ...base, buildName: atCap }));
    assert.equal(kept.ok, true);
    assert.equal(kept.spec.buildName, atCap);
    const dropped = decodeRunShareCode(encodeRunShareCode({ ...base, buildName: overCap }));
    assert.equal(dropped.ok, true);
    assert.equal(dropped.spec.buildName, undefined, 'an overlong name is absent, other fields intact');
  }
});

test('share codes: the name is cosmetic — comparability and strict v2 keys are preserved', () => {
  const plain = encodeRunShareCode({ ...V2_BASE });
  const named = encodeRunShareCode({ ...V2_BASE, buildName: 'Calm Hull' });
  const verdict = compareChallengeCodes(plain, named);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.comparable, true, 'a name alone never makes two codes incomparable');

  // The strict v2 key set still refuses any other unknown key — the same fate
  // an old build (without buildName in its set) meets on a named code.
  const foreign = encodeShareBlock(RUN_SHARE_PREFIX, { ...V2_BASE, bogus: 1 });
  assert.equal(decodeRunShareCode(foreign).ok, false);
});

test('caller wiring: the door v2 code carries the name picked from a live rank record', () => {
  const door = {
    starterId: 'hull:ship_kestrel', seed: 424242, arenaId: 'helios_core', ruleset: 'swarm',
    stake: 'contender', zeroScrapOpening: true, swarmThreats: ['fast_lane', 'thick_pack'], openingLesson: true,
  };
  const pilot = { points: {}, nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID], banked: 0, offer: null };
  const written = doorRunShareCode({ ...door, pilot });
  assert.equal(written.ok, true);
  const decoded = decodeRunShareCode(written.code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.spec.buildName, 'Hail of Knives');
  assert.equal(decoded.spec.s, 424242);
  assert.equal(decoded.spec.k, 'hull:ship_kestrel');
  assert.deepEqual(decoded.spec.q, ['fast_lane', 'thick_pack']);
  assert.equal(applyRunShareCode(written.code).buildName, 'Hail of Knives');

  // The same name from a whole run record.
  const fromRun = doorRunShareCode({ ...door, run: runWith([...times(SWARM_RANK_PLATING_ID, 2), SWARM_RANK_MIND_ID]) });
  assert.equal(decodeRunShareCode(fromRun.code).spec.buildName, 'Calm Hull');

  // No rank record handed over: no name stamped, code otherwise the door's own.
  const bare = doorRunShareCode({ ...door });
  assert.equal(bare.ok, true);
  assert.equal(decodeRunShareCode(bare.code).spec.buildName, undefined);

  // An empty pilot at the door stamps nothing — the door is pre-run, so a
  // bare result there is no record of commitment, not a 'Bare Hull' build.
  for (const emptyPilot of [{}, { nodes: [] }, { points: {}, nodes: [], banked: 1, offer: null }]) {
    const writtenEmpty = doorRunShareCode({ ...door, pilot: emptyPilot });
    assert.equal(writtenEmpty.ok, true);
    assert.equal(
      decodeRunShareCode(writtenEmpty.code).spec.buildName, undefined,
      `empty door pilot ${JSON.stringify(emptyPilot)} stamps no name`,
    );
  }
  // A shapeless run record at the door stamps nothing either.
  const shapeless = doorRunShareCode({ ...door, run: {} });
  assert.equal(decodeRunShareCode(shapeless.code).spec.buildName, undefined);
});

test('caller wiring: finished-run v1 codes carry the name from a rank record or ranked picks', () => {
  const setup = crucibleSetupFor({ starterId: 'physics_toolkit', seed: 4242, arenaId: 'helios_core' }).value;
  const plain = runShareCodeForRun(setup, { seed: 4242, ruleset: 'swarm' });
  assert.equal(decodeRunShareCode(plain).spec.buildName, undefined, 'no record, no name');

  const fromRun = runShareCodeForRun(setup, { seed: 4242, ruleset: 'swarm' },
    { run: runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID]) });
  const fromRunDecoded = decodeRunShareCode(fromRun);
  assert.equal(fromRunDecoded.ok, true);
  assert.equal(fromRunDecoded.spec.v, 1);
  assert.equal(fromRunDecoded.spec.buildName, 'Hail of Knives');
  assert.equal(fromRunDecoded.spec.s, 4242);

  const fromPicks = runShareCodeForRun(setup, {
    seed: 4242, ruleset: 'swarm',
    picks: [{ defId: SWARM_RANK_BOUNCE_ID }, { defId: 'wpn_pulse_laser_s' }, { defId: SWARM_RANK_MIND_ID }],
  });
  assert.equal(decodeRunShareCode(fromPicks).spec.buildName, 'Hail of Knives');

  // A real finished record with no ranked picks is a bare build, named as such.
  const fromBareRun = runShareCodeForRun(setup, { seed: 4242, ruleset: 'swarm' }, { run: runWith([]) });
  assert.equal(decodeRunShareCode(fromBareRun).spec.buildName, 'Bare Hull');
});

/** Mount the real results plate over the stub DOM, clipboard controlled by the test. */
function mountPlate(result, clipboard, state) {
  const savedDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  const root = doc._make('div');
  const bus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
  const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) };
  crucibleResultsScreen.mount(root, { bus, registry, state });
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: clipboard ? { clipboard } : {}, configurable: true, writable: true,
  });
  const restore = () => {
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
    if (savedNavigator) Object.defineProperty(globalThis, 'navigator', savedNavigator);
    else delete globalThis.navigator;
  };
  return { root, restore };
}

test('finished-run band end to end: the copied code carries the name from the live run record', async () => {
  const bus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
  const written = [];
  let plate = null;
  try {
    assert.ok(requestCrucibleRun(bus, crucibleSetupFor({ seed: 4242 }).value, 'swarm'));
    // Picks carry weapons only, as live ones do — the name must arrive from
    // state.run's pilot record, threaded through the band by the plate.
    const result = {
      outcome: 'aborted', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core',
      wave: 14, deepestWave: 14, kills: 212, bestChain: 41, score: 1_240_000,
      picks: [{ verb: 'Ram', defId: 'wpn_concussion_cannon_m', wave: 2 }],
    };
    const state = { run: runWith([SWARM_RANK_SHOT_ID, SWARM_RANK_MIND_ID]) };
    plate = mountPlate(result, { writeText: (t) => { written.push(t); return Promise.resolve(); } }, state);
    const copy = findButtons(plate.root).find((b) => b.textContent === 'Copy result');
    assert.ok(copy, 'the plate offers Copy result');
    copy.listeners.click.forEach((fn) => fn({ target: copy, preventDefault() {}, stopPropagation() {} }));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(written.length, 1, 'one click, one clipboard write');
    const code = written[0].trim().split(/\s+/).at(-1);
    const decoded = decodeRunShareCode(code);
    assert.equal(decoded.ok, true, `copied code decodes: ${code}`);
    assert.equal(decoded.spec.buildName, 'Hail of Knives');
    assert.equal(decoded.spec.s, 4242);
  } finally {
    if (plate) plate.restore();
    clearCrucibleSetup();
    resetCrucibleMetaForTests();
  }
});
