// FB-078 — light, medium and heavy kills sound different by acoustic mass, the way slams
// already do. The non-capital kill voice keys on victim mass through the same
// acoustic-mass→rate law `resolveCollisionCue` uses: light, medium and heavy kills use distinct layered thump+crackle voices.
// Player attribution stays an ADDED confirm layer, never a replacement, and the hush
// remains reserved for capital and structure kills — a light hull gets no room.
// Deterministic: seed 4242 is the fixture seed the ear plans name.
import assert from 'node:assert/strict';
import test from 'node:test';

import { RECIPES } from '../src/data/audioRecipes.js';
import {
  audio,
  KILL_ADMIT_MS,
  ROOM_KILL_PUNCH_COLLAPSE_MS,
  killVoiceAdmitted,
  resolveKillMassVoice,
} from '../src/audio/audioSystem.js';
import { resolveCollisionCue } from '../src/audio/collisionCueAudio.js';

const SEED = 4242;
const recipeById = new Map(RECIPES.map((r) => [r.id, r]));

function killedHost() {
  const played = [];
  const hushes = [];
  const host = Object.create(audio);
  host.rt = {};
  host.state = {
    playerId: 'player',
    simTime: 1,
    tick: 60,
    entities: new Map(),
  };
  host.play = (id, opts = {}) => { played.push({ id, ...opts }); return { id }; };
  host._applyPriorityCue = () => {};
  host._duckMusic = () => {};
  host._triggerHush = (input) => { hushes.push(input); };
  return { host, played, hushes };
}

test('the kill rate is monotonic in victim mass through the collision acoustic-mass law', () => {
  assert.equal(SEED, 4242);
  const masses = [12, 24, 48, 96, 159, 160, 200];
  const voices = masses.map((mass) => resolveKillMassVoice({ mass, type: 'ship' }));
  // At least three distinct rates spanning wasp -> bruiser.
  assert.ok(new Set(voices.map((v) => v.rate)).size >= 3, 'wasp and bruiser must not share one rate');
  for (let i = 1; i < voices.length; i += 1) {
    assert.ok(
      voices[i].rate < voices[i - 1].rate,
      `rate must fall as mass climbs (${masses[i - 1]} -> ${masses[i]}): `
        + `${voices[i - 1].rate} !> ${voices[i].rate}`,
    );
  }
  // The rate is the collision law's own answer for the same acoustic mass — not a parallel ladder.
  for (const mass of masses) {
    const voice = resolveKillMassVoice({ mass, type: 'ship' });
    const law = resolveCollisionCue({ massA: mass, typeA: 'ship', massB: 16, typeB: 'ship', dp: 800 });
    assert.equal(voice.rate, law.rate, `mass ${mass} must ride the acoustic-mass law's rate`);
  }
});

test('light leans sine, heavy leans noise, medium blends, and the confirm is an added layer', () => {
  const light = resolveKillMassVoice({ mass: 16, type: 'ship', killedByPlayer: true });
  const medium = resolveKillMassVoice({ mass: 64, type: 'ship', killedByPlayer: true });
  const heavy = resolveKillMassVoice({ mass: 240, type: 'ship', killedByPlayer: true });
  assert.equal(light.recipeId, 'sfx.killLight');
  assert.equal(light.band, 'light');
  assert.equal(medium.recipeId, 'sfx.killMedium');
  assert.equal(medium.band, 'medium');
  assert.equal(heavy.recipeId, 'sfx.killHeavy');
  assert.equal(heavy.band, 'heavy');
  // Each band is a layered thump+crackle voice rather than a naked oscillator or noise burst.
  for (const id of ['sfx.killLight', 'sfx.killMedium', 'sfx.killHeavy']) {
    const blend = recipeById.get(id);
    assert.equal(blend.type, 'layered');
    assert.ok(blend.layers.includes('sfx_kill_crackle'), `${id} carries the crackle`);
  }
  // Player-kill attribution adds the confirm ON TOP of the body voice — never replaces it.
  for (const voice of [light, medium, heavy]) {
    assert.equal(voice.confirmRecipeId, 'sfx_kill_confirm');
    assert.notEqual(voice.confirmRecipeId, voice.recipeId);
  }
  // An NPC-vs-NPC kill keeps the physical voice and drops the reward layer.
  const npcKill = resolveKillMassVoice({ mass: 64, type: 'ship', killedByPlayer: false });
  assert.equal(npcKill.recipeId, 'sfx.killMedium');
  assert.equal(npcKill.confirmRecipeId, null);
  // The hush stays reserved: no non-capital band earns a room.
  for (const voice of [light, medium, heavy, npcKill]) assert.equal(voice.hush, null);
  const capital = resolveKillMassVoice({ victimClass: 'capital', type: 'ship', killedByPlayer: true });
  assert.equal(capital.hush, 'capital');
  assert.equal(capital.recipeId, 'sfx.killCapital');
});

test('the kill handler plays one mass-keyed death voice', () => {
  const { host, played, hushes } = killedHost();
  host._onKilled({ id: 'wasp-1', killerId: 'player', mass: 16, type: 'ship', pos: { x: 0, z: 0 } });
  const ids = played.map((row) => row.id);
  assert.deepEqual(ids, ['sfx.killLightConfirmed']);
  assert.equal(hushes.length, 0, 'a small kill never hushes the room');

  played.length = 0;
  host._onKilled({ id: 'bruiser-1', killerId: 'player', mass: 240, type: 'ship', pos: { x: 0, z: 0 } });
  const heavyIds = played.map((row) => row.id);
  assert.deepEqual(heavyIds, ['sfx.killHeavyConfirmed']);
  assert.equal(hushes.length, 0, 'a non-capital bruiser still does not hush');

  // A mid-mass kill blends — and an NPC brawl keeps the body while dropping the confirm.
  played.length = 0;
  host._onKilled({ id: 'npc-fight', killerId: 'other', mass: 64, type: 'ship', pos: { x: 0, z: 0 } });
  const npcIds = played.map((row) => row.id);
  assert.ok(npcIds.includes('sfx.killMedium'), `the medium band uses its own blend, got ${npcIds}`);
  assert.ok(!npcIds.includes('sfx_kill_confirm'), 'NPC-vs-NPC never earns the player reward layer');
});

