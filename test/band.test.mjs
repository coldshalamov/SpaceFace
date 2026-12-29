import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, BAND_AHEAD_S, createBand, DROP_BARS, SLAM_BARS } from '../src/audio/band.js';
import { BAND_STINGS, bossFigure } from '../src/audio/bandStings.js';
import { BAND_RATE, BAND_VOICES, drawBandSample } from '../src/audio/bandKit.js';
import { BAND_PARTS, placeParts, tracksAt } from '../src/audio/placePatterns.js';
import { bandScene, roundWind } from '../src/audio/bandScore.js';
import { MODES } from '../src/audio/scoreDirector.js';
import { PLACE_SCORES } from '../src/data/scoreSheet.js';
import { scoreSheetFor, checkScorePack, STEM_ROLES } from '../src/audio/scoreStems.js';

/** A gain whose automation can be read back at any time: enough of an AudioParam for setTarget. */
function param(value = 0) {
  return {
    value, events: [],
    cancelScheduledValues(t) { this.events = this.events.filter((e) => e.at < t); },
    setTargetAtTime(to, at) { this.events.push({ at, to }); },
    setValueAtTime(to, at) { this.events.push({ at, to }); },
    exponentialRampToValueAtTime(to, at) { this.events.push({ at, to }); },
    at(t) { return this.events.reduce((v, e) => (e.at <= t ? e.to : v), this.value); },
  };
}

function rig(place = 'helios_core', options = {}) {
  const notes = [];
  const node = (extra = {}) => ({ connect(to) { this.to = to; return to; }, disconnect() {}, ...extra });
  const ctx = {
    currentTime: 10,
    sampleRate: 48000,
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ frequency: param(18000) }),
    createStereoPanner: () => node({ pan: param(0) }),
    createConvolver: () => node({
      set buffer(room) { assert.equal(room.sampleRate, 48000, 'a browser refuses a room at any other rate'); },
    }),
    createBuffer: (n, length, rate) => ({ numberOfChannels: n, sampleRate: rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource() {
      return node({
        playbackRate: param(1),
        start(t, offset) { this.started = true; notes.push({ t, offset, voice: this.buffer.voice, src: this }); },
        stop(t) {
          // A browser refuses this, and one refusal silenced every string and bass in the band.
          assert.ok(this.started, 'a note is stopped only after it has been started');
          this.stopped = t ?? ctx.currentTime;
        },
      });
    },
  };
  let mark = null;
  const make = ctx.createBuffer;
  let drawn = 0;
  ctx.createBuffer = (...args) => Object.assign(make(...args), { voice: mark, id: drawn += 1 });
  // Draws at once, so every instrument is in hand before the first bar.
  const client = {
    requestBandPcm: (voice) => ({ then(fn) { mark = voice; fn([new Float32Array(8)]); mark = null; } }),
  };
  const facts = { mode: 'round', haul: 0 };
  const band = createBand({ ctx, out: node(), client, conduct: (f) => Object.assign(f, facts), ...options });
  band.setPlace(place);
  const run = (seconds) => {
    const until = ctx.currentTime + seconds;
    while (ctx.currentTime < until) { ctx.currentTime += 0.1; band.tick(); }
  };
  run(0.1);
  const level = (name, t = ctx.currentTime) => band.desk[name].dry.gain.at(t);
  return { band, ctx, facts, notes, run, level };
}

function pack(id) {
  const layers = Object.fromEntries(STEM_ROLES.map(role => [role, { file: `assets/audio/music/${role}.wav`, gain: 0.2 }]));
  return { ...scoreSheetFor(id), layers, bars: 8 };
}

