import test from 'node:test';
import assert from 'node:assert/strict';
import {authoredPreloadPlanForEntity} from '../src/render/partsLibrary.js';

function modular(weapon, facing = 'front') {
  return {id:`variant-visual-${weapon}-${facing}`,type:'ship',radius:18,factionId:'faction_lamplighter',
    data:{defId:'diagnostic_modular',weapons:[{defId:weapon,size:'M',facing}]}};
}

test('unique fitted weapon variants request the physical family of their base weapon', () => {
  for (const [variant, base, expected] of [
    ['unique_ironsong_ac','wpn_autocannon_m','weapons/weapon_gatling.glb'],
    ['unique_veil_cutter','wpn_beam_laser_m','weapons/weapon_lance.glb'],
    ['unique_nestbreaker_rack','wpn_missile_rack_m','weapons/weapon_heavy_cannon.glb'],
  ]) {
    assert.deepEqual(authoredPreloadPlanForEntity(modular(base)).weapon,[expected]);
    assert.deepEqual(authoredPreloadPlanForEntity(modular(variant)).weapon,[expected]);
  }
});

test('a turret mount still takes precedence over the inherited family', () => {
  assert.deepEqual(authoredPreloadPlanForEntity(modular('unique_ironsong_ac','turret')).weapon,
    ['weapons/weapon_turret_dual.glb']);
});

test('integrated player hulls do not acquire an extra bolt-on gun', () => {
  const ship=modular('unique_ironsong_ac');ship.data.defId='ship_kestrel';
  assert.deepEqual(authoredPreloadPlanForEntity(ship),{hull:['wholeships/kestrel.glb']});
});

import { SHIPPED_WEAPONS as WEAPONS } from '../src/data/weapons.js';
import { weaponIdentity, weaponDrawKey, PLAIN_BOLT_KEY } from '../src/data/vfxProfiles.js';
import { resolveWeaponRecipe, weaponDrawRecipe } from '../src/render/weapons/recipes.js';
import { projectileRecipe } from '../src/render/weapons/presenter.js';

test('projectile recipes prefer equipped identity and preserve draw-key-only packets', () => {
  const contact = projectileRecipe({
    data: { weaponId: 'wpn_hull_accretion' }, weaponDrawKey: weaponDrawKey('wpn_hull_accretion'),
  });
  assert.equal(contact.delivery, 'contact');
  assert.equal(contact.flight.mode, 'none');
  assert.notEqual(contact.flight.mode, weaponDrawRecipe(3).flight.mode);

  const coneDef = WEAPONS.find(def => def.id === 'wpn_plasma_cone_s');
  const cone = projectileRecipe({
    data: { weaponId: coneDef.id }, weaponDrawKey: weaponDrawKey(coneDef.id),
  });
  assert.equal(cone.delivery, 'cone');
  // Plasma cone is a five-pellet volley (range 150, no coneHalfAngleDeg), so coneRange stays 0;
  // coneRange>0 belongs to flame-fan defs. The routing proof is the equipped object itself.
  assert.strictEqual(cone, resolveWeaponRecipe(coneDef.id, coneDef));
  assert.strictEqual(projectileRecipe({ data: {}, weaponDrawKey: 3 }), weaponDrawRecipe(3));
});

test('equipped identities keep delivery and one-based packet assignments', () => {
  // 91c2a4f1bc gave the saucer pair their own appended wire variants (saucer-ray 30,
  // saucer-bolt 31; stable order preserved) instead of continuous-beam/thermal-bolt.
  const packets = [30,31,3,14,1,3,27,4,8,1,28,3,3,11,12,11,5,2,9,9,11,11,10,6,7,15,
    16,18,8,13,17,7,1,23,9,2,25,26,24,29,19,20,15,21,22,15,15,15,7,8,15,7];
  assert.equal(WEAPONS.length, packets.length);
  for (const [index, def] of WEAPONS.entries()) {
    const identity = weaponIdentity(def.id);
    const recipe = resolveWeaponRecipe(def.id, def);
    assert.equal(recipe.delivery, identity.delivery, def.id);
    if (def.emergentPrimitive) assert.equal(recipe.primitive,def.emergentPrimitive,def.id);
    assert.equal(weaponDrawKey(def.id, def), packets[index], def.id);
    assert.equal(recipe.drawKey, packets[index], def.id);
    assert.equal(weaponDrawRecipe(recipe.drawKey).variant, identity.picture.variant, def.id);
    if (identity.delivery === 'contact') assert.equal(recipe.muzzle.surface, false);
  }
  assert.equal(resolveWeaponRecipe('future_unknown'), weaponDrawRecipe(PLAIN_BOLT_KEY));
});
