// Wave C5 — every combat verb names a recipe that already exists.
// fire, hit, shield, hull, shove, throw release, latch, break, slam, kill, dock, undock.
//
// Second half of the row lives below the table pin: the hit-answer harness counts a `play`
// for each mapped recipe. Same rig as hit-answer-channels.test.mjs — the REAL audio system's
// own subscriptions on a REAL bus (audio.init installs every production handler, including
// installCombatVerbCueDispatch's table rows), with audio.play stubbed to a counter. A stubbed
// play still proves which recipe the dispatch asked for; what this half pins is that each
// verb's real emit path reaches play() at all — a table row alone is not a sound.

import test from 'node:test';
import assert from 'node:assert/strict';

import { RECIPES } from '../src/data/audioRecipes.js';
import { COMBAT_VERB_CUES, COMBAT_VERB_IDS, combatVerbRecipe } from '../src/audio/combatVerbCues.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { handlineSenseLine } from '../src/ui/stuntCallout.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { audio, AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import { pushElementaryVoices } from '../src/audio/elementaryVoices.js';
import { haulWhooshVoice } from '../src/audio/feelVerbCues.js';
import { playRecipe, recipeBakeInfo } from '../src/audio/synth.js';
import { HAUL } from '../src/data/haul.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

const RECIPE_IDS = new Set(RECIPES.map((recipe) => recipe && recipe.id).filter(Boolean));

const REQUIRED = Object.freeze([
  'fire', 'hit', 'shield', 'hull', 'shove', 'throwRelease',
  'latch', 'break', 'slam', 'kill', 'dock', 'undock',
]);

test('each combat verb maps to one existing recipe, and no two verbs share a recipe', () => {
  assert.deepEqual(COMBAT_VERB_IDS, REQUIRED);
  const used = new Set();
  for (const verbId of REQUIRED) {
    const recipeId = combatVerbRecipe(verbId);
    assert.equal(recipeId, COMBAT_VERB_CUES[verbId]);
    assert.ok(recipeId, `${verbId} has no recipe`);
    assert.ok(RECIPE_IDS.has(recipeId), `${verbId} recipe ${recipeId} is not in the catalog`);
    assert.equal(used.has(recipeId), false, `${verbId} reuses ${recipeId}`);
    used.add(recipeId);
  }
});

// ---- hit-answer half: emit the production receipt, count a play of the mapped recipe ----

// verb -> the real emit that answers it. Every row names the emitter production already
// fires (file:line at authoring time) and the handler chain that lands on play().
const VERB_EMIT = Object.freeze({
  // src/systems/weapons.js fires combat:fire per shot -> _onFire -> resolveWeaponAudioSignature
  // -> recipeForWeapon: the starter pulse bolt owns WEAPON_VARIANT_RECIPE['pulse-bolt'].
  fire: (h) => h.bus.emit('combat:fire', {
    weaponId: 'wpn_pulse_laser_s', ownerId: h.player.id, origin: { x: 2, z: 0 },
  }),
  // src/core/physics.js emits physics:impact per contact -> _onCollision ->
  // resolveCollisionCue: a rock contact at/under SCRAPE_SPEED with no hullDamage is the
  // terrain glance — the scrape is the hull-contact voice for grazing a world body.
  // Weapon-vs-ship hits never reach this recipe: _onHit owns `projectile:hit` and speaks
  // through the combat:damage layer voices (sfx.shieldHit/armorHit/hullHit) instead.
  hit: (h) => h.bus.emit('physics:impact', {
    aId: h.player.id, bId: h.rock.id, pos: { x: 6, z: 0 },
    dp: 120, preSolveClosingSpeed: 12, tick: h.state.tick,
  }),
  // src/combat/damage.js emits shieldDown when a hit breaks the layer; the player branch
  // stacks the bare blowout discharge under the universal sfx.shieldBreak signature (the
  // pop recipe's embedded crack layer would double the signature's own crack).
  shield: (h) => h.bus.emit('shieldDown', { combatantId: h.player.id, pos: { x: 0, z: 0 } }),
  // src/systems/salvageActions.js emits salvage:reactorVented; the verb-table dispatch
  // (installCombatVerbCueDispatch inside audio.init) answers with the stress groan.
  // The breach poller (_updateHullBreach) owns the same recipe while the cabin vents —
  // pinned in the breach test below.
  hull: (h) => h.bus.emit('salvage:reactorVented', { wreckId: 'c5-wreck' }),
  // combat:shove — the only production emitter is the onboarding rescue beat
  // (onboarding.js, kind 'rescue-shove', payload {targetId,sourceId,kind,atS}); the
  // concussion recipe also fires via the bombs:detonated cue in normal combat.
  shove: (h) => h.bus.emit('combat:shove', {
    targetId: 'c5-tow', sourceId: h.player.id, kind: 'rescue-shove', atS: h.state.simTime,
  }),
  // tetherGameplay.js's real release emits the trio tether:cut + tether:released +
  // tether:releaseRated — the twang answers the cut; the rated release rides the
  // massline instrument's own sfx_massline_release alongside.
  throwRelease: (h) => {
    h.bus.emit('tether:cut', { targetId: 'c5-haul' });
    h.bus.emit('tether:released', { targetId: 'c5-haul' });
    h.bus.emit('tether:releaseRated', { targetId: 'c5-haul' });
  },
  // tetherGameplay.js latch -> combatVerbRecipe('tether:latched') = the latch lock.
  latch: (h) => h.bus.emit('tether:latched', { targetId: 'c5-haul' }),
  // tetherGameplay.js break -> combatVerbRecipe('tether:broke') = the crack.
  break: (h) => h.bus.emit('tether:broke', { targetId: 'c5-haul' }),
  // masslineImpacts.js emits tether:whipImpact — a snapped line slamming a hull; verb-table
  // dispatch plays the decompress voice.
  slam: (h) => h.bus.emit('tether:whipImpact', { pos: { x: 10, z: 0 } }),
  // combat/damage.js + combat/kernel.js emit entity:killed; the presented kill beat in
  // vfx.js forwards it as the audio:cue 'combat.damage.kill', and audio's _onKilled answers
  // a mid-band player kill with the kill confirm (sfx.killConfirmed). Drive that real cue.
  kill: (h) => h.bus.emit('audio:cue', {
    id: 'combat.damage.kill',
    kill: {
      id: 'c5-victim', killerId: h.player.id, type: 'ship', victimClass: 'pirate',
      pos: { x: 8, z: 0 },
    },
    mass: 48,
  }),
  // dock:docked -> _onDocked plays the clunk; dock:undocked -> _onUndocked the release.
  dock: (h) => h.bus.emit('dock:docked', { stationId: 'st_c5' }),
  undock: (h) => h.bus.emit('dock:undocked', { stationId: 'st_c5' }),
});

function bootHitAnswerHarness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  const bus = createBus();
  const player = {
    id: state.playerId, type: 'ship', alive: true, team: 0, mass: 16,
    hull: 200, hullMax: 200, shield: 40, shieldMax: 40, armorHp: 40, armorMax: 40,
    radius: 6, pos: { x: 0, z: 0 }, rot: 0,
  };
  const rock = {
    id: 'c5-rock', type: 'asteroid', alive: true, mass: 120,
    radius: 30, pos: { x: 20, z: 0 },
  };
  state.entities.set(player.id, player);
  state.entities.set(rock.id, rock);
  audio.init({ state, bus, helpers: {} });

  const played = [];
  const originalPlay = audio.play;
  audio.play = (recipeId, opts) => { played.push(recipeId); return { id: recipeId }; };
  return {
    state, bus, player, rock, played,
    restore() {
      audio.play = originalPlay;
      audio.state = null;
      audio.rt = null;
      audio.bus = null;
    },
  };
}

