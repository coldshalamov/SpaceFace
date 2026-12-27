import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Scene, SpotLight } from 'three';
import { arenaLookProfile, LOOK_SURFACE_UNIFORMS } from '../src/render/look.js';
import { resolveLookMood, resolveLookMoodId } from '../src/data/lookMoods.js';
import { createCryoSet } from '../src/render/arenaSets/cryoSet.js';
import { ICE_CEILING_Y, seatedCryoProps } from '../src/render/arenaSets/cryoIce.js';
import { isGlacier, pressureRidges } from '../src/render/arenaSets/cryoGlacier.js';
import { CRYO_SPACE_LEVEL } from '../src/data/cryoLevel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import {
  resolveBackgroundPaintedSky, resolveBackgroundSky, resolveBackgroundStructure, resolveSectorVisualProfile,
} from '../src/data/sectorVisualProfiles.js';
import { DEEP_SKY_PLATES } from '../src/render/deepSkyPlates.js';
import { resolveDeepFieldStructureRecipe } from '../src/render/deepFieldStructureRecipes.js';

test('the bergs rise through the ice at varied heights without shifting their physical footprints', () => {
  const { setpieces } = CRYO_SPACE_LEVEL();
  const dressed = seatedCryoProps(setpieces);
  const peaks = new Set();
  for (const [i, original] of setpieces.entries()) {
    const prop = dressed[i].prop;
    if (original.toys[0]?.spaceStructure !== 'rim') {
      assert.equal(dressed[i], original);
      continue;
    }
    for (const key of ['x', 'z', 'fit', 'yaw']) assert.equal(prop[key], original.prop[key]);
    assert.equal(original.prop.y, 0);
    assert.ok(prop.y < 0);
    if (prop.file === 'place_rock_ice_monolith') {
      assert.ok(prop.y < ICE_CEILING_Y);
      assert.ok(prop.y + prop.height > 0);
      peaks.add(Math.round(prop.y + prop.height));
    }
  }
  assert.ok(peaks.size >= 8);
});
import { STELLAR_FORMATIONS, stellarFormationIndex } from '../src/render/deepFieldStars.js';
import { withSectorLandmark } from '../src/render/sectorLandmarkBackground.js';

test('Cryo splits the wreck on its actual collision faces and opens its roof for the overhead pilot', async () => {
  const { islands, corridors } = CRYO_SPACE_LEVEL();
  const corridor = corridors.find(c => c.id === 'cathedral-corridor');
  const lamp = new SpotLight();
  const stage = createCryoSet(new Scene(), { nocturne: { playerHeadlight: lamp } });
  try {
    await stage.ready;
    const hull = stage.root.getObjectByName('SF_Cryo_Cathedral');
    const rays = stage.root.getObjectByName('SF_Cryo_LampDust');
    assert.deepEqual(hull.position.toArray(), [islands.cathedral.x, 0, islands.cathedral.z]);
    assert.equal(rays, undefined, 'a camera-facing sheet cannot stand in for dust');
    assert.equal(hull.material.depthWrite, true);
    assert.equal(hull.material.transparent, false);
    assert.equal(hull.material.uniforms.uWreckLight.value.isData3DTexture, true);
    assert.equal(hull.receiveShadow, true);
    const { position, color, uv } = hull.geometry.attributes;
    let roof = 0, exposed = 0;
    let quarantine = 0, suspended = 0;
    let face = Infinity;
    for (let i = 0; i < position.count; i++) {
      const z = Math.abs(position.getZ(i)), y = position.getY(i);
      assert.ok(Number.isFinite(z) && Number.isFinite(y));
      const u = uv.getX(i), v = uv.getY(i);
      assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, 'atlas coordinate outside the two plates');
      if (u > .5) quarantine++;
      if (color.getY(i) <= -8) {
        suspended++;
        assert.ok(color.getZ(i) > .5 && y > 10, 'the hoist must cut away overhead');
      }
      if (color.getZ(i) > 0.5) {
        if (z < corridor.halfWidth) { roof++; assert.ok(y > 10, 'an arch hangs into the flight path'); }
      } else if (z < corridor.halfWidth - 0.01) {
        assert.ok(y < -10, 'solid metal obscures the pilot within the playable opening');
        exposed++;
      } else if (Math.abs(y) < 5) face = Math.min(face, z);
    }
    assert.ok(roof > 0 && exposed > 0);
    assert.ok(quarantine > suspended && suspended > 0);
    assert.ok(Math.abs(face - corridor.halfWidth) < 0.01);
    const { uniforms } = hull.material;
    assert.equal(uniforms.uBowSource.value, lamp.position);
    assert.equal(uniforms.uBowTarget.value, lamp.target.position);
    stage.frame(0.08);
    const t = uniforms.uClock.value;
    assert.ok(t > 0 && uniforms.uBowGain.value > 0);
    lamp.intensity = 0;
    stage.frame(0.08, { flashReduce: true });
    stage.frame(0.08, { motionReduce: true });
    assert.equal(uniforms.uBowGain.value, 0);
    assert.equal(uniforms.uClock.value, t);
    assert.equal(uniforms.uCircuit.value.y, 1);
    hull.onBeforeRender();
    assert.equal(uniforms.uBowGain.value, 0);
    assert.equal(uniforms.uShadowEncoding.value, -1);
  } finally {
    stage.dispose();
    lamp.dispose();
  }
});

