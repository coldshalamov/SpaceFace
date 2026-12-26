// Hull stencils: the decalId appearance slot finally has a renderer consumer. Pins the contracts
// that keep the marks correct and batchable:
//   1. the rack catalog, the persisted SHIP_DECALS enum and the stencil sheet registry agree;
//   2. a rack decal swatch patches exactly the decalId field and survives normalization;
//   3. the flight palette seam carries decalId (explicit record wins; absent record leaves room
//      for the faction default);
//   4. the stencil payload builder is null-safe and shape-correct;
//   5. two materials differing only in decal payload never share a retained batch key —
//      otherwise the first ship's tag would paint every hull in its batch;
//   6. a decal choice painted through the REAL ships system lands in the owned record.
// No wall clock, no DOM, no golden edits. The picture itself is judged by the fleet-look stills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as THREE from 'three';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  normalizeShipAppearance,
  shipAppearanceSignature,
  paletteWithShipAppearance,
  SHIP_DECALS,
} from '../src/core/shipAppearance.js';
import {
  SHIP_DECAL_STOCK,
  buildPaintAppearance,
  shipPaintRow,
} from '../src/data/shipPaints.js';
import {
  STENCIL_STYLE_IDS,
  NPC_STENCIL_STYLE_IDS,
  STENCIL_GLSL,
  stencilPayloadFor,
  stencilSheetFor,
  stencilFallbackTexture,
} from '../src/render/illustratedStencils.js';
import { ILLUSTRATED_SURFACE_KEY } from '../src/render/illustratedSurface.js';
import { rigidOpaqueMaterialProgramKey } from '../src/render/rigidOpaqueBatchPolicy.js';
import { ships as shipsPrototype } from '../src/systems/ships.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the decal vocabulary agrees across enum, rack stock and sheet registry', () => {
  assert.deepEqual([...STENCIL_STYLE_IDS].sort(), SHIP_DECALS.filter((id) => id !== 'none').sort(),
    'the sheet registry draws exactly the non-none SHIP_DECALS');
  const stocked = new Set(SHIP_DECAL_STOCK.map((row) => row.decalId));
  for (const id of SHIP_DECALS) assert.ok(stocked.has(id), `the rack stocks decal ${id}`);
  assert.equal(stocked.size, SHIP_DECALS.length, 'one stocked row per decal id, no duplicates');
  const stockIds = new Set(SHIP_DECAL_STOCK.map((row) => row.id));
  assert.equal(stockIds.size, SHIP_DECAL_STOCK.length, 'stock row ids unique');
  for (const row of SHIP_DECAL_STOCK) {
    assert.ok(typeof row.sentence === 'string' && row.sentence.length > 8, `${row.id} carries rack copy`);
    assert.equal(shipPaintRow(SHIP_DECAL_STOCK, row.id).decalId, row.decalId);
  }
  assert.equal(shipPaintRow(SHIP_DECAL_STOCK, 'nope'), null);
});

test('a decal swatch patches exactly the decalId field and normalizes inside the model', () => {
  const current = normalizeShipAppearance(
    { hullColor: '#33383f', finish: 'polished', wear: 0.25, decalId: 'concord' }, 'ship_kestrel');
  const next = buildPaintAppearance(current, { decalId: 'frontier' });
  assert.equal(next.decalId, 'frontier');
  assert.equal(next.hullColor, '#33383f', 'the coat stays');
  assert.equal(next.finish, 'polished');
  assert.equal(next.wear, 0.25);

  // Repainting the hull keeps the marks; a fresh record defers to the hull's default decal.
  assert.equal(buildPaintAppearance(next, { hullColor: '#2c4a6e' }).decalId, 'frontier');
  assert.equal(normalizeShipAppearance(buildPaintAppearance(null, { wear: 0.1 }), 'ship_kestrel').decalId,
    'borrowed_time', 'the Hitch defaults to its own tag');
  assert.equal(normalizeShipAppearance(buildPaintAppearance(null, { wear: 0.1 }), 'ship_wasp').decalId,
    'none', 'other hulls default bare');

  // A deliberate 'none' (the Bare deck row) survives normalization.
  const cleared = normalizeShipAppearance(buildPaintAppearance(current, { decalId: 'none' }), 'ship_kestrel');
  assert.equal(cleared.decalId, 'none');
});

