// R046 (NIGHT-2 20261219T000100Z) — secondRinseVisuals needsUpdate sites + dispose traverse.
//
// LANDED: per-attribute derivation gates in the existing owner
// (createSecondRinseVisualDriver.update). STOP-COLD (pinned, no hunk): dispose traverse.
//
// Per-site census (secondRinseVisuals.js at before-hash
// 36bedb4fcf4a20760eefb918d6cefdd8a7d4ccce5ad405f3bbe47f54f4f4b596; attack
// lines are pre-hunk numbers). Owner: the driver closure created at L54,
// banked only by authoredMotion.js (bankDriver :178-182, haspDriver :211;
// updateAuthoredMotion :399 calls haspDriver.update once per presented
// frame). update() re-validates live id+generation+state membership
// (L257-259) and reads simTime from worldNowFor(state) (L260 =
// worldFrame.t managed, worldFrame.js:247-251, else state.simTime) and
// reduced from a11y.reducedMotion (L261). Carriers are retained in the
// driver's geometries for its whole life; the only per-frame transient is
// secondRinsePresentation's {flag, clapAt, cutAt} (systems/secondRinse.js
// :283-291), whose scalars the gates read but never retain by reference.
// No other src/ writer touches these arrays (the two mesh names are read
// only by tests); dynamicBufferRanges never registers them.
// - points (white sheets, L266-273): 3 meshes (whites[], PlaneGeometry
//   16x14.4 8x8 segs at L128-129) x81 verts, position itemSize 3, 972 B
//   each. Sole writer is the loop at L267-271, writing ONLY component z
//   from retained clothBase slices (L135): z = free(x) * (0.5+0.55*
//   sin(x*0.8+y*0.1 + (reduced ? i : simTime*1.2+i))). Inputs: reduced,
//   simTime (non-reduced only), sheet index i. Gate keys exactly those.
// - cloth (blue sheet, L307-313): 1 mesh (PlaneGeometry 16x32 8x16 at
//   L151) x153 verts, 1836 B. Sole writer loop L307-311 writes ONLY z
//   from retained clothBase (L248): z = reduced ? 0 : sin(y*0.28+x*0.16
//   -simTime*4) * loose(y) * (flag==='open' ? 0.6 : 0.12). Inputs:
//   reduced, simTime, openFlag. Gate keys exactly those.
// - print (boat, L315-324): 1 mesh (boatGeometry() L36-47, custom
//   non-indexed 18 verts) 216 B. Sole writer loop L317-322 writes ONLY
//   y from retained printBase (L250): y = -disp/1.65, disp from rotated
//   (bx,by) with pc/ps of boatPivot.rotation.z (set by the flag block
//   above in the same update: open 0, crooked PI*age(clapAt,simTime),
//   cut 0). Inputs: reduced, simTime, openFlag, boatPivot.rotation.z
//   (read live, after the flag block). Gate keys exactly those.
// - normals (all five geometries): computeVertexNormals (L273/L313/L324)
//   is a deterministic function of the just-written positions + the
//   never-changed index; skipping it on a clean gate leaves byte-identical
//   CPU normals. It ends with normal.needsUpdate=true (served
//   three.core.js:19216), so each recompute is one more version bump —
//   counted below as the second element of every delta pair.
// - dispose traverse (L340-344): STOP-COLD. Group membership is fixed at
//   construction (all adds precede root.add(group) L247; the group ref is
//   closure-private, nothing adds after return), retained for the driver
//   life, and the walk is the ONLY complete membership: whites[]/named
//   refs miss hem/clip children (L138-144), lineBetween meshes, ribs and
//   arm parts. The traverse IS the existing-membership consumer; a
//   retained list would walk the same nodes once. One-shot behind the
//   retired guard (L338-339) at detach, never per frame. Pinned in D.
//
// Served GPU semantics (index.html:108 maps "three" to
// ./vendor/three.module.js re-exporting vendor/three.core.js):
// - three.core.js BufferAttribute: needsUpdate setter L16852-16856
//   (true -> version++ only); addUpdateRange L16878-16882 (push only, NO
//   version bump); clearUpdateRanges L16887-16891 (length=0). This driver
//   never queues ranges (asserted empty below), so no stale range can
//   survive a clean gate; a bumped update uploads the whole array.
// - three.module.js WebGLAttributes: buffers WeakMap L436; update()
//   L718-720 cache miss -> createBuffer full-array bufferData (L510-522
//   page=null) or the paged path copies the full CURRENT array into the
//   page (L480-508); createBuffer does not clear updateRanges; version-
//   gated updateBuffer L722-748 (uploads iff cached version lags);
//   empty ranges -> full bufferSubData L599-602; ranges -> sort+merge
//   adjacent(+1 gap) L615-648, per-range bufferSubData L650-657, clear
//   L659. Skipping a bump therefore submits zero bytes while the GPU (or
//   a later cache-miss/paged full upload of the untouched CPU array)
//   holds byte-identical values — first draw, unchanged, transition
//   (any key mismatch rewrites+bumps exactly as before), detach.
// - Device replacement: createGLContextState L17711 builds
//   `new WebGLAttributes` L17741 (fresh WeakMap); onContextRestore
//   L18452-18459 -> restoreGLContext/initGLContext L18459-18469 installs
//   it, so the next draw is a cache miss = full upload of the current CPU
//   array whatever the version. Node has no GL: test E pins the CPU
//   precondition (fresh attributes version 0 + empty ranges on slot
//   reuse, byte-identical arrays), the upload itself is derived above.
// - Node seam: tests import node_modules three 0.186.1, whose
//   BufferAttribute setter is the same version++ (three.core.js
//   L17069-17073); version deltas + updateRanges are counted here, GL
//   uploads are not executed.
//
// Evidence (identical input, before vs after): per dirty update the
// before-code always walks 414 position verts (3x81+153+18), recomputes
// normals over 646 tris (3x128+256+6) and bumps 5 position + 5 normal
// versions = ten full-array uploads when drawn (4968 B positions +
// 4968 B normals). Advancing simTime (ordinary motion): unchanged —
// gates never hit, counts identical to before. Frozen simTime or
// reduced-motion frames: after the first such update the gates hit and
// walks/bumps/uploads drop to 0 with byte-identical arrays (tests A-C).
// Matrices (sheet luff, tumbler, whip/blue/boatPivot/arm, visibility)
// stay unconditional; no shader/material/culling/cadence/draw change.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { SECOND_RINSE as C } from '../src/data/secondRinse.js';
import { secondRinse } from '../src/systems/secondRinse.js';
import { createSecondRinseVisualDriver } from '../src/render/secondRinseVisuals.js';