test('hit-answer harness: every combat verb emit counts a play of its mapped recipe', () => {
  const h = bootHitAnswerHarness();
  try {
    for (const verbId of COMBAT_VERB_IDS) {
      const recipeId = combatVerbRecipe(verbId);
      assert.ok(AUDIO_RECIPE_BY_ID[recipeId],
        `${verbId}: ${recipeId} must exist in the recipe map real play() consults`);
      const emit = VERB_EMIT[verbId];
      assert.ok(emit, `${verbId} has no production emit wired in the harness`);
      const before = h.played.length;
      emit(h);
      assert.ok(h.played.slice(before).includes(recipeId),
        `${verbId}: its emit must reach play('${recipeId}') — got ${h.played.slice(before).join(', ') || 'nothing'}`);
    }
  } finally {
    h.restore();
  }
});

test('a slack rating arriving before the worker cut cannot play the fallback snap', () => {
  const h = bootHitAnswerHarness();
  try {
    h.bus.emit('tether:releaseRated', { deliberate: true, classification: 'messy', slackDrop: true });
    h.bus.emit('tether:cut', { speed: 150, launchDv: 0, slackDrop: true });
    assert.deepEqual(h.played, ['sfx_rope_drop']);
  } finally {
    h.restore();
  }
});

test('only hauling a snag free rings and says LINE CLEAR, ending a snagged line stays quiet', () => {
  const h = bootHitAnswerHarness();
  try {
    h.state.entityList.push(h.player, h.rock);
    const rope = Object.create(tetherGameplay);
    rope.bus = h.bus;
    const target = { id: 'tow', pos: { x: 100, z: 0 }, radius: 4 };
    const line = { id: 'rope', targetId: target.id, restLength: 80 };
    const names = [];
    h.bus.on('tether:snagCleared', p => names.push(handlineSenseLine('tether:snagCleared', p)?.name));
    for (const ended of [true, false]) {
      h.rock.pos.x = 94;
      for (let i = 0; i < 30; i++) rope._updateSnag(h.state, h.player, target, line, -1);
      assert.ok(h.played.includes(combatVerbRecipe('tether:snagged')));
      h.played.length = 0;
      h.rock.pos.x = 400;
      for (let i = 0; i < 10; i++) rope._updateSnag(h.state, h.player, target, ended ? null : line, -1);
      assert.deepEqual(h.played, ended ? [] : ['sfx_rope_snag_clear']);
    }
    assert.deepEqual(names, [undefined, 'LINE CLEAR']);
  } finally {
    h.restore();
  }
});

