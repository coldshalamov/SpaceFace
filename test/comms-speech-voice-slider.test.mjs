import assert from 'node:assert/strict';
import test from 'node:test';

import { playCommsLine } from '../src/ui/calloutVoice.js';

function installSpeech(t) {
  const speeches = [];
  const descriptors = ['speechSynthesis', 'SpeechSynthesisUtterance']
    .map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  Object.defineProperty(globalThis, 'speechSynthesis', {
    configurable: true,
    value: {
      getVoices: () => [{ localService: true, lang: 'en-US' }],
      speak: (line) => speeches.push(line),
      cancel() {},
    },
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: class { constructor(text) { this.text = text; } },
  });
  t.after(() => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return speeches;
}

function commsCtx(voice) {
  return {
    bus: { emit() {} },
    state: {
      settings: { audio: { muted: false, master: 0.55, sfx: 0.7, comms: 0.7, voice } },
      render: { focusLossMuted: false },
    },
    registry: { get: () => ({ _isMuted: () => false }) },
  };
}

test('playCommsLine utterance volume follows the Voice slider like barks do', (t) => {
  const speeches = installSpeech(t);

  playCommsLine(commsCtx(1.0), { text: 'Full voice.' });
  playCommsLine(commsCtx(0.1), { text: 'Quiet voice.' });

  assert.equal(speeches.length, 2);
  const [full, quiet] = speeches;
  // Base speech volume today: 0.55 * 0.7 * 0.7 = 0.2695. Bark Voice gain is
  // linearGain(voice) = clamped voice squared, so 0.1 scales it by 0.01.
  assert.ok(Math.abs(full.volume - 0.2695) < 1e-12, `full volume ${full.volume}`);
  assert.ok(Math.abs(quiet.volume - 0.2695 * 0.01) < 1e-12, `quiet volume ${quiet.volume}`);
  assert.notEqual(quiet.volume, full.volume);
});

test('playCommsLine treats an unset Voice as full and Voice 0 as silent', (t) => {
  const speeches = installSpeech(t);

  playCommsLine(commsCtx(undefined), { text: 'Default voice.' });
  assert.equal(speeches.length, 1);
  assert.ok(Math.abs(speeches[0].volume - 0.2695) < 1e-12, `default volume ${speeches[0].volume}`);

  playCommsLine(commsCtx(0), { text: 'Muted voice.' });
  assert.equal(speeches.length, 1, 'Voice 0 speaks no utterance');
});

test('playCommsLine holds the comms duck while speaking and releases it on finish or cancel', (t) => {
  const speeches = installSpeech(t);
  const duckStarts = [];
  const duckReleases = [];
  const handle = { phrase: 'duck' };
  const duckingCtx = (voice) => ({
    bus: { emit() {} },
    state: {
      settings: { audio: { muted: false, master: 0.55, sfx: 0.7, comms: 0.7, voice } },
      render: { focusLossMuted: false },
    },
    registry: {
      get: () => ({
        _isMuted: () => false,
        _commsDuck: (seconds) => { duckStarts.push(seconds); return handle; },
        _commsDuckRelease: (phrase) => duckReleases.push(phrase),
      }),
    },
  });

  const stop = playCommsLine(duckingCtx(1), { text: 'Hold the duck.' });
  assert.equal(duckStarts.length, 1, 'the duck is requested at utterance start');
  assert.ok(duckStarts[0] >= 2.95, `duck covers the held line, got ${duckStarts[0]}`);
  speeches.at(-1).onend();
  assert.deepEqual(duckReleases, [handle], 'finish releases the duck');
  stop();
  assert.deepEqual(duckReleases, [handle], 'cancel after finish does not release twice');

  const stopReplay = playCommsLine(duckingCtx(1), { text: 'Replay still ducks.' }, true);
  assert.equal(duckStarts.length, 2, 'a replayed line ducks too');
  stopReplay();
  assert.deepEqual(duckReleases, [handle, handle], 'cancel releases the duck');
  stopReplay();
  assert.equal(duckReleases.length, 2, 'a second cancel does not release twice');

  playCommsLine(duckingCtx(0), { text: 'Silent voice.' });
  assert.equal(duckStarts.length, 2, 'no speech, no duck');
});
