// The presented frame must not allocate: prepareFrame's tail steps run through hoisted functions
// (tryPresentedCall(owner, label, fn, fallback, ...args)), never a fresh closure per call, and
// the storm read walks a retained zone list instead of Object.keys every frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';
import vm from 'node:vm';

const rendererSrc = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('prepareFrame tail steps allocate no closures', () => {
  const start = rendererSrc.indexOf('  prepareFrame(alpha, frameDt');
  const end = rendererSrc.indexOf('  drawPreparedFrame() {');
  assert.ok(start > 0 && end > start);
  const body = rendererSrc.slice(start, end);
  const closures = body.match(/tryPresentedCall\(this, '[^']+',\s*\(\) =>/g) || [];
  assert.deepEqual(closures, [], 'per-frame tryPresentedCall sites must pass hoisted functions plus arguments');
});

test('storm read holds a retained zone list and does not grow the heap over 600 frames', async () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const { vfx } = await import('../src/render/vfx.js');
  const host = Object.create(vfx);
  host.state = { playerId: 1, entities: new Map([[1, { id: 1, alive: true, flags: { docked: true }, pos: { x: 0, z: 0 } }]]), settings: {} };
  host.helpers = null;
  host._stormPresence = {};
  host._stormTypes = [];
  host._stormPresence.static = 0.4;
  host._stormPresence.ion = 0.8;
  host._rebuildStormTypes();
  assert.deepEqual(host._stormTypes, ['static', 'ion']);
  const retained = host._stormTypes;
  for (let i = 0; i < 50; i++) host._updateStormRead();
  gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 600; i++) host._updateStormRead();
  gc();
  const grown = process.memoryUsage().heapUsed - before;
  assert.equal(host._stormTypes, retained, 'the zone list is rebuilt in place');
  assert.ok(grown < 64 * 1024, `600 storm reads retained ${grown} bytes`);
});