test('the winch, creak and pump each have a single playback owner', () => {
  const h = bootHitAnswerHarness();
  try {
    h.state.player.tether = { active: true, phase: 'loaded', load: 0.6, targetId: h.rock.id };
    for (const [event, payload] of [
      ['tether:strain', { ratio: 0.01 }],
      ['tether:reel', { actorId: h.player.id, before: 120, after: 119 }],
      ['tether:reelPump', {}],
    ]) {
      h.played.length = 0;
      h.bus.emit(event, payload);
      assert.deepEqual(h.played, [combatVerbRecipe(event)], event);
    }
  } finally {
    h.restore();
  }
});

test('hull breach: cabin venting counts the slam voice and the stress groan', () => {
  const h = bootHitAnswerHarness();
  try {
    // The breach poller is the other owner of hull's groan and slam's decompress — it runs
    // off player hull state, not a bus emit. It only speaks while a context is running;
    // the play stub already proves dispatch, so a running-state stand-in is all it reads.
    audio.rt.ctx = { state: 'running', currentTime: 0 };
    h.player.hull = h.player.hullMax * 0.2; // under HULL_BREACH_MIX.engageBelow (0.34)
    audio._updateHullBreach(0, 1 / 60);   // enter edge: the decompress (slam's recipe)
    audio._updateHullBreach(2, 1 / 60);   // past _breachNextGroanS (now + 1.4 s): the groan
    assert.ok(h.played.includes(combatVerbRecipe('slam')),
      'breach enter must play the slam decompress voice');
    assert.ok(h.played.includes(combatVerbRecipe('hull')),
      'breach hold must play the hull stress groan');
  } finally {
    h.restore();
  }
});

