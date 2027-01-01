import assert from 'node:assert/strict';
import test from 'node:test';
import { audio, playRelayPulse } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { emitAdmittedRecipeCaption, localizedCaptionText } from '../src/audio/recipeCaptions.js';
import { gameLocalization } from '../src/localization/gameLocalization.js';
import { createTrailerStaging } from '../src/render/trailerStaging.js';
import { TRAILER_MOMENTS } from '../src/data/trailerMoments.js';

// Web Audio boundary only: audio.play, synthesis, recipe lookup, admission and caption
// dispatch remain production methods. No mocked play that could hide a second caption.
function param() {
  return { value: 0, cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
}
function node() {
  return { gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {} };
}
function ear() {
  const state = { tick: 1, simTime: 1, playerId: 1, player: { heat: 0 },
    settings: { accessibility: { captions: true }, audio: { muted: false } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, rot: 0 }]]), entityList: [] };
  const bus = createBus(), captions = [];
  bus.on('presentation:caption', p => captions.push(p));
  const host = Object.create(audio);
  host.init({ state, bus });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createOscillator: node, createBiquadFilter: node,
    createStereoPanner: node, createWaveShaper: node, createBufferSource: node,
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { sampleRate, getChannelData(i) { return data[i]; } };
    }, close() { this.state = 'closed'; return Promise.resolve(); } };
  Object.assign(host.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(),
    ambientBus: node(), engineBus: node(), commsBus: node(), _samples: null });
  return { host, bus, captions, state };
}

test('admitted real play emits one authored directional caption after adding the voice', () => {
  const h = ear();
  try {
    const voice = h.host.play('sfx_wanted_alert', { position: { x: -50, z: -86.60254 } });
    assert.ok(voice);
    assert.ok(h.host.rt.voices.includes(voice));
    h.bus.flush();
    assert.equal(h.captions.length, 1);
    assert.equal(h.captions[0].text, "You are wanted, 8 o'clock.");
    assert.equal(h.captions[0].assertive, true);
  } finally { h.host.destroy(); }
});

test('a cue the pilot is owed keeps its words when only its sound is lost', () => {
  const cases = { suspended: 1, 'no context': 1, muted: 1, budget: 1, unknown: 0, distant: 0, zero: 0, 'page hidden': 0 };
  for (const [reject, lines] of Object.entries(cases)) {
    const h = ear();
    try {
      let id = 'sfx_wanted_alert', opts = {};
      if (reject === 'suspended') h.host.rt.ctx.state = 'suspended';
      if (reject === 'no context') h.host.rt.ctx = null;
      if (reject === 'muted') h.state.settings.audio.muted = true;
      if (reject === 'unknown') id = 'not-a-recipe';
      if (reject === 'distant') opts.position = { x: 1e9, z: 0 };
      if (reject === 'zero') opts.gain = 0;
      if (reject === 'budget') h.host._reserveVoiceSlot = () => false;
      if (reject === 'page hidden') h.host.rt._lifecycleSuspended = true;
      assert.equal(h.host.play(id, opts), null, reject);
      assert.equal(h.host.play(id, opts), null, reject);
      h.bus.flush();
      assert.equal(h.captions.length, lines, reject);
      assert.equal(h.host.rt.voices.length, 0, reject);
    } finally { h.host.destroy(); }
  }
});

test('a muted crowd speaks one line at a time, and an urgent one is never held behind it', () => {
  const h = ear();
  h.state.settings.audio.muted = true;
  const said = () => { h.bus.flush(); return h.captions.splice(0).map(p => p.text); };
  try {
    for (let i = 0; i < 12; i++) {
      h.host.play('sfx_tumble_whoosh', { position: { x: 60 * Math.cos(i), z: 60 * Math.sin(i) } });
      h.host.play('sfx_rope_throw_whoosh');
    }
    h.host.play('sfx_rope_release_snap');
    const lines = said();
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^A hull tumbles past/);
    assert.equal(lines[1], 'The line snaps free.');
    h.host.rt.ctx.currentTime += 1.3;
    h.host.play('sfx_rope_throw_whoosh');
    assert.deepEqual(said(), ['The throw whips out.']);
  } finally { h.host.destroy(); }
});

