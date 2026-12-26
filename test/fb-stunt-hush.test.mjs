// FB-082 — the best moment gets the room. A razor-rated massline release or a slingshot apex
// admits the capital-depth stunt hush (0.35 s attack, steep release). Clean-band releases get
// neither; one room per six seconds at most. No trauma, no particles, release-rating law
// untouched. Deterministic — seed 4242 is the ear fixture seed.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  audio,
  admitStuntHush,
  HUSH,
  STUNT_HUSH_GAP_MS,
} from '../src/audio/audioSystem.js';

const SEED = 4242;

function stuntState({ motionReduce = false } = {}) {
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 14, maxSpeed: 172.07,
  };
  return {
    playerId: player.id,
    tick: 120,
    simTime: 10,
    entities: new Map([[player.id, player]]),
    player: { tether: { active: false, targetId: null } },
    settings: { video: { fov: 50, motionReduce } },
    render: {},
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    input: { aimWorld: null },
  };
}

function audioHost(state) {
  const hushes = [];
  const played = [];
  const host = Object.create(audio);
  // A started razor voice resolves its overtone against rt.ctx (elementaryVoices
  // playRazorOvertone reads ctx.currentTime) — the stub play reports started, so the
  // host needs the ctx a live audio host always has once anything has played.
  host.rt = { ctx: { currentTime: 0 } };
  host.state = state;
  host.play = (id, opts = {}) => { played.push({ id, ...opts }); return { id }; };
  host._triggerHush = (input) => { hushes.push(input); };
  host._emitPresentationCaption = () => {};
  return { host, hushes, played };
}

test('admission is razor-release or apex only, one room per six seconds', () => {
  assert.equal(SEED, 4242);
  assert.equal(STUNT_HUSH_GAP_MS, 6000, 'one room per six seconds');
  // The two doors: a razor-rated release and the slingshot apex.
  assert.equal(admitStuntHush({ classification: 'razor' }).play, true);
  assert.equal(admitStuntHush({ apex: true }).play, true);
  assert.equal(admitStuntHush({ cueId: 'massline.slingshotApex' }).play, true);
  assert.equal(admitStuntHush({ classification: 'razor' }).kind, 'stunt');
  // The clean band — and every lesser band — gets the room shut.
  for (const band of ['clean', 'good', 'messy', '', null]) {
    assert.equal(admitStuntHush({ classification: band }).play, false,
      `a ${band} release must not hush`);
  }
  assert.equal(admitStuntHush({}).play, false);
  // The six-second limiter.
  assert.equal(admitStuntHush({ classification: 'razor', nowMs: 10000, lastMs: 7000 }).play, false);
  assert.equal(
    admitStuntHush({ classification: 'razor', nowMs: 10000, lastMs: 7000 }).reason, 'gap',
  );
  assert.equal(admitStuntHush({ classification: 'razor', nowMs: 13001, lastMs: 7000 }).play, true);
  // The apex and the razor share the one limiter — they are the same room, not two budgets.
  const afterRazor = admitStuntHush({ apex: true, nowMs: 11000, lastMs: 10000 });
  assert.equal(afterRazor.play, false, 'an apex cannot reopen the room a razor just took');
});

test('the stunt hush is capital-depth with the authored attack and a steep release', () => {
  assert.equal(HUSH.stunt.depth, HUSH.capital.depth, 'the room sinks to capital depth');
  assert.equal(HUSH.stunt.attackS, 0.35, 'the 0.35 s attack');
  assert.equal(HUSH.stunt.releaseS, 0.45, 'the steep return');
  assert.ok(HUSH.stunt.holdS > 0, 'the silence holds, it does not pass through');
});

test('a razor release hushes, and a clean release does not', () => {
  const state = stuntState();
  const { host, hushes } = audioHost(state);
  // deliberate: a rated release only reaches the audio layer with the flag set — a break or
  // lost target emits deliberate:false and is gated out before the voice resolves.
  host._onMasslineInstrument('release', { classification: 'razor', deliberate: true, pos: { x: 0, z: 0 } });
  assert.deepEqual(hushes.map((h) => h.kind), ['stunt'], 'the razor release takes the room');
  // A clean release gets no room.
  host._onMasslineInstrument('release', { classification: 'clean', deliberate: true, pos: { x: 0, z: 0 } });
  assert.equal(hushes.length, 1, 'a clean release adds no hush');
});

test('the slingshot apex takes the same room, and the six-second limiter holds', () => {
  const state = stuntState();
  const { host, hushes } = audioHost(state);
  host._onCue('massline.slingshotApex');
  assert.deepEqual(hushes.map((h) => h.kind), ['stunt'], 'the apex hushes');
  // A second apex three sim-seconds later hits the limiter — no hush.
  state.simTime += 3;
  state.tick += 180;
  host._onCue('massline.slingshotApex');
  assert.equal(hushes.length, 1, 'the second apex inside six seconds is refused');
  // Past the gap the room opens again.
  state.simTime += 4;
  state.tick = 480;
  host._onMasslineInstrument('release', { classification: 'razor', deliberate: true });
  assert.equal(hushes.length, 2, 'the room reopens after six seconds');
});

test('reduced motion does not silence the stunt hush', () => {
  // The admission belongs to the audio layer, which is motion-blind: the room still opens.
  const state = stuntState({ motionReduce: true });
  const { host, hushes } = audioHost(state);
  host._onMasslineInstrument('release', { classification: 'razor', deliberate: true });
  assert.equal(hushes.length, 1, 'the hush itself is kept under reduced motion');
});