// ---- The haul (FX-HAUL-SOUND) --------------------------------------------------------------------
// The real subscriptions on a real bus, as above. Every haul event crosses the worker bridge first.

function bootHaul() {
  const h = bootHitAnswerHarness();
  const own = ['_wallClockMs', '_duckMusic', '_emitPresentationCaption'].map((name) => [name, audio[name]]);
  h.now = 1000;
  h.calls = [];
  h.dips = [];
  h.said = [];
  audio.play = (recipe, opts = {}) => { h.calls.push({ recipe, ...opts }); return { id: recipe }; };
  audio._wallClockMs = () => h.now;
  audio._duckMusic = (seconds, opts) => h.dips.push(opts.source);
  audio._emitPresentationCaption = (text) => h.said.push(text);
  h.send = (name, payload = {}) => {
    const crossed = projectBridgeEvent(name, payload);
    assert.equal(crossed.dropped, false, name);
    h.calls.length = h.dips.length = h.said.length = 0;
    h.now += 1000;
    h.bus.emit(name, crossed.flat);
    return h.calls.map((call) => ({ ...call }));
  };
  h.grow = (count, coreId = 9) => h.send('haul:grew', { count, coreId, memberId: 100 + count, x: 30, z: 40, lumpRadius: 20 });
  h.burst = (count, over) => h.send('haul:burst', { count, coreId: 9, x: 60, z: 10, reason: 'ship', struck: 1, ...over });
  // As the page gets it: the kill is told, and its voice follows once the fireball starts, on a copy.
  h.kill = (kind, { mass = 48, between = () => {}, id = 'victim' } = {}) => {
    const kill = { id, killerId: h.player.id, type: 'ship', victimClass: 'pirate', mass, pos: { x: 8, z: 0 },
      impactorId: null, simTime: h.state.simTime, provenance: { kind, id: kind, actorId: h.player.id } };
    h.state.simTime += 1;
    h.send('entity:killed', kill);
    between();
    // The painted copy of the same kill comes last, to the picture's own listeners.
    h.bus.emitCommittedPresentation('entity:killed', { ...kill, presentationCommitted: true });
    const [voice] = h.send('audio:cue', { id: 'combat.damage.kill', kill: { ...kill }, mass });
    return { recipe: voice.recipe, gain: voice.gain, rate: Math.round(voice.rate * 1000) / 1000 };
  };
  h.done = () => { for (const [name, fn] of own) audio[name] = fn; h.restore(); };
  return h;
}

function haulTest(name, run) {
  test(name, () => { const h = bootHaul(); try { run(h); } finally { h.done(); } });
}

haulTest('each wreck that sticks is the same plate, lower than the last, and is named once a run', (h) => {
  h.bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
  const heard = [];
  for (let count = 1; count <= 16; count++) {
    const calls = h.grow(count);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].recipe, 'sfx_haul_clank');
    assert.deepEqual(calls[0].position, { x: 30, z: 40 });
    assert.equal(calls[0].lockRate, true, 'no random detune over a scale step');
    assert.deepEqual(h.said, count === 1 ? ['Wreck lands.'] : []);
    heard.push(calls[0]);
  }
  assert.deepEqual([1, 6, 12, 16].map((n) => heard[n - 1].rate.toFixed(2)), ['1.00', '0.59', '0.50', '0.50']);
  assert.ok(heard.every((call, i) => i === 0 || call.gain > heard[i - 1].gain), 'each a little louder');
  h.now += 1000;
  h.calls.length = 0;
  h.bus.emit('haul:grew', { count: 4, x: 0, z: 0 });
  h.now += 40;
  h.bus.emit('haul:grew', { count: 5, x: 0, z: 0 });
  assert.equal(h.calls.length, 1, 'two inside 80 ms are one clank');
  assert.equal(audio.rt.haulCount, 5, 'and both are counted');
  h.bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
  assert.equal(audio.rt.haulCount, 0);
  h.grow(1);
  assert.deepEqual(h.said, ['Wreck lands.'], 'a new run says it again');
});

