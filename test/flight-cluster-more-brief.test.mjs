// The HUD More button's spoken brief names what the context wheel actually holds
// (packet row 22). The wheel has no brake, scan or mine slice: brake is its own key, scan is C and
// mine is G. A brief that promises them sends the player looking for a slice that is not there, so
// this pins the two strings flightCluster writes (creation and the live update path) to the real
// `SLICES` list, and fails if a named verb is not on the wheel.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createFlightCluster } from '../src/ui/orrery/flightCluster.js';
import { SLICES } from '../src/ui/contextWheel.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const GROUPS = [
  { name: 'Pull', icon: 'pull', power: 'pull', slots: [{ id: '1', name: 'Pull', key: '1', icon: 'pull', power: 'pull' }] },
];

const BRIEF_BODY = 'Open the context wheel: countermeasures, bombs, cloak, cruise, travel burn, beacons and more';

function clusterModel(overrides = {}) {
  return {
    hull: 80, hullMax: 100,
    shield: 40, shieldMax: 100,
    armor: 30, armorMax: 100,
    energy: 60, energyMax: 100,
    heat: 0.2, heatSlots: [],
    line: { classIndex: 2, tonnageLoggedT: 3000 },
    boost: 0.3, drift: 5, tether: null,
    ordnance: { 1: { state: 'ready', key: '1', label: 'Pull', tip: 'Pull things in' } },
    moreKey: 'Q',
    ...overrides,
  };
}

function moreButton(cluster) {
  // The More seat exists on the visor layout only (the orrery dial has no button row).
  const btn = cluster.el.querySelector('.orr-visor__more');
  assert.ok(btn, 'the visor cluster mounts the More button');
  return btn;
}

// Every verb the brief names must be a real ring slice: the word appears in a slice label, or its
// singular (a trailing "s"/"es" stripped) does. "countermeasures" → "Counter", "bombs" → "Bomb type".
function assertEveryVerbIsASlice(body) {
  const listed = body.split(':').slice(1).join(':')
    .replace(/\band more\b/i, '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  assert.ok(listed.length > 0, `the brief names wheel verbs: ${JSON.stringify(body)}`);
  const labels = SLICES.map((slice) => String(slice.label || '').toLowerCase()).filter(Boolean);
  for (const item of listed) {
    const singular = item.replace(/es$/, '').replace(/s$/, '');
    const onWheel = labels.some((label) => item.includes(label) || label.includes(singular));
    assert.ok(onWheel, `"${item}" is not a context wheel slice (wheel: ${labels.join(', ')})`);
  }
}

test('the More button brief names only real context wheel slices, on creation and on update', () => {
  const dom = installDom();
  let cluster = null;
  try {
    cluster = createFlightCluster({ groups: GROUPS, restSlot: '1', layout: 'visor' });
    // The More seat joins the key row on the first ordnance layout pass. An empty moreKey mounts it
    // while skipping the update write, so the attribute read here is the one creation wrote.
    cluster.update(clusterModel({ moreKey: '' }), null, 1 / 60, false, false);
    const btn = moreButton(cluster);
    const created = btn.getAttribute('data-why-brief');
    assert.equal(typeof created, 'string', 'the More seat carries a brief from birth');
    assert.ok(created.startsWith('More · Q\n'), `creation brief keeps the "More · Q" prefix: ${JSON.stringify(created)}`);
    assert.equal(created.split('\n')[1], BRIEF_BODY, `creation brief body changed: ${JSON.stringify(created)}`);
    assert.doesNotMatch(created, /\b(brake|scan|mine)\b/i, `creation brief names a verb that is not on the wheel: ${JSON.stringify(created)}`);
    assertEveryVerbIsASlice(created.split('\n')[1]);

    // Update path: the shipped cluster repaints the brief from the live moreKey.
    cluster.update(clusterModel({ moreKey: 'Q' }), null, 1 / 60, false, false);
    const live = btn.getAttribute('data-why-brief');
    assert.ok(live.startsWith('More · Q\n'), `update brief keeps the live "More · Q" prefix: ${JSON.stringify(live)}`);
    assert.equal(live.split('\n')[1], BRIEF_BODY, `update brief body changed: ${JSON.stringify(live)}`);
    assert.doesNotMatch(live, /\b(brake|scan|mine)\b/i, `update brief names a verb that is not on the wheel: ${JSON.stringify(live)}`);
    assertEveryVerbIsASlice(live.split('\n')[1]);

    // A rebound More key moves the prefix: the update path was changed, not only creation.
    cluster.update(clusterModel({ moreKey: 'F' }), null, 1 / 60, false, false);
    const rebound = btn.getAttribute('data-why-brief');
    assert.ok(rebound.startsWith('More · F\n'), `rebound brief follows the live key: ${JSON.stringify(rebound)}`);
    assert.equal(rebound.split('\n')[1], BRIEF_BODY, `rebound brief body changed: ${JSON.stringify(rebound)}`);
    assert.equal(btn.getAttribute('aria-label'), 'More actions, key F', 'the aria-label still names the live key');
  } finally {
    cluster?.dispose();
    dom.restore();
  }
});
