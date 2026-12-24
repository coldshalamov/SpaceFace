// fh2-feel-verbs-boss-kill-moment — the boss going down is the biggest beat of the hour:
// the normal hero stop, then the boss row's own drag (0.35 for 600 ms wall, easing out
// over 150 ms), the stencilled "<NAME> DOWN" word with the killing blow's cause line,
// and the sfx_boss_down horn with the music ducked 4 dB for 600 ms. Driven through the
// live producers: the real swarm:bossDown payload swarmJuice publishes ({ name, wave })
// and the real kill-popup receipt ({ pos, word, cause, score, atS }) the HUD word path
// already reads. Full effects only — reduced/off/motion-reduced request nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';
import {
  BOSS_DOWN_DUCK_GAIN, BOSS_DOWN_DUCK_S, BOSS_DOWN_DUCK_SOURCE, BOSS_DOWN_GAIN,
  BOSS_DOWN_RECIPE, bossDownVoice, registerFeelVerbCues,
} from '../src/audio/feelVerbCues.js';
import { BOSS_TIME_BEAT_SOURCE, registerTimeBeats } from '../src/render/timeBeats.js';
import { SWARM_BOSSDOWN_TTL_S, swarmBossDownWord, swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

// --- the headless fake DOM the swarm-juice lane tests drive the real HUD with ---
class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null; this.className = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.textContent = ''; this.isConnected = true;
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute() {}
}

function timeRig(t, video = {}) {
  const pilot = { id: 1, alive: true };
  const state = { settings: { video }, playerId: 1, entities: new Map([[1, pilot]]) };
  const bus = createBus();
  const effects = createTimeEffects(state);
  const off = registerTimeBeats({ state, bus, timeEffects: effects });
  t.after(off);
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  return {
    effects, pilot,
    roundClear(p) { bus.emit('swarm:roundClear', p); },
    bossDown() { bus.emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 }); },
    at(elapsed) { now = 1000 + elapsed; return workerRateAt(state, now); },
  };
}

test('one boss fall asks once for the boss drag: 0.35 held 600 ms, back by 750 ms', (t) => {
  const h = timeRig(t);
  h.bossDown();
  assert.deepEqual(h.effects.describeRequests(), {
    [BOSS_TIME_BEAT_SOURCE]: { scale: 0.35, releaseEaseMs: 150, holdUntilMs: 1600 },
  }, 'the boss row: scale 0.35, hold 600 ms wall, ease out 150 ms');
  // A repeated delivery (the census verdict itself fires once per boss) refreshed the
  // same single source at the same deadline — never a second writer stacked on top.
  h.bossDown();
  assert.deepEqual(Object.keys(h.effects.describeRequests()), [BOSS_TIME_BEAT_SOURCE]);
  assert.equal(h.effects.describeRequests()[BOSS_TIME_BEAT_SOURCE].holdUntilMs, 1600);
  assert.equal(h.at(599), 0.35, 'still dragging at the end of the hold');
  assert.ok(h.at(700) > 0.35 && h.at(700) < 1, 'easing back through the 150 ms release');
  assert.equal(h.at(750), 1, 'fully back at hold + ease');
  assert.deepEqual(h.effects.describeRequests(), {});
});

test('reduced motion gets half the boss drag; reduced effects and off ask for none', (t) => {
  const half = timeRig(t, { motionReduce: true });
  half.bossDown();
  assert.equal(half.effects.describeRequests()[BOSS_TIME_BEAT_SOURCE].holdUntilMs, 1300);
  for (const video of [{ arcadeEffects: 'reduced' }, { arcadeEffects: 'off' }]) {
    const h = timeRig(t, video);
    h.bossDown();
    assert.deepEqual(h.effects.describeRequests(), {}, `no request under ${JSON.stringify(video)}`);
  }
});

test('the last kill of a round holds one short beat, unless the same blow already had one', (t) => {
  const h = timeRig(t);
  h.roundClear({ lastOne: false });
  assert.deepEqual(h.effects.describeRequests(), {}, 'a round that ended on the clock has no last kill');
  h.roundClear({ lastOne: true });
  assert.ok(h.effects.describeRequests()['beat:hero'].holdUntilMs <= 1060, 'one hero stop, no more');
  h.at(2000);
  h.bossDown();
  h.roundClear({ lastOne: true });
  assert.deepEqual(Object.keys(h.effects.describeRequests()), [BOSS_TIME_BEAT_SOURCE], 'the boss had it');
  h.effects.clear(BOSS_TIME_BEAT_SOURCE);
  h.pilot.alive = false;
  h.at(4000);
  h.bossDown();
  h.roundClear({ lastOne: true });
  assert.deepEqual(h.effects.describeRequests(), {}, 'and a dead pilot sees Run Over, not a beat');
});

