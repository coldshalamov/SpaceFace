// SWARM-GLANCE and the round-panel look-up are bind-on-change (doc 23 T3): the HUD moves a body
// class when the Swarm answer changes and the stylesheet does the hiding; nothing walks the
// document per tick. A live class collection re-collects after every DOM change, so reading one
// per frame in a fight is a whole-document walk per read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync(new URL('../styles/crucible.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function between(source, from, to) {
  const start = source.indexOf(from);
  assert.ok(start >= 0, `missing: ${from}`);
  const end = source.indexOf(to, start);
  assert.ok(end > start, `missing: ${to}`);
  return source.slice(start, end);
}

test('every Swarm glance class is hidden by the body.sf-swarm-glance rule, and nothing else is', () => {
  const list = between(hud, 'const SWARM_GLANCE_CLASSES = Object.freeze([', ']);');
  const classes = [...list.matchAll(/^\s*'([a-z0-9_-]+)',/gim)].map((m) => m[1]).sort();
  assert.ok(classes.length >= 6);
  const rule = css.match(/((?:\.sf-swarm-glance \.[A-Za-z0-9_-]+,?\s*)+)\{ display: none !important; \}/);
  assert.ok(rule, 'styles/crucible.css carries the glance rule');
  const hidden = [...rule[1].matchAll(/\.sf-swarm-glance \.([A-Za-z0-9_-]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(hidden, classes);
});

test('the glance pass moves the body class on a change of answer only', () => {
  const body = between(hud, '  function syncSwarmGlanceChrome(active) {', '\n  }\n') + '\n  }';
  assert.doesNotMatch(body, /getElementsByClassName|querySelector|\.style\b/, 'no document walk and no inline style write');
  const toggles = [];
  const document = { body: { classList: { toggle: (name, on) => toggles.push([name, on]) } } };
  const sync = new Function('document', `let lastSwarmGlance = null;\n${body}\nreturn syncSwarmGlanceChrome;`)(document);
  sync(true); sync(true); sync(true);
  assert.deepEqual(toggles, [['sf-swarm-glance', true]], 'a settled fight writes nothing');
  sync(false); sync(false);
  assert.deepEqual(toggles, [['sf-swarm-glance', true], ['sf-swarm-glance', false]], 'the run ending releases the chrome once');
  sync(true);
  assert.equal(toggles.length, 3, 'the next fight hides it again');
});