function fixture() {
  const bus = createBus(), voices = [];
  const state = { mode: 'flight', timeScale: 1, simTime: 0, tick: 0, run: { kind: 'adventure' },
    world: { currentSectorId: C.sectorId }, playerId: 1, entities: new Map(), entityList: [] };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) { const e = makeEntity({ ...spec, id: nextId++ }); state.entities.set(e.id, e); state.entityList.push(e); return e; },
    removeEntity(id) { const e = state.entities.get(id); if (e) { e.alive = false; state.entities.delete(id); } },
    voice: { say(p) { voices.push(p); return true; } },
  };
  helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 8 });
  const system = Object.create(secondRinse);
  system.init({ state, bus, helpers });
  const skiff = system.place();
  return { state, system, skiff };
}

function mount(f) {
  const root = new THREE.Group();
  const driver = createSecondRinseVisualDriver(root, f.skiff);
  assert.ok(driver);
  const blue = root.getObjectByName('second-rinse-blue-sheet');
  const boat = root.getObjectByName('second-rinse-boat-print');
  const sheets = [];
  root.traverse((o) => { if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.geometry.attributes.position.count === 81) sheets.push(o); });
  assert.equal(sheets.length, 3);
  const attrs = [...sheets, blue, boat].map((mesh) => ({
    pos: mesh.geometry.attributes.position, nor: mesh.geometry.attributes.normal,
  }));
  assert.deepEqual(attrs.map((a) => a.pos.count), [81, 81, 81, 153, 18]);
  assert.deepEqual(attrs.map((a) => a.pos.array.byteLength), [972, 972, 972, 1836, 216]);
  return { root, driver, blue, boat, sheets, attrs };
}

