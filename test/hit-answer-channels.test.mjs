// PQ-210.04 — every default-kit hit answers on four channels within 100 ms of contact.
//
// Crucible seed 4242 default kit (ricochet_runner, src/data/combatLabSetups.js):
//   ship_hornet + wpn_autocannon_m (slot 0) + wpn_concussion_cannon_m (slot 1).
//
// The test wires the REAL render/audio systems (feel, vfx, audio) onto the same bus as the real
// damage router, then publishes the same two receipts production publishes per contact —
// projectile:hit (physics) and combat:damage (router) — inside one synchronous emit. "Within
// 100 ms" is proven structurally: every channel answers in the same tick because each handler is
// a synchronous bus subscriber:
//   beat       — feel's combat:damage handler. del-feel-zombie: a hit answers the CAMERA with
//                nothing at all — the player's own shot and a hit on the player both leave
//                trauma, kicks, holds and the FOV envelope untouched. What still answers for the
//                struck body is light, sound, mass; the word DESTROYED is floatingText's.
//                Presentation only — no channel ever writes the world clock.
//   light      — vfx's projectile:hit handler -> _onProjectileHit -> WeaponVfxPresenter.handleHit
//                -> WeaponLightPool.spawn.
//   mass       — routeDamage -> helpers.combatPhysics.applyImpulse + combat:hitstunImpulse.
//   sound      — audio's combat:damage/projectile:hit handlers -> play() cue request, reachable
//                because the default profile is unmuted (AUDIO_DEFAULT_MUTE_VERSION 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { buildWeaponDamagePacket } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { feel } from '../src/render/feel.js';
import { vfx } from '../src/render/vfx.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
class HeadlightPool { constructor() { this.slots = []; } dispose() {} }
import { audio, AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';

const DEFAULT_KIT = [
  { id: 'wpn_autocannon_m' },        // rof 4 — rhythmic tick by authored design
  { id: 'wpn_concussion_cannon_m' }, // rof 1, impulse 1400 — a heavy single-shot
];

const MAX_ANSWER_TICKS = Math.ceil(0.1 * 60); // 100 ms at the 60 Hz fixed step

function weaponDef(id) {
  const def = WEAPONS.find((entry) => entry.id === id);
  assert.ok(def, `default-kit weapon ${id} must exist in the shipped catalog`);
  return def;
}

// feel.init mounts DOM garnish (vignette/speed-lines); a headless stub is enough — the bus
// subscriptions and the timeEffects sink under test are real.
function installDomStub() {
  const prior = globalThis.document;
  const el = () => ({
    id: '', className: '', style: {}, isConnected: true,
    appendChild: (c) => c, getContext: () => null,
    addEventListener() {}, removeEventListener() {}, remove() {}, setAttribute() {},
  });
  globalThis.document = {
    getElementById: () => null,
    createElement: () => el(),
    head: el(),
    body: el(),
  };
  return () => {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  };
}

function boot() {
  const state = createGameState(4242);
  state.mode = 'flight';
  const bus = createBus();
  const playerId = state.playerId;
  const player = {
    id: playerId, type: 'ship', alive: true, team: 0, mass: 18,
    hull: 200, hullMax: 200, shield: 80, shieldMax: 80, armorHp: 40, armorMax: 40,
    radius: 8, pos: { x: 0, z: 0 }, rot: 0,
  };
  const target = {
    id: 'pq210-target', type: 'ship', alive: true, team: 1, mass: 9,
    hull: 400, hullMax: 400, shield: 60, shieldMax: 60, armorHp: 80, armorMax: 80,
    radius: 6, pos: { x: 40, z: 0 }, rot: Math.PI,
  };
  state.entities.set(playerId, player);
  state.entities.set(target.id, target);
  // FX-37 (9c29b716a2): the presenter seats impacts on the target's mesh anchor.
  state.render.meshes = new Map([[playerId, new THREE.Object3D()], [target.id, new THREE.Object3D()]]);

  const impulses = [];
  const router = createDamageRouter({
    state,
    catalog: createCombatCatalog(),
    bus,
    helpers: {
      combatPhysics: {
        applyImpulse(request) {
          impulses.push({ ...request, tick: state.tick });
          return true;
        },
      },
    },
  }, { schedule: () => {} });

  return { state, bus, router, player, target, impulses };
}

// The real systems init'd against the real bus — the subscriptions themselves are under test.
// Returns restore() plus the observation spies.
function wireLiveChannels(state, bus) {
  const restoreDom = installDomStub();
  state.render.scene = new THREE.Scene(); // lets vfx._initPools build the real light pool/presenter
  // Event lights come from the shared Nocturne pool; a scene with no runtime admits none. Mount the
  // real runtime (as pro-powers-light does) and record its light requests.
  const lightRequests = [];
  const headlights = new HeadlightPool(state.render.scene);
  const nocturne = new NocturneRuntime({ scene: state.render.scene, renderer: { shadowMap: { enabled: false }, toneMappingExposure: 1 }, state, headlights });
  const requestLight = nocturne.requestLight.bind(nocturne);
  nocturne.requestLight = (request) => { lightRequests.push(request); return requestLight(request); };
  feel.init({ state, bus });
  vfx.init({ state, bus, helpers: {} });
  audio.init({ state, bus, helpers: {} });

  const played = [];
  const originalPlay = audio.play;
  audio.play = (cueId, opts) => { played.push({ cueId, opts }); return { id: cueId }; };

  // The camera controller is the beat channel's observable sink: after del-feel-zombie the
  // recording must stay EMPTY — feel asks the camera for nothing on any contact.
  const camera = { kicks: [], holds: [], traumas: [] };
  const priorCameraCtrl = state.render.cameraCtrl;
  state.render.cameraCtrl = {
    impactKick: (dirX, dirZ, magnitude) => camera.kicks.push({ dirX, dirZ, magnitude }),
    hold: (seconds) => { camera.holds.push(seconds); return true; },
    addTrauma: (value) => camera.traumas.push(value),
  };

  return {
    played,
    camera,
    lightRequests,
    restore() {
      nocturne.dispose();
      headlights.dispose();
      state.render.cameraCtrl = priorCameraCtrl;
      audio.play = originalPlay;
      audio.state = null;
      audio.rt = null;
      audio.bus = null;
      // The pool never decays without update(); the next test must build its own presenter
      // against its own scene rather than reuse slots still live from this contact.
      if (vfx._weaponPresenter) {
        vfx._weaponPresenter.dispose();
        vfx._weaponPresenter = null;
      }
      restoreDom();
    },
  };
}

test('default-kit packets carry the mass channel under the production profile', () => {
  // R5 Thump retune 2026-11-20: the concussion M wallops (920 → 1400) and the heavy autocannon
  // slug doubles (48 → 96; one slug stays sub-stun on a Wasp, see TUMBLE-READ-1 in data/weapons).
  const AUTHORED_IMPULSE = { wpn_autocannon_m: 96, wpn_concussion_cannon_m: 1400 };
  for (const { id } of DEFAULT_KIT) {
    const def = weaponDef(id);
    assert.equal(def.impulsePerHit, AUTHORED_IMPULSE[id],
      `${id}: authored impulsePerHit drifted — the mass channel's magnitude is authored, not tuned here`);
    const packet = buildWeaponDamagePacket({ defId: id }, def, def.dmg, def.damageType, { x: 40, z: 0 });
    assert.equal(packet.impulse && packet.impulse.magnitude, def.impulsePerHit,
      `${id}: the authored impulse must ride the packet at full strength (weaponImpulseConsequences on)`);
    assert.equal(packet.source.weaponId, id);
  }
});

for (const { id } of DEFAULT_KIT) {
  test(`${id}: one contact answers light + mass + sound on the same tick, and the camera gets nothing`, () => {
    const { state, bus, router, player, target, impulses } = boot();
    const { damage, hitstun } = { damage: [], hitstun: [] };
    bus.on('combat:damage', (p) => damage.push(p));
    bus.on('combat:hitstunImpulse', (p) => hitstun.push(p));
    const def = weaponDef(id);

    const live = wireLiveChannels(state, bus);
    try {
      // FX-37 (9c29b716a2): contacts seat on the material actually hit — a shield-only
      // tick answers on the shield flare, not the presenter light pool. Use a hull contact.
      target.shield = 0; target.armorHp = 0;
      const hitPos = { x: target.pos.x - target.radius, z: target.pos.z };

      // Contact, exactly as physics publishes it: the hit receipt first …
      const lightsBefore = vfx._weaponPresenter ? vfx._weaponPresenter.lights.live : 0;
      bus.emit('projectile:hit', {
        weaponId: id,
        targetId: target.id,
        pos: hitPos,
        normal: { x: -1, z: 0 },
        approach: { x: 1, z: 0 },
        projectileVelocity: { x: 300, z: 0 },
        targetVelocity: { x: 0, z: 0 },
        damage: def.dmg,
      });

      // … and the real hit packet routes combat:damage inside the same tick.
      const packet = buildWeaponDamagePacket(
        { defId: id }, def, def.dmg, def.damageType, hitPos,
      );
      const result = router({
        attackerId: player.id,
        targetId: target.id,
        packet,
        origin: { kind: 'weapon', id, weaponId: id },
      });
      assert.equal(result.ok, true, `${id}: the real router must accept the hit`);
      const contactTick = state.tick;

      const receipt = damage.find((p) => p.weaponId === id && p.targetId === target.id);
      assert.ok(receipt, `${id}: combat:damage must publish with the weapon id on it`);

      // Mass: physics authority received the impulse and the hitstun receipt published — same tick.
      const applied = impulses.find((req) => req.entityId === target.id);
      assert.ok(applied, `${id}: combatPhysics.applyImpulse must fire`);
      assert.ok(Math.hypot(applied.impulse.x, applied.impulse.z) > 0, `${id}: impulse is nonzero`);
      assert.ok(contactTick - applied.tick <= MAX_ANSWER_TICKS,
        `${id}: mass answered ${contactTick - applied.tick} ticks after contact (<= ${MAX_ANSWER_TICKS})`);
      const stun = hitstun.find((p) => p.victimId === target.id);
      assert.ok(stun && stun.deltaV > 0, `${id}: combat:hitstunImpulse must publish a real deltaV`);
      assert.ok(contactTick - stun.tick <= MAX_ANSWER_TICKS,
        `${id}: hitstun receipt ${contactTick - stun.tick} ticks after contact`);

      // Beat: feel's own combat:damage subscription answered the PLAYER-CAUSED contact with
      // nothing at all — del-feel-zombie deleted the directional weapon kick, its hold, trauma
      // and beat windows. The struck body answers through light, sound and mass instead.
      assert.deepEqual(live.camera.traumas, [],
        `${id}: a player-caused contact must add no screen shake`);
      assert.deepEqual(live.camera.kicks, [],
        `${id}: del-feel-zombie deleted the weapon-impact kick — the camera gets no kick`);
      assert.deepEqual(live.camera.holds, [],
        `${id}: and no camera hold`);
      assert.equal(feel._fovPunch, 0,
        `${id}: a player-caused contact must not punch the FOV envelope`);

      // Light: vfx's own projectile:hit subscription admitted an event light.
      assert.ok(vfx._weaponPresenter, 'vfx must have built the weapon presenter');
      assert.ok(vfx._weaponPresenter.lights.live > lightsBefore && live.lightRequests.length > 0,
        `${id}: the contact must request a light from the shared Nocturne pool`);

      // Sound: audio's own combat:damage subscription issued a cue request, and the shipped
      // default profile is unmuted — muted === false is the whole gate.
      assert.equal(audio._isMuted(), false,
        'the shipped default profile must be unmuted for action audio');
      const hitShield = target.shield > 0;
      const wanted = hitShield ? 'sfx.shieldHit' : 'sfx.hullHit';
      assert.ok(AUDIO_RECIPE_BY_ID[wanted],
        `${id}: the requested cue ${wanted} must exist in the recipe map real play() consults`);
      assert.ok(live.played.some((entry) => entry.cueId === wanted),
        `${id}: combat:damage must request the layer-matched cue ${wanted} (got ${live.played.map((e) => e.cueId).join(', ') || 'nothing'})`);
    } finally {
      live.restore();
    }
  });
}

for (const { id } of DEFAULT_KIT) {
  test(`${id}: a hit ON the player lands with no camera answer either`, () => {
    const { state, bus, router, player, target } = boot();
    const def = weaponDef(id);
    const live = wireLiveChannels(state, bus);
    try {
      const result = router({
        attackerId: target.id,
        targetId: player.id,
        packet: buildWeaponDamagePacket({ defId: id }, def, def.dmg, def.damageType, { x: 0, z: 0 }),
        origin: { kind: 'weapon', id, weaponId: id },
      });
      assert.equal(result.ok, true, `${id}: the real router must accept the hit on the player`);
      assert.equal(feel._fovPunch, 0,
        `${id}: HARMONY-FIX 5 - getting hit never punches the FOV`);
      assert.deepEqual(live.camera.kicks, [],
        `${id}: the directional weapon kick belongs to the player's own shot, not to getting hit`);
      assert.deepEqual(live.camera.traumas, [],
        `${id}: del-feel-zombie — no trauma call on a hit`);
      assert.deepEqual(live.camera.holds, [],
        `${id}: and no hold`);
    } finally {
      live.restore();
    }
  });
}

test('armor and hull contacts request their own layer-matched cues', async () => {
  const { state, bus, router, player, target } = boot();
  const damage = [];
  bus.on('combat:damage', (p) => damage.push(p));
  const def = weaponDef('wpn_concussion_cannon_m');
  const live = wireLiveChannels(state, bus);
  const fire = () => {
    router({
      attackerId: player.id,
      targetId: target.id,
      packet: buildWeaponDamagePacket({ defId: def.id }, def, def.dmg, def.damageType, { x: 34, z: 0 }),
      origin: { kind: 'weapon', id: def.id, weaponId: def.id },
    });
    return damage[damage.length - 1] || null;
  };
  try {
    target.shield = 0;
    target.armorHp = 80;
    const armorHit = fire();
    assert.ok(armorHit && armorHit.armorHit, 'armor layer must be the one struck');
    assert.ok(live.played.some((e) => e.cueId === 'sfx.armorHit'),
      'the armor contact must request sfx.armorHit through the real subscription');

    const before = live.played.length;
    // 817e56ffc1: one voice per hit contact — a same-weapon repeat inside 50 ms is deduped.
    await new Promise((resolve) => setTimeout(resolve, 60));
    target.armorHp = 0;
    const hullHit = fire();
    assert.ok(hullHit && hullHit.hullHit, 'hull layer must be the one struck');
    assert.ok(live.played.slice(before).some((e) => e.cueId === 'sfx.hullHit'),
      'the hull contact must request sfx.hullHit through the real subscription');
  } finally {
    live.restore();
  }
});