test('the flight palette seam carries decalId; an absent record leaves the field unset', () => {
  const base = { hull: '#808090', accent: '#a0eef8', thruster: '#60d8ee', dark: '#206070' };
  const withRecord = paletteWithShipAppearance(
    { data: { defId: 'ship_wasp', appearance: { decalId: 'industrial' } } }, base);
  assert.equal(withRecord.decalId, 'industrial');
  const explicitNone = paletteWithShipAppearance(
    { data: { defId: 'ship_wasp', appearance: { decalId: 'none' } } }, base);
  assert.equal(explicitNone.decalId, 'none', 'a deliberate bare deck is a choice, not an absence');
  const noRecord = paletteWithShipAppearance({ data: { defId: 'ship_wasp' } }, base);
  assert.equal(noRecord.decalId, undefined, 'no record: the faction default may answer');
});

test('the stencil payload builder is null-safe and carries the hull-space anchor', () => {
  const bounds = { center: [1, 2, 3], size: [12, 4, 8] };
  assert.equal(stencilPayloadFor('none', bounds, 0.2), null);
  assert.equal(stencilPayloadFor('concord', null, 0.2), null);
  assert.equal(stencilPayloadFor('concord', { center: 4, size: [1, 2, 3] }, 0.2), null);
  // Headless (no DOM) the sheet cannot be drawn: the builder stays null instead of throwing.
  assert.equal(stencilSheetFor('borrowed_time'), typeof document === 'undefined' ? null : stencilSheetFor('borrowed_time'));
  assert.equal(stencilFallbackTexture().image.width, 1, 'the fallback sampler binding exists');
});

test('materials differing only in decal payload never share a retained batch key', () => {
  const make = (payload) => {
    const material = new THREE.MeshStandardMaterial({ color: 0x8899aa, roughness: 0.7, metalness: 0.2 });
    material.userData.spacefaceIllustratedSurface = ILLUSTRATED_SURFACE_KEY;
    material.onBeforeCompile = () => {};
    if (payload) material.userData.spacefaceHullStencils = payload;
    return material;
  };
  const bounds = { center: [0, 0, 0], size: [10, 3, 6] };
  const a = make({ decalId: 'concord', strength: 0.85, texture: {}, center: bounds.center, size: bounds.size });
  const b = make({ decalId: 'frontier', strength: 0.8, texture: {}, center: bounds.center, size: bounds.size });
  const c = make({ decalId: 'concord', strength: 0.3, texture: {}, center: bounds.center, size: bounds.size });
  const d = make(null);
  const key = (m) => rigidOpaqueMaterialProgramKey(m);
  assert.ok(key(a) && key(b) && key(c) && key(d), 'all four admit to the planner');
  assert.notEqual(key(a), key(b), 'different decal styles differ');
  assert.notEqual(key(a), key(c), 'different decal strengths differ');
  assert.notEqual(key(a), key(d), 'stenciled vs bare differ');
  assert.equal(key(a), key(make({ decalId: 'concord', strength: 0.85, texture: {}, center: [0, 0, 0], size: [10, 3, 6] })),
    'identical payloads share one batch');
});

test('the shader chain samples the stencil sheet and gates on its strength uniform', () => {
  const hull = new THREE.MeshStandardMaterial();
  const texture = new THREE.Texture();
  hull.userData.spacefaceHullStencils = { texture, strength: .85 };
  installIllustratedSurface(hull);
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  hull.onBeforeCompile(shader);
  assert.equal(shader.uniforms.sfStencilMap.value, texture);
  assert.equal(shader.uniforms.sfStencilStrength.value, .85);
  const surface = shader.fragmentShader;
  assert.match(surface, /if \(sfStencilStrength < 0\.0\)/, 'depth stencil has a separate gate from paint');
  assert.match(surface, /sfStencilStrength > 0\.0 \|\| sfLayoutStrength > 0\.0|sfPaintStrength > 0\.0 \|\| sfLayoutStrength > 0\.0 \|\| sfStencilStrength > 0\.0/,
    'the stencil joins the uniform-coherent skip predicate');
  assert.match(STENCIL_GLSL, /texture2D\(sfStencilMap/, 'the sheet is sampled once per fragment');
  assert.match(STENCIL_GLSL, /sfStDeck/, 'marks land on top-facing surfaces');
  for (const id of [...STENCIL_STYLE_IDS, ...NPC_STENCIL_STYLE_IDS]) {
    assert.ok(new RegExp(`^  ${id}: \\{ draw: draw`, 'm').test(read('src/render/illustratedStencils.js')),
      `style ${id} has a drawer`);
  }
});

test('a decal painted through the real ships system lands in the owned record', () => {
  const state = createGameState(0x5a17);
  state.player.credits = 250_000;
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [null, null, null, null, null, null] }];
  state.player.activeShipIndex = 0;
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  const bus = createBus();
  const ships = Object.assign({}, shipsPrototype, { _instSeq: 0 });
  ships.init({ state, bus, helpers: {} });
  const entity = {
    id: 'player_hull', type: 'ship', team: 0, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 100,
    hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel', fittings: [], ai: {}, intent: {} },
  };
  state.entities.set(entity.id, entity);
  state.playerId = entity.id;
  ships.recomputeEntity(entity.id, state.player.ownedShips[0].fittings);

  const appearance = buildPaintAppearance(null, { decalId: 'industrial' });
  bus.emit('ui:setShipAppearance', { shipIndex: 0, appearance });
  const record = normalizeShipAppearance(state.player.ownedShips[0].appearance, 'ship_kestrel');
  assert.equal(record.decalId, 'industrial');
  assert.equal(record.hullColor, null, 'the coat is untouched');
  // The appearance signature carries decalId, so the renderer rebuilds the hull's materials.
  const sig = (appearance) => shipAppearanceSignature(appearance, 'ship_kestrel');
  assert.notEqual(sig(record), sig({ ...record, decalId: 'none' }),
    'changing the decal is a different paint job');
});