test("another ship's straining line never warns the pilot or uses up the pilot's own warning", () => {
  const h = ear();
  const said = () => { h.bus.flush(); return h.captions.splice(0).map(p => p.text); };
  h.state.entities.set(7, { id: 7, pos: { x: 120, z: 0 }, mass: 40 });
  h.state.entities.set(2, { id: 2, pos: { x: 30, z: 0 }, mass: 40 });
  h.state.player.tether = { active: true, targetId: 2, phase: 'swing', load: 0.3, strain: 0.3 };
  const heard = [];
  const play = h.host.play;
  h.host.play = function (id, opts) { heard.push({ id, opts }); return play.call(this, id, opts); };
  try {
    h.bus.emit('tether:attached', { actorId: 5, targetId: 7, attachmentId: 'theirs' });
    h.bus.emit('tether:nearBreak', { actorId: 5, targetId: 7, attachmentId: 'theirs', ratio: 0.8 });
    h.bus.emit('tether:broken', { actorId: 5, ownerId: 5, targetId: 7, attachmentId: 'theirs', reason: 'threshold' });
    assert.deepEqual(said(), []);
    assert.deepEqual(heard.map(row => row.opts.position?.x), [120, 120, 120], 'each sounds at the other line');
    assert.equal(h.host.rt._masslineStrainLastS, -Infinity);

    h.bus.emit('tether:nearBreak', { actorId: 1, targetId: 2, attachmentId: 'mine', ratio: 0.8 });
    assert.deepEqual(said(), ["Easy — she's straining, 12 o'clock."]);
    h.host.rt.ctx.currentTime += 1;
    h.bus.emit('tether:nearBreak', { actorId: 5, targetId: 1, attachmentId: 'thrown', ratio: 0.8 });
    assert.equal(said().length, 1, 'a line thrown onto the pilot still speaks');
  } finally { h.host.destroy(); }
});

for (const how of ['muted', 'suspended']) test(`a latch, a break and a radio line each read once while ${how}`, async () => {
  const h = ear();
  if (how === 'muted') h.state.settings.audio.muted = true;
  else h.host.rt.ctx.state = 'suspended';
  const said = async () => {
    h.bus.flush();
    await new Promise(resolve => setImmediate(resolve));
    h.bus.flush();
    return h.captions.splice(0).map(p => p.text);
  };
  try {
    h.bus.emit('tether:attached', { sourceId: 1, targetId: 2, ownerId: 1 });
    h.bus.emit('tether:latched', {});
    assert.equal((await said()).length, 1, 'latch');
    for (let i = 0; i < 6; i++) h.bus.emit('tether:nearBreak', { strain: 0.95, sourceId: 1, targetId: 2, ownerId: 1 });
    assert.equal((await said()).length, 1, 'strain');
    h.state.simTime += 1; h.host.rt.ctx.currentTime += how === 'muted' ? 1 : 0;
    h.bus.emit('tether:nearBreak', { strain: 0.95, sourceId: 1, targetId: 2, ownerId: 1 });
    assert.equal((await said()).length, 1, 'still straining a second later');
    h.state.tick += 200;
    h.bus.emit('tether:broken', { reason: 'overload', sourceId: 1, targetId: 2, ownerId: 1 });
    h.bus.emit('tether:broke', { reason: 'overload' });
    assert.equal((await said()).length, 1, 'break');
    const lines = ['Cut your engines.', 'Last warning.', 'We are coming about.'];
    for (const text of lines) h.bus.emit('barkDirector:voice', { factionId: 'faction_scn', situation: 'warn', text });
    const heard = await said();
    assert.ok(heard.length >= 1 && heard.length === new Set(heard).size, `radio: ${heard}`);
    assert.equal(h.host.rt.voices.length, 0);
  } finally { h.host.destroy(); }
});

test('a tank fallen to reserve is written even with the sound off', () => {
  const h = ear();
  h.state.settings.audio.muted = true;
  h.state.fuel = { current: 160, max: 200 };
  try {
    h.host._updateFuelVoice();
    h.state.fuel.current = 40;
    h.host._updateFuelVoice();
    h.host._updateFuelVoice();
    h.bus.flush();
    assert.deepEqual(h.captions.map(p => p.text), ['Fuel reserve.']);
  } finally { h.host.destroy(); }
});

