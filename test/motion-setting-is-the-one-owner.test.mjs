// The game's Motion setting decides (advisor call 3, 12-08). On a PC whose Windows animations are OFF,
// `prefers-reduced-motion: reduce` is true all the time; with Motion = Full the kill-cam, bay traffic and
// panel motion must still run. accessibility.js alone may read the OS flag (the explicit System choice);
// every other module and every stylesheet keys off the html.sf-reduce-motion class it sets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'localization' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|css|html)$/.test(name)) out.push(p);
  }
  return out;
}

test('no module or stylesheet reads the OS reduced-motion flag except the one Motion owner', () => {
  const files = [...walk('src'), ...walk('styles'), 'index.html',
    'assets/ui/kit/tokens/tokens.css', 'assets/ui/kit/kit/fh.css'];
  const bad = [];
  for (const f of files) {
    if (f.split(String.fromCharCode(92)).join('/') === 'src/ui/accessibility.js') continue;
    const text = readFileSync(f, 'utf8');
    // `matchMedia?.(` is the same read; without the `?.` here two screens slipped past this check.
    if (/matchMedia\s*(?:\?\.)?\s*\(\s*['"`]\(prefers-reduced-motion/.test(text) || /@media[^{]*prefers-reduced-motion/.test(text)) bad.push(f);
  }
  assert.deepEqual(bad, [], 'read the Motion setting (html.sf-reduce-motion), never the OS media query');
});

test('render code reads the Motion preference through vfxAccessibility', () => {
  const owner = join('src', 'render', 'vfxAccessibility.js');
  const duplicates = walk(join('src', 'render')).filter((file) =>
    file !== owner && /\bmotionPreference\s*===\s*['"]reduce['"]/.test(readFileSync(file, 'utf8'))
  );
  assert.deepEqual(duplicates, [], 'read the Motion preference through motionReducedFromSettings');
});

test('with the OS flag on reduce and Motion = Full, menu motion still runs', async () => {
  const prevMatch = globalThis.matchMedia;
  const prevDoc = globalThis.document;
  const classes = new Set();
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  globalThis.document = { documentElement: { classList: { contains: (c) => classes.has(c) } } };
  try {
    const { reducedMotion } = await import('../src/ui/kit/motion.js');
    assert.equal(reducedMotion(), false, 'OS says reduce, the game says Full: motion runs');
    classes.add('sf-reduce-motion');
    assert.equal(reducedMotion(), true, 'the game says Reduce: motion stops');
  } finally {
    if (prevMatch === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = prevMatch;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});
