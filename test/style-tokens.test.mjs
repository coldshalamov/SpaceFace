import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ORRERY_CSS } from '../src/ui/orrery/tokens.js';
import { lintSources, movedFailures, HARD_RULES, SPACE_SCALE_PX, MOVED } from '../scripts/check-style-lint.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// ---- parsing helpers over the one token source --------------------------------------------------
function declsOf(css) {
  const out = new Map();
  for (const m of strip(css).matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) out.set(m[1], m[2].trim());
  return out;
}
const deckplateSheet = read('styles/deckplate.generated.css');
// The token fragment heads the sheet; the materials fragment (.dp-plate) follows it.
const tokenSource = strip(deckplateSheet.slice(0, deckplateSheet.indexOf('.dp-plate {')));
const hcStart = tokenSource.indexOf('html.sf-high-contrast');
const dp = declsOf(tokenSource.slice(0, hcStart));
const dpHigh = new Map([...dp, ...declsOf(tokenSource.slice(hcStart))]);
const kitCss = read('styles/kit.css');
const kitRoot = declsOf(strip(kitCss).slice(strip(kitCss).indexOf(':root'), strip(kitCss).indexOf('}', strip(kitCss).indexOf(':root'))));

function resolveVar(map, value, seen = new Set()) {
  return value.replace(/var\((--[\w-]+)(?:\s*,\s*([^)]*))?\)/g, (_, name, fallback) => {
    assert.ok(!seen.has(name), `token cycle through ${name}`);
    if (map.has(name)) return resolveVar(map, map.get(name), new Set([...seen, name]));
    return fallback ?? '';
  }).trim();
}

// ---- T1 lint units -----------------------------------------------------------------------------
const one = (path, text) => lintSources({ [path]: text });
const count = (r, rule) => Object.values(r[rule] || {}).reduce((a, e) => a + e.count, 0);

test('T1 lint: each rule counts a violation and exempts token definitions, layers and zero', () => {
  assert.equal(count(one('styles/x.css', '.a { color: #ff0000; }'), 'raw-colour'), 1, 'raw-colour pins a hex in a colour property');
  assert.equal(count(one('styles/x.css', '.a { background: rgba(1, 2, 3, .5); }'), 'raw-colour'), 1, 'raw-colour pins rgba()');
  assert.equal(count(one('styles/x.css', '.a { --mine: #ff0000; }'), 'raw-colour'), 0, 'a custom property definition is where a value may live');
  assert.equal(count(one('styles/x.css', '.a { font-size: 11px; }'), 'px-font'), 1, 'px-font pins a px font size');
  assert.equal(count(one('styles/x.css', '.a { font-size: 0; }'), 'px-font'), 0, 'font-size 0 hides text and is allowed');
  assert.equal(count(one('styles/x.css', '.a { font-size: var(--dp-fs-body); }'), 'px-font'), 0, 'a ramp step is the right way to size type');
  assert.equal(count(one('styles/x.css', '.a { padding: 5px 16px; }'), 'off-scale-space'), 1, 'off-scale-space pins a padding off the 4/8/12/16/24/32/48 scale');
  assert.equal(count(one('styles/x.css', '.a { padding: var(--dp-sp-4) 16px; gap: 0; }'), 'off-scale-space'), 0, 'on-scale values and tokens pass');
  assert.equal(count(one('styles/x.css', '.a { z-index: 5; }'), 'z-index'), 1, 'z-index pins a numeric literal');
  assert.equal(count(one('styles/x.css', '.a { transition: opacity 120ms; }'), 'duration'), 1, 'duration pins a raw ms literal');
  assert.equal(count(one('styles/x.css', '.a { transition: opacity var(--dp-d-cut); }'), 'duration'), 0, 'a duration token passes');
  assert.equal(count(one('src/ui/x.js', "const s = document.createElement('style');"), 'private-style'), 1, 'private-style pins createElement(style) in src');
  assert.equal(count(one('src/ui/orrery/tokens.js', "document.createElement('style')"), 'private-style'), 0, 'the one orrery injector is sanctioned');
  assert.equal(count(one('styles/x.css', '.a { color: red !important; }'), 'important'), 1, 'important pins a forced priority outside a layer');
  assert.equal(count(one('styles/x.css', '@layer overrides {\n.a { color: red !important; }\n}\n.b { color: red !important; }'), 'important'), 1, 'important is allowed inside the overrides layer only');
  assert.equal(count(one('styles/x.css', '.a { color: var(--dp-lamp); background: var(--dp-lamp-tint); }'), 'lamp-text-on-tint'), 1, 'lamp text on a lamp-tinted fill is the clash the owner saw');
  assert.equal(count(one('styles/x.css', '.a { color: var(--dp-text-1); background: var(--dp-lamp-tint); }'), 'lamp-text-on-tint'), 0, 'a selected card keeps its text colours');
});