haulTest('a burst is one sound, sized by how many ships burst', (h) => {
  for (const [count, recipe, gain, said] of [
    [2, 'sfx_haul_anvil', 0.5, []],
    [4, 'sfx_haul_burst_small', 1, ['Haul bursts.']],
    [6, 'sfx_haul_burst_mid', 1, ['Haul bursts.']],
    [9, 'sfx_haul_burst_big', 1, ['Haul bursts.']],
  ]) {
    const calls = h.burst(count);
    assert.deepEqual(calls.map((c) => [c.recipe, c.gain, c.critical, c.priorityClass]), [[recipe, gain, true, 'hero']]);
    assert.deepEqual(h.dips, ['haulBurst']);
    assert.deepEqual(h.said, said);
  }
  const seconds = ['small', 'mid', 'big'].map((size) =>
    recipeBakeInfo(AUDIO_RECIPE_BY_ID['sfx_haul_burst_' + size], AUDIO_RECIPE_BY_ID).seconds);
  assert.ok(seconds[0] < seconds[2] && seconds[1] < seconds[2] && seconds[2] < 0.7, seconds.join(' '));

  const [miss, ...none] = h.burst(6, { struck: 0, reason: 'glass' });
  assert.deepEqual([miss.recipe, miss.gain, miss.critical, miss.priorityClass, none], ['sfx_haul_patter', 0.5, undefined, undefined, []]);
  assert.deepEqual([h.dips, h.said], [[], []], 'a throw that broke nothing only scatters its scrap');

  const [wall] = h.burst(6, { struck: 0, reason: 'wall' });
  assert.deepEqual([wall.recipe, wall.critical, wall.priorityClass, h.dips], ['sfx_haul_burst_mid', true, undefined, []],
    'steel is loud, and the music plays on');
});

haulTest('letting a haul go is one whoosh, longer for more ships, with no other release over it', (h) => {
  const receipt = (payloadId, time) => ({ payloadId, payloadSpeed: 90, time });
  const cues = (time) => [
    ...h.send('massline:throw', receipt(9, time)),
    ...h.send('audio:cue', { id: 'massline.throw', gain: 0.8, rate: 1 }),
    ...h.send('audio:cue', { id: 'massline.sling' }),
  ].map((call) => call.recipe);
  const bare = ['sfx_rope_throw_whoosh', 'sfx_massline_throw', 'sfx_massline_sling'];
  assert.deepEqual(cues(1), bare, 'with nothing stuck to it a throw sounds as it did');

  h.grow(1); h.grow(2);
  assert.deepEqual(cues(5), []);
  h.state.simTime = 5;
  const launch = h.send('haul:launched', { count: 2, coreId: 9, speed: 90, x: 5, z: 6, radius: 20 });
  assert.deepEqual(launch.map((c) => [c.recipe, c.gain, c.position]), [['sfx_haul_whoosh', 0.35, { x: 5, z: 6 }]]);
  assert.deepEqual([1, 12, 20].map((n) => (0.38 / haulWhooshVoice(n).rate).toFixed(2)), ['0.20', '0.60', '0.60']);

  // The receipt is painted late, and can be heard after the launch, even after the burst.
  assert.deepEqual(h.send('massline:throw', receipt(9, 5)), []);
  assert.equal(h.send('massline:throw', receipt(44, 5.4)).length, 1, 'a rock let go meanwhile has its own whoosh');
  h.burst(2);
  assert.deepEqual(h.send('massline:throw', receipt(9, 5)), []);
  assert.deepEqual(cues(9), bare, 'the same body thrown bare later on');

  h.grow(1);
  assert.deepEqual(h.send('haul:launched', { count: 1, coreId: 9, speed: 8, x: 5, z: 6 }), [], 'set down, not flung');
});