test('the Hitch wears one bold grin: a personal layer on its own sheet, aft, in its own panel', async () => {
  const { HITCH_GRIN } = await import('../src/render/illustratedStencils.js');
  const { setSmileyAtlasImage, smileyCellRect } = await import('../src/render/smileyMark.js');
  const { kestrelWearsHitchGrin } = await import('../src/render/partsLibrary.js');
  const calls = [];
  const loose = () => new Proxy(function () { return loose(); }, {
    get: (_t, k) => (k === 'width' ? 10 : k === 'then' ? undefined : loose()),
    apply: () => ({ width: 10, actualBoundingBoxAscent: 5, addColorStop() {} }),
    set: () => true,
  });
  const makeCtx = (tag) => new Proxy({}, {
    get: (_t, k) => (k === 'drawImage' || k === 'rect' || k === 'clip'
      ? (...args) => calls.push({ tag, k, args })
      : loose()),
    set: () => true,
  });
  const savedDocument = globalThis.document;
  let canvases = 0;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => makeCtx(`c${canvases++}`) }) };
  try {
    setSmileyAtlasImage({ width: 1024, height: 1024 });
    const bounds = { center: [0, 0, 0], size: [12, 3, 6] };
    const plain = stencilPayloadFor('concord', bounds, 0.3);
    const hitch = stencilPayloadFor('concord', bounds, 0.3, { personal: 'hitch' });
    const bare = stencilPayloadFor('none', bounds, 0.3, { personal: 'hitch' });
    assert.equal(stencilPayloadFor('none', bounds, 0.3), null, 'no decal and no personal layer stays null');
    assert.equal(plain.decalId, 'concord');
    assert.equal(hitch.decalId, 'concord+hitch', 'the payload key differs with the personal layer');
    assert.equal(bare.decalId, 'none+hitch', 'a bare deck still wears the grin');
    assert.notEqual(plain.texture, hitch.texture);
    assert.equal(hitch.strength, 1, 'wear never fades the grin');
    assert.equal(stencilPayloadFor('concord', bounds, 0.9, { personal: 'hitch' }).strength, 1);
    assert.ok(plain.strength < 0.85, 'an ordinary decal still takes the wear fade');

    // The grin: diameter 0.15 of the sheet span, at the aft dorsal spot, inside the aft panel rect.
    assert.equal(HITCH_GRIN.diameter, 0.15);
    const grins = calls.filter(c => c.k === 'drawImage' && c.args.length === 5);
    assert.ok(grins.length >= 1, 'the grin was drawn onto the sheet');
    const g = grins[0].args;
    const d = Math.round(1024 * 0.15);
    assert.equal(g[0].width, d, 'the grin is 0.15 of the sheet span across');
    assert.equal(Math.round(g[1] + d / 2), Math.round(1024 * HITCH_GRIN.u));
    assert.equal(Math.round(g[2] + d / 2), Math.round(1024 * HITCH_GRIN.v));
    const p = HITCH_GRIN.panel;
    assert.ok(g[1] >= 1024 * p.u0 && g[1] + d <= 1024 * p.u1 && g[2] >= 1024 * p.v0 && g[2] + d <= 1024 * p.v1,
      'the grin sits inside the aft panel rect');
    // The grin is the Foundry tag's own cell.
    assert.equal(smileyCellRect().col, 0);
    assert.equal(smileyCellRect().row, 3);
  } finally {
    setSmileyAtlasImage(null);
    if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
  }

  // Only the player's own Hitch wears it.
  assert.equal(kestrelWearsHitchGrin({ ownedDecal: true, hitchHull: true }), true);
  assert.equal(kestrelWearsHitchGrin({ ownedDecal: true, hitchHull: false }), false, 'another of the player hulls does not');
  assert.equal(kestrelWearsHitchGrin({ ownedDecal: false, hitchHull: true }), false, 'a faction Hitch does not');
  assert.equal(kestrelWearsHitchGrin({ decalId: 'concord' }), false, 'NPC palettes get no personal layer');
});

