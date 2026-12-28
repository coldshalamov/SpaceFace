import assert from 'node:assert/strict';
import test from 'node:test';
import { itemThumbHtml } from '../src/ui/icons/itemThumbnails.js';
import { hullPosterUrl } from '../src/ui/hullPosters.js';
import { codexScreen } from '../src/ui/screens/codex.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

test('fleet rows use rack photos but share an identical full-size stage poster', () => {
  const hull = { hullId: 'ship_mule', kind: 'hull' };
  const row = sharedPoster => itemThumbHtml(hull, { size: 'sm', sharedPoster });
  const hero = hullPosterUrl(hull.hullId);
  assert.match(row(), /src="[^"]*swarm-door\/ship_mule\.webp"/);
  assert.doesNotMatch(row(), /srcset=|sizes=|\.hero\.webp/);
  assert.ok(row(hero).includes(`src="${hero}"`));
  assert.equal(row(hullPosterUrl(hull.hullId, 'side')), row());
  assert.match(itemThumbHtml({ ...hull, hullView: 'top' }, { size: 'sm' }), /ship_mule\.top\.webp/);
  assert.match(itemThumbHtml({ hullId: 'ship_warden' }, { size: 'sm' }), /ship_warden\.hero\.webp/);
  assert.ok(itemThumbHtml(hull, { size: 'hero' }).includes(`src="${hero}"`));
});

test('a hidden Codex leaves the plate lazy and the live dial warms only adjacent Story entries', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  const make = doc.createElement;
  doc.createElement = tag => {
    const node = make(tag);
    if (tag === 'img') Object.defineProperty(node, 'src', {
      get() { return this.getAttribute('src'); },
      set(value) { this.setAttribute('src', value); },
    });
    return node;
  };
  const requested = [];
  const prior = globalThis.Image;
  t.after(() => { if (prior === undefined) delete globalThis.Image; else globalThis.Image = prior; });
  globalThis.Image = class { set src(url) { requested.push(url.split('/').pop()); } };
  const entries = Array.from({ length: 8 }, (_, i) => ({ id: 'beat:' + i }));
  const aperture = make('div');
  const reader = {
    ...codexScreen, _visible: false, _activeTab: 'Story', _tapeEntries: entries,
    _dial: { host: make('div'), plate: make('div'), rings: {}, aperture },
    _alignReading() {}, _syncTape() {},
  };
  reader._paintPlate(entries[2]);
  const first = aperture.querySelector('img');
  assert.equal(first.loading, 'lazy');
  assert.deepEqual(requested, []);
  reader._visible = true;
  reader._paintPlate(entries[2]);
  assert.ok(first === aperture.querySelector('img'));
  assert.equal(first.loading, 'eager');
  assert.deepEqual(requested, ['beat1.webp', 'beat3.webp']);
  reader._paintPlate(entries[3]);
  assert.deepEqual(requested, ['beat1.webp', 'beat3.webp', 'beat4.webp']);
  dispatch(first, 'error');
  assert.match(aperture.querySelector('img').src, /beat3\.webp$/);
  assert.ok(!aperture.classList.contains('is-empty'));
  reader._activeTab = 'World';
  reader._paintPlate(entries[6]);
  assert.equal(requested.length, 3);
});
