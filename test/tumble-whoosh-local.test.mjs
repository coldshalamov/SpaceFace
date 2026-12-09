// gate24: only a tumble the player caused or suffered whooshes, and it whooshes from the hull.
import assert from 'node:assert/strict';
import test from 'node:test';

import { playAuthoredVerbCue } from '../src/audio/combatVerbCues.js';
import { audio } from '../src/audio/audioSystem.js';
import { HITSTUN_IMPULSE_EVENT } from '../src/combat/impulseKernel.js';
import { createBus } from '../src/core/eventBus.js';
import { TABLE_HEARING_FAR_WU } from '../src/render/tabletopPolicy.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

function makeHost(victimPos = { x: 40, z: 0 }) {
  const played = [];
  const host = {
    rt: {},
    state: {
      playerId: 1,
      entities: new Map([
        [1, { id: 1, pos: { x: 0, z: 0 } }],
        [2, { id: 2, pos: victimPos }],
        [3, { id: 3, pos: { x: 10, z: 10 } }],
      ]),
    },
    _wallClockMs: () => 1000,
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
  };
  return { host, played };
}

// A real Web Audio boundary for the positional-cull proof: play() must run its production
// distance cull, so the context has to be genuinely 'running', not a stub that returns early.
function param() {
  return { value: 0, cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
}
function node() {
  return { gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {} };
}
function makeSoundingHost(victimPos) {
  const state = {
    tick: 1, simTime: 1, playerId: 1, player: { heat: 0 },
    settings: { accessibility: { captions: false }, audio: { muted: false } },
    entities: new Map([
      [1, { id: 1, pos: { x: 0, z: 0 }, rot: 0 }],
      [2, { id: 2, pos: victimPos, rot: 0 }],
    ]),
    entityList: [],
  };
  const host = Object.create(audio);
  host.init({ state, bus: createBus() });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createOscillator: node, createBiquadFilter: node,
    createStereoPanner: node, createWaveShaper: node, createBufferSource: node,
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { sampleRate, getChannelData(i) { return data[i]; } };
    }, close() { this.state = 'closed'; return Promise.resolve(); } };
  Object.assign(host.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(),
    ambientBus: node(), engineBus: node(), commsBus: node(), _samples: null });
  host._wallClockMs = () => 1000;
  return host;
}

// A real tetherGameplay share: entity 2 loses its helm and passes the tumble to entity 3 down
// their active rope. The attachment's controllerId/ownerId decide whose rope it is.
function shareTumble(controllerId) {
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, physicsBody: { mass: 20 } };
  const victim = { id: 2, alive: true, pos: { x: 0, z: 0 }, physicsBody: { mass: 20 } };
  const partner = { id: 3, alive: true, pos: { x: 10, z: 0 }, physicsBody: { mass: 20 } };
  const state = {
    mode: 'flight', tick: 9, simTime: 0.15, playerId: 1,
    entities: new Map([[1, player], [2, victim], [3, partner]]),
    entityList: [player, victim, partner],
    combat: {
      attachments: {
        byId: {
          att_share: {
            id: 'att_share', state: 'active', ownerId: 2, targetId: 3,
            ...(controllerId != null ? { controllerId } : {}),
          },
        },
      },
    },
  };
  const emitted = [];
  const bus = { emit(name, payload) { emitted.push({ name, payload }); }, on() { return () => {}; } };
  const system = Object.create(tetherGameplay);
  system.state = state;
  system.bus = bus;
  system.helpers = {
    combatPhysics: { getAttachmentTelemetry: () => ({ attachmentId: 'att_share', phase: 'loaded' }) },
  };
  system._shareHelmLoss({ victimId: 2, source: 'collision', deltaV: 40, dirX: 0, dirZ: 1 });
  const published = emitted.find(
    (event) => event.name === HITSTUN_IMPULSE_EVENT && event.payload.victimId === 3,
  ) || null;
  return published && published.payload;
}

test('a player-owned rope share whooshes', () => {
  const published = shareTumble(1);
  assert.ok(published, 'the share down the active rope is published');
  assert.equal(published.provenance.actorId, 1, 'the player controls this rope');
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', {
    victimId: published.victimId,
    attackerId: published.attackerId,
    source: published.source,
    provenance: published.provenance,
  });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipe, 'sfx_tumble_whoosh');
});

test('an NPC-owned rope share stays silent', () => {
  const published = shareTumble();
  assert.ok(published, 'the share down the active rope is published');
  assert.equal(published.provenance.actorId, 2, 'the rope belongs to the NPC owner');
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', {
    victimId: published.victimId,
    attackerId: published.attackerId,
    source: published.source,
    provenance: published.provenance,
  });
  assert.equal(played.length, 0);
});

test('an NPC-on-NPC tumble plays nothing', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 3, victimId: 2 });
  assert.equal(played.length, 0);
  playAuthoredVerbCue(host, 'combat:tumbled', {
    attackerId: 3, victimId: 2, provenance: { actorId: 4, tag: 'throw' },
  });
  assert.equal(played.length, 0, 'a provenance credited to another actor is not the player');
});

test('a player-caused tumble whooshes at the victim, not at the centre', () => {
  const { host, played } = makeHost({ x: 40, z: -7 });
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 1, victimId: 2 });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipe, 'sfx_tumble_whoosh');
  assert.deepEqual(played[0].opts.position, { x: 40, z: -7 });
});

test('a tumble the player suffers also whooshes', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 2, victimId: 1 });
  assert.equal(played.length, 1);
});

test('a player-caused tumble past the hearing edge is culled by the positional play', () => {
  const far = { x: TABLE_HEARING_FAR_WU + 50, z: 0 };
  const farHost = makeSoundingHost(far);
  try {
    const before = farHost.rt.voices.length;
    const result = playAuthoredVerbCue(farHost, 'combat:tumbled', { attackerId: 1, victimId: 2 });
    assert.equal(result, null, 'a far hull reaches D_FAR in the real play() and is culled');
    assert.equal(farHost.rt.voices.length, before, 'the cull mints no voice');
  } finally {
    farHost.destroy();
  }
  // Control: the same hull near the player gets past that cull and becomes a real voice.
  const nearHost = makeSoundingHost({ x: 40, z: 0 });
  try {
    const result = playAuthoredVerbCue(nearHost, 'combat:tumbled', { attackerId: 1, victimId: 2 });
    assert.ok(result, 'the near hull gets past the D_FAR cull');
    assert.ok(nearHost.rt.voices.includes(result), 'the near voice is in the real voice pool');
  } finally {
    nearHost.destroy();
  }
});

test('a rope-whip tumble the player caused whooshes even though the swung mass is the striker', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', {
    attackerId: 3, victimId: 2, source: 'rope_whip',
  });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipe, 'sfx_tumble_whoosh');
});

test('a collision tumble credited to the player by impulse provenance whooshes', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', {
    attackerId: 3, victimId: 2, source: 'collision',
    provenance: { actorId: 1, tag: 'throw' },
  });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipe, 'sfx_tumble_whoosh');
});
