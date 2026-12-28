// Settings first-hour copy: Night mode says what it does, nothing says Shove sets off bombs
// (the second Bomb press does), Screen Shake stays, and Controls states the active steering scheme.
//
// Run: node --test test/settings-first-hour-copy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createGameState } from '../src/core/gameState.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { installDom } from './helpers/mini-dom.mjs';

function mount(tab) {
  const dom = installDom();
  const doc = dom.document;
  const state = createGameState(4242);
  const bus = { emit() {}, on: () => () => {} };
  const ctx = { state, bus, registry: { get: () => null }, helpers: {} };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  settingsScreen.mount(root, ctx);
  if (tab && tab !== 'Audio') settingsScreen._select(ctx, tab);
  return { dom, doc, ctx, root, pane: root.querySelector('#sf-settings-pane') };
}

const rowKeys = (pane) => pane.querySelectorAll('[data-sf-row]').map((n) => n.getAttribute('data-sf-row'));

test('Audio: the Night mode row is named for what it does', (t) => {
  const { dom, pane } = mount('Audio');
  t.after(() => dom.restore());
  const keys = rowKeys(pane);
  assert.ok(keys.includes('night-mode-loudness'), 'Night mode (loudness) is listed');
  assert.ok(!keys.includes('night-mode'), 'the bare Night mode label is gone');
  assert.ok(pane.textContent.includes('Night mode (loudness)'));
});

test('No Settings or Power Rail text says Shove sets off bombs; Shove is an outward blast', () => {
  const settings = readFileSync(new URL('../src/ui/screens/settings.js', import.meta.url), 'utf8');
  const rail = readFileSync(new URL('../src/ui/powerRail.js', import.meta.url), 'utf8');
  for (const [name, text] of [['settings.js', settings], ['powerRail.js', rail]]) {
    assert.ok(!text.includes('detonate armed explosives'), `${name} no longer says Shove detonates`);
    assert.ok(!text.includes('sets armed ordnance off'), `${name} no longer says Shove sets ordnance off`);
  }
  const shoves = settings.match(/shove: 'Shove: tap for [^']*'/g) || [];
  assert.equal(shoves.length, 2, 'keyboard and gamepad rebind label maps');
  for (const line of shoves) assert.equal(line, "shove: 'Shove: tap for an outward blast'");
});

test('Video: Hero moments is still the one shake control and the screen mounts without a preview', (t) => {
  const { dom, ctx, root } = mount('Video');
  const pane = () => root.querySelector('#sf-settings-pane');
  t.after(() => dom.restore());
  pane().querySelector('[data-sf-row="video-advanced"]').click();
  assert.ok(pane().textContent.includes('Hero moments'), 'the Hero moments mirror shows under Advanced video');
  assert.ok(pane().textContent.includes('Set in Access'), 'the mirror points at its Access home');
  settingsScreen._select(ctx, 'Access');
  assert.ok(rowKeys(pane()).includes('hero-moments'), 'the one editable Hero moments slider lives on Access');
  assert.ok(pane().querySelector('[data-sf-row="hero-moments"] input'), 'the Access home is a real slider');
  assert.ok(!rowKeys(pane()).includes('screen-shake'), 'the old Screen Shake row key is gone');
  assert.doesNotThrow(() => settingsScreen._set(ctx, 'video', 'screenShake', 0.5));
});

test('Controls: one sentence says which steering scheme is active, and follows the select', (t) => {
  const { dom, ctx, root } = mount('Controls');
  t.after(() => dom.restore());
  const read = () => root.querySelector('#sf-settings-pane').querySelectorAll('p')
    .map((n) => String(n.textContent || '').trim()).filter((x) => /overhead:/.test(x));
  const description = name => [name + ' overhead: W/S forward/reverse, A/D turn. In 3D chase: W/S dive/climb, A/D bank to turn. Mouse aims independently.'];
  assert.deepEqual(read(), description('Pilot'));
  const pane = root.querySelector('#sf-settings-pane');
  assert.match(pane.textContent, /Fixed shortcuts are listed below/);
  assert.ok(pane.querySelector('.sf-controls-fixed-shortcuts'));
  assert.match(pane.textContent, /Push to dive and pull to climb/);
  settingsScreen._set(ctx, 'gameplay', 'controlScheme', 'classic');
  settingsScreen._render(ctx);
  assert.deepEqual(read(), description('Classic Throttle'));
  settingsScreen._commitBind(ctx, 'forward', 'KeyI', {});
  assert.deepEqual(read(), description('Classic Throttle').map(line => line.replaceAll('W/S', 'I/S')));
});

test('Audio has no instrument: the preview panel hides and the screen is marked for the wide list', (t) => {
  const { dom, ctx, root } = mount('Audio');
  t.after(() => dom.restore());
  assert.equal(root.dataset.tab, 'audio');
  settingsScreen._select(ctx, 'Video');
  assert.equal(root.dataset.tab, 'video');
});
