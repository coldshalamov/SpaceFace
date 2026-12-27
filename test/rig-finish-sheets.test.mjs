import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { rigFinishSources } from '../scripts/bake-rig-finishes.mjs';

function mockBrowser(t, fetch) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  if (!previous) globalThis.document = {};
  t.mock.method(globalThis, 'fetch', fetch);
  t.after(() => { if (!previous) delete globalThis.document; });
}

function ship(defId, isPlayer = false) {
  return { type: 'ship', isPlayer, data: { defId } };
}

test('only fitted hulls request a sheet, once, with every plane identical to its paint recipe', async t => {
  // An independent cache lets the normal finish calls in the bake script
  // generate their local reference while the admission path reads shipped files.
  const { prepareRigFinish, rigFinishSheet, rigFinishPath } = await import('../src/render/ships/rigFinishSheets.js?pages');
  const requests = [];
  let file;
  mockBrowser(t, url => {
    requests.push(url);
    return Promise.resolve(new Response(readFileSync(file)));
  });
  assert.equal(prepareRigFinish(ship('ship_kestrel')), null);
  assert.equal(prepareRigFinish(ship('ship_other', true)), null);
  assert.equal(requests.length, 0);
  for (const { id, path, planes } of rigFinishSources()) {
    const entity = ship(id, id !== 'ship_mule' && id !== 'ship_hawser');
    if (id === 'ship_hawser') entity.data.showFittedGuns = true;
    file = path;
    const pending = prepareRigFinish(entity);
    assert.ok(pending);
    assert.strictEqual(prepareRigFinish(entity), pending);
    await pending;
    assert.ok(requests.at(-1).endsWith('/' + rigFinishPath(id)));
    assert.equal(prepareRigFinish(entity), null);
    const { map, normal, orm, lamps } = rigFinishSheet(id, () => assert.fail('local recipe ran after load'));
    [map, normal, orm, lamps].forEach((actual, i) => {
      const source = planes[i];
      assert.equal(Buffer.compare(actual.image.data, source.image.data), 0, source.name);
      assert.equal(actual.image.width, source.image.width);
      assert.equal(actual.image.height, source.image.height);
      assert.equal(actual.colorSpace, source.colorSpace);
      assert.equal(actual.name, source.name);
    });
  }
  assert.equal(requests.length, 5);
});

test('missing, malformed and wrong-sized sheets leave the synchronous finish available', async t => {
  const { prepareRigFinish, rigFinishSheet } = await import('../src/render/ships/rigFinishSheets.js?failures');
  const responses = [new Response(null, { status: 404 }), new Response('invalid'), new Response(gzipSync('short'))];
  mockBrowser(t, async () => responses.shift());
  for (const id of ['ship_ironback', 'ship_kestrel', 'ship_drifter']) {
    await prepareRigFinish(ship(id, true));
    assert.throws(() => rigFinishSheet(id, () => { throw new Error('local paint'); }), /local paint/);
  }
  assert.equal(responses.length, 0);
});
