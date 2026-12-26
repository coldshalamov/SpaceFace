import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { scheduleDeviceCheck } from '../src/render/gpuQueuePace.js';
import { flightTablePending, precompileFlightTable, prepareFlightPrograms } from '../src/render/pipelineReadiness.js';

test('a committed load brings long links forward without changing cache slots or the title order', async t => {
  const previousDocument = globalThis.document;
  const overlay = { classList: { contains: () => false }, dataset: { loadingStage: 'render-pipelines' } };
  globalThis.document = { getElementById: () => overlay };
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const recipes = Object.freeze([
    ...Array.from({ length: 4 }, () => ({ shaderID: 'basic' })),
    ...Array.from({ length: 2 }, () => ({ shaderID: 'depth' })),
    { shaderID: 'physical', instancing: true, fragmentShader: 'a' },
    { shaderID: 'physical', instancing: true, fragmentShader: 'ab' },
    { shaderID: 'physical', instancing: true, fragmentShader: 'short' },
    { shaderID: 'physical', batching: true, fragmentShader: 'full illustrated hull' },
  ]);
  async function run(commit) {
    const gl = {}, issued = [], reflected = new Set();
    let loading = false;
    const renderer = {
      getContext: () => gl, info: { programs: [] },
      userData: { spacefaceHiddenLinkWindow: () => loading },
      spacefaceProgramFactory: { declaredPrograms: () => recipes },
      compileFlightPrograms(batch, first) {
        return batch.map((recipe, offset) => {
          const index = first + offset;
          assert.equal(recipe, recipes[index], 'slot belongs to the original recipe on every retry');
          issued.push(index);
          if (index === 9) loading = false; // the load is cancelled while the table is still draining
          const link = { program: {}, isReady: () => true, getUniforms() { reflected.add(index); } };
          this.info.programs.push(link);
          return link;
        });
      },
    };
    const ready = precompileFlightTable(renderer, {});
    assert.deepEqual(issued, [0, 1, 2]);
    loading = commit;
    assert.equal((await ready).size, recipes.length);
    assert.equal(reflected.size, recipes.length);
    return issued;
  }
  assert.deepEqual(await run(false), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const order = await run(true);
  assert.deepEqual(order.slice(0, 5), [0, 1, 2, 3, 9]);
  assert.ok(order.indexOf(4) < order.indexOf(6), 'cancel returns unissued work to the original order');
  assert.deepEqual(order.slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('a required hull waits for its own link and upload while the full boot table still gates reveal', async () => {
  const gl = { isContextLost: () => false };
  const render = {}, scene = new THREE.Scene(), order = [];
  const wake = Promise.withResolvers(), upload = Promise.withResolvers();
  function program(name, ready = false) {
    return { name, program: {}, ready, isReady() { return this.ready; },
      getUniforms() { order.push('reflect ' + name); } };
  }
  const table = [program('hull'), program('effect'), program('sector'), program('next', true)];
  table[0].shaderID = 'physical';
  table[1].shaderID = 'physical';
  table[1].instancing = true;
  const baked = Object.freeze([table[1], table[2], table[3], table[0]]);
  const renderer = {
    info: { programs: [] }, properties: new WeakMap(), getContext: () => gl,
    spacefaceProgramFactory: { declaredPrograms: () => baked },
    compileFlightPrograms(rows) {
      for (const row of rows) order.push('issue ' + row.name);
      this.info.programs.push(...rows);
      return rows;
    },
    compile(view, camera, lights, programs) {
      order.push('bind hull');
      programs.add(table[0]);
      wake.resolve();
    },
  };
  renderer.compile.collectsPrograms = true;
  const all = precompileFlightTable(renderer, render);
  const admission = prepareFlightPrograms(renderer, null, {}, scene, [new THREE.Mesh()], {
    openingSubject: true, upload: () => upload.promise,
  });
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('hull remained parked behind an unrelated boot link')), 1500);
  });
  try {
    assert.deepEqual(renderer.info.programs, table.slice(0, 3), 'the native hull gets a slot in the first batch');
    table[2].ready = true;
    await Promise.race([wake.promise, deadline]);
    assert.ok(!order.includes('issue next') || order.indexOf('bind hull') < order.indexOf('issue next'));
    assert.ok(!order.includes('reflect hull'));
    table[0].ready = true;
    upload.resolve({ textures: 2 });
    const result = await Promise.race([admission, deadline]);
    assert.equal(result.buffers.textures, 2);
    assert.ok(order.includes('reflect hull'));
    assert.equal(result.offTable, 0);
    assert.ok(flightTablePending(renderer));
    assert.equal(getLoadSession(render).veil.hardGates.size, 1);
  } finally {
    clearTimeout(timer);
    for (const row of table) row.ready = true;
    upload.resolve({});
    await Promise.allSettled([all, admission]);
  }
  assert.equal((await all).size, table.length);
  assert.equal(order.filter(x => x === 'reflect hull').length, 1);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
});

