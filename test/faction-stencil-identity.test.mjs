import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NPC_STENCIL_STYLE_IDS, STENCIL_STYLE_IDS, stencilSheetFor } from '../src/render/illustratedStencils.js';
import assert from 'node:assert/strict';

import { defaultShipAppearance, SHIP_DECALS } from '../src/core/shipAppearance.js';
import { FACTION_META } from '../src/data/factions.js';
import { PAINT_PROFILES, CIVIL_LIVERY } from '../src/data/palettes.js';
import { buildPaintAppearance, SHIP_DECAL_STOCK } from '../src/data/shipPaints.js';
import { authoredCompositionFingerprintForEntity, flightRootTemplateKey, paletteFor } from '../src/render/partsLibrary.js';
import { createVisualFactory, invalidateVisualFactoryCaches, resolvePalette } from '../src/render/visualFactory.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';
import { stockShipPreviewContext } from '../src/ui/station/screens/shipworks.js';

const routes = [
  ['authored', paletteFor],
  ['procedural', resolvePalette],
];

function expectDecal(entity, expected, description) {
  for (const [name, route] of routes) {
    assert.equal(route(entity).decalId, expected, `${name}: ${description}`);
  }
}

test('generic Reach and Free Frontier ships do not inherit Borrowed Time', () => {
  const reaver = makeEnemySpawnSpec('reaver_pirate', 2, { x: 0, z: 0 });
  assert.equal(reaver.factionId, 'faction_reach');
  assert.equal(reaver.isPlayer, false);
  expectDecal(reaver, 'reach_tag', 'Reaver wears the crews tag, never the player stencil');
  assert.ok(!SHIP_DECALS.includes('reach_tag'), 'the raider tag is not in the player paint rack');

  const frontier = makeShipEntitySpec('ship_drifter', { team: 0, factionId: 'faction_free' });
  expectDecal(frontier, 'livery:faction_free|frontier', 'allied Frontier civil hull wears the owner livery, not the player stencil');
  const otherKestrel = makeShipEntitySpec('ship_kestrel', { team: 0, factionId: 'faction_free' });
  expectDecal(otherKestrel, 'livery:faction_free|frontier', 'another Kestrel wears its owner livery, never the player stencil');
  assert.equal(resolvePalette(otherKestrel).isPlayer, false);
  const paintedKestrel = makeShipEntitySpec('ship_kestrel', {
    team: 0, factionId: 'faction_free', appearance: { hullColor: '#334455' },
  });
  expectDecal(paintedKestrel, 'none', 'a partial NPC paint record does not inherit the starter decal');
  assert.equal(paintedKestrel.data.appearance.hullColor, '#334455');
});

test('new and legacy player Kestrels keep their own default', () => {
  const player = makeShipEntitySpec('ship_kestrel', {
    team: 0, factionId: 'faction_free', isPlayer: true,
    appearance: defaultShipAppearance('ship_kestrel'),
  });
  expectDecal(player, 'borrowed_time', 'new player appearance');
  assert.equal(resolvePalette(player).isPlayer, true);

  const legacy = { ...player, data: { ...player.data } };
  delete legacy.data.appearance;
  expectDecal(legacy, 'borrowed_time', 'legacy player without an appearance record');
  assert.equal(legacy.data.appearance, undefined, 'resolving a legacy appearance does not mutate it');
  const otherPlayerShip = makeShipEntitySpec('ship_drifter', {
    team: 0, factionId: 'faction_free', isPlayer: true,
  });
  expectDecal(otherPlayerShip, undefined, 'other player hulls do not inherit the Kestrel mark');
});

test('saved and paint-rack decal selections take precedence, including bare deck', () => {
  for (const decalId of ['none', 'frontier', 'borrowed_time']) {
    assert.ok(SHIP_DECAL_STOCK.some((row) => row.decalId === decalId));
    const appearance = buildPaintAppearance(defaultShipAppearance('ship_kestrel'), { decalId });
    const player = makeShipEntitySpec('ship_kestrel', {
      team: 0, factionId: 'faction_free', isPlayer: true, appearance,
    });
    expectDecal(player, decalId, `saved paint-rack choice ${decalId}`);
  }
});

test('the stock Hitch preview keeps hero selection but uses the purchased hull appearance', () => {
  const preview = stockShipPreviewContext('ship_kestrel', { cargo: { usedMass: 23 } });
  assert.equal(preview.isPlayer, true);
  assert.equal(preview.stock, true);
  assert.equal(preview.player.cargo.usedMass, 23);
  assert.equal(preview.appearance.decalId, 'none');
  const entity = makeShipEntitySpec(preview.defId, {
    factionId: 'faction_free', isPlayer: preview.isPlayer, appearance: preview.appearance,
  });
  expectDecal(entity, 'none', 'stock hero preview');
  assert.equal(stockShipPreviewContext('not_a_ship', null), null);
});

