// THE BAND. One clock, six parts, one engine for every place in the game. `arrange` decides who
// plays from what is happening; `createBand` puts those parts on the bar line, a little ahead of
// the audio clock. A part comes in on the next beat or bar and leaves on the bar, except when the
// whole band stops dead, which is now. Presentation only: it reads facts and never writes the game.

import {
  BAND_RATE, BAND_VOICES, bandNote, drawBandHall, drawBandSample,
} from './bandKit.js';
import { BAND_PARTS, placeParts, scaleStep, tracksAt } from './placePatterns.js';
import { BAND_STINGS, bossFigure } from './bandStings.js';
import { PLACE_SCORES, placeTiming } from '../data/scoreSheet.js';
import { sharedAudioPcmWorkerClient } from './audioPcmWorkerClient.js';
import { SCORE_PACKS } from './scoreStems.js';
import { createScoreLayerPlayer } from './scoreLayerPlayer.js';

export const BAND_AHEAD_S = 0.6;
export const BAND_TICK_MS = 100;
/** A burst this big, that hit something, stops the band; this many bars later it all comes back. */
export const DROP_AT_COUNT = 5;
export const DROP_BARS = 2;
export const SLAM_BARS = 4;
/** After the slam the drummer and the bass stay on this long: the round does not go cold at once. */
export const EMBER_BARS = 4;
export const DROP_REST_S = 20;
/** The landing is left alone in the dark for this long before the bass speaks. */
export const DROP_HOLE_S = 0.5;
/** A won run is played out for at least this long, in whole pairs of bars, before the last phrase. */
const FINISH_S = 10;
const CHAIN_TAIL_BARS = 4;
const RADIO_ON_BARS = 8;
const RADIO_CYCLE_BARS = 20;

// The whole band leans in as the haul gets heavy or the spring gets tight.
const LOUD = 1.25;
const LEAN = 0.6;

const PARTS = [...BAND_PARTS, 'wind'];
/** The part of the band that grows with the haul, and where `arrange` says how far each has got. */
const HEFT = Object.freeze({ bass: 'bassHeft', drums: 'drumsHeft', harmony: 'harmonyHeft' });
export const FULL_BAND = 8;
/** What winds up as a round runs out, what strikes under it, and what a won run's tune is played on. */
const WORKS = { cryo: { tooth: 'icicle', press: 'crack', bell: 'music_box' } };
const FOUNDRY_WORKS = { tooth: 'ratchet', press: 'girder', bell: 'plate' };
const silent = () => ({
  clock: 0, room: 0, bass: 0, drums: 0, harmony: 0, lead: 0, wind: 0, weight: 0, wall: 0,
  bassHeft: 0, drumsHeft: 0, harmonyHeft: 0,
});

/**
 * Who plays. `f.mode` is the scene; in a round the haul decides, and all eight wrecks are heard:
 * the bass, its answer, the kick, the backbeat, the fuzz opening up, the guitar, a second pattern
 * in metal, and at eight the full riff with an octave under it. A live kill chain has the lead. As
 * the round runs out the works wind up. `heft` is how many wrecks a part plays as if it had: each
 * track in placePatterns.js says from which wreck it `wants` in.
 */
