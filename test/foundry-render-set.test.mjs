import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  FOUNDRY_DECK_TEXTURE, FOUNDRY_DECK_Y, FOUNDRY_PAINT_LIGHT_RESPONSE, FOUNDRY_PRESS_SLATS_TEXTURE, FOUNDRY_PRESS_SLIDER_TEXTURE,
  createFoundrySet, FOUNDRY_SINTER_TEXTURE, FOUNDRY_STRUCTURE_FILL, FOUNDRY_WORN_STEEL_MEAN, isFoundrySetEntry,
} from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_CLERESTORY, FOUNDRY_FAR_WORKS_STACKS_U, FOUNDRY_FAR_WORKS_TEXTURE_PATH } from '../src/render/arenaSets/foundryStencils.js';
import { FOUNDRY_HALL_HALF_Z, FOUNDRY_WALL_HALF_DEPTH, FOUNDRY_WALL_TOP_Y } from '../src/data/foundryHall.js';
import { SPEED_ZOOM_MAX, SWARM_CHASE_ZOOM, SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { ensureLoadSession } from '../src/core/loadSession.js';
import { buildFoundryLevelRows, FOUNDRY_HEARTH_LANES, FOUNDRY_LEVEL_PLAN } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { disposeObjectNode, render, withFoundryStowawayReserve } from '../src/render/renderer.js';
import { planFoundryVisualReserve } from './helpers/foundryStockForecast.mjs';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { bakeFoundryLight } from '../src/render/arenaSets/foundryLightBake.js';
import { FOUNDRY_NIGHT_STEEL_TEXTURE, STEEL } from '../src/render/arenaSets/foundrySteelSheet.js';
import { FOUNDRY_LIGHT_RAMP, makeFoundryBodyLightMaterial } from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { markPlowRim } from '../src/render/forceLanguage/plowRim.js';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';

// The real state.render carries the LoadSession the admission gates register on.
const sessionRender = () => { const holder = { render: {} }; ensureLoadSession(null, holder); return holder.render; };

test('Foundry body tint keeps its per-object Plow rim on the direct draw', t => {
  const source = new THREE.MeshStandardMaterial();
  installIllustratedSurface(source);
  const tinted = makeFoundryBodyLightMaterial(source, { uniforms: {} });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), tinted);
  t.after(() => { source.dispose(); tinted.dispose(); mesh.geometry.dispose(); });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  tinted.onBeforeCompile(shader);
  markPlowRim(mesh, 0.55);
  tinted.onBeforeRender(null, null, null, mesh.geometry, mesh);
  assert.equal(shader.uniforms.sfPlowRim.value, 0.55);
  markPlowRim(mesh, 0);
  tinted.onBeforeRender(null, null, null, mesh.geometry, mesh);
  assert.equal(shader.uniforms.sfPlowRim.value, 0);
});