test('other faction defaults still agree across both ship routes', () => {
  for (const faction of FACTION_META) {
    const entity = makeShipEntitySpec('ship_drifter', { team: 1, factionId: faction.id });
    const expected = PAINT_PROFILES[faction.personality]?.decal || undefined;
    expectDecal(entity, expected, faction.id);
  }
});

test('civil haulers draw a clean owner band with a personality decal', () => {
  const cases = [
    ['faction_scn', 'concord'], ['faction_mts', 'probate'],
    ['faction_dmc', 'industrial'], ['faction_free', 'frontier'],
  ];
  const previousDocument = globalThis.document;
  const rectangles = [];
  const ctx = new Proxy({
    fillRect(x, y, w, h) { rectangles.push([this.fillStyle, x, y, w, h]); },
    measureText() { return { width: 10 }; },
  }, { get(target, key) { return key in target ? target[key] : () => {}; } });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const { ship, team } = TRAFFIC_ROLES.hauler;
    const primaries = new Set();
    for (const [factionId, decal] of cases) {
      const entity = makeShipEntitySpec(ship, {
        team, factionId, ai: { archetype: TRAFFIC_ROLES.hauler.archetype, lawful: true },
      });
      const palette = paletteFor(entity);
      expectDecal(entity, `livery:${factionId}|${decal}`, `${factionId} composes its personality decal`);
      assert.equal(palette.wear, 0);
      assert.equal(resolvePalette(entity).profile.grime, 0);
      const sheet = stencilSheetFor(palette.decalId);
      assert.equal(stencilSheetFor(palette.decalId), sheet, 'each faction reuses its composite sheet');
      const { primary, accent } = CIVIL_LIVERY[factionId];
      const span = sheet.texture.image.width;
      assert.deepEqual(rectangles.slice(-2), [
        [primary, span * 0.20, span * 0.47, span * 0.60, span * 0.06],
        [accent, span * 0.20, span * 0.53, span * 0.60, span * 0.03],
      ]);
      primaries.add(primary);
    }
    assert.equal(primaries.size, cases.length);
    assert.equal(CIVIL_LIVERY.faction_free.primary, '#4ECBE0', 'Frontier civil livery uses the cyan primary');
  } finally {
    globalThis.document = previousDocument;
  }
});

test('the livery never lands on hostile, player or military hulls', () => {
  const hostile = makeEnemySpawnSpec('reaver_pirate', 2, { x: 0, z: 0 });
  const player = makeShipEntitySpec('ship_drifter', { team: 0, factionId: 'faction_free', isPlayer: true });
  const military = makeShipEntitySpec('ship_drifter', { team: 0, factionId: 'faction_scn' });
  const patrol = makeShipEntitySpec(TRAFFIC_ROLES.patrol.ship, {
    team: TRAFFIC_ROLES.patrol.team, factionId: 'faction_scn',
    ai: { archetype: TRAFFIC_ROLES.patrol.archetype, passive: true, lawful: true, spawnContext: 'patrol' },
  });
  for (const [name, route] of routes) {
    assert.ok(!String(route(hostile).decalId || '').startsWith('livery:'), `${name}: hostile hull wears no livery`);
    assert.ok(!String(route(player).decalId || '').startsWith('livery:'), `${name}: player hull wears no livery`);
    assert.ok(!String(route(military).decalId || '').startsWith('livery:'), `${name}: military hull wears no livery`);
  }
  expectDecal(military, 'concord', 'friendly military keeps its authority decal, no band');
  expectDecal(patrol, 'concord', 'neutral patrol keeps its authority decal');
});

test('an explicit appearance choice, none, or the Kestrel starter mark wins over civil livery', () => {
  const bare = makeShipEntitySpec('ship_drifter', { team: 2, factionId: 'faction_scn', appearance: { decalId: 'none' } });
  expectDecal(bare, 'none', 'civil trader that chose bare deck keeps none');
  const chosen = makeShipEntitySpec('ship_drifter', { team: 2, factionId: 'faction_scn', appearance: { decalId: 'frontier' } });
  expectDecal(chosen, 'frontier', 'civil trader that chose a rack decal keeps it');
  const player = makeShipEntitySpec('ship_kestrel', {
    team: 0, factionId: 'faction_free', isPlayer: true, appearance: defaultShipAppearance('ship_kestrel'),
  });
  expectDecal(player, 'borrowed_time', 'the player Kestrel starter mark suppresses livery');
});

