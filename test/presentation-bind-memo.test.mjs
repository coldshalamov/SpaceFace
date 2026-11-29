// Bind on change (doc 23 T3): a body is bound once per (entity, life, body, appearance, world).
// The memo may only say "current" while nothing a bind reads has changed. A missed invalidation
// is a ship that keeps a stale LOD family, damage state or hit flash, so every event that must
// force a fresh bind has its own case here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import {
  PRESENTATION_BIND_STAMP_FIELDS, forgetPresentationBind, notePresentationBind, presentationBindIsCurrent,
} from '../src/render/presentationBindMemo.js';

function fixture() {
  const world = createPresentationWorld();
  const state = {
    playerId: 1,
    contextRestoreSeq: 0,
    world: { enterSerial: 3, currentSectorId: 'helios' },
    render: { admissionRunGeneration: 7, combatActors: { active: true, epoch: 11 } },
  };
  const entity = {
    id: 42, type: 'ship', occupantGeneration: 5, alive: true, pos: { x: 0, y: 0, z: 0 }, radius: 4,
    flags: {}, visualRecipe: { key: 'wasp:a' }, appearanceRevision: 2, data: {},
  };
  const hull = { uuid: 'hull-1' };
  const material = { transparent: false };
  const mesh = {
    parent: {}, material, children: [{}, {}],
    userData: {
      presentationEntityId: 42, authoredAssetState: 'authored', authoredCompositionId: 'comp-1',
      authoredVisualRoot: 'wasp', hull, presentationShipRecipeKey: 'wasp:a',
    },
  };
  const owner = { state, _presentationWorld: world, _presentationHandleScratch: {} };
  const handle = world.allocateEntity(entity);
  assert.ok(handle, 'the fixture row allocates');
  assert.equal(world.bindMesh(handle, mesh, entity, 4), true);
  entity.mesh = mesh;
  return { world, state, entity, mesh, owner, handle };
}

function bound() {
  const f = fixture();
  assert.equal(notePresentationBind(f.owner, f.entity, f.mesh, true), true);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), true, 'an untouched bind is current');
  return f;
}

test('a completed bind is current, and stays current while nothing changes', () => {
  const f = bound();
  for (let i = 0; i < 5; i++) assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), true);
});

test('a body that was never bound, or was bound as a not-remembered kind, is never current', () => {
  const f = fixture();
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false);
  notePresentationBind(f.owner, f.entity, f.mesh, true);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), true);
  notePresentationBind(f.owner, f.entity, f.mesh, false);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false, 'memoable=false forgets');
  notePresentationBind(f.owner, f.entity, f.mesh, true);
  forgetPresentationBind(f.mesh);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false);
});

// One case per event. Each mutates exactly one input of a bound fixture.
const EVENTS = [
  ['death: the row is unbound', (f) => { f.world.unbindMesh(f.entity.id, f.mesh); }],
  ['death: the row is retired', (f) => { f.world.retire(f.entity.id); }],
  ['death: the row is doomed', (f) => { f.world.doomed[f.handle.slot] = 1; }],
  ['spawn into a reused id: a new occupant life', (f) => { f.entity.occupantGeneration = 6; }],
  ['a different entity object asks about the same body', (f) => { f.entity = { ...f.entity }; f.entity.mesh = f.mesh; }],
  ['the entity now points at another body', (f) => { f.entity.mesh = {}; }],
  ['the body was re-stamped for another entity id', (f) => { f.mesh.userData.presentationEntityId = 43; }],
  ['the body is not in the scene (its bind still owes the residency hold)', (f) => { f.mesh.parent = null; }],
  ['sector change: a new world enter serial', (f) => { f.state.world.enterSerial += 1; }],
  ['sector change: a new current sector', (f) => { f.state.world.currentSectorId = 'cinder'; }],
  ['Again / new run: a new admission run', (f) => { f.state.render.admissionRunGeneration += 1; }],
  ['a restored GPU context', (f) => { f.state.contextRestoreSeq += 1; }],
  ['the combat packet rotated: a new epoch', (f) => { f.state.render.combatActors.epoch += 1; }],
  ['the combat packet went inactive', (f) => { f.state.render.combatActors.active = false; }],
  ['the player id moved', (f) => { f.state.playerId = 42; }],
  ['the entity became force-rendered', (f) => { f.entity.flags.forceRender = true; }],
  ['the entity became never-culled', (f) => { f.entity.flags.neverCull = true; }],
  ['load completion: the authored state changed', (f) => { f.mesh.userData.authoredAssetState = 'pending'; }],
  ['an authored commit swapped the body content: a new composition id', (f) => { f.mesh.userData.authoredCompositionId = 'comp-2'; }],
  ['a new authored visual root', (f) => { f.mesh.userData.authoredVisualRoot = 'wasp_lod1'; }],
  ['a rebuilt hull object', (f) => { f.mesh.userData.hull = { uuid: 'hull-2' }; }],
  ['the body was rebuilt for another ship recipe', (f) => { f.mesh.userData.presentationShipRecipeKey = 'wasp:b'; }],
  ['the entity changed recipe', (f) => { f.entity.visualRecipe = { key: 'wasp:b' }; }],
  ['the entity changed fit: a new appearance revision', (f) => { f.entity.appearanceRevision += 1; }],
  ['the root material changed (submit lane)', (f) => { f.mesh.material = { transparent: true }; }],
  ['a part was attached in place', (f) => { f.mesh.children.push({}); }],
  ['a part was removed in place', (f) => { f.mesh.children.pop(); }],
];