test('the Foundry admits stored room light without additive pools or practical-light draws', async t => {
  // The hall loads its light from the shipped bake files only; serve them from disk.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const file = { '/assets/background/foundry-light-bake.json': 'foundry-light-bake.json',
      '/assets/background/foundry-light-bake.bin': 'foundry-light-bake.bin' }[url];
    if (!file) return new Response('', { status: 404 });
    return new Response(readFileSync(new URL(`../assets/background/${file}`, import.meta.url)));
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const scene = new THREE.Scene();
  const warmed = [];
  const deck = new THREE.Texture();
  const steelSheet = new THREE.Texture();
  const sinter = new THREE.Texture();
  const farWorks = new THREE.Texture();
  const slats = new THREE.Texture();
  const slider = new THREE.Texture();
  // Each image the hall asks for by its own path: the deck plates, the machines' steel sheet, the far works,
  // the press slats and the ram's toothed rack.
  const images = new Map([[FOUNDRY_DECK_TEXTURE, deck], [FOUNDRY_NIGHT_STEEL_TEXTURE, steelSheet], [FOUNDRY_FAR_WORKS_TEXTURE_PATH, farWorks],
    [FOUNDRY_PRESS_SLATS_TEXTURE, slats], [FOUNDRY_PRESS_SLIDER_TEXTURE, slider], [FOUNDRY_CLERESTORY, new THREE.Texture()],
    [FOUNDRY_SINTER_TEXTURE, sinter]]);
  for (const path of images.keys()) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `${path} ships`);
  const propGeometry = new THREE.BoxGeometry(1, 0.6, 0.5);
  const propMaterial = new THREE.MeshStandardMaterial();
  const prop = { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry: propGeometry, material: propMaterial }] };
  t.after(() => { propGeometry.dispose(); propMaterial.dispose(); });
  const loads = [];
  const set = createFoundrySet(scene, {
    renderer: { initTexture(texture) { warmed.push(texture); } },
    loadPart: async url => { loads.push(url); return prop; },
    loadDeckTexture: async path => images.get(path) ?? new THREE.Texture(),
  });
  t.after(() => set.dispose());
  const tiles = set.root.getObjectByName('Foundry steel plating');
  const machines = set.root.getObjectByName('Foundry machinery and trusses');
  const fallback = tiles.material;
  const authoredTints = machines.instanceColor.array.slice();
  // A preview can cull the deck before the map arrives. Its compacted slot zero
  // must keep the colour of the authored plate that occupies it.
  const allTiles = tiles.count;
  const originalX = tiles.instanceMatrix.array[12];
  const preview = new THREE.OrthographicCamera(-220, 220, 125, -125, 1, 900);
  preview.up.set(0, 0, 1);
  preview.position.set(0, 400, 260);
  preview.lookAt(0, 0, 260);
  scene.updateMatrixWorld(true);
  set.applyStaticSectorVisibility(preview);
  assert.ok(tiles.count > 0 && tiles.count < allTiles);
  const previewTile = new THREE.Matrix4();
  tiles.getMatrixAt(0, previewTile);
  assert.notEqual(previewTile.elements[12], originalX);
  const coldColor = tiles.instanceColor.array.slice(0, 3);
  assert.equal(fallback.color.r, FOUNDRY_WORN_STEEL_MEAN);
  await set.ready;
  const previewColor = tiles.instanceColor.array.slice(0, 3);
  assert.deepEqual(previewColor, coldColor, 'texture admission keeps the same plate tint');
  assert.equal(tiles.material.color.r, 1, 'the real map replaces its mean exactly once');
  set.applyStaticSectorVisibility(null);
  assert.deepEqual(machines.instanceColor.array, authoredTints, 'the light bake preserves all machinery colours');
  assert.equal(tiles.count, allTiles);
  const restoredTile = new THREE.Matrix4();
  let restoredSlot = 0;
  while (restoredSlot < allTiles) {
    tiles.getMatrixAt(restoredSlot, restoredTile);
    if (restoredTile.equals(previewTile)) break;
    restoredSlot++;
  }
  assert.ok(restoredSlot < allTiles);
  assert.deepEqual(tiles.instanceColor.array.slice(restoredSlot * 3, restoredSlot * 3 + 3), previewColor);
  assert.notEqual(tiles.material, fallback);
  assert.equal(set.root.getObjectByName('Foundry light pools'), undefined);
  assert.equal(set.root.children.some(mesh => mesh.isPointLight), false);
  assert.equal(tiles.material.map, deck, 'the deck plates take the gasketed plate map');
  assert.equal(deck.colorSpace, THREE.SRGBColorSpace);
  assert.deepEqual([deck.wrapS, deck.wrapT], [THREE.RepeatWrapping, THREE.RepeatWrapping]);
  assert.ok(deck.generateMipmaps && deck.minFilter === THREE.LinearMipmapLinearFilter && deck.anisotropy > 1,
    'the deck map gets its mip chain on upload, trilinear and anisotropic');
  const far = set.root.getObjectByName('Foundry far works');
  const mill = set.root.getObjectByName('Foundry upper mill');
  assert.equal(mill.material.map, images.get(FOUNDRY_CLERESTORY));
  assert.equal(mill.material.depthWrite, false);
  const pilot = new THREE.PerspectiveCamera(54, 16 / 9, 1, 20000);
  pilot.position.set(0, 42, -30);
  pilot.lookAt(0, 2, 150);
  pilot.updateMatrixWorld(true);
  set.applyStaticSectorVisibility(pilot);
  assert.ok(mill.visible && !far.visible, 'a low pilot sees the mill behind the wall');
  preview.updateMatrixWorld(true);
  set.applyStaticSectorVisibility(preview);
  assert.equal(mill.visible, false, 'no overhead draw for the upper mill');
  set.applyStaticSectorVisibility(null);
  assert.equal(far.material.map, farWorks, 'the far works band draws the painted skyline');
  assert.deepEqual([farWorks.wrapS, farWorks.wrapT], [THREE.MirroredRepeatWrapping, THREE.ClampToEdgeWrapping],
    'the skyline repeats mirrored along the wall and is clamped top and bottom');
  assert.ok(farWorks.generateMipmaps && farWorks.minFilter === THREE.LinearMipmapLinearFilter);
  // The hall's centre line (the band's middle) falls in an unmirrored repeat, on the image's twin stacks.
  const centre = 0.5 * farWorks.repeat.x + farWorks.offset.x;
  assert.equal(Math.floor(centre) % 2, 0, 'the centre line falls in an unmirrored skyline repeat');
  assert.ok(Math.abs(centre % 1 - FOUNDRY_FAR_WORKS_STACKS_U) < 1e-9, 'the twin stacks stand on the hall centre line');
  // The die beds and smelter grates are real slats with open gaps over the live heat; the strips repeat along, clamp across.
  const grates = set.root.getObjectByName('Foundry slat grates');
  const racks = set.root.getObjectByName('Foundry press racks');
  assert.equal(grates.visible, true);
  assert.equal(grates.material.map, slats, 'the slat faces take the press slat strip');
  assert.equal(racks.material.map, slider, 'the rams take the toothed rack strip');
  assert.equal(grates.material.customProgramCacheKey(), set.root.getObjectByName('Foundry stencils').material.customProgramCacheKey(),
    'grates and racks share the floor program with the stencils');
  for (const strip of [slats, slider]) {
    assert.equal(strip.colorSpace, THREE.SRGBColorSpace);
    assert.deepEqual([strip.wrapS, strip.wrapT], [THREE.RepeatWrapping, THREE.ClampToEdgeWrapping]);
    assert.ok(strip.generateMipmaps && strip.minFilter === THREE.LinearMipmapLinearFilter && strip.anisotropy > 1);
  }
  const startBed = buildFoundryLevelRows().grates.find(grate => grate.kind === 'press' && grate.id === 'foundry_start_press');
  const position = grates.geometry.attributes.position;
  const grateIndex = grates.geometry.index;
  const covered = [];
  for (let q = 0; q < grateIndex.count / 6; q++) {
    const corners = [0, 1, 2, 3].map(k => new THREE.Vector3().fromBufferAttribute(position, grateIndex.array[q * 6] + k));
    const xs = corners.map(c => c.x);
    const zs = corners.map(c => c.z);
    if (Math.min(...zs) <= startBed.z && Math.max(...zs) >= startBed.z
      && Math.min(...xs) >= startBed.x - startBed.length / 2 - 1e-6 && Math.max(...xs) <= startBed.x + startBed.length / 2 + 1e-6) {
      covered.push([Math.min(...xs), Math.max(...xs)]);
    }
  }
  covered.sort((a, b) => a[0] - b[0]);
  assert.equal(covered.length, startBed.gaps + 1, 'the start press bed carries one slat face per slat across its middle');
  const openings = covered.slice(1).map(([x0], k) => x0 - covered[k][1]);
  assert.ok(openings.every(gap => gap > 0.35 * startBed.length / startBed.gaps), 'every gap between the slats is open to the glow under it');
  const heat = set.root.getObjectByName('Foundry live hearth and mouths');
  const pose = new THREE.Matrix4();
  const glow = heat.geometry.attributes.position;
  const under = Array.from({ length: glow.count }, (_, i) => i).filter(i => glow.getY(i) < FOUNDRY_DECK_Y + 0.78
    && Math.abs(glow.getX(i) - startBed.x) <= startBed.length / 2 + 1e-3 && Math.abs(glow.getZ(i) - startBed.z) <= startBed.depth / 2);
  const span = under.map(i => glow.getX(i));
  assert.ok(Math.abs(Math.max(...span) - Math.min(...span) - startBed.length) < .001,
    'live heat runs the whole length under the start press slats');
  assert.ok(new Set(under.map(i => heat.geometry.attributes.color.getX(i))).size > startBed.gaps,
    'each hot seam cools towards the iron');
  // Move close to the very end of the bed, leave it, then turn back.
  // Even a sliver in the lens must keep the entire moving fire in the draw.
  const fullHeat = heat.geometry.index.array.slice();
  const close = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 900);
  close.up.set(0, 0, 1);
  const look = (x, z) => {
    close.position.set(x, 100, z);
    close.lookAt(x, 0, z);
    close.updateMatrixWorld(true);
    set.applyStaticSectorVisibility(close);
    const { start, count } = heat.geometry.drawRange;
    return new Set(heat.geometry.index.array.subarray(start, start + count));
  };
  const endOfBed = startBed.x + startBed.length / 2 + 9;
  const firstLook = look(endOfBed, startBed.z);
  assert.ok(under.every(i => firstLook.has(i)));
  assert.ok(heat.geometry.drawRange.count < fullHeat.length / 2, 'distant heat stays off the draw');
  const away = look(-2375, -1160);
  assert.ok(away.size && !under.some(i => away.has(i)));
  assert.deepEqual(look(endOfBed, startBed.z), firstLook);
  set.applyStaticSectorVisibility(null);
  assert.deepEqual(heat.geometry.index.array, fullHeat);
  assert.equal(heat.geometry.drawRange.count, fullHeat.length);
  // The hearth burns below its bars: every fire vertex under the ribs' tops, dimmed where the two crossbeams run.
  const { count, pitch, width, length, lift } = FOUNDRY_HEARTH_LANES;
  const lane = Array.from({ length: glow.count }, (_, i) => i).filter(i => Math.abs(glow.getY(i) - FOUNDRY_DECK_Y - lift) < 1e-3
    && Math.abs(glow.getX(i)) <= count / 2 * pitch && Math.abs(glow.getZ(i)) <= length / 2);
  assert.equal(lane.length, count * 5 * 25);
  const seam = heat.geometry.attributes.color;
  const middle = lane.filter(i => Math.abs(glow.getX(i)) < width / 16);
  const levels = middle.map(i => seam.getX(i));
  assert.ok(Math.min(...levels) < 0.25 * Math.max(...levels), 'the crossbeams and the rims leave the fire dark');
  assert.notEqual(tiles.material.customProgramCacheKey(), machines.material.customProgramCacheKey());
  const { blocks, billetRanges, breaches } = buildFoundryLevelRows();
  const billetIndices = new Set();
  for (const [first, after] of billetRanges) {
    for (let index = first; index < after; index++) billetIndices.add(index);
  }
  const patchedRows = breaches.reduce((total, { start, end }) => total + end - start, 0);
  const billetStacks = FOUNDRY_LEVEL_PLAN.solids.filter(piece => piece.obstacle === 'ingots' && !piece.breach);
  assert.equal(billetIndices.size, 9 * billetStacks.length + patchedRows, 'billets and patched steel share the tint channel');
  const actualTint = new THREE.Color();
  const expectedTint = new THREE.Color();
  for (let index = 0; index < blocks.length; index++) {
    machines.getColorAt(index, actualTint);
    expectedTint.setHex(blocks[index][6]);
    const expectedChannels = expectedTint.toArray();
    assert.ok(actualTint.toArray().every((channel, i) => Math.abs(channel - expectedChannels[i]) < 1e-6),
      `machinery row ${index} retains its authored metal finish`);
  }
  const machineryShader = { ...THREE.ShaderLib.basic, uniforms: {} };
  machines.material.onBeforeCompile(machineryShader);
  assert.equal(machineryShader.uniforms.foundrySteel.value, steelSheet, 'walls and machines wear the steel sheet');
  // Stock three defines USE_COLOR for instanced colour, so a tint lane gated on !USE_COLOR compiled out (gate 18);
  // the instance-tint program now owns the colour chunk and applies the tint once, unconditionally.
  assert.match(machineryShader.fragmentShader, /diffuseColor\.rgb \*= foundryInstanceTint;/);
  assert.doesNotMatch(machineryShader.fragmentShader, /#include <color_fragment>/);
  assert.equal(machineryShader.uniforms.foundryStructureFill.value, FOUNDRY_STRUCTURE_FILL,
    'standing structure takes the shop fill that stands it off the deck');
  // Each row's islands ride with it: the right-hand cheek alone carries the grin, plain rows stay on rolled plate.
  const islands = machines.geometry.attributes.foundryIsland;
  for (let index = 0; index < blocks.length; index++) {
    assert.equal(Math.round(islands.getX(index) * 255), blocks[index][8] ?? STEEL.rolled);
    assert.equal(Math.round(islands.getY(index) * 255), blocks[index][9] ?? STEEL.rolled);
  }
  for (const { piece, start } of breaches) assert.deepEqual([blocks[start][8], blocks[start + 2][8]],
    piece.breach.column ? [STEEL.column, STEEL.column] : [STEEL.cheekTagged, STEEL.cheek]);
  const doorTrim = set.root.getObjectByName('Foundry blast door leaves').geometry.attributes.foundryIsland;
  const extra = [STEEL.cheek, STEEL.column, STEEL.toothOchre];
  const ordinary = FOUNDRY_LEVEL_PLAN.doors.length * 4;
  assert.equal(doorTrim.count, ordinary + extra.length * 4);
  for (let i = 0; i < doorTrim.count; i++) {
    const panel = i < ordinary ? STEEL.shutter : extra[(i - ordinary) >> 2];
    assert.equal(Math.round(doorTrim.getY(i) * 255), i % 2 ? STEEL.rail : panel,
      'each moving leaf wears its own steel and crash rail');
  }
  for (const name of ['gatehouse roof', 'lift brake', 'blast door leaves', 'press rams', 'press frames', 'press jaws', 'bridge crane', 'escapement wheel']) {
    assert.equal(set.root.getObjectByName('Foundry ' + name).material, machines.material, `${name} is lit as the machines are`);
  }
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  tiles.material.onBeforeCompile(shader);
  assert.doesNotMatch(shader.fragmentShader, /foundryInstanceTint/);
  assert.equal(shader.uniforms.foundryLayers.value, warmed[0]);
  const furnace = { ...THREE.ShaderLib.basic, uniforms: {} };
  heat.material.onBeforeCompile(furnace);
  assert.equal(shader.uniforms.foundrySinter.value, sinter);
  assert.equal(furnace.uniforms.foundrySinter, shader.uniforms.foundrySinter, 'one heat tile for both the furnace and the works below deck');
  assert.equal(furnace.uniforms.foundryHeatClock, shader.uniforms.foundryHeatClock, 'the same reduced-motion clock');
  assert.equal(furnace.uniforms.foundryHeatClock.value.y, 1);
  assert.equal(warmed.filter(texture => texture === sinter).length, 1);
  assert.equal(sinter.colorSpace, THREE.NoColorSpace);
  assert.deepEqual([sinter.wrapS, sinter.wrapT], [THREE.RepeatWrapping, THREE.RepeatWrapping]);
  // The pools, and under them the night through the roof: one picture, one of the sixteen a chip can bind.
  const picture = shader.uniforms.foundryPicture.value;
  assert.deepEqual([picture.x, picture.y], [1040, 800]);
  assert.deepEqual([warmed[0].image.width, warmed[0].image.height], [1040, picture.y + picture.w]);
  // Chipped paint, brush grain and the hot channels share a periodic tile
  // inside the roof map. Both seams need a real neighbour for bilinear taps.
  const grain = (x, z) => warmed[0].image.data[4 * ((picture.y + z) * picture.x + x) + 1];
  const samples = new Set();
  for (let i = 0; i <= 71; i++) {
    assert.equal(grain(i, 0), grain(i, 71));
    assert.equal(grain(0, i), grain(71, i));
    samples.add(grain(i, i));
  }
  assert.ok(samples.size > 24, 'the stored steel grain has variation');
  assert.match(shader.fragmentShader, /vec2 reflection = foundryDeckXZ \+ away \* invRange/);
  assert.match(shader.fragmentShader, /foundryLightAt\(reflection\)/);
  assert.match(shader.fragmentShader, /sfLampView \* sfReach \* sfLens \* sfFace/);
  const bodyShader = { ...THREE.ShaderLib.standard, uniforms: {} };
  const bodyTint = makeFoundryBodyLightMaterial(propMaterial, { uniforms: shader.uniforms });
  t.after(() => bodyTint.dispose());
  bodyTint.onBeforeCompile(bodyShader);
  assert.match(bodyShader.vertexShader, /foundryBodyLight = clamp\(foundryLightAt\(hallSeat\), 0\.0, 1\.0\)/);
  assert.match(bodyShader.fragmentShader, /diffuseColor\.rgb \*= mix\(vec3\(0\.74\), vec3\(1\.2\), foundryBodyLight\)/);
  assert.doesNotMatch(bodyShader.fragmentShader, /outgoingLight \+=/);
  set.center.x = 510;
  set.center.z = -200;
  set.frame(0, { toLocal(center, out) { out.x = center.x - 400; out.z = center.z + 100; } });
  const worldToHall = shader.uniforms.foundryWorldToHall.value;
  assert.deepEqual(new THREE.Vector3(110, 0, -100).applyMatrix4(worldToHall).toArray(), [0, 0, 0]);
  // The crusher's ram always shows its closed face, so its toothed rack rides on top; the start press, idle in its
  // open frame, carries no rack until it closes for the stroke.
  const rams = set.root.getObjectByName('Foundry press rams');
  const crusherRam = new THREE.Matrix4();
  rams.getMatrixAt(1, crusherRam);
  const rackY = racks.geometry.attributes.position;
  const ramTop = crusherRam.elements[13] + crusherRam.elements[5] / 2;
  assert.ok(rackY.getY(4) > ramTop && rackY.getY(4) < ramTop + 0.12, 'the crusher rack sits on the ram top, under its stencils');
  assert.ok(Math.abs(Math.abs(rackY.getZ(6) - rackY.getZ(4)) - crusherRam.elements[10]) < 1e-6, 'the rack spans the crusher ram');
  assert.ok(rackY.getY(0) < FOUNDRY_DECK_Y - 100, 'the open start press frame carries no rack');
  const lamps = set.root.getObjectByName('Foundry press lamps');
  const lampColor = new THREE.Color();
  for (const [i, id] of FOUNDRY_SHOP_PRESS_IDS.entries()) {
    const slot = i + 2; // start and crusher stay in front
    const { local } = FOUNDRY_LEVEL_PLAN.presses.find(press => press.id === id);
    rams.getMatrixAt(slot, pose);
    assert.equal(pose.elements[0], 0, `${id} rests with its strike face put away`);
    const rim = [0, 1, 2, 3].map(k => { rams.getMatrixAt(rams.count - 80 + i * 4 + k, pose); return pose.elements.slice(12, 15); });
    assert.deepEqual([0, 1, 2].map(axis => rim.reduce((sum, at) => sum + at[axis], 0) / 4), [local.x, FOUNDRY_DECK_Y + 33, local.z],
      `${id} rests as an open rim raised over its bed`);
    assert.ok(rackY.getY(slot * 4) < FOUNDRY_DECK_Y - 100, `${id} shows no teeth across the opening`);
    const columns = FOUNDRY_LEVEL_PLAN.solids.filter(s => s.pressId === id);
    for (const side of [0, 1]) {
      const column = columns[side];
      const index = slot * 2 + side;
      lamps.getMatrixAt(index, pose);
      assert.deepEqual(pose.elements.slice(12, 15), [column.local.x, column.top + 1, column.local.z], `${id} column lamp`);
      lamps.getColorAt(index, lampColor);
      assert.equal(lampColor.getHex(), 0, `${id} has no warning without an installed ram`);
    }
  }

  const sharedBodyMaterial = new THREE.MeshStandardMaterial();
  sharedBodyMaterial.userData.spacefaceSharedAsset = true;
  const firstBody = new THREE.Mesh(new THREE.BoxGeometry(), sharedBodyMaterial);
  const secondBody = new THREE.Mesh(new THREE.BoxGeometry(), sharedBodyMaterial);
  const rock = new THREE.InstancedMesh(propGeometry, sharedBodyMaterial, 1);
  const pool = { variants: [{ mesh: rock }], keyed: new Map() };
  const records = [{ mesh: firstBody }, { mesh: secondBody }];
  let sourceDisposals = 0;
  sharedBodyMaterial.addEventListener('dispose', () => sourceDisposals++);
  t.after(() => sharedBodyMaterial.dispose());
  set.tintBodies(records, pool);
  const sharedTint = firstBody.material;
  assert.notEqual(sharedTint, sharedBodyMaterial);
  assert.equal(secondBody.material, sharedTint);
  assert.equal(rock.material, sharedTint);
  let tintDisposals = 0;
  sharedTint.addEventListener('dispose', () => tintDisposals++);
  disposeObjectNode(firstBody);
  assert.equal(firstBody.material, sharedBodyMaterial);
  assert.equal(secondBody.material, sharedTint);
  assert.equal(tintDisposals, 0);
  rock.dispose();
  assert.equal(rock.material, sharedBodyMaterial);
  assert.equal(tintDisposals, 0);
  const glass = new THREE.MeshStandardMaterial({ transparent: true });
  secondBody.material = glass;
  set.tintBodies([{ mesh: secondBody }], null);
  assert.equal(secondBody.material, glass, 'release cannot restore over a newer material');
  assert.equal(tintDisposals, 1, 'the last replaced or retired user releases the tint');
  assert.equal(sourceDisposals, 0, 'the runtime asset retains its source material');
  disposeObjectNode(secondBody);
  assert.equal(tintDisposals, 1);

  const props = set.root.children.filter(mesh => mesh.name === 'Foundry static props');
  assert.equal(props.length, 1);
  const [roomProps] = props;
  const { geometry, material } = roomProps;
  const propsLoaded = loads.filter(url => /place_(container_rack|conveyor_truss|maintenance_gantry|cargo_pod_standard)\.glb$/.test(url));
  assert.equal(new Set(propsLoaded).size, 4, 'all static sources and moving cargo are loaded');
  assert.equal(propsLoaded.length, 4, 'wing and bay placements share the same load');
  assert.deepEqual(Object.keys(geometry.attributes).sort(), ['color', 'normal', 'position']);
  assert.ok(set.root.getObjectByName('Foundry cargo').geometry.attributes.uv, 'moving cargo retains authored UVs');
  const index = geometry.getIndex();
  const fullIndex = index.array.slice();
  const bounds = geometry.boundingSphere;
  const camera = new THREE.OrthographicCamera(-180, 180, 180, -180, 10, 3000);
  camera.up.set(0, 0, -1);
  scene.updateMatrixWorld(true);
  const aimAt = x => {
    camera.position.set(x + 110, 900, 2050);
    camera.lookAt(x + 110, 0, 2050);
  };
  aimAt(-2250);
  assert.equal(set.applyStaticSectorVisibility(camera), true);
  const leftCount = geometry.drawRange.count;
  assert.ok(leftCount > 0 && leftCount < fullIndex.length && leftCount % 3 === 0);
  const left = index.array.slice(0, leftCount);
  const version = index.version;
  assert.equal(set.applyStaticSectorVisibility(camera), false);
  assert.equal(index.version, version);
  aimAt(2300);
  assert.equal(set.applyStaticSectorVisibility(camera), true);
  assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < fullIndex.length);
  assert.notDeepEqual(index.array.slice(0, geometry.drawRange.count), left);
  assert.equal(roomProps.castShadow, false);
  assert.equal(roomProps.material, material);
  assert.equal(roomProps.geometry.boundingSphere, bounds);
  assert.equal(roomProps.geometry.getIndex(), index);
  assert.equal(set.applyStaticSectorVisibility(null), true);
  assert.equal(geometry.drawRange.count, fullIndex.length);
  assert.deepEqual(index.array, fullIndex);

  const titleParent = new THREE.Group();
  titleParent.scale.setScalar(0.25);
  scene.add(titleParent);
  titleParent.add(set.root);
  set.frame(0);
  const hallPoint = new THREE.Vector3(40, 0, -40);
  assert.deepEqual(set.root.localToWorld(hallPoint.clone()).applyMatrix4(worldToHall).toArray(), hallPoint.toArray());
});

