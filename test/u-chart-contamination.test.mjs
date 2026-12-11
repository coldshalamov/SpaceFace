// fh2-u-chart-contamination — the chart shows how contaminated a sector is,
// once you have surveyed it. Driven through the live producers:
// recordContaminationKnowledge (the writer the ecology system calls when a
// site is scanned / a deep read lands) and buildGalaxyModel (the model every
// galaxy tile is drawn from). No hand-set band fields.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAlienEcologyState } from '../src/data/alienEcologyState.js';
import {
  DOMAIN_THRESHOLD,
  contaminationBandFor,
  recordContaminationKnowledge,
} from '../src/data/alienEcology.js';
import { buildGalaxyModel, galaxyMapScreen } from '../src/ui/galaxyMap.js';

const CHARON = 'sector_charon_expanse';
const VEIL = 'sector_veil_nebula';

function makeState() {
  return {
    simTime: 120,
    world: {
      currentSectorId: CHARON,
      alienEcology: createAlienEcologyState(),
    },
  };
}

test('contaminationBandFor: a saved heavy note reads heavy, no note reads nothing', () => {
  const state = makeState();
  assert.equal(contaminationBandFor(state, CHARON), null, 'unsurveyed sector shows no band');

  // The exact note the ecology system saves at the domain threshold.
  recordContaminationKnowledge(state, CHARON, DOMAIN_THRESHOLD.knowledge);
  assert.equal(contaminationBandFor(state, CHARON), 'heavy');
  assert.equal(contaminationBandFor(state, VEIL), null, 'a neighbouring unsurveyed sector still shows nothing');
});

test('chart model: a surveyed sector tile carries its band, an unsurveyed one carries none', () => {
  const state = makeState();
  recordContaminationKnowledge(state, VEIL, 'growth confirmed at nursery');

  const model = buildGalaxyModel(state);
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  assert.equal(byId.get(VEIL)?.contaminationBand, 'traces');
  assert.equal(byId.get(CHARON)?.contaminationBand, null);
});

test('hover card: a surveyed heavy sector gains one Contamination line', () => {
  const state = makeState();
  recordContaminationKnowledge(state, CHARON, DOMAIN_THRESHOLD.knowledge);

  const savedCtx = galaxyMapScreen._ctx;
  galaxyMapScreen._ctx = { state, bus: null };
  try {
    const desc = galaxyMapScreen._describeTarget({
      kind: 'sector', id: CHARON, sectorId: CHARON, name: 'Charon Expanse',
      factionId: null, security: 0.5, current: false,
    });
    assert.ok(desc, 'hover card describes the sector');
    const row = (desc.rows || []).find((r) => r.k === 'Contamination');
    assert.equal(row?.v, 'Heavy');
  } finally {
    galaxyMapScreen._ctx = savedCtx;
  }
});
