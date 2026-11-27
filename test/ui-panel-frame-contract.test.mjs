// Panel without its frame — INFERENCE_CLASSES.md row contract.
// Every screen panel wears a sanctioned frame class from the UI kit
// (dp-plate / dp-glass / dp-mfd / orr-* / sx-* / sf-panel / sf-card / k-panel / k-card /
// dp-panel / dp-card / sf-modal / sf-cru-*); nobody builds a raw inline-styled card box
// (hand-set border / border-radius chrome) that bypasses the kit.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SCREEN_DIRS = [
  join(here, '../src/ui/screens'),
  join(here, '../src/ui/station/screens'),
];

const FRAME_TOKEN = /(?:^|[^a-z0-9-])(dp-plate|dp-glass|dp-mfd|orr-|sx-|sf-panel|sf-card|k-panel|k-card|dp-panel|dp-card|sf-modal|sf-cru-)/;

function screenFiles() {
  const out = [];
  for (const dir of SCREEN_DIRS) {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.js')) continue;
      const path = join(dir, name);
      out.push({ name, path, src: readFileSync(path, 'utf8') });
    }
  }
  return out;
}

// Files allowed to carry inline border chrome, with the reason each is legitimate.
// Empty today: no screen builds raw card boxes inline. Add an entry only with the
// reason the kit cannot do the job.
const INLINE_CHROME_ALLOWLIST = new Map([
  ['shipworks.js', '13px round status pip (border-radius:50% LED dot), an icon glyph not a card box'],
]);

// Files whose document.body append is not a visible panel (e.g. a download anchor),
// or which render exclusively into host-provided frames. Reasons are mandatory.
const NON_PANEL_BODY_APPEND_ALLOWLIST = new Map([
  ['clipExport.js', 'appends only an inert download anchor, never a visible panel'],
  ['crucibleLabControls.js', 'mounts into the host-provided crucible root, which carries the frame'],
  ['crucibleLabTelemetry.js', 'mounts into the host-provided hostEl frame'],
  ['crucibleDraft.js', 'list content renders inside the crucible host frame'],
  ['saveLoad.js', 'renders inside the orrery stage host frame'],
]);

test('no screen builds an inline-styled raw card box bypassing the frame kit', () => {
  const offenders = [];
  for (const f of screenFiles()) {
    if (INLINE_CHROME_ALLOWLIST.has(f.name)) continue;
    const hits = [];
    // Hand-set border or radius chrome on elements.
    for (const m of f.src.matchAll(/\.style\.(border|borderRadius)\s*=\s*['"`]([^'"`]*)['"`]/g)) {
      const value = m[2].trim();
      if (value === 'none' || value === '0' || value === '') continue;
      hits.push(`style.${m[1]} = '${value}'`);
    }
    // border chrome inside HTML-string style attributes.
    for (const m of f.src.matchAll(/style=["'][^"']*border(?:-radius)?\s*:[^"']*["']/g)) {
      hits.push(`html ${m[0].slice(0, 60)}`);
    }
    if (hits.length) offenders.push(`${f.name}: ${hits.slice(0, 3).join('; ')}`);
  }
  assert.deepEqual(offenders, [],
    'screens must not hand-draw card chrome inline — use dp-plate / dp-glass / dp-mfd / orr-* / sx-* / k-panel frames:\n' + offenders.join('\n'));
});

test('every panel mounted directly on document.body references a sanctioned frame class', () => {
  const offenders = [];
  for (const f of screenFiles()) {
    // Only files that append a visible element straight onto document.body own their frame.
    const bodyAppends = [...f.src.matchAll(/document\.body\.appendChild\(\s*([A-Za-z_$][\w$]*)/g)];
    if (!bodyAppends.length) continue;
    if (NON_PANEL_BODY_APPEND_ALLOWLIST.has(f.name)) continue;
    if (!FRAME_TOKEN.test(f.src)) {
      offenders.push(`${f.name} appends ${bodyAppends.map((m) => m[1]).join(', ')} to document.body with no sanctioned frame class`);
    }
  }
  assert.deepEqual(offenders, [],
    'a panel without its frame must not mount bare on document.body:\n' + offenders.join('\n'));
});

test('the sanctioned frame kit is real and in use across both screen directories', () => {
  const files = screenFiles();
  assert.ok(files.length >= 40, 'screen census sanity');
  const framed = files.filter((f) => FRAME_TOKEN.test(f.src));
  assert.ok(framed.length >= 15,
    `expected many screens wearing kit frames, found ${framed.length}: ${framed.map((f) => f.name).join(', ')}`);
  const stationFramed = files.filter((f) => f.path.includes('station') && FRAME_TOKEN.test(f.src));
  assert.ok(stationFramed.length >= 4, 'station screens wear sx-/k- frames');
});

test('every allowlist entry names a real file with a real reason', () => {
  const names = new Set(screenFiles().map((f) => f.name));
  for (const [file, reason] of [...INLINE_CHROME_ALLOWLIST, ...NON_PANEL_BODY_APPEND_ALLOWLIST]) {
    assert.ok(names.has(file), `allowlisted file ${file} no longer exists — drop the stale entry`);
    assert.ok(reason.length > 20, `allowlist entry ${file} needs a real reason`);
  }
});