test('T2 lint: only files on the MOVED list hard-fail; every other file is reported', () => {
  const r = one('styles/legacy.css', '.a { color: #ff0000; padding: 5px; font-size: 11px; }');
  assert.equal(movedFailures(r, []).length, 0, 'a file not on MOVED is only reported');
  const failed = movedFailures(r, ['styles/legacy.css']);
  assert.deepEqual(failed.map((f) => f.rule).sort(), ['off-scale-space', 'px-font', 'raw-colour'], 'a MOVED file fails on colour, space and font');
  const rep = one('styles/legacy.css', '.a { z-index: 5; transition: opacity 120ms; color: red !important; }');
  assert.equal(movedFailures(rep, ['styles/legacy.css']).length, 0, 'z-index, duration and important stay report-only even in a MOVED file');
  assert.ok(HARD_RULES.includes('raw-colour') && !HARD_RULES.includes('z-index'), 'the hard rules are colour, space, font and lamp-on-tint');
});

test('T2b lint: every file on MOVED is clean on the real tree', () => {
  if (!MOVED.length) return;
  const files = Object.fromEntries(MOVED.map((p) => [p, read(p)]));
  const failures = movedFailures(lintSources(files));
  assert.deepEqual(failures.map((f) => `${f.rule} ${f.path} x${f.count}`), [], 'a screen that moved onto the token system must stay on it');
});

// ---- T3 alias law ------------------------------------------------------------------------------
/** Kit colours that keep their own value, with the dp token each is nearest to. A later look job may merge one on purpose. */
const DISTINCT_LOOK = {
  '--k-bone-rgb': '--dp-ink (234 230 223 vs 232 226 212)',
  '--k-bone': '--dp-ink',
  '--k-bone-62': '--dp-ink-dim',
  '--k-bone-38': '--dp-ink-mute',
  '--k-hair': '--dp-rule',
  '--k-ink': '--dp-metal-0',
  '--k-red': '--dp-danger',
  '--k-white': 'none (pure white)',
  '--k-good': 'none',
  '--k-bad': '--dp-danger-hot',
};