test('the far works band stands on the top wall where the Swarm chase camera meets it', async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (!/^\/assets\/background\/foundry-light-bake\.(json|bin)$/.test(url)) return new Response(null, { status: 404 });
    return new Response(readFileSync(new URL('..' + url, import.meta.url)));
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const set = createFoundrySet(new THREE.Scene(), {
    renderer: { initTexture() {} },
    loadDeckTexture: async () => new THREE.Texture(),
    loadPart: async () => ({ primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] }),
  });
  t.after(() => { set.dispose(); geometry.dispose(); material.dispose(); });
  await set.ready;
  const far = set.root.getObjectByName('Foundry far works');
  const glow = set.root.getObjectByName('Foundry stack glow');
  far.updateWorldMatrix(true, false);
  const seat = new THREE.Vector3().setFromMatrixPosition(far.matrixWorld);
  assert.equal(seat.y, FOUNDRY_WALL_TOP_Y.south, 'the band stands on the top wall\'s cap');
  assert.ok(seat.z > FOUNDRY_HALL_HALF_Z && seat.z < FOUNDRY_HALL_HALF_Z + 12, 'just behind the cap\'s room-side edge');
  assert.ok(glow.renderOrder < far.renderOrder, 'the stack glow is drawn behind the skyline it backlights');
  // The Swarm chase camera, 60 degrees down, framing a pilot 30 WU under the top wall. Parked at the wall in a fight
  // (the near distance; at rest only the skyline's foot is in frame) it rises from the cap to the top of the frame; at
  // cruise (the rest zoom opened by speed) the whole skyline, stack tops included, stands in the frame over the cap.
  const chase = new THREE.PerspectiveCamera(50, 16 / 9, 1, 20000);
  const frameFocus = (focusZ, zoom = SWARM_CHASE_ZOOM) => {
    chase.position.set(0, zoom * Math.sin(Math.PI / 3), focusZ - zoom * Math.cos(Math.PI / 3));
    chase.lookAt(0, 0, focusZ);
    chase.updateMatrixWorld(true);
    chase.matrixWorldInverse.copy(chase.matrixWorld).invert();
    set.applyStaticSectorVisibility(chase);
  };
  const band = () => {
    const depth = -seat.clone().applyMatrix4(chase.matrixWorldInverse).z;
    const ndcPerWu = 1 / (depth * Math.tan(THREE.MathUtils.degToRad(chase.fov / 2)));
    const seatY = seat.clone().project(chase).y;
    const foot = seatY - far.center.y * far.scale.y * ndcPerWu;
    return { seatY, foot, top: foot + far.scale.y * ndcPerWu };
  };
  frameFocus(FOUNDRY_HALL_HALF_Z - 30, SWARM_ZOOM.near);
  assert.equal(far.visible, true, 'the band is drawn while the camera looks at the top wall');
  assert.equal(glow.visible, true);
  const parked = band();
  assert.ok(parked.seatY > -1 && parked.seatY < 1, `the band's seat on the cap is in frame (ndc ${parked.seatY.toFixed(2)})`);
  assert.ok((Math.min(parked.top, 1) - parked.foot) / (parked.top - parked.foot) > 0.6,
    'parked at the wall, the skyline runs from the cap to the top of the frame');
  frameFocus(FOUNDRY_HALL_HALF_Z - 30, SWARM_CHASE_ZOOM * SPEED_ZOOM_MAX);
  assert.equal(far.visible, true);
  const cruise = band();
  assert.ok(cruise.top < 1, `at cruise the whole skyline is in frame, stack tops included (top ndc ${cruise.top.toFixed(2)})`);
  assert.ok(cruise.top - cruise.foot > 0.2,
    `the skyline is a readable band of the frame (${(50 * (cruise.top - cruise.foot)).toFixed(0)}% of its height)`);
  // Nothing stands on the top wall's cap in front of the band (a catwalk there cut the cranes in half at cruise).
  const capY = FOUNDRY_WALL_TOP_Y.south;
  const rows = buildFoundryLevelRows();
  for (const [x, y, z, w, h, d] of [...rows.blocks, ...rows.lamps]) {
    const overCap = z + d / 2 > FOUNDRY_HALL_HALF_Z && z - d / 2 < FOUNDRY_HALL_HALF_Z + 2 * FOUNDRY_WALL_HALF_DEPTH;
    if (overCap && y - h / 2 < capY + far.scale.y) {
      assert.ok(y + h / 2 <= capY + 1e-6, `nothing stands on the cap in front of the skyline (row at x ${x}, top ${y + h / 2})`);
    }
  }
  frameFocus(0);
  assert.equal(far.visible, false, 'out over the hall the band is culled');
  assert.equal(glow.visible, false);
});

