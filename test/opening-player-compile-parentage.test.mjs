import { POST_PROCESS_ROUTE } from '../src/render/renderer.js';
import { stageLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as nextTask } from 'node:timers/promises';
import * as THREE from 'three';
import { collectUniqueCompileSubjects, compileSubjectsAcrossPresents } from '../src/render/compilePresentSlice.js';
import { observePipelineAdmission } from '../src/render/pipelineReadiness.js';

const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const start = source.indexOf('const compileForCurrentTarget = ') + 'const compileForCurrentTarget = '.length;
const end = source.indexOf('\n    const recordAuthoredAdmissionBlockingSlice', start);
assert.ok(start > 0 && end > start);
const compileExpression = source.slice(start, end).trim().replace(/;$/, '');

function fixture({ compileSubject = null, linkBatch = null } = {}) {
  const scene = new THREE.Scene(), player = new THREE.Group(), other = new THREE.Group();
  player.name = 'Authored_Kestrel_Boundary';
  player.userData.authoredAssetState = 'authored';
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  hull.name = 'Authored_Kestrel_Hull'; player.add(hull);
  other.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(player, other);
  const state = { mode: 'loading', simTime: 0, playerId: 1, render: stageLoadSession({ 'paint.firstPlayableFrameAt': null }) };
  const owner = {
    _meshes: new Map([[1, player], [2, other]]),
    _shadowSettingOn: false,
    _shadowDepthEnabled: () => false,
  };
  let resolve, reject;
  const admission = new Promise((yes, no) => { resolve = yes; reject = no; });
  const compiled = [];
  const bindings = {
    POST_PROCESS_ROUTE,
    state, renderer: {}, THREE, shouldSliceFlightAdmission: () => false, makeGpuQueuePacer: () => null,
    compileSubjectColorAndDepth: subject => {
      compiled.push(subject);
      return compileSubject ? compileSubject(subject) : admission;
    },
    collectUniqueCompileSubjects, openingCompileIssueKey: subject => subject.material?.uuid || subject.uuid,
    beginScenePipelineReadinessBatch: () => linkBatch, compileSubjectsAcrossPresents,
    observePipelineAdmission, admissionPaceYield: async () => {},
    postTaskAtBackgroundPriorityBounded: async callback => callback(), pacedFrameSpend: () => 0,
    PACED_FRAME_BUDGET_MS: 4, notePacedFrameSpend() {},
    captureObjectHome: object => ({ object, parent: object.parent }),
    restoreObjectHome: home => home.parent?.add(home.object),
  };
  const compile = new Function(...Object.keys(bindings), `return (${compileExpression});`)
    .call(owner, ...Object.values(bindings));
  return { scene, player, other, hull, state, compiled, compile, resolve, reject };
}

function visibleInScene(root, scene) {
  for (let node = root; node; node = node.parent) {
    if (node.visible === false) return false;
    if (node === scene) return true;
  }
  return false;
}

test('a loading compile still pending at first flight never removes the admitted authored player from its scene', async () => {
  const f = fixture();
  const pending = f.compile([f.player, f.other], {});
  try {
    f.state.mode = 'flight';
    assert.equal(f.state.simTime, 0);
    assert.strictEqual(f.player.parent, f.scene, 'a pending compile must not park the player under an unmounted staging Group');
    assert.equal(visibleInScene(f.player, f.scene), true);
    const submitted = [];
    f.scene.traverseVisible(object => { if (object.isMesh) submitted.push(object); });
    assert.ok(submitted.includes(f.hull), 'the actual authored hull participates in the first scene submission');
  } finally { f.resolve({ ready: true }); await pending; }
});

test('player compile cancellation preserves parentage and never steals a successor binding', async () => {
  const f = fixture();
  const pending = f.compile([f.player, f.other], {});
  const observed = pending.catch(error => error);
  await Promise.resolve();
  const successor = new THREE.Scene(); successor.add(f.player);
  f.reject(new Error('admission superseded'));
  assert.match((await observed).message, /superseded/);
  assert.strictEqual(f.player.parent, successor, 'the retired compile owns no parentage restore after a new scene adopts the player');
});

test('sliced compile cancellation reaches its caller after the sibling and cleanup settle', async () => {
  const playerCompile = Promise.withResolvers();
  const siblingCompile = Promise.withResolvers();
  const abort = Object.assign(new Error('post-route compile owner became inactive'), { name: 'AbortError' });
  const events = [];
  const f = fixture({
    compileSubject: subject => subject === f.hull ? playerCompile.promise : siblingCompile.promise,
    linkBatch: {
      async drain() { events.push('drain'); },
      close() { events.push('close'); },
      restoreEntryTarget() { events.push('restore'); },
    },
  });
  const observed = f.compile([f.player, f.other], {}).catch(error => {
    events.push('caller rejected');
    return error;
  });

  try {
    await nextTask();
    assert.deepEqual(f.compiled, [f.hull, f.other.children[0]]);
    assert.equal(events[0], 'drain');
    playerCompile.reject(abort);
    // Keep the sibling pending for a native task. Node reports any unhandled
    // intermediate rejection during this window even though the caller is observed.
    await nextTask();
    assert.deepEqual(events, ['drain', 'close']);
  } finally {
    playerCompile.resolve();
    siblingCompile.resolve({ ready: true });
  }

  assert.strictEqual(await observed, abort);
  assert.deepEqual(events, ['drain', 'close', 'restore', 'caller rejected']);
});
