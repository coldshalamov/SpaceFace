// PQ-210.00 leaf .00 + ledger D44: no wave ever freezes the fight, and the wave-1 pack never
// pays a GLTFKit_InstancePool chunk promotion inside it.
//
// A packaged hull only promotes its direct mesh into an instance-pool chunk when a SECOND
// same-key owner registers — the first owner parks as a candidate. The launch warm therefore
// builds TWO witnesses per roster hull (test/render-package-pilots.test.mjs pins the promotion
// mechanics themselves; this file pins the warm POLICY that feeds them):
//   - every hull family the seed-4242 ruleset can field arrives as a twin pair, so the chunk
//     (program link + instanceMatrix bufferData) is created behind the loading shell;
//   - every witness's admission→compile chain joins `_rosterPrewarmPending`, the exact set the
//     opening cook holds the shell on BEFORE recording `live.firstFramePoolCensus` — warm
//     completion precedes the pool census, so promotion cannot still be in flight at flight;
//   - a re-admit builds nothing (the ledger dedupes) — the reverted 2026-09-25 twin attempt
//     doubled launch warm work; this pins the no-double-work property.
// The payload side is the real sim publisher (seed 4242, swarm ruleset); the renderer side runs
// the real `_admitSurvivalRosterPrewarm` with a recording visual factory, so the pair count and
// the pending-set drain are behavior, not source text.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';

import { render } from '../src/render/renderer.js';
import { makeEnemySpawnSpec } from '../src/systems/combat.js';
import { SWARM_BOSS_ROTATION, SWARM_ROSTER, bossPackagesFor } from '../src/data/swarmMode.js';

const RENDERER_SOURCE = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

// One REAL spawn-spec exemplar per hull the ruleset can field (the full swarm roster plus boss
// packages) — the payload shape the renderer's admission path consumes. The sim-side publisher
// is deleted (it was never subscribed: the measured launch regression is why); F3-READINESS
// deletes the render half, so this keeps the live admission policy covered meanwhile.
function rosterPayload(t, { wave = 1 } = {}) {
  const ids = new Set();
  for (const entry of SWARM_ROSTER) if (entry && entry.enemyId) ids.add(entry.enemyId);
  for (const boss of SWARM_BOSS_ROTATION) {
    for (const pkg of bossPackagesFor(boss)) if (pkg && pkg.enemyId) ids.add(pkg.enemyId);
  }
  const enemyIds = [...ids].sort();
  const specs = enemyIds.map((enemyId) => {
    const spec = makeEnemySpawnSpec(enemyId, 1, { x: 0, z: 0 });
    spec.id = `survival-roster-prewarm:${enemyId}`;
    spec.data = spec.data && typeof spec.data === 'object' ? spec.data : {};
    spec.data.rosterPrewarm = true;
    spec.data.enemyId = enemyId;
    return spec;
  });
  return [{ wave, enemyIds, specs }];
}

// Recording stand-in for the visual factory: the real factory composes authored GLBs; the warm
// policy under test (how many witnesses per spec, what joins the census hold) is factory-agnostic.
function recordingVf() {
  const builds = [];
  return {
    builds,
    build(spec) {
      builds.push(spec);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
      mesh.name = `warm:${spec && spec.id}`;
      return mesh;
    },
  };
}

function warmHarness(vf) {
  const scene = new THREE.Scene();
  const compiled = [];
  const owner = {
    renderer: {},
    scene,
    vf,
    state: {
      world: { currentSectorId: null },
      render: {
        compileObjectPipelines: (subject) => {
          compiled.push(subject);
          return Promise.resolve({});
        },
      },
    },
    _meshes: new Map(),
    _rosterPrewarmIds: new Set(),
    _rosterPrewarmWeaponIds: new Set(),
    _rosterPrewarmRoots: [],
    _rosterPrewarmPending: new Set(),
    _rosterPrewarmPendingLabels: new WeakMap(),
    // The warm's catalog leg is a real method on the render object; delegate so the pending
    // set carries every real member the cook's hold would wait on (its GLB loads fail fast
    // and gracefully in node — `.catch(() => null)` per file).
    _admitRosterPartCatalog(...args) { return render._admitRosterPartCatalog.apply(this, args); },
    _drainRosterPrewarmCohort(...args) { return render._drainRosterPrewarmCohort.apply(this, args); },
    // The drain notes each family's first witness for the hull-carrier window.
    _noteHullWitness(...args) { return render._noteHullWitness.apply(this, args); },
  };
  return { owner, scene, compiled };
}