test('a hull can select previously linked finishes without taking a driver slot for each one', async () => {
  const gl = { isContextLost: () => false };
  const rows = Array.from({ length: 4 }, () => ({ program: {}, isReady: () => true, getUniforms() {} }));
  const turns = [];
  const renderer = {
    info: { programs: [] }, properties: new WeakMap(), getContext: () => gl,
    spacefaceProgramFactory: { declaredPrograms: () => rows.slice(0, 3) },
    compileFlightPrograms(recipes) { this.info.programs.push(...recipes); return recipes; },
    compile(view, camera, lights, selected) {
      const before = selected.size;
      view.traverse(() => {
        const row = rows[selected.size];
        if (!this.info.programs.includes(row)) this.info.programs.push(row);
        selected.add(row);
      });
      turns.push(selected.size - before);
    },
  };
  renderer.compile.selectsDuringTraversal = true;
  await precompileFlightTable(renderer, {});
  // Give selection a fresh device turn after the table's reflection queries.
  await new Promise(resolve => scheduleDeviceCheck(gl, resolve, 0));
  const result = await prepareFlightPrograms(renderer, null, {}, new THREE.Scene(),
    rows.map(() => new THREE.Mesh()), { openingSubject: true });
  assert.equal(result.table, rows.length);
  assert.equal(result.offTable, 1, 'the fresh fourth link still gets verified');
  assert.equal(result.fallbacks, 0);
  assert.deepEqual(turns, [4]);
});

test('the table reflects each ready program while a two-face visit claims space before the next recipe', async () => {
  const gl = { isContextLost: () => false };
  const first = Promise.withResolvers(), bound = Promise.withResolvers();
  const order = [];
  const table = Array.from({ length: 4 }, (_, id) => ({
    program: {}, id, ready: false, isReady() { return this.ready; },
    getUniforms() { order.push('reflect ' + id); if (!id) first.resolve(); },
  }));
  const renderer = {
    info: { programs: [] }, properties: new WeakMap(), getContext: () => gl,
    spacefaceProgramFactory: { declaredPrograms: () => table },
    compileFlightPrograms(rows) {
      for (const row of rows) order.push('issue ' + row.id);
      this.info.programs.push(...rows);
      return rows;
    },
    compile(view, camera, scene, selected) {
      view.traverse(() => {
        order.push('bind');
        selected.add(table[0]).add(table[1]);
        bound.resolve();
      });
    },
  };
  renderer.compile.selectsDuringTraversal = true;
  const material = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, forceSinglePass: false });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const all = precompileFlightTable(renderer, {});
  const admission = prepareFlightPrograms(renderer, null, {}, new THREE.Scene(), [mesh], { openingCook: true });
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('blocked waiting for the entire table')), 1500);
  });
  try {
    table[0].ready = true;
    await Promise.race([first.promise, deadline]);
    assert.deepEqual(order, ['issue 0', 'issue 1', 'issue 2', 'reflect 0']);
    table[1].ready = true;
    await Promise.race([bound.promise, deadline]);
    assert.equal(order.includes('issue 3'), false);
    assert.equal((await Promise.race([admission, deadline])).table, 2);
  } finally {
    clearTimeout(timer);
    for (const row of table) row.ready = true;
    await Promise.allSettled([all, admission]);
    mesh.geometry.dispose();
    material.dispose();
  }
  assert.equal((await all).size, 4);
  assert.deepEqual(order.filter(x => x.startsWith('issue')), ['issue 0', 'issue 1', 'issue 2', 'issue 3']);
  assert.equal(order.filter(x => x.startsWith('reflect')).length, 4);
});