haulTest('with a haul up its own kills sound lower and guns step back, then the ladder returns', (h) => {
  h.bus.emit('swarm:chain', { chain: 20 });
  const climbing = h.kill('weapon');
  assert.ok(climbing.rate > 1.2, 'the chain climbs');
  h.grow(8);
  assert.deepEqual(h.kill('weapon'), { recipe: climbing.recipe, gain: climbing.gain / 2, rate: 1 });
  h.bus.emit('swarm:chain', { chain: 200 });
  assert.equal(h.kill('weapon').rate, 1, 'however long the chain');
  assert.deepEqual(h.kill('collision'), { recipe: climbing.recipe, gain: climbing.gain, rate: 0.7 });
  h.grow(2);
  assert.equal(h.kill('collision').rate, 0.9);
  assert.equal(h.kill('massline_whip').rate, 0.9);
  const [bruiser, wasp] = [170, 16].map((mass) => [h.kill('weapon', { mass }), h.kill('collision', { mass })]);
  for (const [gun, haul] of [bruiser, wasp]) assert.ok(haul.rate < gun.rate && haul.gain > gun.gain);

  // The haul's last kill is told in the air and heard after the burst.
  h.send('haul:launched', { count: 2, coreId: 9, speed: 90 });
  assert.equal(h.kill('collision', { between: () => h.burst(2) }).rate, 0.9);
  assert.equal(audio.rt.haulCount, 0);
  assert.ok(h.kill('weapon').rate > 1.2, 'the ladder is back');
  assert.equal(h.kill('weapon').gain, climbing.gain);
  // The ship that starts a haul died before there was one.
  assert.ok(h.kill('collision', { between: () => h.grow(1) }).rate > 1.2);
});

haulTest('the count follows two hauls at once and never sticks', (h) => {
  const count = () => audio.rt.haulCount;
  const core = { id: 9, alive: true, radius: 12, pos: { x: 0, z: 0 } };
  h.state.entities.set(core.id, core);
  h.state.player.tether = { active: true, targetId: core.id };
  h.grow(5);
  assert.deepEqual(h.send('haul:shed', { count: 3, cause: 'wall', x: 0, z: 0, lumpRadius: 25 }), [], 'the wall already spoke');
  assert.equal(count(), 2);
  h.send('haul:shed', { count: 1, cause: 'wall', x: 0, z: 0, lumpRadius: 12 });
  assert.equal(count(), 0, 'a ship that died aboard unheard is not left behind');

  h.grow(4);
  h.send('haul:launched', { count: 4, coreId: 9, speed: 90 });
  assert.equal(count(), 4, 'in the air it is still a haul');
  h.send('haul:caught', { count: 4, coreId: 9 });
  assert.equal(count(), 4);
  h.send('haul:launched', { count: 4, coreId: 9, speed: 90 });
  h.grow(1, 21);
  assert.equal(count(), 1, 'the one on the Rope counts');
  h.burst(4);
  assert.equal(count(), 1, 'and the first one bursting leaves it alone');
  h.send('haul:dropped', { count: 1, coreId: 21 });
  assert.equal(count(), 0);

  h.grow(3);
  h.burst(3);
  assert.equal(count(), 0, 'a burst nobody heard launched leaves nothing');
});