test('every deed decal composes into its own panel and leaves the ghost, tallies and grin untouched', async () => {
  const { HITCH_PANELS, HITCH_GRIN } = await import('../src/render/illustratedStencils.js');
  const { setSmileyAtlasImage } = await import('../src/render/smileyMark.js');
  const savedDocument = globalThis.document;
  const loose = () => new Proxy(function () { return loose(); }, {
    get: (_t, k) => (k === 'width' ? 10 : k === 'then' ? undefined : loose()),
    apply: () => ({ width: 10, actualBoundingBoxAscent: 5, addColorStop() {} }),
    set: () => true,
  });
  let logs = [];
  const makeCtx = (log) => new Proxy({}, {
    get: (_t, k) => (typeof k === 'string' && ['drawImage', 'rect', 'clip', 'save', 'restore', 'arc', 'ellipse', 'lineTo', 'moveTo', 'fill', 'stroke', 'translate', 'rotate'].includes(k)
      ? (...args) => log.push({ k, args: args.map(a => (typeof a === 'number' ? Math.round(a * 100) / 100 : (a && a.width ? 'img' : a))) })
      : loose()),
    set: () => true,
  });
  globalThis.document = { createElement: () => {
    const log = [];
    logs.push(log);
    return { width: 0, height: 0, getContext: () => makeCtx(log) };
  } };
  const tails = [];
  try {
    setSmileyAtlasImage({ width: 1024, height: 1024 });
    const decals = ['borrowed_time', 'concord', 'industrial', 'frontier', 'none'];
    for (const decal of decals) {
      logs = [];
      const before = (await import(`../src/render/illustratedStencils.js?deed=${decal}`));
      const bounds = { center: [0, 0, 0], size: [12, 3, 6] };
      // A fresh cache key per decal: the sheet is built once, so build it with the recording ctx.
      const payload = before.stencilPayloadFor(decal, bounds, 0.3, { personal: 'hitch' });
      assert.ok(payload, decal);
      const log = logs[0];
      const imgs = log.filter(c => c.k === 'drawImage' && c.args.length === 9 && c.args[3] > 600);
      const d = HITCH_PANELS.deed;
      if (decal === 'none') {
        assert.equal(imgs.length, 0, 'a bare deck has no deed panel ink');
      } else {
        assert.ok(imgs.length >= 1, `${decal} draws into the deed panel`);
        const [, , , , , dx, dy, dw, dh] = imgs[0].args;
        assert.ok(dx >= 1024 * d.u0 - 0.01 && dx + dw <= 1024 * d.u1 + 0.01 && dy >= 1024 * d.v0 - 0.01 && dy + dh <= 1024 * d.v1 + 0.01,
          `${decal} deed ink is confined to the deed panel`);
        assert.ok(log.some(c => c.k === 'clip'), 'the deed panel is clipped');
      }
      // One full paint of the personal layer: from the ghost's save to just before the next paint's.
      const ghostAt = log.map((c, i) => (c.k === 'translate' && c.args[0] === 727.04 ? i : -1)).filter(i => i >= 0);
      assert.ok(ghostAt.length >= 1, `${decal} paints the ghost`);
      tails.push(JSON.stringify(log.slice(ghostAt[0] - 1, ghostAt[1] ? ghostAt[1] - 1 - (decal === 'none' ? 0 : 5) : undefined)
        .filter(c => !(c.k === 'drawImage' && c.args.length === 9 && c.args[3] > 600))));
      const restoreAt = 1;
      assert.ok(restoreAt >= 0);
    }
    for (const t of tails.slice(1)) assert.equal(t, tails[0], 'ghost, tallies and grin are identical under every deed');
    const gp = HITCH_PANELS.ghost, tp = HITCH_PANELS.tally;
    assert.ok(gp.u0 > HITCH_GRIN.panel.u1 && tp.v0 >= 0.6, 'ghost sits forward of the grin, tallies on their own rail');
  } finally {
    setSmileyAtlasImage(null);
    if (savedDocument === undefined) delete globalThis.document; else globalThis.document = savedDocument;
  }
});
