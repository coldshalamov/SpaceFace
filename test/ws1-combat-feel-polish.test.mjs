import test from 'node:test';
import assert from 'node:assert/strict';

// WS1 — combat feel polish: wounded-ship animation gate, pack_call surfacing, pierce
// visibility data, forged hero-form weapon signatures.

import { damageStateFor, isAnimatedDamageState } from '../src/render/ships/shipDamage.js';
import { targetConditionReadout } from '../src/ui/targetCondition.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { swarmForgeTraits, swarmForgePierceRank, SWARM_FORGE_HERO_FORMS } from '../src/data/swarmMods.js';
import { BOLT_HUE_COOL, BOLT_HUE_WARM, flightColorsForEntity, resolveWeaponRecipe } from '../src/render/weapons/recipes.js';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, normalizeDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { compileAttackSpec, mergeWeaponView } from '../src/combat/attackSpec.js';
import { ATTACK_TRAIT_BY_ID } from '../src/data/attackTraits.js';

test('damage state: the one body ladder drives the named states — smoke tier is damaged, sparks+fire critical', () => {
  // New rule (fh2 damage-stages fold): named states derive from bodyDamageTier (60/30/10 %) —
  // clean operational, smoke damaged, sparks+fire critical, <=0 destruction. The old
  // 75/50/25/5 table (incl. the visually-empty 'stressed') is deleted.
  assert.equal(damageStateFor(0.61), 'operational');
  assert.equal(damageStateFor(0.60), 'damaged', '60% enters the smoke tier = damaged');
  assert.equal(damageStateFor(0.31), 'damaged');
  assert.equal(damageStateFor(0.30), 'critical', '30% enters the sparks tier = critical');
  assert.equal(damageStateFor(0.24), 'critical');
  assert.equal(damageStateFor(0.11), 'critical', 'the sparks band is the critical body state');
  assert.equal(damageStateFor(0.10), 'critical', 'the fire tier stays critical');
  assert.equal(damageStateFor(0.0), 'destruction');
  const ship = (frac) => ({ hull: frac * 100, hullMax: 100 });
  assert.equal(isAnimatedDamageState(ship(0.2)), true, 'critical flicker clocks every frame');
  assert.equal(isAnimatedDamageState(ship(0.4)), true, 'damaged flicker clocks every frame');
  assert.equal(isAnimatedDamageState(ship(0.6)), true, 'the smoke tier flickers lamps every frame');
  assert.equal(isAnimatedDamageState(ship(0.61)), false, 'operational is a static presentation');
  assert.equal(isAnimatedDamageState(ship(0.9)), false, 'operational pays zero per-frame work');
  assert.equal(isAnimatedDamageState(ship(0.0)), false, 'a dead hull is the death path, not flicker');
});

function readoutState() {
  return { simTime: 10, tick: 600, combat: { entities: {} } };
}

test('target panel: CALLING PACK / HULL CRITICAL / SHIELD DOWN surface as standing hull facts', () => {
  const state = readoutState();
  const caller = { id: 5, type: 'ship', hull: 80, hullMax: 100, data: { packCallUntil: 12 } };
  const out = targetConditionReadout(state, caller);
  assert.equal(out.packCall, true);
  assert.match(out.text, /CALLING PACK/);
  const expired = targetConditionReadout(state, { ...caller, data: { packCallUntil: 9 } });
  assert.equal(expired, null, 'the call banner clears once the reinforcement lead passes');

  const critical = targetConditionReadout(state, { id: 6, type: 'ship', hull: 20, hullMax: 100, data: {} });
  assert.equal(critical.hullCritical, true);
  assert.match(critical.text, /HULL CRITICAL/);
  const notCritical = targetConditionReadout(state, { id: 7, type: 'ship', hull: 31, hullMax: 100, data: {} });
  assert.equal(notCritical, null, '31% is the smoke tier — the panel critical band opens at the 30% sparks tier');
  const atBand = targetConditionReadout(state, { id: 7, type: 'ship', hull: 30, hullMax: 100, data: {} });
  assert.equal(atBand.hullCritical, true, '30% enters the sparks/critical band on panel and hull alike');

  const broken = targetConditionReadout(state, { id: 8, type: 'ship', hull: 90, hullMax: 100, shield: 0, shieldMax: 40, data: {} });
  assert.equal(broken.shieldDown, true);
  assert.match(broken.text, /SHIELD DOWN/);
  const unshielded = targetConditionReadout(state, { id: 9, type: 'ship', hull: 90, hullMax: 100, shield: 0, shieldMax: 0, data: {} });
  assert.equal(unshielded, null, 'unshielded hulls never print SHIELD DOWN');
  const regenerating = targetConditionReadout(state, { id: 10, type: 'ship', hull: 90, hullMax: 100, shield: 5, shieldMax: 40, data: {} });
  assert.equal(regenerating, null, 'the banner clears the moment the bubble regenerates');
});