test('the stored-light ramp carries the plan colours: furnace-orange house, white-orange fire', async t => {
  // CX-181 §4.1: layer A is sodium `#ff7038`; layer B is `#ff9652` at the source falling to
  // `#ff5e1c`. The stop table is the one owner the shader is built from, so this pin is the
  // colour contract a later tuning change must move deliberately, not by eye.
  const hex = (channels) => `#${channels
    .map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`;
  assert.equal(hex(FOUNDRY_LIGHT_RAMP.house.high), '#ff4d12');
  assert.equal(hex(FOUNDRY_LIGHT_RAMP.fire.high), '#ff7833');
  assert.equal(hex(FOUNDRY_LIGHT_RAMP.fire.low), '#ff4d16');

  const source = new THREE.MeshBasicMaterial();
  const { createFoundryStoredLight, makeFoundryStoredLightMaterial } =
    await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
  const bake = bakeFoundryLight({
    minX: -40, minZ: -40, maxX: 40, maxZ: 40, texelWu: 10, directionTexelWu: 20,
    lamps: [{ layer: 0, x: 0, z: 0, radius: 30, strength: 1 }], occluders: [],
  });
  const lighting = createFoundryStoredLight(bake, (texture) => {
    t.after(() => texture.dispose());
    return texture;
  });
  const material = makeFoundryStoredLightMaterial(source, lighting, { floor: true });
  const deck = makeFoundryStoredLightMaterial(source, lighting, { floor: true, floorLightResponse: 1 });
  t.after(() => { material.dispose(); deck.dispose(); source.dispose(); });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  const deckShader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  deck.onBeforeCompile(deckShader);
  assert.match(shader.fragmentShader, /vec3\(1\.0, 0\.3, 0\.07\)/);
  assert.match(shader.fragmentShader, /vec3\(1\.0, 0\.302, 0\.086\)/);
  assert.match(shader.fragmentShader, /vec3\(1\.0, 0\.47, 0\.2\)/);
  assert.equal(deck.customProgramCacheKey(), material.customProgramCacheKey());
  assert.equal(deckShader.fragmentShader, shader.fragmentShader);
  assert.equal(deckShader.uniforms.foundryDials, shader.uniforms.foundryDials);
  assert.equal(shader.uniforms.foundryFloorLightResponse.value, 1);
  assert.equal(deckShader.uniforms.foundryFloorLightResponse.value, 1,
    'the deck takes the stored pools at full strength now that the hemisphere fill carries it; hazard paint keeps its lower response');
  assert.ok(!(material instanceof THREE.MeshBasicMaterial), 'the deck is a lit surface, not an unlit colour');
  assert.equal(shader.uniforms.foundryEvent.value, lighting.eventLight.texture);
  assert.equal(shader.uniforms.foundryEventRect.value, lighting.eventLight.rect);
  assert.match(shader.fragmentShader, /foundryEventLit\(foundryDeckXZ, foundryOccHere\) \* \(1\.0 - foundryOccHere\.r\)/,
    'the plate receives the directional flash where machinery does not occlude it');
  assert.match(shader.fragmentShader, /vec3 here = foundryEventAt\(at\)/);
});