export function arrange(f, out = silent()) {
  for (const part in out) out[part] = 0;
  out.bassHeft = out.drumsHeft = out.harmonyHeft = FULL_BAND;
  const bar = f.bar || 0;
  switch (f.mode) {
    case 'title':
    case 'door':
      out.clock = 0.6; out.harmony = 1; out.wall = 0.72;
      if (f.mode === 'title') out.lead = 1;
      return out;
    case 'round': {
      const haul = f.haul || 0;
      const wind = Math.max(0, Math.min(1, f.wind || 0));
      const chain = !!f.chain || f.barsSinceChain < CHAIN_TAIL_BARS;
      out.clock = 1;
      out.room = haul >= 3 ? 0.5 : 1;
      out.bass = Number(haul >= 1 || chain);
      out.drums = haul >= 3 ? 1 : wind > 0.4 ? 0.8 : 0;
      out.harmony = haul >= 6 ? 1 : wind > 0.75 ? 0.8 : 0;
      out.bassHeft = Math.max(haul, chain ? 2 : 0);
      out.drumsHeft = Math.max(haul, wind > 0.75 ? 7 : 4 * (wind > 0.4));
      out.harmonyHeft = Math.max(haul, 6);
      out.lead = Number(chain);
      out.wind = wind;
      out.weight = Math.min(1, Math.max(0, haul - 1) / 7);
      if (f.embers) {
        out.bass = 1;
        out.drums = Math.max(out.drums, 0.8);
        out.bassHeft = Math.max(out.bassHeft, 2);
        out.drumsHeft = Math.max(out.drumsHeft, 4);
      }
      if (f.slam) {
        out.bass = out.drums = out.harmony = out.lead = out.weight = 1;
        out.bassHeft = out.drumsHeft = out.harmonyHeft = FULL_BAND;
      }
      const forced = f.forced;
      if (forced) {
        const quiet = forced.open?.length === 0 && !f.turned;
        for (const part of ['drums', 'bass', 'harmony', 'lead']) {
          const name = part === 'drums' ? 'pulse' : part;
          if (forced.mute?.includes(name) || quiet || (forced.cut === name && f.turned)) out[part] = 0;
          else if (forced.open?.includes(name) || (f.turned && forced.turn?.includes(name))) {
            out[part] = 1;
            if (HEFT[part]) out[HEFT[part]] = FULL_BAND;
          }
        }
        if (quiet) { out.clock = 0; out.room = 0; out.wind = 0; }
      }
      return out;
    }
    case 'breath':
      out.clock = 0.7; out.room = 1; out.wall = 0.35;
      return out;
    case 'boss':
      out.clock = 1; out.room = 0.6; out.bass = 1; out.drums = 1; out.harmony = 1;
      out.lead = Number(!!f.chain || bar % 16 >= 8);
      out.weight = 0.8; out.wind = Math.max(0, f.wind || 0) * 0.8;
      return out;
    case 'encore':
      // Round thirty is won: the song is played out with everyone in.
      out.clock = out.bass = out.drums = out.harmony = out.lead = out.weight = 1;
      return out;
    case 'over':
      // The shop after closing: the clock and the room, and nobody playing.
      out.clock = 0.35; out.room = 0.5; out.wall = 0.3;
      return out;
    case 'travel':
      // A radio left on in the cabin: a tune, then a while without one.
      out.harmony = bar % RADIO_CYCLE_BARS < RADIO_CYCLE_BARS - 4 ? 1.2 : 0;
      out.lead = bar % RADIO_CYCLE_BARS < RADIO_ON_BARS ? 1.4 : 0;
      return out;
    case 'arrival':
    case 'discovery':
      out.harmony = 0.85;
      out.lead = f.mode === 'discovery' ? 1.45 : 1.05;
      out.clock = f.mode === 'discovery' ? 0.45 : 0;
      return out;
    case 'departure':
      out.harmony = 1; out.clock = 0.55;
      return out;
    case 'work':
      // Let machinery and the low strings carry the pulse. Drums still mean danger.
      out.harmony = 0.8; out.clock = 0.6; out.bass = 0.48;
      return out;
    case 'aftermath':
      out.harmony = 0.9;
      return out;
    case 'threat':
      out.clock = 1; out.bass = 0.9; out.drums = 0.8; out.harmony = 0.5; out.weight = 0.3;
      return out;
    case 'fight':
      out.clock = 1; out.bass = 1; out.drums = 1; out.harmony = 1; out.lead = Number(bar % 16 < 8);
      out.weight = 0.8;
      return out;
    case 'dock':
      out.lead = 1.3; out.wall = 0.6;
      return out;
    default:
      return out;
  }
}

/** When a part may come in: a wreck is answered on the beat, the rest wait for the bar. */
const enters = (part) => (part === 'bass' || part === 'clock' || part === 'wind' ? 'beat' : 'bar');

/** Head for `value` at `at`, and forget whatever was planned from `clear` on. */
function aim(param, value, at, tau, now, clear = now) {
  try {
    param.cancelScheduledValues(clear);
    param.setTargetAtTime(value, Math.max(now, at), tau);
  } catch (_) { param.value = value; }
}

function noteEnded() {
  this.onended = null;
  try { this.disconnect(); this.bandGain.disconnect(); } catch (_) { /* graph already gone */ }
}

/**
 * @param {object} options
 * @param {AudioContext} options.ctx
 * @param {AudioNode} options.out      the music bus
 * @param {AudioNode} options.stingOut where stings go: they are the game speaking, not the radio
 */