test('T3 alias law: every --k- alias resolves to a real --dp-, equal literals are not left forked, distinct ones are listed', () => {
  const normal = (v) => v.toLowerCase().replace(/\s+/g, '');
  const dpValues = new Map([...dp].map(([k, v]) => [normal(resolveVar(dp, v)), k]));
  const literals = [];
  for (const [name, value] of kitRoot) {
    // Viewport scale, faces, layout and the live-temperature hooks are not colours or durations to merge.
    if (/^--k-(?:s|display|text|signal|text-live|scrim|margin|hang|gap|row|pad|measure|ease|shift)$/.test(name)) continue;
    const alias = /^var\((--dp-[\w-]+)/.exec(value);
    if (alias) { assert.ok(dp.has(alias[1]), `${name} aliases ${alias[1]}, which does not exist in the token source`); continue; }
    literals.push([name, value]);
    const twin = dpValues.get(normal(value));
    assert.equal(twin, undefined, `${name} is the literal ${value}, equal to ${twin}: write it as var(${twin}) so the value cannot fork`);
  }
  const distinctColours = literals.map(([n]) => n).filter((n) => /bone|hair|ink|red|white|good|bad/.test(n)).sort();
  assert.deepEqual(distinctColours, Object.keys(DISTINCT_LOOK).sort(), 'DISTINCT_LOOK lists each kit colour that keeps its own value, and nothing else');
  assert.ok(!kitRoot.has('--k-fs-body'), 'the --k-fs-* ramp is deleted: type reads --dp-fs-*');
});

// ---- T4 one layer statement ---------------------------------------------------------------------
const LAYER_ORDER = ['reset', 'tokens', 'base', 'components', 'screens', 'sf-finish', 'overrides'];

test('T4 one layer order: a single @layer statement, first in ui.css, in the declared order', () => {
  const ui = strip(read('styles/ui.css')).trimStart();
  const statements = [...ui.matchAll(/@layer\s+([\w-]+(?:\s*,\s*[\w-]+)+)\s*;/g)];
  assert.equal(statements.length, 1, 'ui.css declares the layer order once');
  assert.ok(ui.startsWith(statements[0][0]), 'the layer statement is the first rule of ui.css, before the @imports');
  assert.deepEqual(statements[0][1].split(/\s*,\s*/), LAYER_ORDER, 'the layers are listed in the declared order');
  assert.ok(ui.indexOf('@import') > ui.indexOf('@layer'), 'the @imports come after the layer statement');
  assert.match(ORRERY_CSS, /@layer sf-finish\s*\{/, 'sf-finish keeps its name and its place in the list');
  for (const m of ORRERY_CSS.matchAll(/@layer\s+([\w-]+)\s*\{/g)) assert.ok(LAYER_ORDER.includes(m[1]), `layer ${m[1]} is not in the declared order`);
});

// ---- T5 one token source -----------------------------------------------------------------------
test('T5 one token source: ORRERY_CSS declares no --dp- token', () => {
  const orreryDp = [...strip(ORRERY_CSS).matchAll(/(--dp-[\w-]+)\s*:/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(orreryDp)], [], 'every --dp- token is declared in styles/deckplate.generated.css and only there');
});

// ---- T6 spacing, tones, lamp roles and contrast ---------------------------------------------------
test('T6a spacing scale, card padding and the three text tones exist on the one source', () => {
  const px = [4, 8, 12, 16, 24, 32, 48];
  px.forEach((v, i) => assert.match(dp.get(`--dp-sp-${i + 1}`) || '', new RegExp(`^calc\\(${v}px \\* var\\(--dp-s\\)\\)$`), `--dp-sp-${i + 1} is ${v}px at the 1920 frame`));
  assert.deepEqual(px.concat(0), SPACE_SCALE_PX.slice(1).concat(0), 'the lint scale and the token scale are the same numbers');
  assert.equal(dp.get('--dp-pad-card'), 'var(--dp-sp-4)', 'a card pads 16px');
  assert.equal(dp.get('--dp-pad-card-compact'), 'var(--dp-sp-3)', 'a compact card pads 12px');
  for (const name of ['--dp-text-1', '--dp-text-2', '--dp-text-3', '--dp-lamp-text', '--dp-lamp-edge', '--dp-lamp-tint']) assert.ok(dp.has(name), `${name} exists`);
  assert.ok(!/--(?:sp|t|surface)-/.test(tokenSource.replace(/--dp-sp-/g, '')), 'no second namespace for spacing, text or surfaces');
});

function parseColour(value) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const s = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)), a: 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+))?\s*\)$/.exec(value);
  if (rgb) return { rgb: [+rgb[1], +rgb[2], +rgb[3]], a: rgb[4] === undefined ? 1 : +rgb[4] };
  const mixed = /^color-mix\(in srgb,\s*(#[0-9a-f]+|rgb\([^)]*\))\s+([\d.]+)%,\s*transparent\)$/i.exec(value);
  if (mixed) { const c = parseColour(mixed[1]); return { rgb: c.rgb, a: c.a * (+mixed[2] / 100) }; }
  throw new Error(`cannot read colour ${value}`);
}
const over = (top, under) => top.rgb.map((v, i) => v * top.a + under[i] * (1 - top.a));
const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);   // the formula scripts/check-wcag-contrast.mjs uses
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Card fills a text tone can sit on: the plate faces, the printed field over the deepest recess, and the selected tint over each. */
function cardFills(map) {
  const col = (name) => parseColour(resolveVar(map, `var(${name})`));
  const m0 = col('--dp-metal-0').rgb;
  const faces = { 'metal-1': col('--dp-metal-1').rgb, 'metal-2': col('--dp-metal-2').rgb, 'field/metal-0': over(col('--dp-field'), m0) };
  const tint = col('--dp-lamp-tint');
  const fills = { ...faces };
  for (const [k, rgb] of Object.entries(faces)) fills[`${k}+selected`] = over(tint, rgb);
  return { fills, col, metals: ['--dp-metal-0', '--dp-metal-1', '--dp-metal-2', '--dp-metal-3'].map((n) => [n, col(n).rgb]) };
}

