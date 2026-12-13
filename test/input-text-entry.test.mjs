import test from 'node:test';
import assert from 'node:assert/strict';
import { isTextEntryTarget } from '../src/input/textEntry.js';
import { voiceDismissBindingMatches, BINDINGS } from '../src/ui/bindings.js';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';

// Minimal fake DOM node: matches the text-entry selector terms by tag / attribute on itself or an ancestor.
function node({ tag = 'DIV', attrs = {}, parent = null } = {}) {
  const n = { tagName: tag, parentNode: parent, attrs };
  n.closest = (sel) => {
    const terms = sel.split(',').map((s) => s.trim());
    for (let cur = n; cur; cur = cur.parentNode) {
      for (const t of terms) {
        if (/^[a-z]+$/.test(t)) { if (cur.tagName.toLowerCase() === t) return cur; continue; }
        const m = /^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(t);
        if (m && Object.prototype.hasOwnProperty.call(cur.attrs, m[1]) && (m[2] === undefined || cur.attrs[m[1]] === m[2])) return cur;
      }
    }
    return null;
  };
  return n;
}

test('tags: fields are typing, everything else is not', () => {
  for (const t of ['INPUT', 'TEXTAREA', 'SELECT']) assert.equal(isTextEntryTarget(node({ tag: t })), true, t);
  for (const t of ['BUTTON', 'A', 'DIV', 'BODY', 'CANVAS']) assert.equal(isTextEntryTarget(node({ tag: t })), false, t);
});

test('contenteditable variants and children', () => {
  for (const v of ['true', '', 'plaintext-only']) {
    const ed = node({ attrs: { contenteditable: v } });
    assert.equal(isTextEntryTarget(ed), true, `contenteditable="${v}"`);
    assert.equal(isTextEntryTarget(node({ tag: 'SPAN', parent: ed })), true, `child of "${v}"`);
  }
  assert.equal(isTextEntryTarget(node({ attrs: { contenteditable: 'false' } })), false);
  const ed = node({ attrs: { contenteditable: 'true' } });
  assert.equal(isTextEntryTarget(node({ attrs: { contenteditable: 'false' }, parent: ed })), true, 'follows closest');
});

test('[data-text-input] composite and its children', () => {
  const host = node({ attrs: { 'data-text-input': 'true' } });
  assert.equal(isTextEntryTarget(host), true);
  assert.equal(isTextEntryTarget(node({ tag: 'SPAN', parent: host })), true);
});

test('plain-object fakes without closest, and junk', () => {
  assert.equal(isTextEntryTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTextEntryTarget({ tagName: 'select' }), true);
  assert.equal(isTextEntryTarget({ isContentEditable: true }), true);
  assert.equal(isTextEntryTarget({ tagName: 'BODY', isContentEditable: false }), false);
  for (const v of [null, undefined, {}, 'input', 42]) assert.equal(isTextEntryTarget(v), false);
});

test('fuzz: predicate equals an independent reference over 500 random targets', () => {
  let s = 12345;
  const rnd = (n) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s % n; };
  const tags = ['DIV', 'SPAN', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'CANVAS', 'P'];
  const attrPool = [['contenteditable', 'true'], ['contenteditable', ''], ['contenteditable', 'plaintext-only'], ['contenteditable', 'false'], ['data-text-input', 'true'], ['role', 'button'], ['class', 'x']];
  for (let i = 0; i < 500; i++) {
    let parent = null;
    const depth = 1 + rnd(4);
    const chain = [];
    for (let d = 0; d < depth; d++) {
      const attrs = {};
      const na = rnd(3);
      for (let a = 0; a < na; a++) { const [k, v] = attrPool[rnd(attrPool.length)]; attrs[k] = v; }
      parent = node({ tag: tags[rnd(tags.length)], attrs, parent });
      chain.push(parent);
    }
    const expected = chain.some((n) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(n.tagName)
      || ['true', '', 'plaintext-only'].includes(n.attrs.contenteditable)
      || 'data-text-input' in n.attrs);
    assert.equal(isTextEntryTarget(parent), expected, `case ${i}`);
  }
});

test('wiring: voice dismiss and the Chart ignore dropdowns and composites', () => {
  const key = BINDINGS.voiceDismiss;
  const base = { key: key.key || 'F6', code: key.code || key.key || 'F6' };
  const comp = node({ attrs: { 'data-text-input': 'true' } });
  assert.equal(voiceDismissBindingMatches({ ...base, target: node({ tag: 'SPAN', parent: comp }) }), false);
  assert.equal(voiceDismissBindingMatches({ ...base, target: node({ tag: 'SELECT' }) }), false);
  let prevented = 0;
  const handled = galaxyMapScreen.onKey({ key: 'n', target: node({ tag: 'SELECT' }), preventDefault: () => { prevented += 1; } }, galaxyMapScreen._ctx);
  assert.equal(handled, false);
  assert.equal(prevented, 0);
});

test('voice dismissal ignores typing inside an editable composite, repeats and chords', () => {
  const key = { key: 'F6', code: 'F6' };
  const parent = node({ attrs: { 'data-text-input': 'true' } });
  const target = node({ tag: 'SPAN', parent });
  for (const event of [{ target }, { repeat: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
    assert.equal(voiceDismissBindingMatches({ ...key, ...event }), false);
  }
  assert.equal(voiceDismissBindingMatches(key), true);
});