test('a late four-part recording joins in phase, follows the haul and leaves the release hole empty', async () => {
  const id = 'helios_core';
  const packs = { [id]: pack(id) };
  const { seconds } = checkScorePack(id, packs[id]);
  const loadRecording = async () => ({ duration: Math.round(seconds * 48000) / 48000, numberOfChannels: 2 });
  const { band, facts, notes, run, ctx } = rig(id, { packs, loadRecording });
  run(4.4);
  await band.recordingsReady;
  run(0.2);
  const loops = () => notes.filter(n => n.src.loop);
  assert.equal(loops().length, 4);
  for (const { t, offset, src } of loops()) {
    assert.ok(Math.abs(t - (10.12 + 3 * band.timing.barS)) < 1e-6);
    assert.ok(Math.abs(offset / src.playbackRate.value - 3 * band.timing.barS) < 1e-6);
    assert.ok(Math.abs(src.buffer.duration / src.playbackRate.value - seconds) < 1e-6);
  }
  const danger = loops()[2].src.to.gain;
  assert.equal(danger.at(ctx.currentTime + 2), 0);
  facts.haul = 8;
  run(2);
  assert.ok(danger.at(ctx.currentTime) > 0);
  assert.equal(band.recordings.targets.lift, 1);
  assert.ok(band.drop());
  run(band.timing.barS);
  for (const n of loops()) assert.equal(n.src.to.gain.at(ctx.currentTime), 0);
  run(6);
  assert.ok(danger.at(ctx.currentTime) > 0);
  band.announce('unknown');
  assert.equal(danger.at(ctx.currentTime), 0);
  run(10);
  facts.mode = 'silent';
  run(0.2);
  assert.equal(danger.at(ctx.currentTime), 0);
  facts.mode = 'boss';
  run(3);
  assert.ok(danger.at(ctx.currentTime) > 0);
  band.kill();
  assert.equal(danger.at(ctx.currentTime), 0);
  assert.equal(loops().length, 4, 'no restarts for scene or volume changes');
  band.destroy();
  assert.ok(loops().every(n => n.src.stopped === ctx.currentTime));
});

test('one invalid layer leaves the whole procedural band running, with no repeated fetches', async () => {
  const id = 'helios_core';
  const packs = { [id]: pack(id) };
  const { seconds } = checkScorePack(id, packs[id]);
  let calls = 0;
  const { band, notes, facts, run } = rig(id, { packs, loadRecording: async () => ({
    duration: ++calls === 3 ? seconds + 0.05 : seconds, numberOfChannels: 1,
  }) });
  await band.recordingsReady;
  facts.haul = 6;
  run(5);
  assert.equal(calls, 3);
  assert.equal(band.recordings.status, 'fallback');
  assert.match(band.recordings.error, /danger.wav/);
  assert.ok(notes.some(n => n.voice === 'anvil'));
  assert.ok(!notes.some(n => n.src.loop));
  band.destroy();
});

test('a sector change cancels the previous decode even if the decoder returns later', async () => {
  const packs = { helios_core: pack('helios_core') };
  let resolve, signal;
  const loadRecording = (ctx, file, token) => new Promise(done => { resolve = done; signal = token; });
  const { band, notes, run } = rig('helios_core', { packs, loadRecording });
  const pending = band.recordingsReady;
  band.setPlace('cryo_drift');
  run(0.1);
  assert.ok(signal.aborted);
  resolve({});
  await pending;
  run(3);
  assert.equal(band.recordings.status, 'procedural');
  assert.ok(!notes.some(n => n.src.loop));
  band.destroy();
});

test('the haul brings the band in one part at a time, and heavier under a bigger one', () => {
  const round = (haul, more = {}) => arrange({ mode: 'round', haul, barsSinceChain: Infinity, ...more });
  const heard = (row) => ['clock', 'bass', 'drums', 'harmony', 'lead'].filter((part) => row[part] > 0);
  assert.deepEqual(heard(round(0)), ['clock']);
  assert.deepEqual(heard(round(1)), ['clock', 'bass']);
  assert.deepEqual(heard(round(3)), ['clock', 'bass', 'drums']);
  assert.deepEqual(heard(round(6)), ['clock', 'bass', 'drums', 'harmony']);
  assert.deepEqual(heard(round(6, { chain: true })), ['clock', 'bass', 'drums', 'harmony', 'lead']);
  assert.ok(round(8).weight > round(4).weight && round(4).weight > round(1).weight);
  assert.ok(round(0, { wind: 0.8 }).drums > 0, 'the end of a round is played even with nothing aboard');
});

