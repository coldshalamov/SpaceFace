// A boss turns the Foundry into a different room (fh2-look-world-boss-arena-entry-look). The owner is
// the pure state in src/render/arenaSets/foundryBossLook.js; the Foundry set feeds it the room's rows
// each frame and writes its answer into the hall's lamp tint and light dials. The set is driven for
// real here, on the shipped light bake, with a boss hull stamped by the sim's own `stampBoss`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { resolveLookMood } from '../src/data/lookMoods.js';
import { beginLookMood, currentLookMoodId, LOOK_POST_UNIFORMS, updateLook } from '../src/render/look.js';
import { FOUNDRY_BOSS_LOOK, createFoundryBossLook } from '../src/render/arenaSets/foundryBossLook.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { stampBoss } from '../src/systems/capitalBossRecord.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const DT = 1 / 60;
const near = (a, b, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;
const FURNACE_AMBER = 0xff7a30;

/** A hull as the sim stamps one: the ship factory's spec, then the one boss record. */
function bossHull(wave) {
  const hull = makeShipEntitySpec('ship_hornet', { pos: { x: 300, z: 0 }, factionId: 'faction_raider' });
  stampBoss(hull, { kind: 'swarm', name: 'IRON MAW', wave, mode: 'swarm' });
  return hull;
}

test('the hall enters on a boss, eases one way, and comes back with a 0.15 s white beat when it falls', () => {
  beginLookMood('foundry', 0);
  const foundry = resolveLookMood('foundry');
  const boss = resolveLookMood(FOUNDRY_BOSS_LOOK.mood);
  const look = createFoundryBossLook();

  // No boss: nothing moves, and the look owner is left asleep.
  assert.deepEqual(look.step(DT, 0, false, 1).lamp, [1, 1, 1]);
  assert.equal(updateLook(DT), false, 'no boss, no look transition');
  assert.equal(currentLookMoodId(), 'foundry');

  // A boss hull is in the hall on round 5: the mood changes at once and eases over 1.2 s.
  let out = look.step(DT, 1, true, 5);
  assert.equal(look.inHall, true);
  assert.equal(currentLookMoodId(), FOUNDRY_BOSS_LOOK.mood);
  assert.equal(LOOK_POST_UNIFORMS.uLookSaturation.value, foundry.post.saturation, 'the ease starts from the look showing');
  updateLook(DT);

  // Half way, the hall's light and the picture's grade are both half way: the same curve, each on
  // its own clock, both stepping DT as they do in ordinary play. (Each frame steps the hall, then
  // the look owner, as the renderer's frame does.)
  for (let i = 0; i < 35; i++) { out = look.step(DT, 1, true, 5); updateLook(DT); }
  assert.ok(near(out.house, 1 - (1 - FOUNDRY_BOSS_LOOK.houseGain) / 2), `house half way, got ${out.house}`);
  assert.ok(near(LOOK_POST_UNIFORMS.uLookSaturation.value, (foundry.post.saturation + boss.post.saturation) / 2),
    `saturation half way, got ${LOOK_POST_UNIFORMS.uLookSaturation.value}`);

  // The ease only ever goes one way, and lands on the authored numbers.
  let last = out.house;
  for (let i = 0; i < 36; i++) {
    out = look.step(DT, 1, true, 5); updateLook(DT);
    if (i < 35) assert.ok(out.house < last, 'the ease only ever goes one way');
    last = out.house;
  }
  assert.ok(near(out.house, FOUNDRY_BOSS_LOOK.houseGain));
  assert.deepEqual(out.lamp, [...FOUNDRY_BOSS_LOOK.lampAmber], 'the lamp set sits in furnace amber');
  assert.equal(LOOK_POST_UNIFORMS.uLookSaturation.value, boss.post.saturation);

  // While the boss lives the hall holds its mood. A sector look applied over it (a hall that mounts
  // applies its own mood a frame late) is put back with a short ease; the lamps never move.
  beginLookMood('foundry', 0);
  out = look.step(DT, 1, true, 5);
  assert.equal(currentLookMoodId(), FOUNDRY_BOSS_LOOK.mood, 'the hall takes its mood back');
  assert.deepEqual(out.lamp, [...FOUNDRY_BOSS_LOOK.lampAmber], 'the lamps never left furnace amber');
  assert.equal(updateLook(DT), true, 'eased back, not snapped');
  for (let i = 0; i < 40; i++) { out = look.step(DT, 1, true, 5); updateLook(DT); }
  assert.equal(LOOK_POST_UNIFORMS.uLookSaturation.value, boss.post.saturation);

  // The boss falls in its own round: white beat, then the hall comes back over 0.5 s.
  out = look.step(DT, 0, true, 5);
  assert.equal(look.inHall, false);
  assert.equal(currentLookMoodId(), 'foundry', 'the look before the boss returns');
  assert.deepEqual(out.lamp, [FOUNDRY_BOSS_LOOK.flashGain, FOUNDRY_BOSS_LOOK.flashGain, FOUNDRY_BOSS_LOOK.flashGain],
    'the beat is white, not amber');
  last = out.house;
  for (let i = 1; i <= 8; i++) {
    out = look.step(DT, 0, true, 5); updateLook(DT);
    assert.ok(out.lamp[0] > 1, `the beat holds at ${i * DT}s`);
  }
  for (let i = 9; i <= 31; i++) {
    out = look.step(DT, 0, true, 5); updateLook(DT);
    assert.ok(out.lamp.every(channel => channel <= 1), `the beat is over at ${i * DT}s`);
    assert.ok(out.house >= last, 'the restore only ever goes one way');
    last = out.house;
  }
  assert.deepEqual(out.lamp, [1, 1, 1]);
  assert.equal(out.house, 1);
  assert.equal(LOOK_POST_UNIFORMS.uLookSaturation.value, foundry.post.saturation);
  assert.equal(updateLook(DT), false, 'and the look owner is asleep again');

  // A boss that leaves because the run moved on (a restart opens on round 1) is no fall: no beat.
  for (let i = 0; i < 80; i++) look.step(DT, 1, true, 5);
  assert.equal(look.inHall, true);
  out = look.step(DT, 0, true, 1);
  assert.ok(out.lamp.every(channel => channel <= 1), 'a restart restores without the beat');
  assert.equal(currentLookMoodId(), 'foundry');

  // A champion's round ends its stage the moment it falls, so the run jumps ahead (round 3 to the
  // stage's last round) on that same frame. Still a fall, still the beat.
  for (let i = 0; i < 80; i++) look.step(DT, 1, true, 3);
  out = look.step(DT, 0, true, 5);
  assert.ok(out.lamp[0] > 1, 'a round that jumps ahead at the fall is still a fall');

  // The pilot's own death can end the round with the boss gone: nothing for the hall to celebrate.
  for (let i = 0; i < 80; i++) look.step(DT, 1, true, 5);
  out = look.step(DT, 0, false, 5);
  assert.ok(out.lamp.every(channel => channel <= 1), 'the pilot down: the hall comes back without the beat');
  assert.equal(currentLookMoodId(), 'foundry');

  // Reduced flash keeps the release and drops the beat.
  for (let i = 0; i < 80; i++) look.step(DT, 1, true, 5);
  out = look.step(DT, 0, true, 5, { flashReduce: true });
  assert.ok(out.lamp.every(channel => channel <= 1), 'reduced flash: no beat');
  assert.equal(currentLookMoodId(), 'foundry');

  // The hall leaving mid-round (the set is disposed) puts the picture back at once.
  for (let i = 0; i < 80; i++) look.step(DT, 1, true, 5);
  look.reset();
  assert.equal(currentLookMoodId(), 'foundry');
  assert.equal(updateLook(DT), false, 'snapped, not eased');
  assert.equal(look.inHall, false);
});

test('the Foundry set turns its lamps and its own light with the boss hulls in the room', async t => {
  // The hall loads its light from the shipped bake files only; serve them from disk.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const file = { '/assets/background/foundry-light-bake.json': 'foundry-light-bake.json',
      '/assets/background/foundry-light-bake.bin': 'foundry-light-bake.bin' }[url];
    if (!file) return new Response('', { status: 404 });
    return new Response(readFileSync(new URL(`../assets/background/${file}`, import.meta.url)));
  };
  t.after(() => { globalThis.fetch = originalFetch; beginLookMood('arcade', 0); });
  const scene = new THREE.Scene();
  const deck = new THREE.Texture();
  const geometry = new THREE.BoxGeometry(1, 0.6, 0.5);
  const material = new THREE.MeshStandardMaterial();
  const prop = { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] };
  const set = createFoundrySet(scene, {
    renderer: { initTexture() {} }, loadPart: async () => prop, loadDeckTexture: async () => deck,
  });
  t.after(() => { set.dispose(); geometry.dispose(); material.dispose(); });
  await set.ready;
  beginLookMood('foundry', 0);

  // The live cells, read through the real materials' shader hooks.
  const lens = name => {
    const shader = { ...THREE.ShaderLib.basic, uniforms: {} };
    set.root.getObjectByName(name).material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= foundryLampTint;/);
    return shader.uniforms.foundryLampTint;
  };
  const tint = lens('Foundry work-lamp lenses');
  assert.ok(['Foundry blast door lamps', 'Foundry bank marker lenses', 'Foundry press lamps']
    .every(name => lens(name) === tint), 'every lens material reads the one tint cell');
  const hallShader = { ...THREE.ShaderLib.standard, uniforms: {} };
  set.root.getObjectByName('Foundry steel plating').material.onBeforeCompile(hallShader);
  const house = hallShader.uniforms.foundryHousePulse;

  const player = makeShipEntitySpec('ship_hornet', { isPlayer: true, pos: { x: 0, z: 0 } });
  const boss = bossHull(5);
  let simTime = 0;
  const run = (entities, wave, frames, flashReduce = false) => {
    let last = null;
    for (let i = 0; i < frames; i++) {
      set.installBanks(entities, wave);
      set.frame(DT, null, { simTime, flashReduce });
      updateLook(DT);
      simTime += DT;
      last = { tint: tint.value.toArray(), house: house.value };
    }
    return last;
  };

  // Round 1, no boss: the hall is exactly itself.
  assert.deepEqual(run([player], 1, 90), { tint: [1, 1, 1], house: 1 });
  assert.equal(currentLookMoodId(), 'foundry');

  // Round 5, the boss in the hall: lamps amber, the floods at 0.6, the mood changed.
  const inBoss = run([player, boss], 5, 80);
  assert.deepEqual(inBoss.tint, FOUNDRY_BOSS_LOOK.lampAmber);
  assert.ok(near(inBoss.house, FOUNDRY_BOSS_LOOK.houseGain), `house ${inBoss.house}`);
  assert.equal(currentLookMoodId(), FOUNDRY_BOSS_LOOK.mood);

  // The boss dies in its round: the beat, then the hall as it was.
  boss.alive = false; // the mark every removal writes on a hull
  const beat = run([player, boss], 5, 1);
  assert.deepEqual(beat.tint, [FOUNDRY_BOSS_LOOK.flashGain, FOUNDRY_BOSS_LOOK.flashGain, FOUNDRY_BOSS_LOOK.flashGain]);
  const back = run([player, boss], 5, 40);
  assert.deepEqual(back, { tint: [1, 1, 1], house: 1 });
  assert.equal(currentLookMoodId(), 'foundry');
});

