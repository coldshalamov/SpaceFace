import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteUrl } from '../src/core/runtimeAssetUrl.js';

test('siteUrl passes slash addresses through in a source run and resolves them under the page folder in a built game', () => {
  assert.equal(siteUrl('/assets/a.png'), '/assets/a.png');
  assert.equal(siteUrl('/assets/a.png', { production: true, documentBase: 'https://x.test/play/index.html' }),
    'https://x.test/play/assets/a.png');
  assert.equal(siteUrl('/assets/a.png', { production: true, documentBase: undefined, workerEntry: 'https://x.test/play/workers/save.js' }),
    'https://x.test/play/assets/a.png');
});

// Blank comments to spaces (newlines preserved) so the scan never flags prose,
// while strings and template literals keep their exact offsets for line numbers.
// Note: regex literals are not lexed (a // or quote inside one can desync the scan);
// audited zero hidden violations on today's tree, same blindness as check-arch's stripper.
function stripComments(source) {
  const chars = source.split('');
  let i = 0;
  let mode = 'code'; // code | single | double | template
  const interpolations = []; // brace depth at each open ${ in a template
  let depth = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (mode === 'code') {
      if (ch === '/' && next === '/') { while (i < source.length && source[i] !== '\n') { chars[i] = ' '; i++; } continue; }
      if (ch === '/' && next === '*') {
        chars[i] = ' '; chars[i + 1] = ' '; i += 2;
        while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) { if (source[i] !== '\n') chars[i] = ' '; i++; }
        if (i < source.length) { chars[i] = ' '; chars[i + 1] = ' '; i += 2; }
        continue;
      }
      if (ch === "'") mode = 'single';
      else if (ch === '"') mode = 'double';
      else if (ch === '`') mode = 'template';
      else if (ch === '{') depth++;
      else if (ch === '}' && interpolations.length && depth === interpolations[interpolations.length - 1]) {
        interpolations.pop();
        mode = 'template';
      } else if (ch === '}') depth--;
      i++;
      continue;
    }
    if (ch === '\\') { i += 2; continue; }
    if (mode === 'single' && ch === "'") mode = 'code';
    else if (mode === 'double' && ch === '"') mode = 'code';
    else if (mode === 'template') {
      if (ch === '`') mode = 'code';
      else if (ch === '$' && next === '{') { interpolations.push(depth); mode = 'code'; i += 2; continue; }
    }
    i++;
  }
  return chars.join('');
}

test('comment stripping blanks slash prose in comments anywhere, keeps code strings', () => {
  const source = [
    "import { siteUrl } from './x.js';",
    "// prose about '/assets/should-not-flag.png' here",
    "const a = '/assets/real.png';",
    'const b = `{ x } ${ { y: "/assets/template.png" } }`;',
    "/* '/assets/block-prose.png' */",
    "const c = 'https://example.test/a//b';",
  ].join('\n');
  const stripped = stripComments(source);
  assert.equal(stripped.length, source.length);
  assert.equal(stripped.includes('should-not-flag'), false);
  assert.equal(stripped.includes('real.png'), true);
  assert.equal(stripped.includes('template.png'), true);
  assert.equal(stripped.includes('block-prose'), false);
  assert.equal(stripped.includes('https://example.test/a//b'), true);
});

function lineCounter(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (index) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const CLIMB_EXEMPT = new Set([
  'src/core/physicsModules.js',
  'src/render/characters/ruckusModel.js',
  'src/core/runtimeAssetUrl.js',
]);

test('every slash address in the source goes through siteUrl and no address climbs out of its file', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = [];
  for (const path of walk(join(root, 'src'))) {
    if (path.endsWith('.js') && !path.includes(`${join('src', 'testing')}`)) files.push(path);
  }
  for (const path of walk(join(root, 'styles'))) {
    if (path.endsWith('.css')) files.push(path);
  }
  files.push(join(root, 'index.html'));

  const violations = [];
  for (const file of files) {
    const rel = relative(root, file).split(sep).join('/');
    const text = stripComments(readFileSync(file, 'utf8'));
    const lineAt = lineCounter(text);
    for (const match of text.matchAll(/url\(\s*["']?\/(?:assets|styles)\/[A-Za-z]/g)) {
      violations.push(`${rel}:${lineAt(match.index)} css url opens with a slash root`);
    }
    for (const match of text.matchAll(/(["'`])(\/(?:assets|styles)\/[A-Za-z])/g)) {
      const before = text.slice(0, match.index).replace(/\s+$/, '');
      if (!before.endsWith('siteUrl(')) {
        violations.push(`${rel}:${lineAt(match.index)} slash address outside siteUrl()`);
      }
    }
    if (!CLIMB_EXEMPT.has(rel)) {
      for (const match of text.matchAll(/new\s+URL\(\s*["'`]\.\.\//g)) {
        violations.push(`${rel}:${lineAt(match.index)} address climbs out of its file`);
      }
    }
  }
  assert.equal(violations.length, 0, violations.slice(0, 10).join('\n'));
});