test('real admitted named mission, payoff and sale voices do not stack generated captions', () => {
  const cases = [
    ['mission:accepted', {}, 'Mission accepted.'],
    ['mission:completed', {}, 'Contract complete.'],
    ['tech:researched', {}, 'Research complete.'],
    ['ship:purchased', { name: 'Hitch' }, 'Ship purchased: Hitch.'],
    ['achievement:unlocked', { name: 'First Blood' }, 'On your record: First Blood.'],
    ['career:ladder:completed', {}, 'Rank attained.'],
    ['economy:tradeCompleted', { side: 'sell', profit: 40 }, 'Credits received.'],
  ];
  for (const [event, payload, expected] of cases) {
    const h = ear();
    try {
      h.bus.emit(event, payload); h.bus.flush();
      assert.equal(h.host.rt.voices.length, 1, event);
      assert.deepEqual(h.captions.map(p => p.text), [expected], event);
    } finally { h.host.destroy(); }
  }
});

test('caption ownership, UI blips and disabled captions suppress only the generated line', () => {
  const h = ear();
  try {
    assert.ok(h.host.play('sfx_wanted_alert', { captionOwned: true }));
    assert.ok(h.host.play('sfx_ui_confirm'));
    h.state.settings.accessibility.captions = false;
    assert.ok(h.host.play('sfx_wanted_alert'));
    h.bus.flush();
    assert.equal(h.captions.length, 0);
    assert.equal(h.host.rt.voices.length, 3);
  } finally { h.host.destroy(); }
});

test('helper keeps the canonical base text and passes a clock, not a baked direction', () => {
  const got = [];
  const owner = {
    rt: {},
    state: { playerId: 'p', entities: new Map([['p', { pos: { x: 0, y: 0, z: 0 }, rot: 0 }]]), settings: {} },
    _emitPresentationCaption(text, opts) { got.push({ text, opts }); },
  };
  emitAdmittedRecipeCaption(owner, 'sfx_respawn_chime', { category: 'cue' }, { position: { x: 3, z: 4 } }, 'cue');
  assert.equal(got.length, 1);
  assert.equal(got[0].text, 'Respawn chime.');
  assert.ok(!/o'clock/.test(got[0].text), 'direction is formatted by the presentation owner, not baked in');
  assert.ok(Number.isInteger(got[0].opts.clock) && got[0].opts.clock >= 1 && got[0].opts.clock <= 12);
  emitAdmittedRecipeCaption(owner, 'sfx_player_death', {}, { captionOwned: true }, 'cue');
  assert.equal(got.length, 1, 'a caption-owned voice adds no generated line');
});

test('caption formatting uses canonical localization and a bounded clock', () => {
  const previous = gameLocalization.locale;
  try {
    gameLocalization.setLocale('en-US');
    assert.equal(localizedCaptionText('Incoming telegraph.', 8), "Incoming telegraph, 8 o'clock.");
    assert.equal(localizedCaptionText('Ship lost.', null), 'Ship lost.');
    assert.equal(localizedCaptionText('Ship lost.', 13), 'Ship lost.');
    gameLocalization.setLocale('qps-ploc');
    const translated = localizedCaptionText('Ship lost.', 8);
    assert.ok(translated.includes('8'));
    assert.ok(translated.includes('⟦'));
    assert.equal(translated.includes('{caption}'), false);
    assert.equal(translated.includes('{clock}'), false);
  } finally { gameLocalization.setLocale(previous); }
});

test('existing trailer approach still reaches one real voice through audio:cue', () => {
  const h = ear(), row = TRAILER_MOMENTS.find(m => m.id === 'wreck_cathedral');
  try {
    h.state.mode = 'flight';
    h.state.world = { currentSectorId: row.sectorId };
    h.state.settings.video = { motionReduce: true };
    h.state.entityList = [h.state.entities.get(1), {
      id: 2, alive: true, pos: { x: 0, z: 0 }, data: { worldSiteId: row.source.siteId },
    }];
    const stage = createTrailerStaging(h.state, h.bus);
    const camera = { pushZoom() { assert.fail('reduced motion must not zoom'); } };
    stage.step(camera); stage.step(camera); h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1);
    assert.equal(h.host.rt.voices[0].recipeId, row.music.cue);
    h.state.simTime += 20; stage.step(camera); h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1, 'lingering must not replay the beat');
  } finally { h.host.destroy(); }
});


