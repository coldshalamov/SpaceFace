import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// INST-04: the prompt deck is a flight instrument, not a consumer card — machined plates in the
// same finish the power rail and comms fan wear, the lamp for act-on states, phosphor for
// readings. Nothing rounder than the 8px machined plate.

const CSS = readFileSync(
  fileURLToPath(new URL('../styles/prompt-deck.css', import.meta.url)),
  'utf8',
);

test('INST-04: the decision card declares no 10px consumer radius', () => {
  const cardRule = CSS.match(/\.sf-prompt \{[^}]*\}/);
  assert.ok(cardRule, 'the .sf-prompt card rule must exist');
  assert.equal(/border-radius\s*:\s*10px/.test(cardRule[0]), false,
    'the card must not carry a 10px consumer radius');
  // SCREENS-POLISH-1 (2026-12-01) machined the deck: plates top out at an 8px corner, keys at 6px.
  // Anything rounder reads as a consumer card again.
  assert.equal(/border-radius\s*:\s*(9|1\d|2\d)px/.test(CSS), false,
    'no deck surface is rounder than the machined 8px plate');
});

// Owner ruling 2026-09-22 (design/frontend/ONE_PHOTOGRAPH.md section 0): CSS may not imitate a
// physical material. This assertion used to REQUIRE a fastened SVG bezel / keycap; it now requires
// the printed replacement and forbids the bezel coming back.
test('INST-04: the card is a printed field on the deckplate surface token', () => {
  assert.doesNotMatch(CSS, /(?:bezel|keycap)[a-z-]*\.svg/, 'the decision card wears no fastened bezel');
  // SCREENS-POLISH-1 (2026-12-01) moved the card from flat deckplate glass to the machined finish.
  assert.match(CSS, /#sf-prompt-deck \.sf-prompt \{[^}]*--dp-fin-plate/,
    'the card wears the machined plate finish token');
});

test('INST-04: verbs are glass keys with the lamp as the selection language', () => {
  assert.match(CSS, /#sf-prompt-deck \.sf-prompt__choice \{[^}]*--dp-fin-key/,
    'choice keys wear the machined key finish');
  assert.match(CSS, /--dp-lamp/, 'lamp tokens drive selection/attention states');
  assert.doesNotMatch(CSS, /keycap\.svg/, 'choices are printed keys, not a keycap image');
  assert.match(CSS, /#sf-prompt-deck \.sf-prompt-chip \{[^}]*--dp-fin-plate/,
    'collapsed chips ride the same plate language');
});

test('INST-04: forced-colors fallback still resolves the deck', () => {
  assert.match(CSS, /@media \(forced-colors: active\)[\s\S]*#sf-prompt-deck \.sf-prompt/,
    'forced-colors strips the bezel image to a plain bordered plate');
});
