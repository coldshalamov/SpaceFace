import assert from 'node:assert/strict';
import test from 'node:test';

import { openingHushesLatchVerb } from '../src/ui/openingLatchVerbRule.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { SECTORS } from '../src/data/sectors.js';
import { dossierTitleTextEffect } from '../src/ui/station/screens/contracts.js';

function openingState(firstThrowSeen = false) {
  return {
    onboarding: {
      active: true,
      finished: false,
      firstThrowSeen,
      beatDoneAt: {},
    },
  };
}

test('opening latch verb speaks only on the lesson body, never on passing traffic', () => {
  const state = openingState();
  const freighter = { id: 'traffic-1', type: 'ship', data: { trafficRole: 'hauler' } };
  const ordinaryRock = { id: 'rock-1', type: 'asteroid', data: { typeId: 'ast_common_rock' } };
  const lessonRock = { id: 'lesson-1', type: 'asteroid', data: { rescueRole: 'rock' } };
  assert.equal(openingHushesLatchVerb(state, freighter), true);
  assert.equal(openingHushesLatchVerb(state, ordinaryRock), true);
  assert.equal(openingHushesLatchVerb(state, lessonRock), false);
  assert.equal(openingHushesLatchVerb(openingState(true), freighter), false,
    'after the first throw the ordinary massline read returns');
});

test('the rescue rock is forward-abeam so Helios stands behind the first lesson', () => {
  for (const draw of [0.25, 0.75]) {
    const specs = makeRescueCastSpecs({ x: 100, z: 200 }, () => draw, { beside: Math.PI / 2 });
    const dx = specs.rock.pos.x - 100;
    const dz = specs.rock.pos.z - 200;
    assert.ok(dz > 30, `rock is ahead of the nose-facing seat (dz ${dz})`);
    assert.ok(Math.abs(dx) > 55, `rock stays readably to one side (dx ${dx})`);
    assert.ok(Math.hypot(dx, dz) > 74 && Math.hypot(dx, dz) < 76, 'rock keeps the authored 75 m lesson range');
  }
});

test('the Helios opening seat is close enough for the harbour rim to enter the rest frame', () => {
  const helios = SECTORS.find((sector) => sector.id === 'sector_helios_prime');
  assert.ok(helios?.openingSeat, 'Helios keeps an authored opening seat');
  const { x, z } = helios.openingSeat;
  const berth = helios.stations.find(st => st.id === 'station_helios');
  // At rest the 16:9 frame spans about 114 m either side and 64 m ahead.
  assert.ok(Math.hypot(Math.max(0, Math.abs(berth.pos.x - x) - 114),
    Math.max(0, Math.abs(berth.pos.z - z) - 64)) < 90);
});

test('a multi-line dossier title types in while a short label still decrypts', () => {
  const oneLine = { getClientRects: () => [{}] };
  const threeLines = { getClientRects: () => [{}, {}, {}] };
  assert.equal(dossierTitleTextEffect(oneLine), 'decrypt');
  assert.equal(dossierTitleTextEffect(threeLines), 'typewriter');
});