async function drainPending(owner) {
  // Warm completion is the pending set emptying: every member's chain resolves, its finally
  // removes it. Bounded rounds — a hung chain must fail the test, not hang it.
  for (let round = 0; round < 50 && owner._rosterPrewarmPending.size > 0; round++) {
    await Promise.allSettled([...owner._rosterPrewarmPending]);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return owner._rosterPrewarmPending.size;
}

test('the launch warm twins every roster hull so the pool chunk promotes behind the shell', async (t) => {
  const payload = rosterPayload(t)[0];
  assert.ok(payload && Array.isArray(payload.specs) && payload.specs.length > 0,
    'the seed-4242 swarm publisher emits a real spec set');
  const shipSpecs = payload.specs.filter((spec) => spec && spec.type === 'ship');
  assert.ok(shipSpecs.length > 0, 'the payload carries ship exemplars');

  const vf = recordingVf();
  const { owner, scene } = warmHarness(vf);
  render._admitSurvivalRosterPrewarm.call(owner, payload);
  // The cohort drain paces itself on wall-clock slices — asserting before the pending set
  // empties races a mid-drain yield. Warm completion IS the pending set emptying, and the
  // drive promise is itself a member, so draining first is the deterministic shape.
  assert.equal(await drainPending(owner), 0,
    'the cohort drain completes before the twin census — the cook holds on the same set');

  for (const spec of shipSpecs) {
    const twins = vf.builds.filter((built) => built && built.id === spec.id);
    assert.equal(twins.length, 2,
      `${spec.id} is built twice: the second same-key owner is what promotes the first into a ` +
      'GLTFKit_InstancePool chunk at warm time instead of on the first live twin spawn');
    assert.strictEqual(twins[0], spec,
      'both witnesses ride the identical spec — same fitSeed/palette, i.e. the exact pool keys ' +
      'the live spawn must already find');
  }
  for (const spec of shipSpecs) {
    assert.ok(owner._rosterPrewarmIds.has(spec.id), `${spec.id} is ledgered against rebuilds`);
  }
  // The twin boundaries mount hidden and stay owned: retention is what keeps the promoted
  // chunks resident until run end.
  const twinRoots = scene.children.filter((object) => shipSpecs.some((spec) => spec.id === object.userData?.rosterPrewarm));
  assert.equal(twinRoots.length, shipSpecs.length * 2, 'every witness boundary mounts on the scene');
  for (const root of twinRoots) {
    assert.equal(root.visible, false, 'a witness never draws');
    assert.ok(owner._rosterPrewarmRoots.includes(root), 'the witness stays owned for run-end release');
  }
});

test('every witness chain joins the pending set, drains it, and compiles behind the shell', async (t) => {
  const payload = rosterPayload(t)[0];
  const shipSpecs = payload.specs.filter((spec) => spec && spec.type === 'ship');
  const vf = recordingVf();
  const { owner, compiled } = warmHarness(vf);
  // Membership is minted as the paced drain progresses, so size-at-t0 is a wall-clock race.
  // Count admissions through the whole drain instead — every twin chain must have joined.
  const pendingAdds = [];
  const add = owner._rosterPrewarmPending.add.bind(owner._rosterPrewarmPending);
  owner._rosterPrewarmPending.add = (value) => { pendingAdds.push(value); return add(value); };

  render._admitSurvivalRosterPrewarm.call(owner, payload);
  const remaining = await drainPending(owner);

  assert.ok(pendingAdds.length >= shipSpecs.length * 2,
    'both twins per hull held a place in the census-hold set while the drain ran');
  assert.equal(remaining, 0,
    'warm completion is observable as an empty `_rosterPrewarmPending` — the exact condition ' +
    'the opening cook waits for before the pool census');
  for (const spec of shipSpecs) {
    const compiledTwins = compiled.filter((subject) => subject.name === `warm:${spec.id}`);
    assert.equal(compiledTwins.length, 2,
      `${spec.id}: both witnesses compile through the warm's own lane before the set drains — ` +
      'a witness that compiled after flight would link its pool variant inside the round');
  }
});

test('the settled part catalog leaves the presented scene but stays owned', async (t) => {
  // Audit m008: the hidden catalog root (~30 part holders, count-0 instanced twins, pool
  // witness stubs) is not a bounded warm root, so while parented to the scene it pays into
  // every matrix/readiness walk for the whole run. Once every decode lane settles the subtree
  // leaves the presented scene — the twin roots above still mount on `scene` directly — while
  // `_rosterPartCatalogRoot` keeps it reachable for cohort sweeps and run-end release.
  const payload = rosterPayload(t)[0];
  const vf = recordingVf();
  const { owner, scene } = warmHarness(vf);

  render._admitSurvivalRosterPrewarm.call(owner, payload);
  assert.equal(await drainPending(owner), 0,
    'the catalog settle promise is itself a pending member — draining awaits the unparent');

  const root = owner._rosterPartCatalogRoot;
  assert.ok(root && root.name === 'SF_RosterPrewarm_PartCatalog',
    'the catalog root stays reachable for cohort sweeps and run-end release');
  assert.equal(root.parent, null,
    'a settled catalog root no longer rides the presented scene');
  assert.ok(!scene.children.includes(root),
    'the presented scene no longer walks the catalog subtree');
});

test('a re-admit builds nothing: the ledger dedupes, no doubled launch warm work', async (t) => {
  const payload = rosterPayload(t)[0];
  const vf = recordingVf();
  const { owner } = warmHarness(vf);

  render._admitSurvivalRosterPrewarm.call(owner, payload);
  const buildsAfterFirst = vf.builds.length;
  const pendingAfterFirst = owner._rosterPrewarmPending.size;
  assert.ok(buildsAfterFirst > 0);

  render._admitSurvivalRosterPrewarm.call(owner, payload);

  assert.equal(vf.builds.length, buildsAfterFirst,
    'the second publish (wave 2 re-emits the roster) rebuilds nothing — the reverted twin ' +
    'attempt failed partly by doubling launch warm work');
  assert.equal(owner._rosterPrewarmPending.size, pendingAfterFirst,
    'the re-admit queues no new census-hold work');
});

test('the cook holds the shell for the warm before the pool census runs', () => {
  // Order pin for the seam the behavior above feeds: the rosterPrewarmSettle hold (which
  // awaits `_rosterPrewarmPending` and drains queued pipeline admissions) must be recorded
  // before `live.firstFramePoolCensus` — promotion happens inside those admissions, so a
  // census that preceded the hold could watch witnesses still in flight (the reverted
  // attempt's failure mode).
  const settle = RENDERER_SOURCE.indexOf("'live.rosterPrewarmSettle'");
  const census = RENDERER_SOURCE.indexOf("'live.firstFramePoolCensus'");
  const seal = RENDERER_SOURCE.indexOf("'live.finalPipelineSeal'");
  assert.ok(settle > 0, 'the settle hold exists in the opening cook');
  assert.ok(census > settle, 'the pool census follows the roster-prewarm settle');
  assert.ok(seal > census, 'the final pipeline seal follows the census');
  // The hold must actually await the pending set, not merely record it.
  const holdBlock = RENDERER_SOURCE.slice(RENDERER_SOURCE.indexOf('if (this._rosterPrewarmPending'), settle);
  assert.match(holdBlock, /Promise\.allSettled\(pending\)/,
    'the hold awaits the same set the warm fills');
});

test('launch shares a real package plan with chunk promotion and pays once per surface', async () => {
  const { shipPoolWarmSubjects, warmRenderPackageShipPool } = await import('../src/render/partsLibrary.js');
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  holder.visible = false;
  scene.add(holder);
  const source = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  source.name = 'FreightPlate';
  const entries = [{ source }, { source }];
  let opened = 0, released = 0;
  const record = {
    assetId: 'test/ship', primitives: [{ name: source.name, tags: {} }],
    renderPackage: { createInstance() {
      opened++;
      return { planEntries: entries, dispose() { released++; } };
    } },
  };
  const subjects = shipPoolWarmSubjects(record, [{}, {}], entries);
  assert.equal(opened, 0, 'the launch census never clones the package again');
  assert.equal(subjects.length, 1);
  const root = new THREE.Group();
  const plate = source.clone(), carrier = source.clone(), trim = source.clone();
  carrier.add(new THREE.Group());
  trim.material = new THREE.MeshStandardMaterial({ transparent: true });
  const specimen = { root, planNodes: [root, plate, carrier, trim],
    planEntries: [{ source: root }, ...entries, { source: trim }] };
  root.add(plate, carrier, trim);
  assert.equal(warmRenderPackageShipPool(scene, record, subjects, holder, specimen), 2);
  assert.equal(plate.parent, null, 'the warm clone no longer compiles the unused raw hull');
  assert.ok(carrier.parent === root && trim.parent === root, 'keep transforms and private surfaces');
  root.add(plate);
  assert.equal(warmRenderPackageShipPool(scene, record, subjects, holder), 0);
  assert.ok(plate.parent === root, 'a player or unscoped warm retains direct meshes');
  assert.equal(warmRenderPackageShipPool(scene, record, subjects, holder, specimen), 0);
  assert.equal(plate.parent, null, 'a second launch reuses resident chunks');
  assert.equal(holder.children.length, 2, 'only a single pair of hidden owners');
  assert.equal(shipPoolWarmSubjects(record, [{}])[0].key, subjects[0].key);
  assert.deepEqual([opened, released], [1, 1], 'a standalone catalog probe releases its lease');
});
