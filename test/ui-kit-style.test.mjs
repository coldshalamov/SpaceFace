import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureStyle } from '../src/ui/kit/style.js';
import { injectBandHudCss } from '../src/ui/bandHud.js';
import { injectItemThumbnailStyles } from '../src/ui/icons/itemThumbnails.js';

function fakeDocument() {
  const byId = new Map();
  const head = {
    children: [],
    appendChild(node) {
      this.children.push(node);
      node.parentNode = this;
      if (node.id) byId.set(node.id, node);
      return node;
    },
  };
  return {
    byId,
    doc: {
      head,
      createElement(tag) { return { tagName: String(tag).toUpperCase(), id: '', textContent: '', parentNode: null }; },
      getElementById(id) { return byId.get(id) || null; },
    },
  };
}

test('ensureStyle injects a sheet once per document and never duplicates its id', () => {
  const { doc, byId } = fakeDocument();
  assert.ok(ensureStyle(doc, 'sf-one', '.one{}'));
  assert.equal(ensureStyle(doc, 'sf-one', '.one{}'), null);
  assert.equal(doc.head.children.length, 1);
  assert.equal(byId.get('sf-one').textContent, '.one{}');
});

test('a sheet factory only runs when the document needs its first copy', () => {
  const { doc } = fakeDocument();
  let builds = 0;
  const build = () => { builds++; return '.station{}'; };
  assert.equal(ensureStyle(null, 'station', build), null);
  assert.equal(ensureStyle(doc, 'station', build).textContent, '.station{}');
  assert.equal(ensureStyle(doc, 'station', build), null);
  assert.equal(builds, 1);
});

test('ensureStyle is inert without a head or a document (worker-safe)', () => {
  assert.equal(ensureStyle(null, 'sf-none', '.x{}'), null);
  assert.equal(ensureStyle({}, 'sf-none', '.x{}'), null);
  // A shim with a head but no lookup or factory (the shapes several node tests mount screens on)
  // stays inert instead of throwing, as every per-component copy of the guard did.
  const head = { appendChild() { throw new Error('must not append'); } };
  assert.equal(ensureStyle({ head, createElement() { return {}; } }, 'sf-none', '.x{}'), null);
  assert.equal(ensureStyle({ head, getElementById() { return null; } }, 'sf-none', '.x{}'), null);
});

test('two components mount without duplicate style ids', () => {
  const { doc, byId } = fakeDocument();
  injectBandHudCss(doc);
  injectBandHudCss(doc);
  injectItemThumbnailStyles(doc);
  injectItemThumbnailStyles(doc);
  assert.equal(doc.head.children.length, 2);
  assert.equal(doc.head.children.filter((node) => node.id === 'sf-band-hud-css').length, 1);
  assert.equal(doc.head.children.filter((node) => node.id === 'sf-item-thumbs-style').length, 1);
  assert.ok(byId.get('sf-band-hud-css').textContent.length > 0);
  assert.ok(byId.get('sf-item-thumbs-style').textContent.length > 0);
});