test('the Foundry paint value order keeps hulls ahead of hazard stripes', () => {
  assert.equal(FOUNDRY_PAINT_LIGHT_RESPONSE, 0.35);
});

test('the Foundry intro uses its remaining preparation slot for the first scheduled ship', async () => {
  const attempted = [];
  const state = { mode: 'flight', run: { phase: 'wave_intro' }, render: {} };
  const owner = {
    state,
    renderer: {},
    scene: new THREE.Scene(),
    vf: { build(entity) {
      attempted.push(entity.type);
      state.run.phase = 'active';
      return null;
    } },
  };
  const rows = [
    { key: 1, capacity: 1, warmCount: 1, exemplar: { type: 'asteroid', data: {} } },
    { key: 2, capacity: 1, warmCount: 1, enemyId: 'wasp_swarmer', opensWave: true, scheduled: 1,
      exemplar: { type: 'ship', data: {} } },
  ];
  const result = await render._prepareFlightStockReserve.call(owner, rows, () => state.run.phase === 'wave_intro', 2);
  assert.deepEqual(attempted, ['ship']);
  assert.equal(result.finishedPhase, 'active');
  assert.equal(owner.scene.children.length, 0);
});

// SWARM-ONE-ROUND-AUTHORITY-1 (389eacfba1b): round 4 is one course entry in every room, a gun-proof Bruiser, a Tug and
// nine Wasps; the old Foundry round 4 (Wasps + a Choir) is gone. The reserve still stages the round's opening bodies first.
test('round four prepares the opening Bruiser and Wasps before deepening the Wasp reserve', async () => {
  const run = { ruleset: 'swarm', seed: 73311, arenaId: FOUNDRY_ARENA_ID, modifiers: [], telemetry: {} };
  const wave = planOrdinarySwarmRound(run, 4);
  assert.deepEqual(wave.schedule.map(row => [row.enemyId, row.count, row.atTick]), [
    ['wasp_swarmer', 5, 0], ['bruiser_brawler', 1, 0], ['wasp_swarmer', 4, 12], ['load_tug', 1, 24],
  ]);
  const plan = planFoundryVisualReserve(wave, { arenaId: run.arenaId, seed: run.seed });
  const rows = withFoundryStowawayReserve(plan.rows);
  const wasp = rows.find(row => row.enemyId === 'wasp_swarmer');
  assert.equal(wasp.openingCount, 5);
  assert.equal(wasp.scheduled, 9);
  const bruiser = rows.find(row => row.enemyId === 'bruiser_brawler');
  assert.equal(bruiser.openingCount, 1);

  for (const openingWaspsAlreadyStaged of [0, wasp.openingCount]) {
    const attempted = [];
    const state = { mode: 'flight', run: { phase: 'wave_intro' }, render: {} };
    const owner = {
      state, renderer: {}, scene: new THREE.Scene(),
      vf: { build(spec) { attempted.push(spec.data.lootTableId); return new THREE.Group(); } },
      // the body-family ledger is not under test; the real owner calls this inside the try block
      _noteBodyFamilyWarmed() {},
    };
    const bindings = {
      THREE,
      reconcileFoundryFlightBoundaries: () => new Map([[wasp.key, wasp.stowawayCount + openingWaspsAlreadyStaged]]),
      createFoundryFlightPreparationEntity: spec => spec,
      requestAuthoredUpgrade: async () => ({ status: 'prepared' }),
      stageFoundryFlightBoundary: async (_spec, boundary) => { boundary.removeFromParent(); return true; },
      disposeRejectedFoundryFlightBoundary: async boundary => boundary.removeFromParent(),
      yieldToBrowser: async () => {},
    };
    const prepare = new Function(...Object.keys(bindings),
      `return ({ ${render._prepareFlightStockReserve.toString()} })._prepareFlightStockReserve;`)(...Object.values(bindings));
    const result = await prepare.call(owner, rows, () => true, 4);
    const earlyWasps = Array(wasp.openingCount - openingWaspsAlreadyStaged).fill(wasp.enemyId);
    // Every opening body is staged before the Wasp reserve deepens (their order among themselves is the reserve's).
    const opening = [...earlyWasps, bruiser.enemyId, 'load_tug'];
    assert.deepEqual(attempted.slice(0, opening.length).sort(), [...opening].sort(),
      'the round-4 opening bodies (the Bruiser, the Tug and the unstaged opening Wasps) are prepared first');
    assert.equal(attempted[opening.length], wasp.enemyId, 'then the Wasp reserve deepens');
    assert.equal(result.shipMissing, 0);
    assert.equal(owner.scene.children.length, 0);
  }
});