test('pack call horn recipe is registered with the tanh distortion contract', () => {
  const recipe = RECIPES.find((r) => r && r.id === 'sfx_pack_call_horn');
  assert.ok(recipe, 'sfx_pack_call_horn exists');
  if (Number.isFinite(recipe.distortionAmount) && recipe.distortionAmount > 0) {
    assert.equal(recipe.distortionCurve, 'tanh');
  }
});

test('all six forged hero forms carry their bespoke deterministic traits', () => {
  const wrecking = swarmForgeTraits('wpn_concussion_cannon_m');
  assert.equal(wrecking.forgedStyle, 'wrecking_ball');
  assert.equal(wrecking.impulseMult, 1.55);
  assert.equal(swarmForgePierceRank('wpn_concussion_cannon_m'), 2);

  const pinball = swarmForgeTraits('wpn_bank_stream_m');
  assert.equal(pinball.extraBounces, 2);
  assert.equal(pinball.forgedStyle, 'pinball');

  const skewer = swarmForgeTraits('wpn_railgun_m');
  assert.equal(skewer.speedMult, 1.25);
  assert.equal(swarmForgePierceRank('wpn_railgun_m'), 3);

  const sunlance = swarmForgeTraits('wpn_heavy_beam_l');
  assert.equal(sunlance.beamWidthMult, 1.35);
  assert.equal(sunlance.shieldBurnBonus, 0.25);

  const saw = swarmForgeTraits('wpn_disc_launcher_m');
  assert.equal(saw.extraBounces, 2);
  assert.equal(swarmForgePierceRank('wpn_disc_launcher_m'), 1);

  const horizon = swarmForgeTraits('wpn_singularity_mortar_m');
  assert.equal(horizon.fieldRadiusMult, 1.3);

  assert.equal(swarmForgeTraits('wpn_autocannon_m'), null, 'an unformed gun has no hero traits');
});

test('forged trait consumption: bank-shot stack is real, speed scaling reaches the compiled spec', () => {
  // The bounce injection rides mod_bank_shot — it must be a live trait that adds bounces per rank.
  const bankShot = ATTACK_TRAIT_BY_ID.mod_bank_shot;
  assert.ok(bankShot, 'mod_bank_shot is a registered attack trait');
  const bounceWrite = (bankShot.stack || []).find((w) => w.target === 'trajectory.bounces');
  assert.ok(bounceWrite && bounceWrite.perRank >= 1, 'mod_bank_shot adds trajectory.bounces per rank');

  // The speed scaling mutates the merged weapon view before compile — prove the compile seam
  // carries projSpeed into the spec so a scaled view lands in the shot.
  const def = { id: 'wpn_railgun_m', dmg: 40, projSpeed: 400, range: 900, tracking: 'fixed' };
  const plain = compileAttackSpec({ weapon: mergeWeaponView({ defId: def.id }, def), modifiers: [] });
  const scaledView = mergeWeaponView({ defId: def.id }, def);
  scaledView.projSpeed *= 1.25;
  const scaled = compileAttackSpec({ weapon: scaledView, modifiers: [] });
  const plainSpeed = plain.spec.trajectory && plain.spec.trajectory.speed;
  const scaledSpeed = scaled.spec.trajectory && scaled.spec.trajectory.speed;
  if (Number.isFinite(plainSpeed) && Number.isFinite(scaledSpeed)) {
    assert.ok(Math.abs(scaledSpeed - plainSpeed * 1.25) < 1e-6, 'scaled projSpeed reaches the compiled trajectory');
  } else {
    assert.fail('compiled spec must expose trajectory.speed for the forge speed seam');
  }
});

