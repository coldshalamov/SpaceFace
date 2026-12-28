import assert from 'node:assert/strict';
import test from 'node:test';

import { hullRailIndex, portraitSaleDial } from '../src/ui/orrery/shipworksLayouts.js';
import {
  calculateSpatialSlotLayout,
  shipworksDockIdForState,
  syncShipworksDockForState,
} from '../src/ui/station/screens/shipworks.js';

test('portrait sale dial clears its index, lower caption and socket words on narrow berths', () => {
  for (const [W, H] of [[296, 174], [336, 178], [366, 220], [406, 239], [656, 256]]) {
    const { hx, hy, R, gutter } = portraitSaleDial(W, H);
    assert.equal(gutter, 0, 'stats stay in the scroll below the offer');
    assert.ok(hy - R - 11 >= 0, 'top index');
    assert.ok(hy - R + 6.5 >= 22, 'top camera key keeps its full 44px touch area');
    assert.ok(hy + R + 16 + 4 <= H, 'caption and descenders');
    const edge = (bearing) => hx + Math.sin(bearing * Math.PI / 180) * (R + 12);
    assert.ok(edge(258) >= 60, 'WEAPON fits on the left');
    assert.ok(W - edge(116) >= 76, 'THRUSTERS fits on the right');
    assert.ok(R >= 66, 'at least a 132px dial even on the narrowest handset');
  }
});

test('portrait offers step by row vertically and retain rail reading order and end stops', () => {
  const step = (i, key) => hullRailIndex(i, 7, key, 2);
  assert.equal(step(1, 'ArrowDown'), 3);
  assert.equal(step(3, 'ArrowUp'), 1);
  assert.equal(step(1, 'ArrowUp'), 1);
  assert.equal(step(5, 'ArrowDown'), 6);
  assert.equal(step(6, 'ArrowDown'), 6);
  assert.equal(step(2, 'ArrowLeft'), 1);
  assert.equal(step(1, 'ArrowRight'), 2);
  assert.equal(step(3, 'Home'), 0);
  assert.equal(step(3, 'End'), 6);
  assert.equal(hullRailIndex(3, 7, 'ArrowDown'), 4);
  assert.equal(hullRailIndex(3, 7, 'ArrowUp'), 2);
});

function dockedAt(stationId) {
  return { ui: { dockedStationId: stationId } };
}

test('modern Shipworks resolves the authored dock backdrop from the docked station', () => {
  assert.equal(shipworksDockIdForState(dockedAt('station_helios')), 'place_dock_interior');
  assert.equal(shipworksDockIdForState(dockedAt('station_coalition')), 'place_dock_interior');
  assert.equal(shipworksDockIdForState(dockedAt('station_smuggler')), 'place_dock_interior');
});

test('modern Shipworks uses the neutral authored dock when station identity is unavailable', () => {
  assert.equal(shipworksDockIdForState(null), 'place_dock_interior');
  assert.equal(shipworksDockIdForState({ ui: {} }), 'place_dock_interior');
  assert.equal(shipworksDockIdForState(dockedAt('station_unknown')), 'place_dock_interior');
});

test('a cached Shipworks mount resynchronizes its accepted dock on every station show', () => {
  const calls = [];
  const mount = { setDockId: (id) => calls.push(id) };
  assert.equal(
    syncShipworksDockForState(mount, dockedAt('station_coalition')),
    'place_dock_interior',
  );
  assert.equal(
    syncShipworksDockForState(mount, dockedAt('station_smuggler')),
    'place_dock_interior',
  );
  assert.deepEqual(calls, ['place_dock_interior', 'place_dock_interior']);
});