/** The same page with the real mixer over a silent context: `heard` is what play() really let through. */
function unlockMixer(h, play) {
  const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {} });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createBiquadFilter: node, createStereoPanner: node, createWaveShaper: node,
    createOscillator: node, createBufferSource: node,
    createBuffer: (channels, length, sampleRate) => ({ length, sampleRate, getChannelData: () => new Float32Array(length) }) };
  Object.assign(audio.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(), ambientBus: node(), engineBus: node(),
    commsBus: node(), _samples: null, _bakeDisabled: true });
  h.heard = [];
  audio.play = (recipe, opts) => {
    const voice = play.call(audio, recipe, opts);
    if (voice) h.heard.push({ recipe, rate: opts?.rate });
    return voice;
  };
  h.ticks = (count) => {
    h.now += count * 1000 / 60;
    ctx.currentTime += count / 60;
    h.state.simTime += count / 60;
    audio._gcVoices(ctx.currentTime); // as every frame does: a finished sound gives its place back
  };
  h.emit = (name, payload) => h.bus.emit(name, projectBridgeEvent(name, payload).flat);
  h.killed = (id, kind) => {
    const kill = { id, killerId: h.player.id, type: 'ship', victimClass: 'pirate', mass: 16, pos: { x: 8, z: 0 },
      impactorId: null, simTime: h.state.simTime, provenance: { kind, id: kind, actorId: h.player.id } };
    h.emit('entity:killed', kill);
    return () => h.emit('audio:cue', { id: 'combat.damage.kill', kill, mass: kill.mass });
  };
}

const realPlay = audio.play;

// The pilot's kill closes the mixer to his ordinary sounds for 60 ms, and to everyone else's for longer.
// All three land inside that.
haulTest('through the real mixer, every wreck of a pack is heard to land just after the kill before it', (h) => {
  unlockMixer(h, realPlay);
  const clanks = [];
  for (let count = 1; count <= 6; count++) {
    // One ship every eight ticks breaks and sticks. Its own kill is heard at the sixth.
    const voice = h.killed('ship' + count, 'collision');
    assert.equal(audio._isPlayerCriticalSquelchActive(), count > 1);
    h.emit('haul:grew', { count, coreId: 9, memberId: 100 + count, x: 30, z: 0, lumpRadius: 20 });
    clanks.push(...h.heard.splice(0).map((heard) => `${heard.recipe} ${heard.rate.toFixed(2)}`));
    h.ticks(6);
    voice();
    assert.equal(h.heard.splice(0).length, 1, 'the kill is heard as well');
    h.ticks(2);
  }
  assert.deepEqual(clanks, ['1.00', '0.89', '0.79', '0.75', '0.67', '0.59'].map((rate) => 'sfx_haul_clank ' + rate));
});

haulTest('through the real mixer, a haul let go on the heels of a kill is heard to fly', (h) => {
  unlockMixer(h, realPlay);
  h.emit('haul:grew', { count: 3, coreId: 9, memberId: 103, x: 30, z: 0, lumpRadius: 20 });
  h.ticks(30);
  h.killed('last', 'collision')();
  h.ticks(2);
  h.heard.length = 0;
  assert.equal(audio._isPlayerCriticalSquelchActive(), true);
  h.emit('haul:launched', { count: 3, coreId: 9, speed: 90, x: 30, z: 0, radius: 20 });
  assert.deepEqual(h.heard.map((heard) => heard.recipe), ['sfx_haul_whoosh']);
});

haulTest('through the real mixer, a throw that meets nothing is heard to scatter just after a gun kill', (h) => {
  unlockMixer(h, realPlay);
  h.emit('haul:launched', { count: 6, coreId: 9, speed: 90, x: 30, z: 0, radius: 20 });
  h.ticks(30);
  h.killed('shot', 'weapon')();
  h.ticks(8);
  h.heard.length = 0;
  assert.equal(audio._isCriticalSquelchActive(), true);
  h.emit('haul:burst', { count: 6, coreId: 9, x: 60, z: 0, reason: 'glass', struck: 0 });
  assert.deepEqual(h.heard.map((heard) => heard.recipe), ['sfx_haul_patter']);
});