export function createBand({ ctx, out, stingOut = out, conduct = null, client = sharedAudioPcmWorkerClient(),
  packs = SCORE_PACKS, loadRecording }) {
  const samples = new Map();
  const wanted = [];
  const halls = new Map();
  const note = { drawn: 0, rate: 1 };
  const target = silent();
  const facts = { mode: 'silent', bar: 0 };
  let drawing = false;
  let timer = null;
  let place = null;
  let recordingId = null;
  let selected = null;
  let score = null;
  let timing = null;
  let parts = null;
  let tonic = 0;
  let scaleMode = 'aeolian';
  let origin = 0;
  let next = 0;
  let take = 0;
  // Counts every stroke, so nothing that is hit sounds the same twice running.
  let strikes = 0;
  let stopped = false;
  // The big stop: silent until `slamAt`, then everyone for four bars.
  let dropFrom = -Infinity;
  let slamAt = -Infinity;
  let heldUntil = -Infinity;
  let songEnds = -Infinity;
  let chainBar = -Infinity;
  let chainWas = false;
  // The stroke that ends a stop is already on the clock; a boss or a death takes it back.
  let owed = [];

  // ---- the desk ------------------------------------------------------------------------------
  const gainNode = (value, to) => {
    const g = ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };
  const master = gainNode(LOUD, null);
  // One hand on the whole band: struck metal is all edge, and this brings what rings after it up.
  const glue = ctx.createDynamicsCompressor ? ctx.createDynamicsCompressor() : null;
  if (glue) {
    for (const [key, value] of Object.entries({ threshold: -13, knee: 10, ratio: 3, attack: 0.006, release: 0.14 })) {
      if (glue[key]) glue[key].value = value;
    }
    glue.connect(master);
  }
  master.connect(out);
  const said = gainNode(1, stingOut);
  let wall = null;
  let front = glue || master;
  if (ctx.createBiquadFilter) {
    wall = ctx.createBiquadFilter();
    wall.type = 'lowpass';
    wall.frequency.value = 18000;
    wall.connect(glue || master);
    front = wall;
  }
  const hall = ctx.createConvolver ? ctx.createConvolver() : null;
  const layers = Object.keys(packs).length || client.requestOrbitPcm
    ? createScoreLayerPlayer(ctx, front, packs, loadRecording, client) : null;
  if (hall) { hall.normalize = false; hall.connect(front); }
  const stingHall = ctx.createConvolver ? ctx.createConvolver() : null;
  if (stingHall) { stingHall.normalize = false; stingHall.connect(said); }

  function createPart(name) {
    const dry = gainNode(0, null);
    const wet = hall ? gainNode(0, hall) : null;
    let filter = null;
    if (name === 'bass' && ctx.createBiquadFilter) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      dry.connect(filter);
      filter.connect(front);
    } else dry.connect(front);
    return { name, dry, wet, filter, strips: new Map(), last: new Map(), heft: 0, level: 0, open: false, from: 0, until: 0, played: -1 };
  }
  const desk = Object.fromEntries(PARTS.map((name) => [name, createPart(name)]));
  const stings = { dry: said, wet: stingHall, strips: new Map() };

  /** Each instrument's own seat: how far left or right, and how much of it the room hears. */
  function strip(part, voice) {
    let seat = part.strips.get(voice);
    if (seat) return seat;
    const row = BAND_VOICES[voice];
    seat = ctx.createStereoPanner ? ctx.createStereoPanner() : gainNode(1, null);
    if (seat.pan) seat.pan.value = row.pan || 0;
    seat.connect(part.dry);
    if (part.wet && row.room) {
      const send = gainNode(row.room, part.wet);
      seat.connect(send);
    }
    part.strips.set(voice, seat);
    return seat;
  }

  // ---- drawing the samples -------------------------------------------------------------------
  function bank(voice, drawn, channels) {
    const buffer = ctx.createBuffer(channels.length, channels[0].length, BAND_RATE);
    channels.forEach((data, i) => buffer.getChannelData(i).set(data));
    let row = samples.get(voice);
    if (!row) samples.set(voice, row = new Map());
    row.set(drawn, buffer);
    return buffer;
  }

  const has = (voice, drawn) => !!samples.get(voice)?.has(drawn);

  function ask(voice, semis = 0, octave = 4, first = false) {
    for (let strike = 0; strike < (BAND_VOICES[voice].takes || 1); strike += 1) {
      bandNote(note, voice, semis, octave, strike);
      want(voice, note.drawn, first);
    }
  }

  function want(voice, drawn, first) {
    if (has(voice, drawn) || wanted.some((w) => w.voice === voice && w.drawn === drawn)) return;
    if (first) wanted.unshift({ voice, drawn }); else wanted.push({ voice, drawn });
  }

  /** Samples are drawn on the audio worker, one at a time; a host without workers draws here. */
  function drawNext() {
    if (drawing || stopped) return;
    let row = wanted.shift();
    while (row && has(row.voice, row.drawn)) row = wanted.shift();
    if (!row) return;
    drawing = true;
    client.requestBandPcm(row.voice, row.drawn).then((channels) => {
      drawing = false;
      if (stopped) return;
      bank(row.voice, row.drawn, channels || drawBandSample(row.voice, row.drawn));
      if (channels) drawNext();
    });
  }

  /** A convolver only takes a room at the device's own rate; the kit is drawn at one rate for all. */
  function wallsOf(channels) {
    const step = BAND_RATE / ctx.sampleRate;
    const length = Math.floor((channels[0].length - 1) / step);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    channels.forEach((data, c) => {
      const out = buffer.getChannelData(c);
      for (let i = 0; i < length; i += 1) {
        const at = i * step;
        const whole = at | 0;
        out[i] = (data[whole] + (data[whole + 1] - data[whole]) * (at - whole)) * step;
      }
    });
    return buffer;
  }

  /** Hang the room behind the band. Until its walls are drawn the band plays dry. */
  function furnish(id) {
    if (!hall) return;
    if (halls.has(id)) {
      hall.buffer = halls.get(id);
      if (stingHall) stingHall.buffer = halls.get(id);
      return;
    }
    client.requestBandPcm('hall', id).then((drawn) => {
      if (stopped || halls.has(id)) return;
      const channels = drawn || drawBandHall(id);
      halls.set(id, wallsOf(channels));
      if (score?.hall === id) furnish(id);
    });
  }

  /** Ask for everything a place will play, the parts heard first at the front. */
  function rehearse(id, mode, key) {
    const book = placeParts(id, mode);
    for (const name of BAND_PARTS) {
      for (const section of book[name]) {
        for (const track of section) {
          for (const hit of track) {
            if (!hit) continue;
            ask(hit.voice, hit.semis + key, hit.octave);
            if (name === 'bass' && hit.len) ask(hit.voice, hit.semis + key, hit.octave - 1);
          }
        }
      }
    }
    const works = WORKS[PLACE_SCORES[id].hall] || FOUNDRY_WORKS;
    for (const voice of [works.tooth, works.press, 'girder', 'crash', 'hammer']) ask(voice);
    if (works.bell !== 'plate') for (let up = -5; up <= 25; up += BAND_VOICES[works.bell].every) ask(works.bell, up);
    // The plate speaks for every sting and set piece, so all of it is ready.
    for (let up = -24; up <= 24; up += BAND_VOICES.plate.every) ask('plate', up);
    for (const sting of Object.values(BAND_STINGS)) {
      for (const hit of sting) ask(hit.voice, hit.climb == null ? 0 : scaleStep(mode, 0, hit.climb) + key, hit.octave);
    }
  }

  // ---- the clock -----------------------------------------------------------------------------
  const timeOf = (step) => origin + step * timing.stepS + (step % 2 ? (timing.swing - 0.5) * 2 * timing.stepS : 0);
  const stepAt = (t) => Math.max(0, Math.ceil((t - origin) / timing.stepS - 1e-6));
  const barAt = (t) => Math.max(0, Math.floor((t - origin) / timing.barS + 1e-6));

  /** The first step of the next beat or bar that has not started yet. */
  function line(unit, t = ctx.currentTime + 0.03) {
    const size = unit === 'bar' ? timing.stepsPerBar : timing.stepsPerBeat;
    return Math.ceil(stepAt(t) / size) * size;
  }

  function setPlace(id, { mode = PLACE_SCORES[id].mode, key = PLACE_SCORES[id].tonic, bpm = PLACE_SCORES[id].bpm, id: location = id } = {}) {
    const name = `${id}:${mode}:${key}:${bpm}`;
    if (place === name && recordingId === location) return;
    recordingId = location;
    selected = undefined;
    const now = ctx.currentTime;
    // The old place finishes its bar; the new one starts on that line.
    const start = place == null ? now + 0.12 : Math.max(now + 0.05, timeOf(line('bar')));
    if (place != null) for (const part of Object.values(desk)) shut(part, now, 0.05);
    place = name;
    score = PLACE_SCORES[id];
    timing = placeTiming(id, bpm);
    parts = placeParts(id, mode);
    tonic = key;
    scaleMode = mode;
    origin = start;
    next = 0;
    dropFrom = slamAt = heldUntil = songEnds = chainBar = -Infinity;
    for (const part of Object.values(desk)) { part.played = -1; part.last.clear(); }
    furnish(score.hall);
    rehearse(id, mode, key);
  }

  // ---- parts in and out ----------------------------------------------------------------------
  function shut(part, at, tau = 0.012) {
    const now = ctx.currentTime;
    aim(part.dry.gain, 0, at, tau, now);
    if (part.wet) aim(part.wet.gain, 0, at, tau, now);
    part.open = false;
    part.level = 0;
    part.until = stepAt(at);
  }

  function open(part, level, step) {
    const now = ctx.currentTime;
    // Called back before it had left: it never stopped playing.
    if (part.until > stepAt(now) && part.until < Infinity) step = Math.min(step, Math.max(part.from, stepAt(now)));
    // The level is up just before the line, so the first hit keeps its edge.
    const at = timeOf(step) - 0.012;
    // A cut made this instant stands until the part is due.
    const clear = Math.max(now, at);
    aim(part.dry.gain, level, at, 0.003, now, clear);
    if (part.wet) aim(part.wet.gain, level, at, 0.003, now, clear);
    part.open = true;
    part.level = level;
    part.from = step;
    part.until = Infinity;
  }

  function seat(part, level, now) {
    if (level > 0.001) {
      if (!part.open) open(part, level, line(enters(part.name)));
      else if (Math.abs(level - part.level) > 0.02) {
        part.level = level;
        const at = Math.max(now, timeOf(part.from) - 0.012);
        aim(part.dry.gain, level, at, 0.25, now);
        if (part.wet) aim(part.wet.gain, level, at, 0.25, now);
      }
    } else if (part.open) shut(part, timeOf(line('bar')) - 0.012);
  }

  function follow(now) {
    if (now < songEnds) {
      if (facts.mode === 'over') facts.mode = 'encore';
      else takeBack();
    }
    if (chainWas && !facts.chain) chainBar = facts.bar;
    chainWas = !!facts.chain;
    facts.barsSinceChain = facts.bar - chainBar;
    facts.slam = now >= slamAt - 0.03 && now < slamAt + SLAM_BARS * timing.barS - 0.15;
    facts.embers = now >= slamAt && now < slamAt + (SLAM_BARS + EMBER_BARS) * timing.barS - 0.15;
    arrange(facts, target);
    if (layers) {
      const menu = facts.mode === 'title' || facts.mode === 'door' || facts.mode === 'over';
      const wanted = menu ? null : facts.mode === 'silent' ? selected ?? null : recordingId;
      if (wanted !== selected) {
        selected = wanted;
        layers.select(selected, menu ? now : origin, timing);
      }
    }
    if (facts.mode === 'silent') {
      // A pause in the middle of a stop: the stroke that would have ended it is not played over the menu.
      takeBack();
      layers?.cut();
      for (const part of Object.values(desk)) if (part.open) shut(part, now, 0.02);
      return;
    }
    if (now < heldUntil) return;
    if (songEnds - now < 0.25 && now < songEnds) {
      const t0 = songEnds;
      signOff('finale', t0, 22, t0 - 0.012);
      band.sting(roomSignOff('end'), t0);
      return;
    }
    // Two bars of nothing but the bass, talking to itself.
    if (now < slamAt - 0.03) {
      target.bassHeft = 2;
      seat(desk.bass, 0.8, now);
      glide(master.gain, LOUD, 0.05, now);
      return;
    }
    layers?.follow(facts, target, timeOf(line('beat')), timeOf(line('bar')));
    for (const name of PARTS) {
      let level = name === 'wind' ? Number(target.wind > 0) : target[name];
      // Leave room for the stereo strings and sequencer once they are actually playing.
      // The wreck count, wind-up, bass drop and stings keep their own articulation.
      if (layers?.orbitLive) {
        if (name === 'lead' || name === 'harmony') level *= score.hall === 'road' ? 0.28 : 0.5;
        if (name === 'clock') level *= 0.54;
        if (name === 'bass' || name === 'drums') level *= 0.78;
      }
      seat(desk[name], level, now);
    }
    for (const name in HEFT) grow(desk[name], target[HEFT[name]]);
    // The fifth wreck opens the fuzz.
    if (desk.bass.filter) glide(desk.bass.filter.frequency, target.weight < 0.55 ? 1000 : 1400 * 1.7 ** ((target.weight - 0.55) / 0.45), 0.2, now);
    glide(master.gain, LOUD * (1 + LEAN * Math.max(target.weight, target.wind)), 0.4, now);
    if (wall) glide(wall.frequency, 18000 * 0.05 ** target.wall, 0.4, now);
  }

  const roomSignOff = (what = 'won') => `${what}_${BAND_STINGS[`won_${score.hall}`] ? score.hall : 'foundry'}`;

  /** Everyone stops at `cut`, the band says `name` together from `t0`, and it is let ring. */
  function signOff(name, t0, beats, cut = ctx.currentTime) {
    takeBack();
    layers?.cut(cut);
    for (const part of Object.values(desk)) if (part.open) shut(part, cut, 0.02);
    heldUntil = t0 + beats * timing.beatS;
    band.sting(name, t0);
  }

  /** Another wreck, another player: what it brings starts on the next beat, not when the queue runs dry. */
  function grow(part, heft) {
    const more = heft > part.heft;
    const full = heft >= FULL_BAND && part.heft < FULL_BAND;
    part.heft = heft;
    if (!more || !part.open) return;
    for (let step = Math.max(line('beat'), part.from); step <= part.played; step += 1) playStep(part, step);
    if (full && part.name === 'drums' && facts.mode === 'round' && !facts.slam) band.fill();
  }

  function takeBack() {
    if (ctx.currentTime < slamAt) for (const src of owed) { try { src.stop(); } catch (_) { /* never started */ } }
    owed = [];
    slamAt = songEnds = -Infinity;
  }

  /** Everyone in at once on `step`, on one stroke, for `SLAM_BARS`. */
  function land(step) {
    slamAt = timeOf(step);
    for (const name of ['clock', 'room', 'drums', 'harmony', 'lead']) open(desk[name], name === 'room' ? 0.5 : 1, step);
    owed = [];
    band.sting('slam', slamAt, owed);
  }

  const glides = new Map();
  function glide(param, value, tau, now) {
    if (Math.abs((glides.get(param) || 0) - value) < value * 0.02) return;
    glides.set(param, value);
    aim(param, value, now, tau, now);
  }

  // ---- notes ---------------------------------------------------------------------------------
  function sound(part, voice, semis, octave, vel, t, lenS, fromSemis, rate = 1) {
    bandNote(note, voice, semis, octave, strikes);
    strikes += 1;
    const buffer = samples.get(voice)?.get(note.drawn);
    if (!buffer) { ask(voice, semis, octave, true); return null; }
    const row = BAND_VOICES[voice];
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buffer;
    const speed = note.rate * rate;
    if (row.glide && fromSemis != null && fromSemis !== semis) {
      src.playbackRate.setValueAtTime(speed * 2 ** ((fromSemis - semis) / 12), t);
      src.playbackRate.exponentialRampToValueAtTime(speed, t + row.glide);
    } else src.playbackRate.value = speed;
    // A panner spreads one channel across two; the level says how loud it is heard.
    g.gain.setValueAtTime(row.level * vel * (buffer.numberOfChannels === 1 ? Math.SQRT2 : 1), t);
    src.connect(g);
    g.connect(strip(part, voice));
    src.bandGain = g;
    src.onended = noteEnded;
    src.start(t);
    if (row.every && lenS) {
      g.gain.setTargetAtTime(0, t + lenS, row.release * 0.35);
      src.stop(t + lenS + row.release * 2.5);
    }
    return src;
  }

  function playStep(part, step) {
    const t = timeOf(step);
    const bar = Math.floor(step / timing.stepsPerBar);
    const works = WORKS[score.hall] || FOUNDRY_WORKS;
    if (part.name === 'wind') {
      // The mainspring: a tooth a beat, then two, then every step, climbing the scale as it tightens.
      const every = target.wind > 0.75 ? 1 : target.wind > 0.4 ? 2 : timing.stepsPerBeat;
      if (step % every) return;
      const up = scaleStep(scaleMode, 0, Math.floor(target.wind * 7.99));
      sound(part, works.tooth, 0, 4, step % timing.stepsPerBeat ? 0.4 : 0.8, t, 0, null, 2 ** (up / 12));
      // And under it the press, a stroke a bar, then two, then one on every beat.
      const press = target.wind > 0.75 ? timing.stepsPerBeat : target.wind > 0.4 ? timing.stepsPerBar / 2 : timing.stepsPerBar;
      if (step % press === 0) sound(part, works.press, 0, 4, 0.4 + target.wind * 0.4, t, 0, null);
      return;
    }
    // No two bars are struck quite alike, and no bar is struck differently twice.
    const human = 1 + 0.12 * Math.sin((bar * 37 + step) * 12.9898);
    // The strings drag a hair behind the metal, some notes more than others.
    const late = part.name === 'clock' || part.name === 'drums' ? 0 : 0.004 + 0.004 * Math.sin((bar * 13 + step) * 7.77);
    const slam = t >= slamAt - 0.03 && t < slamAt + SLAM_BARS * timing.barS - 0.03;
    const heft = !HEFT[part.name] || slam ? FULL_BAND : target[HEFT[part.name]];
    for (const track of tracksAt(parts, part.name, bar, take)) {
      const hit = track[step % track.length];
      if (!hit || track.wants > heft || part.last.get(track) >= step) continue;
      part.last.set(track, step);
      // Short of a full line the guitar only chops; the riff rings when the haul is whole.
      const len = part.name === 'harmony' && heft < FULL_BAND ? Math.min(hit.len, 2) : hit.len;
      const from = hit.from == null ? null : hit.from + tonic;
      sound(part, hit.voice, hit.semis + tonic, hit.octave, hit.vel * human, t + late, len * timing.stepS * 0.98, from);
      // The song played out: the tune the first wreck brought, on bells over everything, and climbing a
      // third for each third of the way.
      if (part.name === 'bass' && facts.mode === 'encore' && hit.len && BAND_VOICES[hit.voice].every) {
        const up = 2 * Math.max(0, Math.min(2, Math.floor(3 * (t - slamAt) / (songEnds - slamAt)) || 0));
        sound(desk.harmony, works.bell, scaleStep(scaleMode, hit.semis, up) + tonic, 4, hit.vel, t, len * timing.stepS, null);
      }
      // At eight the bass has something under it.
      if (part.name === 'bass' && heft >= FULL_BAND && hit.octave > 1 && hit.len) {
        sound(part, hit.voice, hit.semis + tonic, hit.octave - 1, hit.vel * 0.55, t + late, len * timing.stepS * 0.98, from);
      }
    }
  }

  function queue(now) {
    const horizon = now + BAND_AHEAD_S;
    while (timeOf(next) < horizon) next += 1;
    const soonest = stepAt(now + 0.005);
    for (const name of PARTS) {
      const part = desk[name];
      const end = Math.min(next, part.until);
      for (let step = Math.max(part.played + 1, part.from, soonest); step < end; step += 1) {
        part.played = step;
        playStep(part, step);
      }
    }
  }

  function tick() {
    if (stopped) return;
    const now = ctx.currentTime;
    drawNext();
    facts.bar = timing ? barAt(now) : 0;
    conduct?.(facts);
    if (!timing) return;
    follow(now);
    queue(now);
  }

  const band = {
    facts,
    target,
    desk,
    get timing() { return timing; },
    get score() { return score; },
    get place() { return place; },
    get recordings() { return layers?.inspect() ?? { status: 'procedural' }; },
    get recordingsReady() { return layers?.ready; },
    get mode() { return scaleMode; },
    get bar() { return timing ? barAt(ctx.currentTime) : 0; },
    /** Every instrument asked for has been drawn. */
    get ready() { return !drawing && !wanted.length; },
    get resting() { return timer == null; },
    /** True in the hole a big release leaves: whoever else is making a noise keeps it down. */
    get stopping() { return ctx.currentTime < slamAt; },
    setPlace,
    tick,
    rehearse,
    setTake(n) { take = Math.max(0, Math.floor(n) || 0); },
    start() { if (timer == null && !stopped) { timer = setInterval(tick, BAND_TICK_MS); tick(); } },
    rest() { if (timer != null) { clearInterval(timer); timer = null; } },

    /** Nearest line on the band's grid at or after `t`: half steps, `stride` of them. */
    gridTime(t, stride = 1) {
      if (!timing) return t;
      const unit = timing.stepS / 2 * stride;
      return origin + Math.ceil((t - origin) / unit - 1e-6) * unit;
    },

    /** Everything stops. The bass comes back alone; two whole bars later the band comes back in at once. */
    drop() {
      const now = ctx.currentTime;
      if (!timing || now - dropFrom < DROP_REST_S || now < heldUntil) return false;
      dropFrom = now;
      layers?.cut();
      for (const part of Object.values(desk)) shut(part, now, 0.004);
      open(desk.bass, 0.8, line('beat', now + DROP_HOLE_S));
      if (desk.bass.filter) glide(desk.bass.filter.frequency, 3400, 0.05, now);
      land(line('bar') + DROP_BARS * timing.stepsPerBar);
      return true;
    },

    /** The last round is won: the bass walks up to the bar, everyone lands on it, and they finish the song. */
    finish() {
      if (!timing) return;
      takeBack();
      heldUntil = -Infinity;
      land(line('bar'));
      songEnds = slamAt + 2 * Math.ceil(FINISH_S / 2 / timing.barS) * timing.barS;
    },

    /** The boss: the band stops, its figure sounds alone on the bar, and everyone comes in under it. */
    announce(bossId, falling = false) {
      const now = ctx.currentTime;
      if (!timing) return 0;
      const figure = bossFigure(bossId, falling);
      const step = line(falling ? 'beat' : 'bar', now + 0.12);
      const at = timeOf(step);
      if (!falling) {
        takeBack();
        layers?.cut();
        for (const part of Object.values(desk)) shut(part, now, 0.006);
        const steps = Math.ceil(figure.beats * timing.stepsPerBeat / timing.stepsPerBar) * timing.stepsPerBar;
        heldUntil = timeOf(step + steps) - 0.2;
      }
      for (const hit of figure.notes) {
        for (const voice of figure.voices) {
          sound(stings, voice.id, hit.semis + tonic + voice.up, figure.octave, voice.vel, at + hit.at * timing.beatS, hit.len * timing.beatS, null);
        }
        if (figure.hammer) sound(stings, 'hammer', 0, 4, 0.8, at + hit.at * timing.beatS, 0, null);
      }
      return at;
    },

    /** A short figure on the next beat, in the room's key. */
    sting(name, at = null, keep = null) {
      if (!timing) return 0;
      const t0 = at ?? timeOf(line('beat'));
      for (const hit of BAND_STINGS[name]) {
        const semis = hit.climb == null ? 0 : scaleStep(scaleMode, 0, hit.climb) + tonic;
        const src = sound(stings, hit.voice, semis, hit.octave ?? 4, hit.vel, t0 + hit.at * timing.beatS, (hit.len || 0) * timing.beatS, null);
        if (src) keep?.push(src);
      }
      return t0;
    },

    /** The eighth wreck: the drummer goes round the kit into the next bar. */
    fill() {
      const at = timeOf(line('bar', ctx.currentTime + 0.03 + timing.beatS));
      // Struck lower down than the beat it runs over, so where both land it is two drums and not one twice as loud.
      for (const hit of BAND_STINGS.fill) sound(desk.drums, hit.voice, 0, 4, hit.vel, at + hit.at * timing.beatS, 0, null, 0.89);
    },

    /** The round is won: everyone stops, the band signs off together, and it is let ring. */
    win() {
      if (!timing) return 0;
      const t0 = timeOf(line('beat'));
      signOff('won', t0, 5);
      return band.sting(roomSignOff(), t0);
    },

    /** A tune from outside the book, in the place's key: [note of A minor, octave, beat, beats held]. */
    phrase(rows) {
      if (!timing) return 0;
      const t0 = timeOf(line('beat'));
      for (const [name, octave, at, len] of rows) {
        const semis = scaleStep(scaleMode, 0, 'ABCDEFG'.indexOf(name)) + tonic;
        // The book counts octaves from C; the scale starts on A.
        sound(stings, 'plate', semis, name === 'A' || name === 'B' ? octave : octave - 1, 0.9, t0 + at * timing.beatS, len * timing.beatS, null);
      }
      return t0;
    },

    /** The power goes: every part cut mid-note, and nothing until someone starts them again. */
    kill(seconds = 1.6) {
      const now = ctx.currentTime;
      takeBack();
      layers?.cut();
      heldUntil = now + seconds;
      for (const part of Object.values(desk)) shut(part, now, 0.012);
      aim(said.gain, 0, now, 0.012, now);
      said.gain.setTargetAtTime(1, now + 0.15, 0.01);
    },

    /** A new round or a new run: nothing owed from the last one. */
    clearCount() { takeBack(); dropFrom = heldUntil = chainBar = -Infinity; chainWas = false; },

    destroy() {
      stopped = true;
      layers?.destroy();
      band.rest();
      wanted.length = 0;
      samples.clear();
      try { master.disconnect(); said.disconnect(); } catch (_) { /* graph already gone */ }
    },
  };
  return band;
}