test('Foundry scenery mounts exclusively on Swarm Foundry entry and retires with the renderer', () => {
  const run = Object.freeze({ kind: 'survival', arenaId: FOUNDRY_ARENA_ID });
  const player = Object.freeze({ pos: Object.freeze({ x: 600, z: 400 }) });
  const entities = new Map([[1, player]]);
  const state = Object.freeze({ mode: 'flight', run, entities, playerId: 1, render: sessionRender(),
    settings: Object.freeze({ video: Object.freeze({ shadows: false }) }) });
  const owner = {
    state,
    scene: new THREE.Scene(),
    _markShadowReceiversDirty() {},
    _ensureKeyLightShadows() {},
    _syncShadowMapEnabled() {},
    _updateShadowFollow() {},
    // The hall admission compile gate (registerHardAdmissionGate) is exercised by the
    // boot path, not these mount/retire pins — the stub admits nothing.
    _admitFoundryHallForFlight: async () => null,
    _syncFoundrySet: render._syncFoundrySet,
    _reconcileFoundrySetWithRun: render._reconcileFoundrySetWithRun,
  };
  for (const [event, arena] of [['sector:enter', run.arenaId], ['swarm:arenaEntered', 'lagrange_crucible']]) {
    assert.equal(isFoundrySetEntry(event, arena), false);
    assert.equal(owner._syncFoundrySet(event, { arenaId: arena }), false);
    assert.equal(owner.scene.children.length, 0);
  }
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), true);
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), false);
  assert.equal(owner.scene.children.length, 1);
  const deck = owner._foundrySet.root;
  assert.deepEqual(owner._foundrySet.center, { x: 600, z: 140 }, 'before the worker receipt, the pilot is 260 WU from the hearth');
  assert.deepEqual([deck.position.x, deck.position.z], [600, 140]);
  assert.equal(owner._syncFoundrySet('sector:enter', run), false, 'an ordinary sector update preserves the active Foundry');
  assert(owner._foundrySet.root === deck, 'the same scene root stays attached');
  owner._foundryHallAnchor = { x: 800, z: -1200 };
  deck.removeFromParent();
  assert.equal(owner._reconcileFoundrySetWithRun(), true, 'the live run restores an unexpectedly detached deck');
  assert.equal(owner.scene.children.length, 1);
  const restored = owner._foundrySet;
  assert.deepEqual(restored.center, owner._foundryHallAnchor, 'a worker-provided centre takes precedence over the current pilot');
  assert.deepEqual([restored.root.position.x, restored.root.position.z], [800, -1200]);
  // Owner release checklist 2026-11-20: Shadows Off must mean off in the Foundry too. The set
  // used to force the sun shadow map on over the player's setting.
  assert.equal(owner._shadowSettingOn, false, 'the Foundry honours Shadows Off');
  assert.deepEqual([...entities], [[1, player]]);
  assert.equal(owner._syncFoundrySet('sector:enter', { kind: 'adventure' }), true);
  assert.equal(owner.scene.children.length, 0);
  assert.equal(owner._shadowSettingOn, false);
});

test('ordinary space arenas choose the open stage before the run mirror and replace a same-arena deck', async () => {
  for (const arenaId of ['cryo_drift', 'lagrange_crucible']) {
    const legacyRun = { kind: 'survival', ruleset: 'scored', arenaId, retireToken: 1 };
    const owner = {
      state: { mode: 'flight', run: legacyRun, entities: new Map([[1, { pos: { x: 40, z: 60 } }]]), playerId: 1, render: sessionRender() },
      scene: new THREE.Scene(),
      _markShadowReceiversDirty() {},
      // The hall admission compile gate (registerHardAdmissionGate) is exercised by the
    // boot path, not these mount/retire pins — the stub admits nothing.
    _admitFoundryHallForFlight: async () => null,
    _syncFoundrySet: render._syncFoundrySet,
      _syncArenaStageSet: render._syncArenaStageSet,
      _reconcileFoundrySetWithRun: render._reconcileFoundrySetWithRun,
    };
    const entryRun = arenaStageRunForEntry('swarm:arenaEntered', arenaId, legacyRun);
    assert.equal(owner._syncFoundrySet('swarm:arenaEntered', entryRun), true);
    const initialSpace = owner._arenaStageSet;
    assert.equal(initialSpace.spaceLevel, true);
    assert.equal(initialSpace.diagnostics().planet, true);
    assert.equal(initialSpace.root.getObjectByName(`arena-stage-plates-${arenaId}`), undefined);

    owner.state.run = { kind: 'survival', arenaId };
    assert.equal(owner._reconcileFoundrySetWithRun(), false);
    assert.equal(owner._arenaStageSet, initialSpace);

    assert.equal(owner._syncFoundrySet('sector:enter', arenaStageRunForEntry('sector:enter', arenaId, legacyRun)), true);
    const legacy = owner._arenaStageSet;
    assert.equal(legacy.spaceLevel, undefined);
    assert.ok(legacy.root.getObjectByName(`arena-stage-plates-${arenaId}`));
    assert.equal(initialSpace.root.parent, null);

    owner.state.run = { ...legacyRun, ...entryRun, retireToken: 2 };
    assert.equal(owner._reconcileFoundrySetWithRun(), true);
    const corrected = owner._arenaStageSet;
    assert.equal(corrected.spaceLevel, true);
    assert.notEqual(corrected.ready, legacy.ready);
    assert.equal(legacy.root.parent, null);

    owner._arenaStageSpace = { arenaId, token: 2, at: { x: -80, z: -220 } };
    assert.equal(owner._reconcileFoundrySetWithRun(), false);
    assert.equal(owner._arenaStageSet, corrected, 'the first anchor receipt reuses the prepared space stage');
    assert.deepEqual(corrected.center, { x: -80, z: -220 });
    assert.equal(corrected.spaceToken, 2);
    assert.equal(owner.scene.children.length, 1);
    await corrected.ready;
    corrected.dispose();
  }
});

test('the Foundry keeps shadows when the player turns them on', () => {
  const run = Object.freeze({ arenaId: FOUNDRY_ARENA_ID });
  const state = Object.freeze({ run, entities: new Map(), playerId: 1, render: sessionRender(),
    settings: Object.freeze({ video: Object.freeze({ shadows: true }) }) });
  const owner = {
    state,
    scene: new THREE.Scene(),
    _markShadowReceiversDirty() {},
    _ensureKeyLightShadows() {},
    _syncShadowMapEnabled() {},
    _updateShadowFollow() {},
    // The hall admission compile gate (registerHardAdmissionGate) is exercised by the
    // boot path, not these mount/retire pins — the stub admits nothing.
    _admitFoundryHallForFlight: async () => null,
    _syncFoundrySet: render._syncFoundrySet,
  };
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), true);
  assert.equal(owner._shadowSettingOn, true);
  const casters = owner._foundrySet.root.children.filter(object => object.castShadow);
  assert.ok(casters.length > 0);
  owner._syncFoundrySet('sector:enter', run);
  assert.ok(casters.every(object => object.castShadow === false));
});

