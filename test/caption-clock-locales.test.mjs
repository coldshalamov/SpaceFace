import assert from 'node:assert/strict';
import test from 'node:test';
import { BEARING_CAPTION_COPY, formatCaptionText } from '../src/ui/captions.js';
import { localizedCaptionText } from '../src/audio/recipeCaptions.js';
import { translateMessage } from '../src/localization/pipeline.js';
import { interpolate } from '../src/localization/runtime.js';
import { gameLocalization } from '../src/localization/gameLocalization.js';

// The real reviewed-overlay lookup localizeText ultimately resolves through:
// translateMessage returns FIRST_HOUR_OVERLAY rows, interpolate fills {sound}/{clock}.
function overlayTranslate(locale) {
  return (source, values = {}) => interpolate(translateMessage(locale, source, 'test.key'), values);
}

test('localized clock caption uses the reviewed bearing template, not an English suffix', () => {
  assert.equal(
    formatCaptionText('Incoming telegraph.', 8, overlayTranslate('de-DE')),
    'Telegraph eingehend, auf 8 Uhr.',
  );
  assert.equal(
    formatCaptionText('Incoming telegraph.', 8, overlayTranslate('fr-FR')),
    'Télégraphe entrant, à 8 heures.',
  );
  for (const locale of ['es-ES', 'pt-BR']) {
    const rendered = formatCaptionText('Incoming telegraph.', 8, overlayTranslate(locale));
    assert.ok(rendered.includes('8'), `${locale} keeps the clock: ${rendered}`);
    assert.ok(!rendered.includes("o'clock"), `${locale} drops the English suffix: ${rendered}`);
    assert.ok(!/\{(?:sound|clock)\}/.test(rendered), `${locale} leaks no placeholder: ${rendered}`);
  }
});

test('the bearing template is translated as a whole with sound and clock values', () => {
  const calls = [];
  const translate = (source, values = {}) => {
    calls.push({ source, values });
    return overlayTranslate('de-DE')(source, values);
  };
  assert.equal(formatCaptionText('Incoming telegraph.', 8, translate), 'Telegraph eingehend, auf 8 Uhr.');
  assert.deepEqual(calls, [
    { source: 'Incoming telegraph.', values: {} },
    { source: BEARING_CAPTION_COPY.bearing.text, values: { sound: 'Telegraph eingehend', clock: 8 } },
  ]);
});

test('no-clock and English paths are unchanged', () => {
  assert.equal(formatCaptionText('Incoming telegraph.', undefined, overlayTranslate('de-DE')), 'Telegraph eingehend.');
  assert.equal(formatCaptionText('Incoming telegraph.', 8), "Incoming telegraph, 8 o'clock.");
  assert.equal(formatCaptionText('', 8, overlayTranslate('de-DE')), '');
  assert.equal(formatCaptionText(null, 8, overlayTranslate('de-DE')), null);
});

test('a translator that cannot fill the template falls back instead of leaking placeholders', () => {
  assert.equal(formatCaptionText('Incoming telegraph.', 8, (source) => source), "Incoming telegraph, 8 o'clock.");
  const baseOnly = (source) => (source === 'Incoming telegraph.' ? 'Signal entrant.' : source);
  assert.equal(formatCaptionText('Incoming telegraph.', 8, baseOnly), "Signal entrant, 8 o'clock.");
});

test('real audio caption entry keeps the English clock line in en-US', () => {
  const previous = gameLocalization.locale;
  try {
    gameLocalization.setLocale('en-US');
    assert.equal(localizedCaptionText('Incoming telegraph.', 8), "Incoming telegraph, 8 o'clock.");
    assert.equal(localizedCaptionText('Incoming telegraph.', null), 'Incoming telegraph.');
  } finally { gameLocalization.setLocale(previous); }
});