test('the colony responds to the bow in the re-centred aisle, then settles after it sweeps past', async t => {
  const lamp = new SpotLight(0xffffff,1450);
  const stage = createCryoSet(new Scene(),{ nocturne:{ playerHeadlight:lamp } });
  t.after(()=>{ stage.dispose(); lamp.dispose(); });
  await stage.ready;
  const hull = stage.root.getObjectByName('SF_Cryo_Cathedral');
  const { uInstinct, uClock, uReflex } = hull.material.uniforms;
  const eye = uInstinct.value;
  const shift = { toLocal(p,out) { out.x=p.x+870; out.z=p.z-170; } };
  const aim = (x,z) => {
    lamp.position.set(870-130+x,6,hull.position.z-170);
    lamp.target.position.set(870-130,4,hull.position.z-170+z);
  };
  const advance = n => { while (n-- > 0) stage.frame(1/30,{ membrane:shift }); };
  aim(-23,-110);
  advance(10);
  assert.ok(eye.x>.9 && eye.y<0);
  assert.ok(eye.z>0 && eye.z<eye.x,'the reflected pulse follows the aperture');
  assert.ok(uReflex.value.x > .4 && uReflex.value.y === eye.z, 'protective tips curl before the roots');
  aim(23,-110);
  advance(14);
  assert.ok(eye.y>0);
  aim(0,110);
  advance(12);
  assert.ok(eye.x<.41 && eye.z>eye.x,'do not blink out the instant the lamp turns');
  assert.equal(uReflex.value.x,0);
  assert.ok(uReflex.value.y > 0);
  aim(0,-110);
  const now=uClock.value;
  stage.frame(.09,{ membrane:shift, motionReduce:true });
  assert.equal(uClock.value,now);
  assert.equal(eye.y,0);
  assert.equal(eye.x,eye.z);
  assert.equal(uReflex.value.lengthSq(),0);
  lamp.intensity=0;
  advance(80);
  assert.ok(eye.x<.01 && eye.z<.02);
  assert.ok(hull.geometry.index.count/3 < 19000);
});

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('Cryo resolves its own cold star and glossy ice', () => {
  const profile = arenaLookProfile({ lighting: { key: 1 } }, 'cryo_drift');
  assert.equal(resolveLookMoodId(profile), 'cryo_graveyard');
  const mood = resolveLookMood(profile.look);
  assert.equal(mood.rig.keyHex, 0xdfeaff);
  assert.equal(mood.surface.cryoRockGloss, 1);
  assert.equal(profile.lighting.ambient, 0.16);
});