test('forged hero forms keep their named traits while the faction rule owns the bolt hue', () => {
  const recipe = resolveWeaponRecipe('wpn_railgun_m', { weaponId: 'wpn_railgun_m' });
  for (const row of SWARM_FORGE_HERO_FORMS) {
    assert.equal(typeof row.form, 'string', `${row.forgedStyle} still names its hero form`);
    assert.ok(row.forgedStyle, 'the form still carries its presentation key');
    const player = flightColorsForEntity(recipe, { team: 0, data: { forgedStyle: row.forgedStyle } });
    const enemy = flightColorsForEntity(recipe, { team: 1, data: { forgedStyle: row.forgedStyle } });
    assert.equal(player.core, BOLT_HUE_COOL.core, `${row.form} player round stays cool`);
    assert.equal(player.sheath, BOLT_HUE_COOL.sheath, `${row.form} player sheath stays cool`);
    assert.equal(enemy.core, BOLT_HUE_WARM.core, `${row.form} hostile round is warm`);
    assert.equal(enemy.sheath, BOLT_HUE_WARM.sheath, `${row.form} hostile sheath is warm`);
  }
  const plain = flightColorsForEntity(recipe, { team: 0, data: {} });
  const forged = flightColorsForEntity(recipe, { team: 0, data: { forgedStyle: 'skewer' } });
  assert.deepEqual(forged, plain, 'no forged accent overrides the faction hue');
});

test('shieldMult survives normalization and burns extra shield hp through the damage router', () => {
  const normalized = normalizeDamagePacket({ channels: { kinetic: 100 }, shieldMult: 1.25 });
  assert.equal(normalized.shieldMult, 1.25, 'the packet contract carries authored shield burn');
  assert.equal(normalizeDamagePacket({ channels: { kinetic: 100 } }).shieldMult, 1, 'untouched packets route at x1');

  const bus = createBus();
  const state = {
    tick: 1, playerId: 1,
    combat: { traces: [] },
    entities: new Map(),
    settings: { gameplay: { difficulty: 'veteran' } },
  };
  const target = {
    id: 2, type: 'ship', alive: true, team: 1,
    hull: 200, hullMax: 200, shield: 50, shieldMax: 50, armorHp: 40, armorMax: 40,
    radius: 8, pos: { x: 20, z: 0 },
  };
  const attacker = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, radius: 10 };
  state.entities.set(1, attacker);
  state.entities.set(2, target);
  const router = createDamageRouter({ state, bus, catalog: createCombatCatalog(), helpers: {} });

  target.shield = 50;
  router({ attackerId: 1, targetId: 2, packet: { channels: { kinetic: 20 } } });
  const plainDrain = 50 - target.shield;

  target.shield = 50;
  router({ attackerId: 1, targetId: 2, packet: { channels: { kinetic: 20 }, shieldMult: 1.25 } });
  const burnDrain = 50 - target.shield;

  assert.ok(plainDrain > 0, 'the control packet drains the shield');
  assert.ok(burnDrain > plainDrain, `Sunlance-class burn drains more shield (${burnDrain} > ${plainDrain})`);
  assert.ok(Math.abs(burnDrain - plainDrain * 1.25) < 1e-6, 'the drain scales exactly by shieldMult');
});
