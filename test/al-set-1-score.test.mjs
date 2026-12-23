import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAILER_MOMENTS } from '../src/data/trailerMoments.js';
import { playTrailerScore, bindTrailerScore } from '../src/audio/trailerScore.js';
import { createBus } from '../src/core/eventBus.js';

test('every production trailer moment gets a finite phrase the band plays once', () => {
  const phrases = [];
  const owner = { rt: { ctx: { state: 'running', currentTime: 7 }, musicBus: {}, band: { phrase: (rows) => phrases.push(rows) } },
    _isMuted: () => false };
  const seen = new Set();
  for (const moment of TRAILER_MOMENTS) {
    assert.equal(playTrailerScore(owner, moment, seen), true);
    const phrase = phrases.at(-1);
    assert.ok(phrase.length >= 3);
    assert.ok(phrase.every(([note, octave, beat, held]) => /^[A-G]b?$/.test(note) && octave >= 2 && octave <= 5
      && beat >= 0 && held > 0 && beat + held <= 4));
    assert.equal(playTrailerScore(owner, moment, seen), false);
  }
  assert.equal(phrases.length, TRAILER_MOMENTS.length);
});

test('the score listener yields locked/muted contexts and releases its subscriptions', () => {
  const bus = createBus(), notes = [];
  const owner = { bus, rt: { ctx: { state: 'suspended', currentTime: 0 }, musicBus: {} },
    _isMuted: () => false };
  owner.rt.band = { phrase: (rows) => notes.push(rows) };
  const off = bindTrailerScore(owner), payload = { id: 'eighth_bell' };
  bus.emit('setPiece:staged', payload); assert.equal(notes.length, 0);
  owner.rt.ctx.state = 'running'; owner._isMuted = () => true;
  bus.emit('setPiece:staged', payload); assert.equal(notes.length, 0);
  owner._isMuted = () => false;
  bus.emit('setPiece:staged', payload); assert.equal(notes.length, 1);
  bus.emit('setPiece:staged', payload); assert.equal(notes.length, 1);
  bus.emit('game:newGame'); bus.emit('setPiece:staged', payload); assert.equal(notes.length, 2);
  off(); bus.emit('game:newGame'); bus.emit('setPiece:staged', payload); assert.equal(notes.length, 2);
});