test('a round that asks for quiet is quiet until its turn', () => {
  const forced = { open: [], turn: ['pulse', 'bass', 'lead'] };
  const before = arrange({ mode: 'round', haul: 6, wind: 1, forced });
  assert.ok([...BAND_PARTS, 'wind'].every((part) => before[part] === 0));
  const after = arrange({ mode: 'round', haul: 0, forced, turned: true });
  assert.ok(after.drums && after.bass && after.lead && after.clock);
});

test('a part comes in on its line, leaves on the bar, and no step is ever played twice', () => {
  const { band, ctx, facts, notes, run, level } = rig();
  run(4);
  assert.equal(level('bass'), 0);
  facts.haul = 3;
  const asked = ctx.currentTime;
  run(4);
  assert.equal(level('bass'), 1);
  assert.equal(level('drums'), 1);
  const { barS, beatS } = band.timing;
  const came = band.desk.drums.dry.gain.events.findLast((e) => e.to === 1).at;
  assert.ok(came >= asked - 0.2 && came < asked + barS + 0.2);
  const phase = ((came + 0.012 - band.gridTime(came + 0.012)) / beatS);
  assert.ok(Math.abs(phase) < 0.05, 'on the grid');
  facts.haul = 0;
  run(barS * 2);
  assert.equal(level('drums'), 0);
  const strikes = new Set();
  for (const n of notes) {
    const key = `${n.voice}:${n.src.buffer.id}:${n.t.toFixed(4)}:${n.src.playbackRate.value}`;
    assert.ok(!strikes.has(key), `${key} struck twice`);
    strikes.add(key);
  }
  assert.ok(notes.every((n) => n.t <= ctx.currentTime + BAND_AHEAD_S + 0.2));
  band.destroy();
});

test('every one of eight wrecks brings something new, and it is there within two beats', () => {
  for (const place of ['helios_core', 'lagrange_crucible', 'cryo_drift']) {
    const { band, ctx, facts, notes, run } = rig(place);
    const seen = [];
    for (let haul = 1; haul <= 8; haul += 1) {
      facts.haul = haul;
      const asked = ctx.currentTime;
      run(band.timing.barS * 4);
      const voices = new Set(notes.filter((n) => n.t > asked).map((n) => n.voice));
      seen.push(voices);
      if (haul === 2) {
        const first = notes.find((n) => n.voice === 'grind' && n.t > asked).t;
        assert.ok(first - asked < band.timing.barS + band.timing.beatS, `${place}: the answer took ${first - asked} s`);
      }
    }
    const has = (haul, voice) => seen[haul - 1].has(voice);
    assert.ok(!has(1, 'grind') && has(2, 'grind'));
    assert.ok(!has(2, 'anvil') && has(3, 'anvil'));
    assert.ok(!has(3, 'brake') && has(4, 'brake'));
    const strum = place === 'cryo_drift' ? 'radio_clean' : 'radio_guitar';
    assert.ok(!has(5, strum) && has(6, strum));
    assert.ok(!has(6, 'rail_clack') && has(7, 'rail_clack'));
    assert.ok(!has(7, 'crash') && has(8, 'crash'), 'the eighth goes round the kit');
    const strikes = new Set();
    for (const n of notes) {
      const key = `${n.voice}:${n.src.buffer.id}:${n.t.toFixed(4)}:${n.src.playbackRate.value}`;
      assert.ok(!strikes.has(key), `${place}: ${key} struck twice`);
      strikes.add(key);
    }
    band.destroy();
  }
});