test('the live Cryo heat body drives and clears the stage light uniforms', () => {
  const state = createGameState(7), bus = createBus();
  let id = 1;
  const helpers = { spawnEntity(spec) {
    const entity = { ...spec, id: id++, alive: true, pos: { ...spec.pos } };
    state.entities.set(entity.id, entity); state.entityList.push(entity); return entity;
  } };
  survivalArena.init({ state, bus, helpers, registry: { get: () => null } });
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  Object.assign(run, { arenaId: 'cryo_drift', wave: 1, phase: 'active' });
  state.mode = 'flight'; state.run = run;
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 7, arenaId: 'cryo_drift', wave: 1 }) });
  const stage = createCryoSet(new Scene());
  try {
    const core = state.entityList.find(row => row.data?.hazardTotem === 'heat');
    assert.ok(core);
    stage.frame(1 / 60, { entities: state.entityList });
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value, core.data.hazardReach);
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCorePosition.value.x, core.pos.x);
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCorePosition.value.z, core.pos.z);
    stage.frame(1 / 60, { entities: [] });
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value, 0);
  } finally { stage.dispose(); survivalArena.destroy(); }
});

test('Cryo stands under its own split ice shelf and drops the shared sector\'s warm accent', () => {
  // Swarm rooms share Helios: the Cryo room's look is built from the live Helios profile.
  const helios = resolveSectorVisualProfile(SECTOR_BY_ID.get('sector_helios_prime'));
  assert.equal(resolveBackgroundSky(helios).plate, 'sky-helios-sunward-limb');
  const cryo = arenaLookProfile(helios, 'cryo_drift');
  assert.equal(resolveBackgroundPaintedSky(cryo), null, 'no amber accent over the ice');
  const sky = resolveBackgroundSky(cryo);
  assert.equal(sky.plate, 'sky-cryo-ice-shelf');
  const plate = DEEP_SKY_PLATES[sky.plate];
  assert.match(plate.url, /sky-cryo-ice-shelf-x3\.png$/);
  assert.ok(existsSync(join(ROOT, plate.url)), 'the raster ships');
  assert.ok(existsSync(join(ROOT, `${plate.url}.ktx2`)), 'the compressed sibling ships');
  assert.equal(arenaLookProfile(helios, 'cryo_drift'), cryo, 'one frozen profile per sector');

  // The room's own backdrop identity drops the Helios landmark, so the deep field draws the room's
  // recipe (spaceBackground.onSectorEnter's chain): a cold star stream, never Helios's warm-cored spiral.
  const recipe = withSectorLandmark(resolveDeepFieldStructureRecipe(resolveBackgroundStructure(cryo)), 'cryo_drift');
  const formation = STELLAR_FORMATIONS[stellarFormationIndex(recipe.id)];
  assert.equal(formation.name, 'divided-stellar-stream');
  for (const hex of [formation.cool, formation.warm]) {
    const n = Number.parseInt(hex.slice(1), 16);
    assert.ok((n & 0xff) > (n >> 16), `${hex} reads cold (blue over red)`);
  }
  assert.ok(formation.anchor[0] < 0, 'the stream sits left, clear of the ice shelf breaking in from the right');
});

test('fractured pressure ridges fit all the existing rim bodies without a second set of round rocks', async t => {
  const level = CRYO_SPACE_LEVEL();
  const pieces = seatedCryoProps(level.setpieces).filter(isGlacier);
  const stage = createCryoSet(new Scene());
  t.after(()=>stage.dispose());
  await stage.ready;
  const ridge = stage.root.getObjectByName('SF_Cryo_PressureRidge');
  const shelf = stage.root.getObjectByName('cryo-ice');
  assert.equal(pieces.length,16);
  assert.equal(ridge.material.uniforms.uPressure.value,shelf.material.uniforms.uPressure.value);
  assert.equal(ridge.material.uniforms.uFossil.value,shelf.material.uniforms.uFossil.value);
  assert.equal(pressureRidges([]),null);
  const { position:p } = ridge.geometry.attributes;
  const reach = new Map(pieces.map(piece=>[piece,[-Infinity,Infinity]]));
  for(let i=0;i<p.count;i++) {
    const piece = pieces.find(({prop,toys})=>Math.hypot(p.getX(i)-prop.x,p.getZ(i)-prop.z)<toys[0].radius);
    assert.ok(piece,'preserve the clear space between collision bodies');
    const span = reach.get(piece);
    span[0]=Math.max(span[0],p.getY(i));
    span[1]=Math.min(span[1],p.getY(i));
  }
  for(const [hi,lo] of reach.values()) {
    assert.ok(hi > 50 && lo < ICE_CEILING_Y,'a ridge straddles the flight and ice planes');
  }
  assert.ok(ridge.geometry.index.count/3 < 12000);
});
