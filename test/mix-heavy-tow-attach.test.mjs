// fh2-mix-heavy-tow-attach — a heavy tow's latch lands lower/fuller than a fighter's,
// heard at attach before any strain creak. Mass at attach only; missing mass is the bare
// line; breaks keep the failure snap. Exercised through the live instrument route
// (_onMasslineInstrument, what tether:attached binds), the minimal-action attachment row,
// and the recipe-caption admission path.
import test from 'node:test';
import assert from 'node:assert/strict';

import { audio } from '../src/audio/audioSystem.js';
import { emitAdmittedRecipeCaption } from '../src/audio/recipeCaptions.js';
import { requestMinimalActionAudio } from '../src/audio/minimalActionAudio.js';
import {
  MASSLINE_ATTACH_HEAVY_CAPTION,
  masslineAttachVoice,
  resolveMasslineInstrument,
} from '../src/audio/masslineInstrument.js';

const FIGHTER_MASS = 24;
const WRECK_MASS = 400;

test('pure latch voice: heavy lands lower and fuller than a fighter; bare is the authored latch', () => {
  const bare = resolveMasslineInstrument({ event: 'attach' });
  const light = resolveMasslineInstrument({ event: 'attach', towMass: FIGHTER_MASS });
  const heavy = resolveMasslineInstrument({ event: 'attach', towMass: WRECK_MASS });
  const viaPayload = resolveMasslineInstrument({ event: 'attach', payload: { mass: WRECK_MASS } });

  assert.equal(bare.recipeId, 'sfx.tetherLatch');
  assert.equal(bare.rate, 1);
  assert.equal(bare.gain, 0.78);
  // 4051a93264 (STRUCT-ONE-NAME): Rope is the one name everywhere the player reads.
  assert.equal(bare.caption, "Rope's on.");
  assert.equal(bare.towMass, null);
  assert.equal(bare.attachHeaviness, 0);

  assert.ok(light.rate < bare.rate && light.gain > bare.gain, 'a fighter already weighs something');
  assert.ok(heavy.rate < light.rate, `heavy ${heavy.rate} lands lower than fighter ${light.rate}`);
  assert.ok(heavy.gain > light.gain, 'heavy latch is fuller');
  assert.equal(heavy.recipeId, bare.recipeId, 'same latch recipe, bent — never a new voice');
  assert.equal(heavy.caption, MASSLINE_ATTACH_HEAVY_CAPTION);
  assert.equal(light.caption, "Rope's on.");
  assert.equal(heavy.attachHeaviness, 1);
  assert.equal(viaPayload.rate, heavy.rate, 'payload-carried mass reads the same');
  assert.equal(masslineAttachVoice(null).rate, 1);
  assert.equal(masslineAttachVoice(0).gain, 0.78, 'non-positive mass is the bare line, not a lift');
  assert.equal(masslineAttachVoice(Number.NaN).rate, 1);
});

test('mass bends attach only: strain and break keep their authored voices', () => {
  const strainBare = resolveMasslineInstrument({ event: 'strain', tension: 0.7, strain: 0.7 });
  const strainMass = resolveMasslineInstrument({ event: 'strain', tension: 0.7, strain: 0.7, towMass: WRECK_MASS });
  assert.equal(strainMass.rate, strainBare.rate);
  assert.equal(strainMass.gain, strainBare.gain);
  assert.equal(strainMass.attachHeaviness, undefined);

  const broken = resolveMasslineInstrument({ event: 'break', towMass: WRECK_MASS });
  assert.equal(broken.recipeId, 'sfx.tetherSnap', 'breaks still use the failure snap');
  assert.equal(broken.rate, 0.92);
  assert.equal(broken.caption, "Rope's gone.");
});

function liveHost({ motionReduce = false } = {}) {
  const plays = [];
  const captions = [];
  const host = Object.create(audio);
  host.play = (recipeId, opts) => { plays.push({ recipeId, opts }); return { recipeId }; };
  host.bus = { emit(ev, p) { captions.push({ ev, p }); } };
  const fighter = { id: 'fighter', mass: FIGHTER_MASS, pos: { x: 10, z: 0 } };
  const wreck = { id: 'wreck', mass: WRECK_MASS, pos: { x: 20, z: 0 } };
  host.state = {
    tick: 80,
    settings: { video: { motionReduce } },
    entities: new Map([['fighter', fighter], ['wreck', wreck]]),
    player: { tether: { active: true, load: 0.1, strain: 0.05 } },
  };
  host.rt = { _masslineReelLastTick: -1e9 };
  return { host, plays, captions, fighter, wreck };
}