test('the word names the boss and the killing blow, holds 1.6 s, and the horn speaks once', (t) => {
  // The word table, pure: thrown mass, plough, guns — anything else names nothing.
  assert.deepEqual(swarmBossDownWord('Iron Maw', 'collision'), { title: 'IRON MAW DOWN', cause: 'HIT BY THROW' });
  assert.deepEqual(swarmBossDownWord('Iron Maw', 'throwKillHeavy'), { title: 'IRON MAW DOWN', cause: 'HIT BY THROW' });
  assert.deepEqual(swarmBossDownWord('The Anvil', 'ploughKill'), { title: 'THE ANVIL DOWN', cause: 'RAN IT OVER' });
  assert.deepEqual(swarmBossDownWord('Iron Maw', 'direct'), { title: 'IRON MAW DOWN', cause: 'GUNS' });
  assert.deepEqual(swarmBossDownWord('Iron Maw', 'terrain'), { title: 'IRON MAW DOWN', cause: '' });
  assert.deepEqual(swarmBossDownWord('', 'direct'), { title: 'BOSS DOWN', cause: 'GUNS' });

  // The HUD through its real bus receipts: the final kill's popup (cause 'direct',
  // exactly the fields swarmJuice._onKilled sends), then the bossDown verdict.
  const body = new El('body');
  globalThis.document = {
    body, head: new El('head'),
    createElement: (tag) => new El(tag),
    getElementById: () => null,
  };
  const handlers = new Map();
  const bus = { on: (e, fn) => { handlers.set(e, fn); return () => handlers.delete(e); } };
  const state = {
    simTime: 10, mode: 'flight', settings: {}, ui: {},
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 5 },
  };
  swarmJuiceHud.init({ state, bus, helpers: {} });
  t.after(() => swarmJuiceHud.destroy());
  const emit = (e, p) => handlers.get(e)(p);
  const tick = (dt = 0.1) => { state.simTime += dt; swarmJuiceHud.update(dt, state); };
  tick(0);
  const dom = swarmJuiceHud._dom;

  emit('swarm:killPopup', {
    pos: { x: 40, z: 0 }, word: 'SHREDDED', cause: 'direct', friendlyFire: false,
    score: 900, credits: 60, wave: 5, atS: 10,
  });
  emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
  tick(0);
  assert.equal(dom.bossDown.hidden, false, 'the boss word owns the lane');
  assert.equal(dom.bossDownTitle.textContent, 'IRON MAW DOWN');
  assert.equal(dom.bossDownCause.textContent, 'GUNS', 'the killing blow was guns — the word says so');
  assert.equal(dom.bossDownCause.hidden, false);

  // The cause record is spent by that fall: a boss verdict with no fresh killing blow
  // (the census reaped it) stands on the title alone.
  emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
  tick(0);
  assert.equal(dom.bossDownTitle.textContent, 'IRON MAW DOWN');
  assert.equal(dom.bossDownCause.hidden, true, 'no fresh cause, no second line');

  tick(SWARM_BOSSDOWN_TTL_S + 0.1);
  assert.equal(dom.bossDown.dataset.tear, '1');
  tick(.12);
  assert.equal(dom.bossDown.hidden, true, 'the word lets go after its 1.6 s');

  // The horn: one sfx_boss_down on the same live event, music ducked 4 dB for 600 ms.
  const audioBus = createBus();
  const played = [];
  const ducks = [];
  const host = {
    rt: {}, state, _wallClockMs: () => 1000,
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
    _duckMusic(seconds, opts) { ducks.push({ seconds, opts }); },
    _emitPresentationCaption() {},
  };
  registerFeelVerbCues(audioBus, host);
  audioBus.emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
  assert.deepEqual(played.map((p) => p.recipe), [BOSS_DOWN_RECIPE], 'the horn speaks once');
  assert.equal(played[0].opts.gain, BOSS_DOWN_GAIN);
  assert.deepEqual(ducks, [{
    seconds: BOSS_DOWN_DUCK_S,
    opts: { source: BOSS_DOWN_DUCK_SOURCE, gain: BOSS_DOWN_DUCK_GAIN },
  }], '4 dB under the horn for 600 ms, through the one duck contribution');
  assert.equal(bossDownVoice(null), null, 'a missing payload resolves to no voice');
});