for (const [name, mutate] of EVENTS) {
  test(`not current after: ${name}`, () => {
    const f = bound();
    mutate(f);
    assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false, name);
  });
}

test('a retired row that is re-allocated and re-bound is not current until its bind is recorded', () => {
  const f = bound();
  f.world.retire(f.entity.id);
  const handle = f.world.allocateEntity(f.entity);
  f.world.bindMesh(handle, f.mesh, f.entity, 4);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false, 'the slot generation moved');
  notePresentationBind(f.owner, f.entity, f.mesh, true);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), true);
});

test('a bind transferred to another owner of the same row is not current for the first owner', () => {
  const f = bound();
  const packetActor = { ...f.entity, mesh: f.mesh };
  f.world.bindMesh(f.handle, f.mesh, packetActor, 4);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false);
});

test('a bind that never reached the world is not remembered', () => {
  const f = fixture();
  f.world.unbindMesh(f.entity.id, f.mesh);
  assert.equal(notePresentationBind(f.owner, f.entity, f.mesh, true), false);
  assert.equal(presentationBindIsCurrent(f.owner, f.entity, f.mesh), false);
});

test('every stamp field has an invalidation case above', () => {
  // The list is the contract: adding a field without a case here is a missed invalidation waiting.
  assert.deepEqual([...PRESENTATION_BIND_STAMP_FIELDS].sort(), [
    'admission', 'assetState', 'children', 'composition', 'context', 'enterSerial', 'entity', 'epoch',
    'forceRender', 'hull', 'life', 'material', 'neverCull', 'playerId', 'recipeKey', 'revision',
    'sector', 'shipRecipeKey', 'slotGeneration', 'visualRoot',
  ]);
});

test('the renderer records every completed bind and the reconcile pass asks before binding', () => {
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const bind = source.slice(source.indexOf('  _bindPresentationMesh(entity, mesh) {'));
  const bindBody = bind.slice(0, bind.indexOf('\n  },'));
  assert.match(bindBody, /notePresentationBind\(this, entity, mesh, !\(entity\.id === this\.state\.playerId/,
    'a completed bind is recorded, with the never-remembered kinds excluded');
  for (const kind of ['entity.data?.nemesis', 'entity.data?.livingHull', 'entity.fieldResident === true',
    'isCargoPresentation(entity)', 'isPhysicalMachinery(entity)', 'ceresWorkfleetRole(entity)', 'isOrchardFrame(entity)']) {
    assert.ok(bindBody.includes(kind), `${kind} binds are never remembered`);
  }
  const reconcile = source.slice(source.indexOf('  *_reconcileMeshesSteps(options = {}) {'));
  const reconcileBody = reconcile.slice(0, reconcile.indexOf('\n  },'));
  assert.match(reconcileBody, /if \(!presentationBindIsCurrent\(this, entity, mesh\)\) this\._bindPresentationMesh\(entity, mesh\);/);
});