test('live route: tether:attached payload target mass bends the latch before strain', () => {
  const { host, plays, captions } = liveHost();
  // successive captures: fighter first, then the heavy wreck (payload names the body,
  // the mirror has no mass field — the entry the sim actually emits).
  host._onMasslineInstrument('attach', { targetId: 'fighter' });
  host._onMasslineInstrument('attach', { targetId: 'wreck' });
  host._onMasslineInstrument('attach', {}); // bare line: no body published

  const latches = plays.filter((p) => p.recipeId === 'sfx.tetherLatch');
  assert.equal(latches.length, 3);
  const [light, heavy, bare] = latches.map((p) => p.opts);
  assert.ok(heavy.rate < light.rate && light.rate < bare.rate, `rate ladder ${bare.rate}/${light.rate}/${heavy.rate}`);
  assert.ok(heavy.gain > light.gain && light.gain > bare.gain, 'gain ladder follows mass');
  assert.equal(bare.rate, 1);
  assert.equal(heavy.towMass, WRECK_MASS);
  assert.equal(heavy.attachHeaviness, 1);

  // the mirror fallback: no payload target, tether mirror names the wreck
  plays.length = 0;
  host.state.player.tether = { active: true, load: 0.1, strain: 0.05, targetId: 'wreck' };
  host._onMasslineInstrument('attach', {});
  assert.equal(plays[0].opts.rate, heavy.rate, 'mirror targetId mass is the same live read');

  const texts = captions.filter((c) => c.ev === 'presentation:caption').map((c) => c.p.text);
  assert.deepEqual(texts.slice(0, 3), ["Rope's on.", MASSLINE_ATTACH_HEAVY_CAPTION, "Rope's on."]);
});

test('reduced motion keeps the heavy latch legible: full play flag and the named caption', () => {
  const { host, plays, captions } = liveHost({ motionReduce: true });
  host._onMasslineInstrument('attach', { targetId: 'wreck' });
  assert.equal(plays.length, 1);
  assert.equal(plays[0].opts.reducedMotionKept, true);
  assert.ok(plays[0].opts.rate < 1, 'pitch drop is not muted away');
  const texts = captions.filter((c) => c.ev === 'presentation:caption').map((c) => c.p.text);
  assert.deepEqual(texts, [MASSLINE_ATTACH_HEAVY_CAPTION], 'one caption, naming the heavy line — no doubled recipe caption');
});

test('minimal-action attachment row bends the same way and stays bare without mass', () => {
  const plays = [];
  const host = {
    play(recipeId, opts) { plays.push({ recipeId, opts }); return { recipeId }; },
    state: {
      tick: 10,
      entities: new Map([['wreck', { id: 'wreck', mass: WRECK_MASS }]]),
      player: { tether: {} },
    },
  };
  const heavy = requestMinimalActionAudio(host, 'attachment', { targetId: 'wreck' }, 100);
  const bare = requestMinimalActionAudio(host, 'attachment', {}, 200);
  assert.equal(heavy.played, true);
  assert.ok(plays[0].opts.rate < plays[1].opts.rate, 'heavy attachment row lands lower');
  assert.ok(plays[0].opts.gain > plays[1].opts.gain, 'heavy attachment row is fuller');
  assert.equal(plays[0].opts.reducedMotionKept, true);
  assert.equal(plays[1].opts.rate, 1);
  assert.equal(plays[1].opts.gain, 0.78, 'bare attachment row is exactly the old importance gain');
  assert.equal(bare.spec.recipeId, 'sfx.tetherLatch');
});

test('recipe captions: heavy latch is named, bare latch keeps "Rope\'s on."', () => {
  const captionFor = (opts) => {
    const got = [];
    const owner = {
      rt: {},
      state: {
        playerId: 'p', simTime: 5,
        entities: new Map([['p', { pos: { x: 0, z: 0 }, rot: 0 }]]),
        settings: {},
      },
      _emitPresentationCaption(text, o) { got.push({ text, opts: o }); },
    };
    emitAdmittedRecipeCaption(owner, 'sfx.tetherLatch', { category: 'cue' }, opts, 'sfx');
    return got;
  };
  const heavy = captionFor({ attachHeaviness: 1 });
  assert.equal(heavy.length, 1);
  assert.ok(heavy[0].text.includes('Heavy rope on.'), heavy[0].text);
  const heavyByMass = captionFor({ towMass: WRECK_MASS });
  assert.ok(heavyByMass[0].text.includes('Heavy rope on.'), heavyByMass[0].text);
  const bare = captionFor({});
  assert.equal(bare.length, 1);
  assert.ok(bare[0].text.includes("Rope's on."), bare[0].text);
  const light = captionFor({ towMass: FIGHTER_MASS });
  assert.ok(light[0].text.includes("Rope's on.") && !light[0].text.includes('Heavy'), light[0].text);
});
