// Plants that read the shared Swarm run gate: dead phases answer null, an active run answers itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { badMagnetPlant } from '../src/systems/plants/badMagnetPlant.js';
import { crowdCoinPlant } from '../src/systems/plants/crowdCoinPlant.js';
import { freeForgePlant } from '../src/systems/plants/freeForgePlant.js';
import { gateGawkerPlant } from '../src/systems/plants/gateGawkerPlant.js';
import { loanerGunPlant } from '../src/systems/plants/loanerGunPlant.js';
import { mascotPlant } from '../src/systems/plants/mascotPlant.js';
import { medicMulePlant } from '../src/systems/plants/medicMulePlant.js';
import { nightlyGhostPlant } from '../src/systems/plants/nightlyGhostPlant.js';
import { onTheCallPlant } from '../src/systems/plants/onTheCallPlant.js';

const PLANTS = { badMagnetPlant, crowdCoinPlant, freeForgePlant, gateGawkerPlant, loanerGunPlant, mascotPlant, medicMulePlant, nightlyGhostPlant, onTheCallPlant };

for (const [name, plant] of Object.entries(PLANTS)) {
  test(`${name}: _liveRun is null for inactive, ended and victory, and the run when active`, () => {
    const saved = plant.state;
    try {
      for (const phase of ['inactive', 'ended', 'victory']) {
        plant.state = { run: { kind: 'survival', ruleset: 'swarm', phase } };
        assert.equal(plant._liveRun(), null, `${phase} fires nothing`);
      }
      const live = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
      plant.state = { run: live };
      assert.equal(plant._liveRun(), live);
      plant.state = { run: { kind: 'survival', ruleset: 'other', phase: 'active' } };
      assert.equal(plant._liveRun(), null);
      plant.state = null;
      assert.equal(plant._liveRun(), null);
    } finally {
      plant.state = saved;
    }
  });
}