haulTest('a haul left up by a won run is forgotten with the run', (h) => {
  const clean = h.kill('weapon').gain;
  const cues = () => [
    ...h.send('massline:throw', { payloadId: 77, payloadSpeed: 90, time: 1 }),
    ...h.send('audio:cue', { id: 'massline.throw', gain: 0.8, rate: 1 }),
    ...h.send('audio:cue', { id: 'massline.sling' }),
  ].map((call) => call.recipe);
  const bare = cues();
  assert.equal(bare.length, 3);
  for (const boundary of ['game:exitToMenu', 'game:new', 'save:loaded', 'sector:enter']) {
    for (const flying of [false, true]) {
      h.bus.emit('game:new', {});
      h.bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
      h.grow(3);
      if (flying) h.send('haul:launched', { count: 3, coreId: 9, speed: 90 });
      // Winning says only this: no run:ended, and no haul:dropped.
      h.bus.emit('run:transitioned', { phase: 'victory', previousPhase: 'cleanup' });
      assert.equal(audio.rt.haulCount, 3);
      h.bus.emit(boundary, {});
      assert.equal(audio.rt.haulCount, 0, boundary);
      assert.deepEqual(cues(), bare, boundary + ': a crate thrown in Adventure sounds as it did');
      assert.equal(h.kill('weapon').gain, clean, boundary + ': and a gun kill is at full gain');
    }
  }
});

test('the Rope hums under its breath until the swing is fast enough to break a ship', () => {
  const gainAt = (speed, { run = { kind: 'survival', ruleset: 'swarm' }, ...body } = {}) => {
    const host = Object.create(audio);
    host.rt = { ctx: { currentTime: 1, state: 'running' }, _paused: false, sidechainDuck: 1, _priorityDuckEngine: 1 };
    host.state = {
      mode: 'flight', playerId: 'p', run, input: { moveZ: 0, moveX: 0 }, settings: { video: {}, audio: { muted: false } },
      entities: new Map([['p', { id: 'p', flags: {} }], ['core', { id: 'core', mass: 30, vel: { x: speed, z: 0 }, ...body }]]),
      player: { tether: { active: true, phase: 'loaded', load: 0.6, strain: 0.4, targetId: 'core' } },
    };
    for (let i = 0; i < 240; i++) pushElementaryVoices(host, 1 / 60);
    return host.rt._elemVoice.ropeGain;
  };
  const full = gainAt(HAUL.breakSpeed + 1);
  assert.ok(Math.abs(gainAt(HAUL.breakSpeed - 1) / full - 0.6) < 0.01);
  // 1058a44d07 [FND:SIM-HAUL-ADVENTURE]: breaking ships with the Rope works outside Swarm too,
  // so the hum ducking no longer gates on a Swarm run — a run-less swing still ducks to 0.6.
  assert.ok(Math.abs(gainAt(HAUL.breakSpeed - 1, { run: null }) / full - 0.6) < 0.01);
  for (const still of [{ fixedBody: true }, { data: { boss: {} } }]) {
    assert.ok(Math.abs(gainAt(HAUL.breakSpeed - 1, still) / full - 1) < 0.01, JSON.stringify(still));
  }
});

test('the whoosh glides its band down from 900 to 180 Hz', () => {
  const glides = [];
  const param = (name) => ({
    value: 0, cancelScheduledValues() {}, setValueAtTime(v) { this.from = v; }, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime(v, at) { if (name) glides.push([name, this.from, v, at]); },
  });
  const node = (extra) => ({ connect() {}, start() {}, stop() {}, ...extra });
  playRecipe({
    currentTime: 0, sampleRate: 8000,
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () => node({ frequency: param('band'), Q: param() }),
    createBufferSource: () => node({ playbackRate: param() }),
    createBuffer: (channels, length) => ({ sampleRate: 8000, getChannelData: () => new Float32Array(length) }),
  }, AUDIO_RECIPE_BY_ID.sfx_haul_whoosh, node(), { peakGain: 0.2 }, {});
  assert.deepEqual(glides, [['band', 900, 180, 0.38]]);
});