test('the level anchors the set at its centre; round plates stand on foundations to the floor', () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene);
  const at = { x: 1800, z: 2500 };
  const hall = planFoundryHall({ at });
  // The level's pieces are collision-only bodies; any one of them places the whole set.
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const levelRow = { pos: Object.freeze(piece.pos), rot: 0, alive: true,
    data: Object.freeze({ roomKind: piece.kind, roomToyId: piece.id, foundryHallPiece: piece.hallPiece }) };
  const plate = { id: 'foundry_plate_1', kind: 'plate', pos: { x: at.x + 300, z: at.z - 200 },
    normal: { x: 0, z: 1 }, halfWidth: 48, referenceRadius: 26 };
  const shape = foundryPlateShape(plate);
  const bank = Object.freeze({ pos: Object.freeze(plate.pos), rot: shape.rot, alive: true,
    data: Object.freeze({ roomKind: 'plate', roomToyId: plate.id, roomSolidId: 'survival-room-w3-foundry_plate_1',
      foundryPlate: Object.freeze(shape) }) });
  assert.equal(set.installBanks(Object.freeze([levelRow, bank]), 3), true);
  set.frame(0, { toLocal: (p, out) => { out.x = p.x - 1800; out.z = p.z - 2500; } });
  set.root.updateMatrixWorld(true);
  assert.ok(set.root.position.length() < 1e-8, 'the set sits on the level centre');
  const walls = set.root.getObjectByName('Foundry bank foundations');
  assert.equal(walls.count, 9);
  const matrix = new THREE.Matrix4();
  walls.getMatrixAt(0, matrix);
  const foundation = new THREE.Box3().copy(walls.geometry.boundingBox).applyMatrix4(matrix);
  assert.ok(Math.abs(foundation.max.y + shape.halfHeight) < 1e-5);
  assert.ok(Math.abs(foundation.min.y - FOUNDRY_DECK_Y) < 1e-5);
  assert.ok(Math.abs(matrix.elements[12] + at.x - bank.pos.x) < 1e-4);
  assert.ok(Math.abs(matrix.elements[14] + at.z - bank.pos.z) < 1e-4);
  const authoredFoundation = matrix.clone();
  const parts = new THREE.Box3();
  const wallTrim = walls.geometry.attributes.foundryIsland;
  const sides = [];
  for (let index = 0; index < walls.count; index++) {
    walls.getMatrixAt(index, matrix);
    parts.union(walls.geometry.boundingBox.clone().applyMatrix4(matrix));
    sides.push(Math.round(wallTrim.getY(index) * 255));
  }
  assert.ok(2 * shape.halfDepth - (foundation.max.z - foundation.min.z) > 1, 'the rail is recessed to avoid coplanar faces');
  // Each end's position is rounded independently into the instanced Float32 buffer.
  assert.ok(Math.abs(parts.max.x - parts.min.x - 2 * shape.halfWidth) < 2e-5);
  assert.ok(Math.abs(parts.max.z - parts.min.z - 2 * shape.halfDepth) < 2e-5);
  assert.equal(sides.filter(id => id === STEEL.hub).length, 2, 'two hydraulic seats in either build');
  assert.ok(parts.max.y > 0.9 * shape.halfHeight && parts.max.y <= shape.halfHeight,
    'the through-deck cover sits above the stencil and stays below the impact rim');
  assert.equal(sides.filter(id => id === STEEL.toothOchre).length, 4, 'a pair of shoes per bank face');
  const bankCamera = new THREE.PerspectiveCamera();
  bankCamera.position.set(300, 100, -320);
  bankCamera.updateMatrixWorld(true);
  const bankFocus = new THREE.Vector3(300, FOUNDRY_DECK_Y, -150);
  assert.equal(set.applyStaticSectorVisibility(bankCamera, bankFocus), true);
  assert.ok(walls.userData.sightlineCutawayCount > 0, 'a plate foundation blocking the player is cut away');
  walls.getMatrixAt(0, matrix);
  assert.notDeepEqual(matrix.elements, authoredFoundation.elements);
  bankCamera.position.set(1500, 100, -320);
  bankCamera.updateMatrixWorld(true);
  assert.equal(set.applyStaticSectorVisibility(bankCamera, bankFocus), true);
  assert.equal(walls.userData.sightlineCutawayCount, 0, 'the foundation returns outside the widened exit corridor');
  walls.getMatrixAt(0, matrix);
  assert.deepEqual(matrix.elements, authoredFoundation.elements);
  const level = set.root.getObjectByName('Foundry machinery and trusses');
  assert.ok(level && level.instanceMatrix.count > 1000, 'the whole level is one instanced draw');
  assert.ok(level.count < level.instanceMatrix.count, 'offscreen machines stay out of the draw');
  const workLenses = set.root.getObjectByName('Foundry work-lamp lenses');
  const bankLenses = set.root.getObjectByName('Foundry bank marker lenses');
  assert.equal(workLenses.instanceColor, null);
  assert.equal(bankLenses.instanceColor, null, 'bank marker lenses omit unused instanceColor to share program');
  // A non-axis-aligned bank used to turn its foundation the opposite way to
  // its live collision slab. Include every fitting and the plate's low pass.
  const angle = 0.39;
  const oblique = { ...bank, rot: angle, data: { ...bank.data, roomSolidId: 'survival-room-w4-foundry_plate_1' } };
  assert.equal(set.installBanks([levelRow, oblique], 4), true);
  const inverse = new THREE.Matrix4().makeRotationY(-angle).setPosition(300, 0, -200).invert();
  let cap = -1;
  for (let index = 0; index < walls.count; index++) {
    walls.getMatrixAt(index, matrix);
    matrix.premultiply(inverse);
    const bounds = walls.geometry.boundingBox.clone().applyMatrix4(matrix);
    assert.ok(Math.max(-bounds.min.x, bounds.max.x) <= shape.halfWidth + 1e-4);
    assert.ok(Math.max(-bounds.min.z, bounds.max.z) <= shape.halfDepth + 1e-4);
    if (bounds.max.y > 0) cap = index;
  }
  assert.ok(cap >= 0);
  bankCamera.position.set(300, 6, -250);
  bankCamera.updateMatrixWorld(true);
  set.applyStaticSectorVisibility(bankCamera, bankFocus.set(300, 0, -150));
  assert.equal(walls.userData.sightlineHidden[cap], 0, 'the service cover stays on the plate at low altitude');
  const authoritativeCenter = { x: -510, z: 760 };
  set.anchorHall(authoritativeCenter);
  levelRow.alive = false;
  assert.equal(set.installBanks([], 5), true, 'the transported hall remains mounted without any live marker row');
  set.frame(0);
  assert.deepEqual([set.root.position.x, set.root.position.z], [authoritativeCenter.x, authoritativeCenter.z]);
  set.dispose();
  assert.equal(scene.children.length, 0);
});

