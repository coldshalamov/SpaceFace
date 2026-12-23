// STRUCT-FRAG-BY-BODY — a split ship's pieces resolve by the body the victim
// actually drew, never by its shared ship def. ship_wasp is drawn by five
// unlike bodies (the Lancer Sniper's production Wasp, the Dart, the Choir
// Zealot, the Quiet Ghost); each remainder must come back as its own body.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { victimVisualFor } from '../src/systems/aftermathWrecks.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { HULL_HALVES } from '../src/data/hullHalves.js';
import { fractureBodyFileForEntity, wreckPackagedFile } from '../src/render/visualFactory.js';

// Build each piece's fractureVisual with the live producer's helper, the way
// hullFracture stamps it (victimVisualFor plus the victim's factionId).
function pieceFor(enemyId, fracturePiece, extra = {}) {
  const spec = makeEnemySpawnSpec(enemyId, 1, { x: 0, z: 0 });
  const data = spec.data || spec;
  const factionId = spec.factionId ?? data.factionId ?? null;
  return {
    enemyId,
    intactFile: wholeShipVisualForEntity({ type: 'ship', factionId, data }, { requiredWholeShip: true })?.file || null,
    piece: {
      id: `p-${fracturePiece}-${enemyId}`,
      type: 'wreck',
      data: {
        fracturePiece,
        fractureSeamId: 'light_forward_canopy',
        fractureVictimRadius: 10,
        fractureVisual: { ...victimVisualFor(data), factionId },
        ...extra,
      },
    },
  };
}

for (const enemyId of ['lancer_sniper', 'wasp_swarmer', 'reaver_pirate', 'choir_zealot', 'quiet_ghost']) {
  test(`${enemyId}: each piece draws the ship it came off, and both name it by body`, () => {
    const { intactFile, piece } = pieceFor(enemyId, 'remainder');
    assert.ok(intactFile, `${enemyId} intact ship draws a wholeship file`);
    assert.equal(fractureBodyFileForEntity(piece), intactFile);
    const halves = HULL_HALVES[intactFile];
    assert.equal(wreckPackagedFile(piece), halves ? halves.aft.file : intactFile, 'the heavy piece is the ship it was');

    const seam = pieceFor(enemyId, 'seam').piece;
    assert.equal(fractureBodyFileForEntity(seam), intactFile, 'the offcut still names its own body');
    if (halves) {
      assert.equal(wreckPackagedFile(seam), halves.bow.file, 'and the light one is its bow');
      seam.data.fractureSeamId = piece.data.fractureSeamId = 'light_port_spar';
      assert.equal(wreckPackagedFile(piece), intactFile, 'an old wreck that broke along its side is still whole');
    }
    assert.ok(!Object.values(HULL_HALVES).some(pair => pair.bow.file === wreckPackagedFile(seam)) || halves,
      'no seam piece draws half of another ship');
  });
}

test('a piece naming one authored part has no whole body', () => {
  const { piece } = pieceFor('lancer_sniper', 'seam',
    { fractureVisual: { defId: 'ship_wasp', partId: 'place_aftermath_aft_armor_slab' } });
  assert.equal(fractureBodyFileForEntity(piece), null);
});

test('a plain wreck is not a fracture piece', () => {
  assert.equal(fractureBodyFileForEntity({ id: 'w1', type: 'wreck', data: {} }), null);
  assert.equal(fractureBodyFileForEntity(null), null);
});