for (const kind of ['relay', 'fuel', 'mine', 'anomaly']) test(`caller-owned ${kind} caption remains single`, () => {
    const h = ear();
    try {
      if (kind === 'relay') playRelayPulse(h.host, { siteIds: ['relay'] });
      if (kind === 'fuel') h.host._onFuelEmpty();
      if (kind === 'mine') h.host._onMineCapReached({ cap: 6 });
      if (kind === 'anomaly') {
        h.state.simTime = 20;
        h.state.entities.set(2, { id: 2, type: 'anomaly', data: { scanned: true } });
        h.host.rt._anomalyCandidates = [2];
        h.host._updateAnomalyEvidence();
      }
      h.bus.flush();
      assert.equal(h.host.rt.voices.length, 1, kind);
      assert.equal(h.captions.length, 1, kind);
    } finally { h.host.destroy(); }
});

test('named event text survives rejected audio', () => {
  const h = ear();
  try {
    h.host.rt.ctx.state = 'suspended';
    h.bus.emit('mission:accepted', {}); h.bus.flush();
    assert.equal(h.host.rt.voices.length, 0);
    assert.deepEqual(h.captions.map(p => p.text), ['Mission accepted.'], 'Adventure words demo pass');
  } finally { h.host.destroy(); }
});

test('field deployment owns one caption without gating its voice', () => {
  for (const captions of [true, false]) {
    const h = ear();
    try {
      h.state.settings.accessibility.captions = captions;
      h.bus.emit('fields:deployed', { kind: 'well', center: { x: 30, z: 0 } }); h.bus.flush();
      assert.equal(h.host.rt.voices.length, 1);
      assert.equal(h.captions.length, captions ? 1 : 0);
      if (captions) assert.equal(h.captions[0].kind, 'well');
    } finally { h.host.destroy(); }
  }
});

test('visual owner preserves physical metadata and rejected-audio caption', () => {
  for (const running of [true, false]) {
    const h = ear();
    try {
      h.state.settings.video = { motionReduce: true };
      if (!running) h.host.rt.ctx.state = 'suspended';
      h.host._onVisualEventAudio({ id: 'vfx.shieldHit', position: { x: 30, z: 0 } }); h.bus.flush();
      assert.equal(h.host.rt.voices.length, running ? 1 : 0);
      assert.equal(h.captions.length, 1);
      assert.equal(h.captions[0].physical, true);
      assert.equal(h.captions[0].showVisible, true);
      assert.equal(h.captions[0].shape, 'flash');
      assert.equal(h.captions[0].text, "Shield hit, 12 o'clock.");
    } finally { h.host.destroy(); }
  }
});

test('cosmetic cadence voices stay caption-silent while anomaly evidence still speaks', () => {
  for (const kind of ['core', 'fringe', 'station', 'traffic']) {
    const h = ear();
    try {
      h.state.world = { currentSectorId: 'helios', sectors: { helios: { id: kind } } };
      h.host.rt.ctx.currentTime = 100;
      if (kind === 'core' || kind === 'fringe') h.host._updateSectorCues(100);
      else { h.host.rt._docked = kind === 'station'; h.host._updatePlaceContext(100); }
      h.bus.flush();
      assert.equal(h.host.rt.voices.length, 1, kind);
      assert.equal(h.captions.length, 0, kind);
    } finally { h.host.destroy(); }
  }
});

test('audio cue forwards an explicit existing caption owner', () => {
  const h = ear();
  try {
    h.bus.emit('audio:cue', { id: 'sfx_discovery_plate_note', captionOwned: true }); h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1);
    assert.equal(h.captions.length, 0);
  } finally { h.host.destroy(); }
});
