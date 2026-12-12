import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { textureReadinessFault } from '../src/render/residencyManager.js';

test('the hidden planet program has uploadable pixels before Adventure touches the scene', () => {
  const sky = Object.create(SpaceBackground.prototype);
  sky.group = new Group();
  sky._installPlanetWarmSprite();
  const sprite = sky.group.getObjectByName('L5_planet_GPU_warm');
  assert.equal(sprite.visible, false);
  const map = sprite.material.map;
  assert.equal(textureReadinessFault(map), null, 'self-contained pixels can be touched immediately');
  assert.deepEqual([map.image.width, map.image.height], [1, 1]);
  assert.equal(map.image.data.length, 4);
  assert.ok(map.version > 0);
  assert.equal(map, sky._planetSpriteWarmTexture);
  assert.ok(sprite.material.userData.sfPlanetStyle);
});