test('calculateSpatialSlotLayout keeps hardpoint cards outside the ship silhouette and unstacked', () => {
  const stageWidth = 1100;
  const stageHeight = 460;
  const cx = stageWidth * 0.5; // 550

  // 4 Starter Hitch slots:
  // slot 0: weapon (right wing)
  // slot 1: shield (top dorsal)
  // slot 2: engine (left rear)
  // slot 3: cargo (bottom ventral)
  const projectedSlots = [
    { index: 0, order: 0, x: 620, y: 220, local: { x: 12, y: 0, z: -2 } },
    { index: 1, order: 1, x: 546, y: 160, local: { x: 0, y: 5, z: 0 } },
    { index: 2, order: 2, x: 470, y: 250, local: { x: -10, y: 0, z: 10 } },
    { index: 3, order: 3, x: 554, y: 280, local: { x: 0, y: -4, z: 0 } },
  ];

  const results = calculateSpatialSlotLayout({
    projectedSlots,
    stageWidth,
    stageHeight,
    nodeRadius: 17,
    calloutWidth: 200,
    calloutHeight: 36,
    edgeInset: 12,
    nameplateBottom: 80,
  });

  assert.equal(results.length, 4);

  const leftCards = results.filter((r) => r.isLeft);
  const rightCards = results.filter((r) => !r.isLeft);

  assert.equal(leftCards.length, 2);
  assert.equal(rightCards.length, 2);

  // Left cards must sit completely to the left of the center ship zone
  for (const card of leftCards) {
    assert.ok(card.visualCardRight <= cx - 100, `left card right (${card.visualCardRight}) must clear ship center (${cx - 100})`);
    assert.ok(card.visualCardLeft >= 12, 'left card must stay inside stage bounds');
    // 2026-09-23: leaders leave the rim of the mount bead (0,0 is the dot's centre) toward the card
    // and end on the card's inner edge; the old contract measured from the corner of a 34 px
    // reticle the callout no longer draws.
    assert.match(card.leaderD, /^M -\d+ 0 /, 'left leader line must leave its mount bead toward the left');
    const lEnd = card.leaderD.trim().split(/\s+/).slice(-2).map(Number);
    assert.ok(Math.abs(lEnd[0] - (card.visualCardRight - card.x)) <= 8, 'left leader ends at the right edge of its card (within the gap)');
  }

  // Right cards must sit completely to the right of the center ship zone
  for (const card of rightCards) {
    assert.ok(card.visualCardLeft >= cx + 100, `right card left (${card.visualCardLeft}) must clear ship center (${cx + 100})`);
    assert.ok(card.visualCardRight <= stageWidth - 12, 'right card must stay inside stage bounds');
    assert.match(card.leaderD, /^M \d+ 0 /, 'right leader line must leave its mount bead toward the right');
    const rEnd = card.leaderD.trim().split(/\s+/).slice(-2).map(Number);
    assert.ok(Math.abs(rEnd[0] - (card.visualCardLeft - card.x)) <= 8, 'right leader ends at the left edge of its card (within the gap)');
  }

  // Cards on the same flank must not overlap vertically
  assert.ok(
    Math.abs(leftCards[0].visualCardTop - leftCards[1].visualCardTop) >= 36,
    'left flank cards must have vertical separation',
  );
  assert.ok(
    Math.abs(rightCards[0].visualCardTop - rightCards[1].visualCardTop) >= 36,
    'right flank cards must have vertical separation',
  );
});

test('calculateSpatialSlotLayout scales gracefully for high slot counts (e.g. battleships)', () => {
  const stageWidth = 1280;
  const stageHeight = 520;
  const cx = stageWidth * 0.5;

  const projectedSlots = [
    { index: 0, order: 0, x: 680, y: 180, local: { x: 15, y: 0, z: -10 } },
    { index: 1, order: 1, x: 670, y: 220, local: { x: 14, y: 0, z: -5 } },
    { index: 2, order: 2, x: 660, y: 260, local: { x: 12, y: 0, z: 0 } },
    { index: 3, order: 3, x: 650, y: 300, local: { x: 10, y: 0, z: 5 } },
    { index: 4, order: 4, x: 600, y: 180, local: { x: -15, y: 0, z: -10 } },
    { index: 5, order: 5, x: 610, y: 220, local: { x: -14, y: 0, z: -5 } },
    { index: 6, order: 6, x: 620, y: 260, local: { x: -12, y: 0, z: 0 } },
    { index: 7, order: 7, x: 630, y: 300, local: { x: -10, y: 0, z: 5 } },
  ];

  const results = calculateSpatialSlotLayout({
    projectedSlots,
    stageWidth,
    stageHeight,
    nodeRadius: 17,
    calloutWidth: 200,
    calloutHeight: 36,
    edgeInset: 12,
    nameplateBottom: 90,
  });

  assert.equal(results.length, 8);
  for (let i = 0; i < results.length; i++) {
    const card = results[i];
    if (card.isLeft) {
      assert.ok(card.visualCardRight <= cx - 100);
    } else {
      assert.ok(card.visualCardLeft >= cx + 100);
    }
  }
});