test('cached authored compositions distinguish a legacy player Kestrel from a matching NPC', () => {
  const npc = { id: 'ship', type: 'ship', team: 0, factionId: 'faction_free',
    radius: 5, isPlayer: false, data: { defId: 'ship_kestrel' } };
  const player = { ...npc, isPlayer: true };
  const keyFor = (entity) => flightRootTemplateKey({
    entity, entityPlan: null, palette: paletteFor(entity), releaseMode: false,
    visualSeed: 0, selected: new Map(), wholeShip: true, loadoutFingerprint: 'same',
  });
  assert.notEqual(keyFor(player), keyFor(npc), 'templates cannot transfer the personal stencil');
  assert.notEqual(authoredCompositionFingerprintForEntity(player), authoredCompositionFingerprintForEntity(npc),
    'a control transfer invalidates a staged composition when player status changes');
});

test('procedural nose art keeps the personal motto out of NPCs and stations, and on every player hull', () => {
  const previousDocument = globalThis.document;
  const previousThrow = globalThis.__SF_VISUAL_FACTORY_THROW__;
  globalThis.document = {
    createElement() {
      const canvas = { width: 256, height: 256, style: {}, text: [], addEventListener() {} };
      const context = new Proxy({
        fillText(value) { canvas.text.push(value); },
        createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
        getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText() { return { width: 10 }; },
      }, { get(target, property) { return property in target ? target[property] : () => {}; } });
      canvas.getContext = () => context;
      return canvas;
    },
  };
  globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
  try {
    const factory = createVisualFactory();
    const base = { team: 0, factionId: 'faction_free' };
    const npc = makeShipEntitySpec('ship_kestrel', base);
    const player = makeShipEntitySpec('ship_kestrel', { ...base, isPlayer: true });
    const bare = makeShipEntitySpec('ship_kestrel', { ...base, isPlayer: true, appearance: { decalId: 'none' } });
    const parked = makeShipEntitySpec('ship_kestrel', {
      ...base, isPlayer: false, appearance: defaultShipAppearance('ship_kestrel'),
    });
    const hasPersonalMotto = (root) => {
      let found = false;
      root.traverse((node) => {
        for (const material of [node.material].flat()) {
          if (material?.map?.image?.text?.includes('BORROWED TIME')) {
            assert.equal(material.forceSinglePass, true, 'each flat flank card needs one submission');
            found = true;
          }
        }
      });
      return found;
    };
    const npcRoot = factory.build(npc);
    assert.ok(npcRoot);
    assert.equal(hasPersonalMotto(npcRoot), false, 'NPC has no personal motto');
    const paintedMeshes = [];
    npcRoot.traverse((node) => {
      if (node.material?.userData?.spacefaceHullStencils?.decalId === 'livery:faction_free|frontier') paintedMeshes.push(node);
    });
    assert.ok(paintedMeshes.length, 'fallback hull draws the civil sheet');
    for (const mesh of paintedMeshes) {
      assert.equal(mesh.geometry.attributes.sfHullPosition.count, mesh.geometry.attributes.position.count);
    }
    const playerRoot = factory.build(player);
    assert.ok(playerRoot);
    assert.equal(hasPersonalMotto(playerRoot), true, 'player retains the personal motto');
    const bareRoot = factory.build(bare);
    assert.ok(bareRoot);
    assert.equal(hasPersonalMotto(bareRoot), true, 'the personal mark is the hull own: a bare-deck Hitch keeps it, one rule with the stencil layer');
    const parkedRoot = factory.build(parked);
    assert.ok(parkedRoot);
    assert.equal(hasPersonalMotto(parkedRoot), true, 'parked starter keeps its own personal art');
    const stationRoot = factory.build({ id: 'outpost', type: 'station', radius: 40, team: 0,
      factionId: 'faction_free', data: {} });
    assert.ok(stationRoot);
    assert.equal(hasPersonalMotto(stationRoot), false, 'Frontier stations do not inherit the ship motto');
  } finally {
    invalidateVisualFactoryCaches();
    globalThis.document = previousDocument;
    globalThis.__SF_VISUAL_FACTORY_THROW__ = previousThrow;
  }
});

test('raider and smuggler crews wear the sprayed grin and tally; civil and law hulls stay clean', () => {
  assert.equal(PAINT_PROFILES.pirate.decal, 'reach_tag');
  assert.equal(PAINT_PROFILES.smuggler.decal, 'reach_tag');
  assert.equal(PAINT_PROFILES.independent.decal, null);
  assert.ok(NPC_STENCIL_STYLE_IDS.includes('reach_tag'));
  assert.ok(!STENCIL_STYLE_IDS.includes('reach_tag'));
  const source = readFileSync(new URL('../src/render/illustratedStencils.js', import.meta.url), 'utf8');
  assert.match(source, /function drawReachTag[\s\S]*?drawSmileyCell\(/, 'the grin is the shared smiley cell, no second grin');
  assert.match(source, /function drawReachTag[\s\S]*?killTally\(/, 'the tally scratches are drawn');
});
