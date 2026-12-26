import test from 'node:test';
import assert from 'node:assert/strict';
import { nav, screenManagerFor } from '../src/ui/screenNavigation.js';

test('navigation follows title adoption and sends each action to exactly one owner', () => {
  const calls = [];
  const ctx = { bus: { emit: (...args) => calls.push(args) } };
  nav(ctx, 'popScreen');
  nav(ctx, 'pushScreen', 'credits');
  ctx.registry = { get: key => key === 'ui' && { manager: { pushScreen: id => calls.push(['registry', id]) } } };
  nav(ctx, 'pushScreen', 'settings');
  ctx.screens = { pushScreen: id => calls.push(['title', id]) };
  nav(ctx, 'pushScreen', 'newGame');
  ctx.screenManager = { popScreen() { assert.equal(this, ctx.screenManager); calls.push(['back']); } };
  nav(ctx, 'popScreen');
  nav(ctx, 'replaceScreen', 'mainMenu');
  assert.deepEqual(calls, [['ui:popScreen', {}], ['ui:pushScreen', { id: 'credits' }], ['registry', 'settings'], ['title', 'newGame'],
    ['back'], ['ui:replaceScreen', { id: 'mainMenu' }]]);
  assert.equal(screenManagerFor({ screens: [] }), null);
});