const vers = (m) => m.attrs.map((a) => [a.pos.version, a.nor.version]);
const deltas = (before, after) => after.map((v, i) => [v[0] - before[i][0], v[1] - before[i][1]]);
const bytes = (m) => m.attrs.map((a) => [
  Uint32Array.from(new Uint32Array(a.pos.array.buffer, a.pos.array.byteOffset, a.pos.array.byteLength / 4)),
  Uint32Array.from(new Uint32Array(a.nor.array.buffer, a.nor.array.byteOffset, a.nor.array.byteLength / 4)),
]);
const draw = (f, m, a11y = {}) => m.driver.update(f.skiff, 0, a11y, f.state);
const ALL_ONE = [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1]];
const ALL_ZERO = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]];

test('A: first draw bumps all ten versions; unchanged bumps nothing; advancing bumps all again', (t) => {
  const f = fixture(); f.state.simTime = 2;
  const m = mount(f); t.after(() => m.driver.dispose());
  let v = vers(m);
  assert.deepEqual(v.map((x) => x[0]), [0, 0, 0, 0, 0], 'fresh position attributes start at version 0');
  draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ONE, 'first handoff: 5 position + 5 normal bumps');
  const b1 = bytes(m);
  for (const a of m.attrs) assert.equal(a.pos.updateRanges.length, 0, 'driver never queues ranges');
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'unchanged frame: zero walks/bumps (was 414 verts + 10 bumps)');
  assert.deepEqual(bytes(m), b1, 'unchanged frame submits byte-identical arrays');
  f.state.simTime = 2 + 1 / 60;
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ONE, 'advancing time rewrites everything, as before');
  assert.notDeepEqual(bytes(m), b1, 'advancing time changes the bytes');
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'gate re-arms on the new time');
});

test('B: reduced motion is static — advancing time under reduced bumps nothing after the transition', (t) => {
  const f = fixture(); f.state.simTime = 2;
  const m = mount(f); t.after(() => m.driver.dispose());
  draw(f, m);
  f.state.simTime = 2.5;
  let v = vers(m); draw(f, m, { reducedMotion: true });
  assert.deepEqual(deltas(v, vers(m)), ALL_ONE, 'flip to reduced is a transition write');
  const cloth = m.blue.geometry.attributes.position;
  for (let i = 0; i < cloth.count; i++) assert.ok(cloth.array[i * 3 + 2] === 0, 'reduced cloth z is 0');
  const b1 = bytes(m);
  f.state.simTime = 3.5;
  v = vers(m); draw(f, m, { reducedMotion: true });
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'reduced + advancing time: still static, zero bumps');
  assert.deepEqual(bytes(m), b1);
  f.state.simTime = 4.5;
  v = vers(m); draw(f, m, { reducedMotion: true });
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'reduced frames stay clean indefinitely');
  v = vers(m); draw(f, m, {});
  assert.deepEqual(deltas(v, vers(m)), ALL_ONE, 'flip back at the same time rewrites (reduced is a gate input)');
  assert.ok(cloth.array.some((val, i) => i % 3 === 2 && val !== 0), 'cloth moves again');
  v = vers(m); draw(f, m, {});
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO);
});