test('a won round stops the band and signs off in the room\'s own voice', () => {
  const { band, ctx, facts, notes, run, level } = rig('cryo_drift');
  facts.haul = 6;
  run(6);
  const at = band.win();
  facts.haul = 0;
  assert.equal(level('drums', ctx.currentTime + 0.05), 0);
  assert.ok(notes.some((n) => n.voice === 'glass' && n.t > at) && notes.some((n) => n.voice === 'music_box' && n.t > at));
  run(band.timing.beatS * 3);
  assert.equal(level('clock'), 0, 'the clock waits for the chord');
  run(band.timing.beatS * 4);
  assert.equal(level('clock'), 1);
  band.destroy();
});

test('a big release stops everyone but the bass, and the whole band lands together two bars later', () => {
  const { band, ctx, facts, notes, run, level } = rig();
  facts.haul = 6;
  run(6);
  const cut = ctx.currentTime;
  assert.equal(band.drop(), true);
  facts.haul = 0;
  assert.equal(level('drums', cut + 0.05), 0);
  assert.equal(level('harmony', cut + 0.05), 0);
  assert.equal(level('bass', cut + 0.05), 0, 'and for half a second not even the bass');
  assert.equal(level('bass', cut + 1.1), 0.8);
  const { barS } = band.timing;
  const back = band.desk.lead.dry.gain.events.find((e) => e.to === 1).at + 0.012;
  assert.ok(back - cut >= DROP_BARS * barS && back - cut <= (DROP_BARS + 1) * barS + 0.05);
  assert.ok(notes.some((n) => n.voice === 'chain_open' && Math.abs(n.t - back) < 1e-6), 'one stroke on the line');
  run(back - cut + 0.2);
  assert.ok(['drums', 'harmony', 'lead', 'bass'].every((part) => level(part) === 1));
  assert.equal(band.drop(), false, 'never two in a row');
  run((SLAM_BARS + 1) * barS);
  assert.deepEqual([level('harmony'), level('drums')], [0, 0.8], 'the guitar goes, the beat stays a while');
  run(5 * barS);
  assert.equal(level('drums'), 0, 'and then the haul decides again');
  band.destroy();
});

test('a death in the stop takes the landing back', () => {
  const { band, notes, run, level } = rig();
  run(2);
  band.drop();
  const owed = notes.filter((n) => n.voice === 'chain_open');
  band.kill(3);
  assert.ok(owed.length && owed.every((n) => n.src.stopped != null));
  run(2);
  assert.equal(level('drums'), 0);
  band.destroy();
});

test('a pause in the stop takes the landing back, so nothing crashes over the menu', () => {
  const { band, facts, notes, run } = rig();
  run(2);
  band.drop();
  assert.equal(band.stopping, true);
  const owed = notes.filter((n) => n.voice === 'chain_open');
  facts.mode = 'silent';
  run(0.2);
  assert.ok(owed.length && owed.every((n) => n.src.stopped != null));
  assert.equal(band.stopping, false);
  band.destroy();
});

test('the last round won: everyone lands on the bar, plays the song out, and signs off once', () => {
  const { band, ctx, facts, notes, run, level } = rig();
  run(3);
  band.win();
  run(0.5);
  facts.mode = 'over';
  const from = ctx.currentTime;
  band.finish();
  const { barS, beatS } = band.timing;
  run(barS * 2.5);
  assert.ok(['clock', 'bass', 'drums', 'harmony', 'lead'].every((part) => level(part) === 1));
  run(barS * 4.8);
  assert.equal(level('drums'), 0);
  const last = notes.filter((n) => n.voice === 'crash' && n.t > from + barS * 6).map((n) => n.t);
  assert.equal(last.length, 2, 'the chord, the roll, and one last stroke');
  run(beatS * 23);
  assert.deepEqual([level('drums'), level('harmony'), level('clock')], [0, 0, 0.35], 'then the shop after closing');
  band.destroy();
});

