import assert from 'node:assert/strict';
import test from 'node:test';
import { hasExplicitAuthoredGeologyPresentation } from '../src/core/presentationAdmission.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { ADVENTURE_RESCUE_ROCK_KEY } from '../src/runtime/adventureRockRecipes.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import {
  createRepresentativeCombatActorView, createRepresentativeCombatActorWriter,
  representativeCombatActorRecipe, representativeCombatRecipeForEntity, REPRESENTATIVE_COMBAT_SCOPE,
} from '../src/runtime/representativeCombatActors.js';

test('the exact opening rescue rock crosses the committed actor recipe boundary', () => {
  const { rock, asteroid: wall } = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.25, { beside: 0 });
  const entity = { ...rock, id: 281, occupantGeneration: 75, alive: true, flags: {} };
  assert.equal(rock.radius, 12);
  assert.equal(rock.mass, 220);
  assert.equal(rock.data.typeId, 'ast_rescue_rock');
  assert.equal(rock.data.throwable, true);
  assert.equal(rock.data.size, 12);
  assert.equal(rock.data.substance, 'silicate');
  assert.equal(rock.data.material, 'rock');
  assert.equal(rock.data.impactVfx, 'grit_brown');
  assert.equal(rock.data.breakSpeed, 110);
  assert.equal(rock.data.authoredGeologySkin, true);
  assert.equal(rock.data.placeId, 'place_rock_silicate_pebble');
  assert.equal(rock.data.placeTargetRadius, 12);
  assert.equal(hasExplicitAuthoredGeologyPresentation(entity), true);

  const recipe = representativeCombatActorRecipe(ADVENTURE_RESCUE_ROCK_KEY);
  assert.equal(recipe.data.typeId, 'ast_rescue_rock');
  for (const field of ['size', 'substance', 'material', 'impactVfx', 'breakSpeed', 'authoredGeologySkin', 'placeId', 'placeTargetRadius']) {
    assert.equal(recipe.data[field], rock.data[field], field);
  }
  assert.equal(representativeCombatRecipeForEntity(entity), recipe);
  assert.equal(representativeCombatRecipeForEntity(wall), undefined);
  assert.equal(representativeCombatRecipeForEntity({ ...entity, data: { ...entity.data, tint: '#b00' } }), undefined);
  assert.equal(representativeCombatRecipeForEntity({ ...entity, data: { ...entity.data, rescueRole: 'asteroid' } }), undefined);
  assert.equal(representativeCombatRecipeForEntity({ ...entity, radius: 13 }), undefined);
  assert.equal(representativeCombatRecipeForEntity({
    ...entity,
    data: {
      onboarding: true, rescue: true, rescueRole: 'rock',
      typeId: 'ast_rescue_rock', throwable: true,
    },
  }), undefined, 'the legacy unsubstanced marker shape must not compress as the real rock');
  for (const mutation of [
    { substance: 'slag' },
    { material: 'metal' },
    { impactVfx: 'clinker_orange' },
    { breakSpeed: 95 },
    { authoredGeologySkin: false },
    { placeId: 'place_rock_slag_pebble' },
    { placeTargetRadius: 9 },
    { size: 9 },
  ]) {
    assert.equal(representativeCombatRecipeForEntity({ ...entity, data: { ...entity.data, ...mutation } }), undefined, JSON.stringify(mutation));
  }

  const append = createRepresentativeCombatActorWriter();
  const state = { tick: 29, entities: new Map([[entity.id, entity]]), entityList: [entity] };
  const rows = new Float64Array(ROW.STRIDE);
  const rowCount = append(state, { rows, capacity: 1 });
  assert.equal(rowCount, 1);
  const view = createRepresentativeCombatActorView();
  assert.equal(view.apply({
    rows, rowCount, epoch: 1, sequence: 1, coverageTick: state.tick, scope: REPRESENTATIVE_COMBAT_SCOPE,
  }), true);
  const committed = view.byId.get(entity.id);
  assert.equal(committed.id, entity.id);
  assert.equal(committed.visualRecipe, recipe);
  assert.equal(committed.occupantGeneration, 75);
  assert.equal(committed.birthTick, 29);
  assert.equal(committed.worldEpoch, 1);
  assert.equal(committed.radius, 12);
  assert.equal(committed.data.throwable, true);
  for (const field of ['size', 'substance', 'material', 'impactVfx', 'breakSpeed', 'authoredGeologySkin', 'placeId', 'placeTargetRadius']) {
    assert.equal(committed.data[field], rock.data[field], field);
  }
});
