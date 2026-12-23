import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SWARM_JUICE_CSS as css } from '../src/ui/swarmJuiceHud.js';

test('the live plates strike at full ink', () => {
  const frames = name => css.match(new RegExp('@keyframes sf-sj-' + name + '\\s*\\{[\\s\\S]*?\\}\\s*\\}'))[0];
  for (const name of ['slam', 'slamheavy', 'pop', 'rise', 'stampin']) {
    assert.doesNotMatch(frames(name), /opacity:0/);
  }
  assert.match(frames('slam'), /scale\(1.14\)[\s\S]*55.6%.*scale\(\.97\)/);
  assert.match(css.match(/\.sf-sj__slam\s*\{[^}]*\}/)[0], /sf-sj-slam 90ms/);
  assert.match(css.match(/\.sf-sj__bossdown\s*\{[^}]*\}/)[0], /sf-sj-slamheavy 140ms/);
  assert.ok(frames('drop').includes('70% { transform:translateY(24px) rotate(3deg); opacity:1; }'));
  assert.match(readFileSync(new URL('../src/ui/swarmJuiceHud.js', import.meta.url), 'utf8'),
    /ensureStyle\(doc, STYLE_ID, SWARM_JUICE_CSS\)/);
});
