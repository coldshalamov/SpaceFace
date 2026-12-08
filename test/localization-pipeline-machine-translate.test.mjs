// machineTranslate lowercases each phrase and each message part once. Output must stay
// byte-identical to the previous per-phrase, per-iteration lowercasing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { machineTranslate, SHIPPED_LOCALES, MACHINE_TRANSLATE_PARTS } from '../src/localization/pipeline.js';

const { PHRASES, PHRASE_LIST, lookupMap, restoreShape, translateWord, isWordChar } = MACHINE_TRANSLATE_PARTS;

// The OLD body, verbatim, apart from reading the phrase table through its exported parts.
function referencePart(locale, part) {
  let text = part;
  for (const phrase of PHRASE_LIST) {
    if (phrase.length < 4) continue;
    const needle = phrase.toLowerCase();
    let from = 0;
    while (from <= text.length - needle.length) {
      const index = text.toLowerCase().indexOf(needle, from);
      if (index < 0) break;
      const before = index > 0 ? text[index - 1] : '';
      const after = text[index + phrase.length] || '';
      if (isWordChar(before) || isWordChar(after)) { from = index + 1; continue; }
      const found = text.slice(index, index + phrase.length);
      const repl = lookupMap(PHRASES, phrase, locale);
      if (repl == null) break;
      const shaped = restoreShape(found, repl);
      text = text.slice(0, index) + shaped + text.slice(index + phrase.length);
      from = index + shaped.length;
    }
  }
  return text.replace(/[A-Za-zÀ-ÿ']+/g, (word) => translateWord(locale, word));
}
function referenceTranslate(locale, message) {
  return String(message).split(/(\{[A-Za-z_][A-Za-z0-9_.-]*\})/g).map((part, i) => (i % 2 ? part : referencePart(locale, part))).join('');
}

test('phrase table is reachable for the reference', () => {
  assert.ok(PHRASE_LIST.length > 100);
});

test('optimised machineTranslate equals the per-iteration lowercase reference on hand cases', () => {
  const phrase = PHRASE_LIST.find((p) => p.length >= 4 && /^[a-z ]+$/i.test(p));
  const cases = [
    `${phrase}`, `${phrase} and ${phrase}`, `The ${phrase} then ${phrase.toUpperCase()}`,
    `${phrase.toUpperCase()} start`, `end ${phrase}`, `{count} ${phrase} {count}`,
    'The Payload Loading', 'THE PAYLOAD LOADING', 'payload loading payload loading', '', '{count}', 'Ünïcode İstanbul',
  ];
  for (const locale of SHIPPED_LOCALES) {
    for (const msg of cases) assert.equal(machineTranslate(locale, msg), referenceTranslate(locale, msg), `${locale}: ${msg}`);
  }
});

test('optimised machineTranslate equals the reference across the English catalog', () => {
  const generated = JSON.parse(readFileSync(new URL('../src/localization/catalogs/en-US.generated.json', import.meta.url), 'utf8'));
  const all = Object.values(generated.messages).filter((m) => typeof m === 'string');
  const step = Math.max(1, Math.floor(all.length / 400));
  const sample = all.filter((_, i) => i % step === 0).slice(0, 400);
  assert.ok(sample.length >= 300);
  for (const locale of SHIPPED_LOCALES) {
    for (const msg of sample) assert.equal(machineTranslate(locale, msg), referenceTranslate(locale, msg), `${locale}: ${msg}`);
  }
});