test('Foundry rebases visible pieces once and hidden pieces on their first visible frame', t => {
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = scene.matrixWorldAutoUpdate = false;
  const set = createFoundrySet(scene);
  t.after(() => set.dispose());
  const origin = { x: 0, z: 0 };
  const membrane = { toLocal: (position, out) => {
    out.x = position.x - origin.x;
    out.z = position.z - origin.z;
  } };
  set.anchorHall({ x: 800, z: -1200 });
  set.frame(1 / 60, membrane);
  const frozen = set.root.children.filter(child => !child.matrixAutoUpdate && child.matrixWorldAutoUpdate);
  assert.ok(frozen.length > 1, 'the deck contains multiple settled draw owners');
  const hidden = frozen.filter(child => !child.visible);
  assert.ok(hidden.length && hidden.length < frozen.length);
  for (const child of hidden) child.visible = true;
  updatePresentedSceneMatrices(scene);
  const oldPositions = frozen.map(child => new THREE.Vector3().setFromMatrixPosition(child.matrixWorld));
  for (const child of hidden) child.visible = false;
  const writes = frozen.map(child => t.mock.method(child.matrixWorld, 'multiplyMatrices'));
  const rootCompose = t.mock.method(set.root, 'updateMatrix');
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);
  assert.equal(rootCompose.mock.callCount(), 0);
  assert.ok(writes.every(write => write.mock.callCount() === 0));

  origin.x = 300;
  origin.z = -400;
  set.frame(1 / 60, membrane);
  updatePresentedSceneMatrices(scene);
  assert.equal(rootCompose.mock.callCount(), 1);
  for (const child of hidden) {
    assert.equal(writes[frozen.indexOf(child)].mock.callCount(), 0, child.name);
    child.visible = true;
  }
  updatePresentedSceneMatrices(scene);
  for (let i = 0; i < frozen.length; i++) {
    assert.equal(writes[i].mock.callCount(), 1, `${frozen[i].name} must follow the rebase once`);
    const rebased = new THREE.Vector3().setFromMatrixPosition(frozen[i].matrixWorld);
    assert.deepEqual(rebased, oldPositions[i].sub(new THREE.Vector3(origin.x, 0, origin.z)));
  }
});

test('Foundry set pieces mount their authored LOD1 body, once per source record', async () => {
  const { recordAtLod } = await import('../src/render/arenaSets/foundrySet.js');
  const prim = (name, tags) => ({ name, tags, geometry: {}, material: {} });
  const record = { assetId: 'x', primitives: [prim('COLLISION_HULL'), prim('LOD0_Hull'), prim('LOD1_Hull'), prim('LOD2_Hull'), prim('Trim', { lod: 'lod1' })] };
  const at = recordAtLod(record);
  assert.deepEqual(at.primitives.map((p) => p.name), ['COLLISION_HULL', 'LOD0_Hull', 'Trim']);
  assert.ok(at.primitives.slice(1).every((p) => p.tags.lod === 'lod0'), 'presented as the mount path\'s lod0');
  assert.equal(recordAtLod(record), at, 'cached per source record');
  const lod0Only = { primitives: [prim('LOD0_Hull')] };
  assert.equal(recordAtLod(lod0Only), lod0Only, 'a package without LOD1 is mounted unchanged');
});

test('the level is composed bays on a zoned floor, and no two finished faces share a plane', async () => {
  const arch = await import('../src/render/arenaSets/foundryLevelArchitecture.js');
  const { FOUNDRY_BAYS, FOUNDRY_OBSTACLE_KINDS } = await import('../src/data/foundryHall.js');
  const rows = arch.buildFoundryLevelRows();
  const plan = arch.FOUNDRY_LEVEL_PLAN;
  const machines = plan.solids.filter((s) => s.hallPiece === 'obstacle');
  // Bays, not a scatter: every machine belongs to a bay, and every bay has several machines.
  assert.ok(FOUNDRY_BAYS.length >= 30, `the floor is laid out in bays (${FOUNDRY_BAYS.length})`);
  assert.ok(machines.every((m) => typeof m.bay === 'string' && FOUNDRY_OBSTACLE_KINDS[m.obstacle]));
  assert.ok(machines.length >= 150, `the bays are full of machines (${machines.length})`);
  // Authored machines stand in the bays (racks, gantries, conveyor trusses), one rack per pitch.
  const rackRows = machines.filter((m) => m.obstacle === 'rack2' || m.obstacle === 'rack3');
  assert.equal(rows.props.racks.length, rackRows.reduce((n, m) => n + (m.obstacle === 'rack3' ? 3 : 2), 0));
  assert.equal(rows.props.gantries.length, machines.filter((m) => m.obstacle === 'gantry').length);
  assert.ok(rows.props.trusses.length > 0);
  // Floor zones.
  assert.ok(rows.paint.length > 500, 'bay outlines, lanes, chevrons, thresholds and grates are painted');
  for (const row of rows.paint) assert.ok(row[1] - row[4] / 2 > FOUNDRY_DECK_Y - 1e-6, 'paint never sinks into the plates');
  // HIT-FEEL-1's rule for every row the set draws: two differently coloured faces never share a
  // top plane where their footprints overlap (that is the striped z-fight hatch).
  const tops = new Map();
  for (const row of [...rows.blocks, ...rows.paint]) {
    const key = (row[1] + row[4] / 2).toFixed(3);
    if (!tops.has(key)) tops.set(key, []);
    tops.get(key).push(row);
  }
  let clashes = 0;
  for (const list of tops.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a[6] !== b[6] && Math.abs(a[0] - b[0]) < (a[3] + b[3]) / 2 && Math.abs(a[2] - b[2]) < (a[5] + b[5]) / 2) clashes++;
      }
    }
  }
  assert.equal(clashes, 0, 'no coplanar overlapping faces of different colours');
});

test('the gate door stands open while a hull is still in the gatehouse bay, then shuts behind it', () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene);
  const at = { x: 0, z: 0 };
  const hall = planFoundryHall({ at });
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const levelRow = Object.freeze({ pos: Object.freeze(piece.pos), rot: 0, alive: true,
    data: Object.freeze({ roomKind: piece.kind, roomToyId: piece.id, foundryHallPiece: piece.hallPiece }) });
  const gateIndex = hall.doors.findIndex(door => door.opening === true);
  const door = hall.doors[gateIndex];
  assert.ok(door, 'the level has its gate door');
  // A capital lifted into the bay, deep behind the door plane.
  const boss = { id: 9001, type: 'ship', alive: true, radius: 60,
    pos: { x: door.pos.x - door.normal.x * 90, z: door.pos.z - door.normal.z * 90 },
    data: { runCohort: 'survival' } };
  const leaves = set.root.getObjectByName('Foundry blast door leaves');
  const matrix = new THREE.Matrix4();
  const leafSlide = () => {
    leaves.getMatrixAt(gateIndex * 4, matrix);
    const dx = matrix.elements[12] - door.local.x;
    const dz = matrix.elements[14] - door.local.z;
    return Math.abs(dx * door.along.x + dz * door.along.z);
  };
  // A hull can be published before the station that anchors the hall.
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      let visits = 0;
      const rows = { *[Symbol.iterator]() { visits++; yield boss; yield levelRow; } };
      set.installBanks(rows, 5);
      assert.equal(visits, 1);
      set.frame(1 / 60);
    }
  };
  run(0.1);
  const shut = leafSlide();
  assert.equal(set.gateOpen, 0, 'the warning holds the leaves shut');
  run(0.9);
  assert.ok(set.gateOpen < 1e-8, 'the grind starts after the complete one-second tell');
  run(0.45);
  assert.ok(Math.abs(set.gateOpen - 0.5) < 1e-8, 'half a grind opens half the wedge');
  // Long past the arrival hold: the hull is still inside, so the door still stands open.
  run(8);
  assert.equal(set.gateOpen, 1, 'an open door holds the wedge at full strength');
  run(1 / 60);
  assert.equal(set.gateOpen, 1, 'equal target and position do not make the door bounce closed');
  assert.ok(leafSlide() > shut + door.halfWidth, `the door is open over a hull in the bay (${leafSlide().toFixed(1)} vs ${shut.toFixed(1)})`);
  // Halfway through the door plane: still open.
  boss.pos.x = door.pos.x + door.normal.x * 40;
  boss.pos.z = door.pos.z + door.normal.z * 40;
  run(4);
  assert.ok(leafSlide() > shut + door.halfWidth, 'the door is open while the hull straddles it');
  // Clear of the door: it grinds shut behind it.
  boss.pos.x = door.pos.x + door.normal.x * 400;
  boss.pos.z = door.pos.z + door.normal.z * 400;
  run(6);
  assert.ok(leafSlide() < shut + 1, `the door shuts once the hull is clear (${leafSlide().toFixed(1)})`);
  set.dispose();
});