test('boss_hall is the Foundry with four moves: ambient 0.6, the key toward furnace amber, vignette x1.3, saturation +0.08', () => {
  const foundry = resolveLookMood('foundry');
  const boss = resolveLookMood(FOUNDRY_BOSS_LOOK.mood);
  const channels = hex => [hex >> 16 & 255, hex >> 8 & 255, hex & 255];
  const shop = channels(foundry.rig.keyHex);
  const key = channels(boss.rig.keyHex);
  const amber = channels(FURNACE_AMBER);
  assert.ok(near(boss.rig.ambientGain, foundry.rig.ambientGain * 0.6));
  assert.ok(near(boss.post.vignette, foundry.post.vignette * 1.3));
  assert.ok(near(boss.post.saturation, foundry.post.saturation + 0.08));
  key.forEach((channel, i) => assert.ok(channel <= shop[i] && channel >= amber[i], `key channel ${i} toward the amber`));
  assert.ok(key[1] < shop[1] && key[2] < shop[2], 'the key has left the shop white');
  // The lit side of a hull takes the same move: the rig is resolved per sector profile, so the
  // surface tint is where a key tint reaches the screen during the round.
  key.forEach((channel, i) => assert.ok(near(boss.surface.lightTint[i], foundry.surface.lightTint[i] * channel / shop[i], 0.02),
    `light tint channel ${i} carries the key`));
  // Reflections follow the hall lights, with cooler overhead steel and a hotter furnace below.
  assert.deepEqual(boss.surface.upperSky, [0.39, 0.60, 0.85]);
  assert.deepEqual(boss.surface.lowerSky, [1.29, 0.32, 0.094]);
  const moves = ['ambientGain', 'keyHex', 'vignette', 'saturation', 'lightTint', 'upperSky', 'lowerSky'];
  for (const block of ['surface', 'post', 'rig']) {
    for (const field of Object.keys(boss[block])) {
      if (!moves.includes(field)) assert.deepEqual(boss[block][field], foundry[block][field], `${block}.${field} is the Foundry's`);
    }
  }
});