test('the boss is announced alone, then everyone comes in', () => {
  const { band, ctx, facts, run, level } = rig();
  run(3);
  facts.mode = 'boss';
  const at = band.announce('forge_regent');
  assert.ok(at > ctx.currentTime);
  run(at - ctx.currentTime + band.timing.beatS * 3);
  assert.equal(level('clock'), 0);
  run(band.timing.barS * 3);
  assert.ok(level('drums') === 1 && level('bass') === 1);
  band.destroy();
});

test('a silent bus schedules nothing', () => {
  const { band, facts, notes, run } = rig();
  facts.mode = 'silent';
  run(1);
  const before = notes.length;
  run(5);
  assert.equal(notes.length, before);
  band.destroy();
});

test('every place keeps to its own scale and can play all its parts', () => {
  for (const [id, score] of Object.entries(PLACE_SCORES)) {
    const parts = placeParts(id);
    for (const name of BAND_PARTS) {
      for (const section of parts[name]) for (const track of section) for (const hit of track) {
        if (!hit) continue;
        assert.ok(BAND_VOICES[hit.voice], `${id} ${name} asks for ${hit.voice}`);
        assert.ok(MODES[score.mode].includes(((hit.semis % 12) + 12) % 12), `${id} ${name} leaves its key`);
      }
    }
    assert.ok(tracksAt(parts, 'bass', 0, 0).length);
  }
  for (const [name, sting] of Object.entries(BAND_STINGS)) {
    for (const hit of sting) assert.ok(BAND_VOICES[hit.voice], `${name} asks for ${hit.voice}`);
  }
});

test('the instruments are drawn whole: no silence, no overload, no gap at the end', () => {
  for (const voice of ['tick', 'anvil', 'girder', 'crash', 'grind', 'hammer', 'ratchet', 'plate', 'fuzz_bass', 'radio_guitar']) {
    const [left] = drawBandSample(voice, 0);
    const peak = left.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.05 && peak <= 1.5 && left.every(Number.isFinite), `${voice} peaks at ${peak}`);
    assert.ok(Math.abs(left.at(-1)) < 0.02 && left.length < BAND_RATE * 8);
  }
});

test('a boss falls by its own figure turned upside down', () => {
  assert.deepEqual(bossFigure('forge_regent').notes.map((n) => n.semis), [0, 6, 11, 12]);
  assert.deepEqual(bossFigure('forge_regent', true).notes.map((n) => n.semis), [0, -6, -11, -12]);
  assert.deepEqual(bossFigure('toString').notes, bossFigure('iron_maw').notes);
});

test('the spring winds as the round runs out, and never on a round too small to have an end', () => {
  assert.equal(roundWind({ remaining: 20, total: 20 }), 0);
  assert.ok(roundWind({ remaining: 5, total: 20 }) < roundWind({ remaining: 2, total: 20 }));
  assert.equal(roundWind({ remaining: 1, total: 20 }), 1);
  assert.equal(roundWind({ remaining: 0, total: 20 }), 0);
  assert.equal(roundWind({ remaining: 1, total: 2 }), 0);
  assert.equal(roundWind({ remainingTicks: 40 * 60, durationTicks: 90 * 60 }), 0);
  assert.equal(roundWind({ remainingTicks: 10 * 60, durationTicks: 90 * 60 }), 0.5);
});

test('the scene follows the screen on top, then the run, then the road', () => {
  assert.equal(bandScene('mainMenu', { _pitPhase: 'run_over' }), 'title');
  assert.equal(bandScene('crucible', {}), 'door');
  assert.equal(bandScene(undefined, { _pitPhase: 'round', _pitRound: { cleared: true } }), 'breath');
  assert.equal(bandScene(undefined, { _pitPhase: 'boss' }), 'boss');
  assert.equal(bandScene(undefined, { musicState: 'combat' }), 'fight');
  assert.equal(bandScene(undefined, { musicState: 'docked' }), 'dock');
  assert.equal(bandScene(undefined, { musicState: 'calm' }), 'travel');
});