test('C: flag transitions at frozen time rewrite only the carriers whose inputs changed', (t) => {
  const f = fixture(); f.state.simTime = 2;
  const m = mount(f); t.after(() => m.driver.dispose());
  draw(f, m);
  const open = bytes(m);
  f.system.deserialize({ flag: 'crooked' });
  let v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), [[0, 0], [0, 0], [0, 0], [1, 1], [1, 1]],
    'crooked: sheets are flag-independent (clean), cloth amplitude + print turn rewrite');
  assert.deepEqual(bytes(m).slice(0, 3), open.slice(0, 3), 'sheet bytes untouched by the flag');
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'frozen crooked frame (clapAt null => age 1) is clean');
  const crooked = bytes(m);
  f.system.deserialize({ flag: 'cut' });
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), [[0, 0], [0, 0], [0, 0], [0, 0], [1, 1]],
    'cut: cloth inputs unchanged (same non-open amp), print turn PI->0 rewrites');
  assert.deepEqual(bytes(m)[3], crooked[3], 'cloth bytes identical across crooked->cut at frozen time');
  assert.equal(m.blue.visible, false, 'cut at age 1 hides the blue sheet (matrix/visibility untouched)');
  f.system.deserialize({ flag: 'open' });
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), [[0, 0], [0, 0], [0, 0], [1, 1], [1, 1]],
    'reopen at frozen time: sheets stay clean, cloth+print rewrite on openFlag');
  assert.equal(m.blue.visible, true);
});

test('D: dispose traverse walks the group exactly once and frees every geometry/material (STOP-COLD pin)', (t) => {
  const f = fixture(); f.state.simTime = 2;
  const m = mount(f);
  draw(f, m);
  const group = m.root.getObjectByName('second-rinse-body');
  assert.ok(group);
  let geoCalls = 0, matCalls = 0, geoEvents = 0, matEvents = 0;
  group.traverse((o) => {
    if (o.geometry) { geoCalls++; o.geometry.addEventListener('dispose', () => geoEvents++); }
    if (Array.isArray(o.material)) matCalls += o.material.length;
    else if (o.material) matCalls++;
    for (const mat of Array.isArray(o.material) ? o.material : (o.material ? [o.material] : [])) {
      mat.addEventListener('dispose', () => matEvents++);
    }
  });
  assert.ok(geoCalls > 40 && matCalls > 40, 'subtree is dozens of meshes (census walk size)');
  m.driver.dispose();
  assert.equal(geoEvents, geoCalls, 'every traversed geometry disposed exactly once');
  assert.equal(matEvents, matCalls, 'every traversed material disposed exactly once');
  assert.equal(group.parent, null);
  assert.equal(m.root.getObjectByName('second-rinse-body'), undefined, 'group detached from root');
  const v = vers(m);
  m.driver.dispose();
  assert.equal(geoEvents, geoCalls, 'second dispose is retired-guarded: traverse does not re-walk');
  draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'update after dispose is a no-op');
});

test('E: slot reuse recreates fresh attributes (device-replacement precondition) with identical bytes', (t) => {
  const f = fixture(); f.state.simTime = 2;
  const first = mount(f);
  draw(f, first);
  const b1 = bytes(first);
  first.driver.dispose();
  const m = mount(f); t.after(() => m.driver.dispose());
  assert.notEqual(m.blue.geometry, first.blue.geometry, 'reuse builds fresh geometries/attributes');
  for (const a of m.attrs) {
    assert.equal(a.pos.version, 0, 'fresh attribute: version 0 (cache-miss precondition)');
    assert.equal(a.pos.updateRanges.length, 0, 'fresh attribute: no stale ranges');
  }
  let v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ONE, 'first handoff on the reused slot bumps all ten');
  assert.deepEqual(bytes(m), b1, 'fresh-slot submitted bytes identical to the retired driver at same input');
  v = vers(m); draw(f, m);
  assert.deepEqual(deltas(v, vers(m)), ALL_ZERO, 'unchanged on the reused slot uploads nothing');
});
