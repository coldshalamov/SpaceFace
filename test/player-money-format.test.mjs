// INFERENCE_CLASSES money class — one credit readout (formatCredits in src/core/numberFormat.js),
// no per-screen re-implementations. Scans src/ for duplicate helpers so the class stays closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatCredits } from '../src/core/numberFormat.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const HELPER = path.join(SRC, 'core', 'numberFormat.js');

function jsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...jsFiles(full));
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

test('formatCredits renders the one credit readout', () => {
  assert.equal(formatCredits(12345), '12,345 cr');
  assert.equal(formatCredits(-50), '-50 cr');
  assert.equal(formatCredits(250, null, { sign: true }), '+250 cr');
  assert.equal(formatCredits(0, null, { sign: true }), '0 cr', 'zero earns no plus');
  assert.equal(formatCredits(9000, null, { bare: true }), '9,000');
  assert.equal(formatCredits(5, null, { unit: 'Scrap' }), '5 Scrap');
  assert.equal(formatCredits(1234.6), '1,235 cr', 'rounds to whole credits');
  assert.equal(formatCredits(NaN), '0 cr', 'non-finite collapses to zero');
  assert.equal(formatCredits(Infinity), '0 cr');
  // Locale-aware: an explicit tag is honored, and grouping survives.
  assert.equal(formatCredits(1234567, null, { locale: 'en-US' }), '1,234,567 cr');
});

test('no duplicate formatCredits/formatCr helper is defined outside src/core/numberFormat.js', () => {
  // A *definition* — function declaration or arrow/assigned helper. Call sites are fine;
  // importing the one helper is the whole point.
  const DEFINITION = /(?:function\s+formatCr(?:edits)?\b|(?:const|let|var)\s+formatCr(?:edits)?\s*[=:])/;
  const offenders = [];
  for (const file of jsFiles(SRC)) {
    if (file === HELPER) continue;
    const text = readFileSync(file, 'utf8');
    const rel = file.slice(ROOT.length + 1).split(path.sep).join('/');
    for (const line of text.split('\n')) {
      if (DEFINITION.test(line) && !line.trimStart().startsWith('//')) {
        offenders.push(`${rel}: ${line.trim().slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'duplicate credit formatters must import from src/core/numberFormat.js');
});
