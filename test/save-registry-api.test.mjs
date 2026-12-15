import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveSectionRegistry } from '../src/save/registry.js';
import { saveSectionTable } from '../src/save/registry.js';
import { save } from '../src/save/saveSystem.js';

const section = (key, extra = {}) => ({ key, version: 1, scope: 'slot', phase: null, capture: () => key, restore() {}, ...extra });
const keys = (rows) => rows.map((s) => s.key);

test('sections come back in registration order, one table per scope', () => {
  const r = createSaveSectionRegistry();
  r.register(section('a')); r.register(section('b')); r.register(section('p', { scope: 'profile' }));
  assert.deepEqual(keys(r.table('slot')), ['a', 'b']);
  assert.deepEqual(keys(r.table('profile')), ['p']);
});

test('after places a section directly behind its anchor; several keep registration order', () => {
  const r = createSaveSectionRegistry();
  r.register(section('a')); r.register(section('b')); r.register(section('c'));
  r.register(section('x', { after: 'a' })); r.register(section('y', { after: 'a' })); r.register(section('z', { after: 'c' }));
  assert.deepEqual(keys(r.table('slot')), ['a', 'x', 'y', 'b', 'c', 'z']);
});

test('a duplicate key is refused; an unknown anchor is named when the table is read', () => {
  const r = createSaveSectionRegistry();
  r.register(section('a'));
  assert.throws(() => r.register(section('a')), /already registered/);
  r.register(section('lost', { after: 'nope' }));
  assert.throws(() => r.table('slot'), /"lost".*nope/);
});

test('a bad definition is refused', () => {
  const r = createSaveSectionRegistry();
  assert.throws(() => r.register(section('a', { scope: 'global' })), /scope/);
  assert.throws(() => r.register(section('b', { capture: null })), /capture/);
  assert.throws(() => r.register(section('', {})), /key/);
  assert.throws(() => r.register(section('c', { version: 'x' })), /version/);
});

test('an owner-scoped section is seen only by that owner and goes away with its disposer', () => {
  const r = createSaveSectionRegistry();
  const one = {}, two = {};
  r.register(section('a'));
  const off = r.register(section('mine', { after: 'a' }), { owner: one });
  assert.deepEqual(keys(r.table('slot', one)), ['a', 'mine']);
  assert.deepEqual(keys(r.table('slot', two)), ['a']);
  off();
  assert.deepEqual(keys(r.table('slot', one)), ['a']);
  r.register(section('mine', { after: 'a' }), { owner: two }); // key free again, other owner
});

test('a nested section is kept out of the table and listed under its host', () => {
  const r = createSaveSectionRegistry();
  r.register(section('world')); r.register(section('entities'));
  r.register(section('child', { after: 'world', into: 'world' }));
  assert.deepEqual(keys(r.table('slot')), ['world', 'entities']);
  assert.deepEqual(keys(r.nested('world')), ['child']);
});

test('the production table has the base sections in checksum order, ending in entropy', () => {
  const rows = keys(saveSectionTable('slot', {}));
  assert.equal(rows[0], 'meta');
  assert.ok(rows.indexOf('world') < rows.indexOf('entities') && rows.indexOf('entities') < rows.indexOf('physics'));
  assert.equal(rows.at(-1), 'entropy');
  assert.equal(new Set(rows).size, rows.length);
  assert.equal(typeof save._saveCapturePlan, 'function');
});
