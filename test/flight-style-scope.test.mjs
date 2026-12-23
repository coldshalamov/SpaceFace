// A style pass in flight must touch the few elements that changed. Two things made it touch all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { publishSeat, takeSeat } from '../src/ui/hudSeat.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** The last compound of a selector, and whether a :has() sits in a compound before it. */
function lastCompound(selector) {
  let depth = 0, start = 0;
  for (let i = 0; i < selector.length; i++) {
    if ('(['.includes(selector[i])) depth++;
    else if (')]'.includes(selector[i])) depth--;
    else if (!depth && ' >+~'.includes(selector[i])) start = i + 1;
  }
  return { subject: selector.slice(start), before: selector.slice(0, start) };
}
function selectors(css) {
  const out = [];
  for (const [, prelude] of css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{};]+)\{/g)) {
    let depth = 0, from = 0;
    const text = prelude.trim();
    for (let i = 0; i <= text.length; i++) {
      if (text[i] === '(' || text[i] === '[') depth++;
      else if (text[i] === ')' || text[i] === ']') depth--;
      else if (i === text.length || (!depth && text[i] === ',')) { out.push(text.slice(from, i).trim()); from = i + 1; }
    }
  }
  return out;
}

test('no stylesheet restyles everything under a :has()', () => {
  // The browser keeps one list of "what to restyle when a :has() may have changed" for the whole page.
  // `#boot-overlay:has(…) > :not(…)` put "every descendant" on it, so one changed number on the ship's
  // readouts restyled 148 elements (3.3 ms), and a kill the whole HUD.
  const offenders = [];
  for (const file of readdirSync(new URL('../styles/', import.meta.url)).filter(f => f.endsWith('.css'))) {
    for (const selector of selectors(read(`styles/${file}`))) {
      const { subject, before } = lastCompound(selector);
      if (!before.includes(':has(')) continue;
      const own = subject.replace(/:not\([^]*\)/, '');
      if (!/[.#[\w]/.test(own.replace(/::?[\w-]+/g, ''))) offenders.push(`${file}: ${selector}`);
    }
  }
  assert.deepEqual(offenders, [], 'name the element that changes, or put :has() on it');
});

test('a measured seat is written on its sitter, on change only, and waits for a late one', () => {
  const writes = [];
  const sitter = (name) => ({ style: {
    setProperty: (key, value) => writes.push(`${name} ${key} ${value}`),
    removeProperty: (key) => writes.push(`${name} ${key} gone`),
  } });
  publishSeat('--seat-test', '40px');
  assert.deepEqual(writes, []);
  const first = sitter('first');
  takeSeat('--seat-test', first);
  takeSeat('--seat-test', first);
  publishSeat('--seat-test', '40px');
  assert.deepEqual(writes, ['first --seat-test 40px']);
  takeSeat('--seat-test', sitter('rebuilt'));
  publishSeat('--seat-test', '');
  assert.deepEqual(writes.slice(1), ['rebuilt --seat-test 40px', 'rebuilt --seat-test gone']);
});

test('the flight HUD publishes no custom property on the whole page', () => {
  for (const file of ['hud.js', 'swarmHudLayer.js', 'swarmJuiceHud.js', 'toasts.js', 'promptDeck.js', 'alerts.js', 'killFeed.js', 'masslineHud.js']) {
    assert.doesNotMatch(read(`src/ui/${file}`), /(?:documentElement|rootEl|document\.body)\.style\.setProperty\(\s*['"`]--/, file);
  }
});