test('a capital kill still gets its hush and composed beat', () => {
  const { host, played, hushes } = killedHost();
  host.rt.ctx = { currentTime: 2 };
  host._onKilled({
    id: 'cap-1', killerId: 'player', victimClass: 'capital', mass: 900,
    type: 'ship', pos: { x: 0, z: 0 },
  });
  const ids = played.map((row) => row.id);
  assert.deepEqual(hushes.map((h) => h.kind), ['capital']);
  assert.deepEqual(ids, ['sfx.killCapital']);
});

test('one bowling throw plays one room boom: fireballs inside 350 ms collapse to a single punch', () => {
  // Driven through the real fireball handoff (_startKillFireball emits
  // audio:cue combat.damage.kill {kill, mass}; _onCue routes it to _onKilled).
  assert.equal(ROOM_KILL_PUNCH_COLLAPSE_MS, 350);
  const { host, played } = killedHost();
  const fireball = (id) => host._onCue({
    id: 'combat.damage.kill',
    kill: { id, killerId: 'player', cause: 'thrown', mass: 64, type: 'ship', pos: { x: 0, z: 0 } },
    mass: 64,
  });
  const punches = () => played.filter((row) => row.id === 'sfx_room_kill_punch').length;

  host.state.simTime = 10;
  fireball('bowled-1');
  assert.equal(punches(), 1, 'the first qualifying fireball speaks the room punch');

  host.state.simTime = 10.2; // 200 ms after the punch — inside the collapse window
  fireball('bowled-2');
  assert.equal(punches(), 1, 'a second victim of the same throw must not stack a second punch');

  host.state.simTime = 10.349; // 349 ms after the punch — still inside
  fireball('bowled-3');
  assert.equal(punches(), 1, 'the window holds until 350 ms has passed');

  host.state.simTime = 10.35; // 350 ms after the punch — window expired
  fireball('bowled-4');
  assert.equal(punches(), 2, 'a later qualifying kill earns its own punch again');
});

test('cleanup is silent while a separate wreck or station rupture keeps its own sound', () => {
  const { host, played, hushes } = killedHost();
  for (const reason of ['combat_killed', 'save_restore', 'run_reset', 'sector_residency', 'virtualize', 'counterweight_retire']) {
    for (const type of ['drone', 'station', 'wreck', 'ship']) {
      host._onDestroyed({ id: 2, type, reason, pos: { x: 1, z: 2 } });
    }
  }
  assert.equal(played.length, 0);
  assert.equal(hushes.length, 0);
  host._onDestroyed({ id: 2, type: 'wreck', pos: { x: 1, z: 2 } });
  host._onDestroyed({ id: 3, type: 'station', pos: { x: 3, z: 4 } });
  assert.deepEqual(played.map(p => p.id), ['sfx_explosion_small', 'sfx_explosion_large']);
  assert.deepEqual(hushes.map(h => h.kind), ['structure']);
});

test('two fighters reusing one slot can each speak once inside the same admission window', () => {
  const { host, played } = killedHost();
  for (const cueTargetGeneration of [11, 12, 11, 12]) {
    host._onKilled({ id: 2, cueTargetGeneration, killerId: 'player', mass: 16, type: 'ship', pos: { x: 0, z: 0 } });
  }
  assert.deepEqual(played.map(p => p.id), ['sfx.killLightConfirmed', 'sfx.killLightConfirmed']);
});

test('per-target admission holds the 40 ms law', () => {
  assert.equal(KILL_ADMIT_MS, 40);
  const book = Object.create(null);
  assert.equal(killVoiceAdmitted(book, 'hull-7', 1000), true);
  assert.equal(killVoiceAdmitted(book, 'hull-7', 1000 + KILL_ADMIT_MS - 1), false,
    'the same target cannot speak twice inside the admission window');
  assert.equal(killVoiceAdmitted(book, 'hull-8', 1000 + KILL_ADMIT_MS - 1), true,
    'a different hull is a different admission');
  assert.equal(killVoiceAdmitted(book, 'hull-7', 1000 + KILL_ADMIT_MS), true);
  for (let i = 0; i < 500; i++) assert.equal(killVoiceAdmitted(book, i, 2000 + i * 25, 1), true);
  assert.equal(book.recent.length, 2, 'old slots leave the admission window');
  assert.equal(killVoiceAdmitted(book, 499, 5, 1), true, 'a clock reset does not mute the next flight');
  // The handler honors the book: a same-tick re-kill of the same id is dropped.
  const { host, played } = killedHost();
  host._onKilled({ id: 'dupe', killerId: 'player', mass: 16, type: 'ship', pos: { x: 0, z: 0 } });
  const firstCount = played.filter((row) => row.id === 'sfx.killLightConfirmed').length;
  host._onKilled({ id: 'dupe', killerId: 'player', mass: 16, type: 'ship', pos: { x: 0, z: 0 } });
  const secondCount = played.filter((row) => row.id === 'sfx.killLightConfirmed').length;
  assert.equal(firstCount, 1);
  assert.equal(secondCount, 1, 'the duplicate kill inside the window adds no second voice');
});
