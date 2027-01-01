// Key-only digit events (virtual/on-screen keyboards, some remote and accessibility
// tools) must resolve to the same Digit codes as physical keyboards, without ever
// overriding a real event.code, guessing at locale glyphs or IME candidates, or
// firing flight powers from a text field. Pure capture seam: no sim boot.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  actionForCode,
  eventCode,
  flightKeyDownDescriptor,
  flightKeyUpDescriptor,
} from '../src/core/inputCapture.js';

const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };

test('key-only digits fall back to Digit0-Digit9, like key-only letters', () => {
  for (let d = 0; d <= 9; d++) assert.equal(eventCode({ key: String(d) }), `Digit${d}`);
  assert.equal(eventCode({ key: 'f' }), 'KeyF', 'existing letter fallback unchanged');
  assert.equal(eventCode({ key: '5' }), 'Digit5');
  assert.equal(actionForCode(state, eventCode({ key: '1' })), 'pull');
  assert.equal(actionForCode(state, eventCode({ key: '2' })), 'shove');
  assert.equal(actionForCode(state, eventCode({ key: '5' })), 'rig');
});

test('a real event.code always wins over key, including Numpad and non-US layouts', () => {
  assert.equal(eventCode({ code: 'Numpad2', key: '2' }), 'Numpad2', 'numpad row is not collapsed');
  assert.equal(eventCode({ code: 'Digit2', key: '2' }), 'Digit2');
  assert.equal(eventCode({ code: 'KeyQ', key: 'a' }), 'KeyQ', 'AZERTY: physical Q prints a');
  assert.equal(eventCode({ code: 'Digit1', key: '&' }), 'Digit1', 'AZERTY: unshifted top row prints &');
  assert.equal(actionForCode(state, 'Numpad2'), 'shove', 'stock binds both rows independently');
});

test('key-only glyphs that are not digits guess no code (locale/shift symbols)', () => {
  assert.equal(eventCode({ key: '&' }), '', 'AZERTY unshifted Digit1 glyph, no code to trust');
  assert.equal(eventCode({ key: '!' }), '', 'US Shift+1 glyph, no code to trust');
  assert.equal(eventCode({ key: 'a' }), 'KeyA', 'plain letters still fall back as before');
});

test('IME composition never manufactures a key-only flight code', () => {
  assert.equal(eventCode({ key: '1', isComposing: true }), '', 'composing digit is a candidate');
  assert.equal(eventCode({ key: 'Process', isComposing: true }), '');
  assert.equal(eventCode({ code: 'Digit1', key: '1', isComposing: true }), 'Digit1',
    'a physical code is still respected as-is; text-entry blocking owns the chat case below');
});

test('changed modifiers do not change a digit resolution between down and up', () => {
  assert.equal(eventCode({ key: '1', shiftKey: false }), 'Digit1');
  assert.equal(eventCode({ key: '1', shiftKey: true }), 'Digit1');
  assert.equal(eventCode({ code: 'Digit1', key: '!', shiftKey: true }), 'Digit1',
    'code path ignores the shifted glyph entirely');
  const up = flightKeyUpDescriptor({ key: '1', shiftKey: true });
  assert.equal(up.code, 'Digit1', 'the release pairs with the press even if Shift moved meanwhile');
  assert.equal(up.pressed, false);
});

test('a key-only digit typed into a text field (chat) is blocked, not a flight press', () => {
  const chat = flightKeyDownDescriptor(state, { key: '1', target: { tagName: 'TEXTAREA' } }, () => null);
  assert.equal(chat.code, 'Digit1');
  assert.equal(chat.blocked, true, 'the reducer swallows blocked presses from text entry');

  const flight = flightKeyDownDescriptor(state, { key: '1', target: {} }, () => null);
  assert.equal(flight.code, 'Digit1');
  assert.equal(flight.blocked, false);
});
