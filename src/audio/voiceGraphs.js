// The two sounds that never stop while you fly: the engine (left channel) and the Rope with its winch
// (right). Both are built once per hull; a frame only writes numbers into the keyed constants.
import { el } from '@elemaudio/core';
import { ENGINE_FAMILY_AUDIO } from '../data/hullEngineNotes.js';
import { DRIVE_FAMILIES } from '../core/flight/propulsionCatalog.js';
import { MASSLINE_HUM_BASE_HZ, MASSLINE_HUM_STRAIN_HZ } from './masslineInstrument.js';

const THRUST_HZ = 78;
const OSC = { sawtooth: el.blepsaw, square: el.blepsquare, triangle: el.bleptriangle, sine: el.cycle };
const OSC_LEVEL = { sawtooth: 0.55, square: 0.42, triangle: 0.95, sine: 0.8 };

/** One noise source for everything here. The exhaust is the same noise, tilted dark. */
const HISS = el.noise({ seed: 7 });
const EXHAUST = el.mul(0.12, el.pole(0.93, HISS));

/** One turn of an escapement: a 4 ms strike, then a fall `rate` turns steep. */
const strike = (turn, rate) => el.mul(el.min(1, el.mul(turn, 40)), el.exp(el.mul(-rate, turn)));

/** Metal, not a beep: three partials that share no fundamental, over a scrape. */
const metal = (hz, env) => el.mul(env, el.add(
  el.mul(0.3, el.cycle(hz)), el.mul(0.22, el.cycle(el.mul(hz, 1.483))), el.mul(0.16, el.cycle(el.mul(hz, 2.317))),
  el.mul(1.1, el.bandpass(el.mul(hz, 1.9), 2, HISS)),
));

function engineGraph(v, hz, gain, duck) {
  const swayed = v.sway ? el.mul(hz, el.add(1, el.mul(v.sway / 1200 * Math.LN2, el.cycle(5.3)))) : hz;
  const osc = (kind, f, level) => el.mul(OSC_LEVEL[kind] * level, OSC[kind](f));
  const tone = el.add(
    osc(v.osc1, swayed, 0.6),
    osc(v.osc2, el.mul(swayed, v.harmonic * 2 ** (v.detune / 1200)), v.harmonic > 2.5 ? 0.22 : 0.45),
  );
  // The throttle opens the tone as well as raising it, so half a stick is a duller engine.
  const open = el.min(12000, el.mul(swayed, v.bright, el.add(0.45, el.mul(0.8, gain))));
  let body = el.lowpass(open, 0.9, tone);
  if (v.subMult) body = el.add(body, el.mul(0.5 * v.subMult, el.cycle(el.mul(swayed, 0.5))));
  if (v.noiseMult) body = el.add(body, el.mul(1.1 * v.noiseMult, el.bandpass(el.mul(hz, v.noiseHz / (THRUST_HZ * v.register)), 0.7, EXHAUST)));

  // Tick, then tock: one phasor over the pair, so the second beat can land weaker and lower.
  const pair = el.phasor(el.mul(hz, v.beat / (2 * THRUST_HZ * v.register)));
  // `gait` is where the tock falls: 0.5 is a clock, less is clack-clack and a gap.
  const tock = el.ge(pair, v.gait);
  const turn = el.select(tock, el.div(el.sub(pair, v.gait), 1 - v.gait), el.div(pair, v.gait));
  if (v.chug) {
    const beat = el.mul(strike(turn, 2.6), el.sub(1, el.mul(v.uneven, tock)));
    body = el.mul(body, el.add(1 - v.chug, el.mul(v.chug * 1.9, beat)));
  }
  if (v.tick) {
    const hit = strike(turn, Math.min(30, 81 / v.beat));
    body = el.add(body, el.mul(v.tick, metal(
      el.mul(v.tickHz, el.sub(1, el.mul(0.24, tock))), el.mul(hit, el.sub(1, el.mul(0.2, tock))),
    )));
  }
  return el.mul(el.tanh(el.mul(v.level, body)), gain, duck);
}