for (const [label, map] of [['normal', dp], ['html.sf-high-contrast', dpHigh]]) {
  test(`T6b contrast (${label}): the three text tones read at 4.5:1 on every card fill; lamp and danger edges at 3:1`, () => {
    const { fills, col, metals } = cardFills(map);
    const rows = [];
    const bad = [];
    for (const tone of ['--dp-text-1', '--dp-text-2', '--dp-text-3', '--dp-ink', '--dp-ink-dim', '--dp-ink-mute', '--dp-lamp-text']) {
      for (const [fname, f] of Object.entries(fills)) {
        const r = ratio(col(tone).rgb, f);
        rows.push(`${tone} on ${fname}: ${r.toFixed(2)}`);
        if (r < 4.5) bad.push(`${tone} on ${fname} ${r.toFixed(2)} < 4.5`);
      }
    }
    for (const edge of ['--dp-lamp', '--dp-lamp-edge', '--dp-danger']) {
      for (const [mname, m] of metals) {
        const r = ratio(col(edge).rgb, m);
        rows.push(`${edge} edge on ${mname}: ${r.toFixed(2)}`);
        if (r < 3) bad.push(`${edge} on ${mname} ${r.toFixed(2)} < 3`);
      }
    }
    assert.deepEqual(bad, [], `contrast table (${label}):\n${rows.join('\n')}`);
  });
}

test('T6c lamp roles: lamp text is for money and the one live value; a selected card is the lamp edge plus an 8 percent tint', () => {
  assert.equal(dp.get('--dp-lamp-text'), 'var(--dp-lamp)', 'lamp text is the live lamp colour');
  assert.equal(dp.get('--dp-lamp-edge'), 'var(--dp-lamp)', 'the selected edge is the live lamp colour');
  assert.equal(dp.get('--dp-lamp-tint'), 'color-mix(in srgb, var(--dp-lamp) 8%, transparent)', 'the selected tint is 8 percent of the lamp');
  assert.equal(dp.get('--dp-text-1'), 'var(--dp-ink)');
  assert.equal(dp.get('--dp-text-2'), 'var(--dp-ink-dim)');
});

test('T7 the type ramp carries the text-scale setting and the 12 px floor on one source', () => {
  for (const step of ['etch', 'data', 'body']) assert.match(dp.get(`--dp-fs-${step}`), /var\(--sf-text-scale, 1\)/, `--dp-fs-${step} follows Large text`);
  for (const step of ['read', 'num', 'menu', 'hero', 'title', 'name']) assert.match(dp.get(`--dp-fs-${step}`), /var\(--sf-text-scale, 1\)/, `--dp-fs-${step} follows Large text`);
});

test('T8 z ladder: at most eight rungs, ascending', () => {
  const rungs = [...dp].filter(([k]) => k.startsWith('--dp-z-')).map(([, v]) => Number(v));
  assert.ok(rungs.length >= 5 && rungs.length <= 8, 'five to eight named layers');
  assert.deepEqual(rungs, [...rungs].sort((a, b) => a - b), 'the rungs ascend in declaration order');
});