function ropeGraph(hz, gain, duck) {
  // A cable under load: the note tightens a little, but what grows is the bottom end and the strands
  // slipping past each other, so it gets heavier before it gets sharper.
  const load = el.max(0, el.div(el.sub(hz, MASSLINE_HUM_BASE_HZ), MASSLINE_HUM_STRAIN_HZ));
  const wire = el.add(
    el.mul(0.9, el.bleptriangle(hz)),
    el.mul(0.3, load, el.blepsaw(el.mul(hz, 1.006))),
    el.mul(0.9, load, el.blepsaw(el.mul(hz, 0.5))),
    el.mul(0.9, load, el.cycle(el.mul(hz, 0.25))),
  );
  // Strands rub: without the roughness a loaded wire is a synthesiser going up.
  const driven = el.tanh(el.mul(wire, el.add(0.9, el.mul(1.8, load)), el.add(1, el.mul(3.5, load, EXHAUST))));
  const shake = el.sub(1, el.mul(el.min(0.45, el.mul(0.4, load)), el.add(0.5, el.mul(0.5, el.cycle(el.add(5, el.mul(9, load)))))));
  // Two gears that never line up: the creaks come unevenly, and faster the more it carries. Each is a
  // strand sticking and slipping some thirty times a second, which is a rasp and not a note.
  const slip = (rate, stick, hzAt) => el.mul(
    strike(el.phasor(el.mul(rate, el.add(0.4, load))), 5), strike(el.phasor(el.mul(stick, el.add(0.7, el.mul(0.5, load)))), 6),
    el.add(el.bandpass(hzAt, 1.6, HISS), el.mul(0.4, el.cycle(hzAt)), el.mul(0.3, el.cycle(hzAt * 1.483))),
  );
  const groan = el.mul(2.2, load, el.add(slip(1.7, 31, 290), slip(2.63, 43, 610)));
  return el.mul(el.add(groan, el.lowpass(el.min(9000, el.mul(hz, el.add(2.5, el.mul(3, load)))), 0.8, driven)), shake, gain, duck);
}

function winchGraph(hz, gain) {
  // A gear train, not a tone: teeth going past, and the drum they turn.
  const teeth = el.phasor(el.div(hz, 18));
  return el.mul(gain, el.add(
    el.mul(6.3, strike(teeth, 7), el.bandpass(el.mul(hz, 4), 3, HISS)),
    el.mul(1.1, el.lowpass(700, 0.8, el.add(el.blepsaw(el.div(hz, 4)), el.blepsaw(el.div(hz, 5.93))))),
  ));
}

/**
 * `left` and `right` are the two roots; `set` writes one frame's numbers and says whether any moved.
 * The engine and Rope each own a duck constant because two rendered roots cannot share a node.
 */
export function createVoiceGraph(drive = ENGINE_FAMILY_AUDIO[DRIVE_FAMILIES.REACTION]) {
  const keyed = (key) => el.const({ key, value: 0 });
  const k = {
    engHz: keyed('engHz'), engGain: keyed('engGain'), engDuck: keyed('engDuck'),
    ropeHz: keyed('ropeHz'), ropeGain: keyed('ropeGain'), ropeDuck: keyed('ropeDuck'),
    winchGain: keyed('winchGain'), winchHz: keyed('winchHz'),
  };
  // A thousandth is under what an ear can tell. Without the gate an envelope's long tail redraws the whole
  // graph every frame of a steady burn.
  const write = (node, value) => {
    if (node.props.value === value || Math.abs(node.props.value - value) < 1e-3 * Math.abs(value)) return false;
    node.props.value = value;
    return true;
  };
  return {
    drive,
    left: engineGraph(drive, el.sm(k.engHz), k.engGain, k.engDuck),
    right: el.add(ropeGraph(el.sm(k.ropeHz), k.ropeGain, k.ropeDuck), winchGraph(el.sm(k.winchHz), el.sm(k.winchGain))),
    set(voice) {
      let moved = write(k.engHz, voice.engineHz);
      moved = write(k.engGain, voice.engineGain) || moved;
      moved = write(k.engDuck, voice.duck) || moved;
      moved = write(k.ropeHz, voice.ropeHz) || moved;
      moved = write(k.ropeGain, voice.ropeGain) || moved;
      moved = write(k.ropeDuck, voice.duck) || moved;
      moved = write(k.winchHz, voice.winchHz) || moved;
      return write(k.winchGain, voice.winchGain) || moved;
    },
  };
}

/**
 * The same two sounds in plain oscillators, for a session whose Elementary renderer will not start.
 * Far fewer layers on the same numbers, so the throttle and the weight on the Rope are still heard.
 */
export function createPlainVoices(ctx, engineBus, ropeBus) {
  const strand = (bus, level, bright, parts) => {
    const out = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    out.gain.value = 0;
    tone.connect(out);
    out.connect(bus);
    const oscs = parts.map(([type, ratio]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.connect(tone);
      osc.start();
      return { osc, ratio };
    });
    const glide = (param, value) => param.setTargetAtTime(value, ctx.currentTime, 0.02);
    return {
      set(hz, gain) {
        for (const { osc, ratio } of oscs) glide(osc.frequency, hz * ratio);
        glide(tone.frequency, hz * bright);
        glide(out.gain, gain * level);
      },
      stop() {
        glide(out.gain, 0);
        for (const { osc } of oscs) osc.stop(ctx.currentTime + 0.12);
        oscs[0].osc.onended = () => out.disconnect();
      },
    };
  };
  const engine = strand(engineBus, 0.45, 5, [['sawtooth', 1], ['triangle', 0.5]]);
  const rope = strand(ropeBus, 0.6, 3, [['triangle', 1], ['sawtooth', 0.5]]);
  return {
    set(voice) {
      engine.set(voice.engineHz, voice.engineGain * voice.duck);
      rope.set(voice.ropeHz, voice.ropeGain * voice.duck);
    },
    stop() { engine.stop(); rope.stop(); },
  };
}
