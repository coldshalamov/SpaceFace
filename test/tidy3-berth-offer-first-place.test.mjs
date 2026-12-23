// TIDY-3 item 5: the "E Fly to berth" chip is placed before it is painted — on its first show,
// after hiding, after a wording change, and when the right-hand replies open. The hint used to
// flip ~380 px across the station the frame the Hinge Works decision appeared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlightHelm } from '../src/ui/flightHelm.js';
import { installDom } from './helpers/mini-dom.mjs';

function world({ stations = [], targetId = null, extra = {} } = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, _flightFrame: extra.frame || null };
  const entities = new Map([[1, player]]);
  for (const s of stations) entities.set(s.id, s);
  return {
    mode: 'flight', playerId: 1, simTime: 10, tick: 600,
    entities, entityList: [...entities.values()],
    player: { targetId },
    nav: { autopilot: null, waypoint: null },
    ui: {},
    ...extra.state,
  };
}
const station = (id, x, z, data = {}) => ({ id, type: 'station', alive: true, name: `Station ${id}`, pos: { x, z }, data });

function setChipSize(chip, width, height = 32) {
  Object.defineProperty(chip, 'offsetWidth', { configurable: true, get: () => (typeof width === 'function' ? width() : width) });
  Object.defineProperty(chip, 'offsetHeight', { configurable: true, get: () => height });
}

function placement(chip) {
  const m = /translate3d\((-?\d+)px,(-?\d+)px,0\)/.exec(chip.style.transform || '');
  assert.ok(m, `chip placement is written: ${JSON.stringify(chip.style.transform)}`);
  return { x: Number(m[1]), y: Number(m[2]) };
}

test('the berth chip is already in its final seat on its first visible frame at 720p and 1080p', () => {
  const dom = installDom();
  try {
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      // Off-screen toward the upper-left: the column rule must land it beside the furniture
      // on the first painted frame, not at (0,0) or the clamped corner.
      {
        const state = world({ stations: [station(10, 5000, 0, { stationId: 'station_helios' })] });
        const root = dom.document.createElement('div');
        const helm = createFlightHelm(root, state, {
          worldToScreen: () => ({ x: -800, y: -400, onScreen: false }),
        });
        const chip = root.querySelector('.sf-helm-offer');
        setChipSize(chip, 312);
        assert.equal(chip.hidden, true, `${w}x${h}: chip starts hidden`);
        helm.frame(1 / 60, w, h);
        assert.equal(chip.hidden, false, `${w}x${h}: chip shows on the first frame`);
        const first = placement(chip);
        assert.ok(first.x >= 388 || first.y >= 320,
          `${w}x${h}: first placement clears the top-left column, got ${first.x},${first.y}`);
        assert.ok(first.x !== 0 || first.y !== 0, `${w}x${h}: never paints at the origin`);
        for (let i = 0; i < 6; i++) {
          helm.frame(1 / 60, w, h);
          assert.deepEqual(placement(chip), first, `${w}x${h}: steady frames keep the first placement`);
        }
        helm.destroy();
      }
      // On-screen beside a station when no decision is open: the right seat is free; the reply
      // column is reserved only while a decision is actually on the glass.
      {
        const at = w === 1280 ? { x: 768, y: 318, onScreen: true } : { x: 1160, y: 520, onScreen: true };
        const deck = w === 1280
          ? { owner: 'decision', left: 926, top: 61, right: 1260, bottom: 303 }
          : { owner: 'decision', left: 1495, top: 61, right: 1900, bottom: 360 };
        const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
        const root = dom.document.createElement('div');
        let open = false;
        const helm = createFlightHelm(root, state, {
          worldToScreen: () => at,
          decisionRect: () => (open ? deck : null),
        });
        const chip = root.querySelector('.sf-helm-offer');
        setChipSize(chip, 312);
        helm.frame(1 / 60, w, h);
        assert.equal(chip.hidden, false);
        const first = placement(chip);
        assert.ok(first.x >= at.x + 34 || first.x + 312 <= at.x - 34,
          `${w}x${h}: first placement sits beside the station, got x=${first.x}`);
        const beside = first.x >= at.x + 34 ? first.x : first.x + 312;
        assert.ok(Math.abs(beside - (first.x >= at.x + 34 ? at.x + 34 : at.x - 34)) <= 1,
          `${w}x${h}: the calm-flight hint uses the near seat beside the station`);
        for (let i = 0; i < 4; i++) {
          helm.frame(1 / 60, w, h);
          assert.deepEqual(placement(chip), first, `${w}x${h}: steady frames keep the first placement`);
        }
        // Opening the Hinge Works decision reserves the replies column; the hint stays beside
        // the station and never paints over it.
        open = true;
        helm.frame(1 / 60, w, h);
        const opened = placement(chip);
        assert.ok(opened.x + 312 <= deck.left - 8 && opened.x >= 24 && opened.x + 312 <= w - 24,
          `${w}x${h}: an open decision keeps the replies column clear, got x=${opened.x}`);
        assert.ok(opened.x >= at.x + 34 || opened.x + 312 <= at.x - 34,
          `${w}x${h}: opening replies leaves the hint beside the station, not across it`);
        for (let i = 0; i < 4; i++) {
          helm.frame(1 / 60, w, h);
          assert.deepEqual(placement(chip), opened);
        }
        helm.destroy();
      }
    }
  } finally {
    dom.restore();
  }
});

test('re-showing after hiding and changing the wording land on the final seat on the first visible frame', () => {
  const dom = installDom();
  try {
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      // Near the right edge so the wide wording takes the left seat and the narrow wording
      // fits on the right — a wording change visibly re-measures and moves the seat.
      const at = w === 1280 ? { x: 940, y: 400, onScreen: true } : { x: 1580, y: 400, onScreen: true };
      const st = { ...station(10, 453, 0), name: 'Helios Station' };
      const state = world({ stations: [st] });
      const root = dom.document.createElement('div');
      let projectOk = true;
      const helm = createFlightHelm(root, state, {
        worldToScreen: () => (projectOk ? at : null),
      });
      const chip = root.querySelector('.sf-helm-offer');
      let textWidth = 312;
      setChipSize(chip, () => (st.name === 'Helios Station' ? 312 : textWidth));
      helm.frame(1 / 60, w, h);
      assert.equal(chip.hidden, false);
      const firstShow = placement(chip);

      projectOk = false;
      helm.frame(1 / 60, w, h);
      assert.equal(chip.hidden, true, `${w}x${h}: chip hides when its station cannot be placed`);
      projectOk = true;
      helm.frame(1 / 60, w, h);
      assert.equal(chip.hidden, false, `${w}x${h}: chip re-shows`);
      const firstReshow = placement(chip);
      assert.deepEqual(firstReshow, firstShow, `${w}x${h}: re-show returns to the same final seat`);
      helm.frame(1 / 60, w, h);
      assert.deepEqual(placement(chip), firstReshow, `${w}x${h}: re-show frame matches settled frames`);

      st.name = 'Io Relay';
      textWidth = 240;
      helm.frame(1 / 60, w, h);
      assert.equal(chip.hidden, false);
      const firstAfterText = placement(chip);
      assert.notDeepEqual(firstAfterText, firstReshow,
        `${w}x${h}: the wording change re-measures the chip width and moves it`);
      for (let i = 0; i < 4; i++) {
        helm.frame(1 / 60, w, h);
        assert.deepEqual(placement(chip), firstAfterText,
          `${w}x${h}: the wording change frame already equals the settled position`);
      }
      helm.destroy();
    }
  } finally {
    dom.restore();
  }
});

test('the berth hint sits beside a station at x=555, 640 and 744 on 720p and 768p, never across it', () => {
  const dom = installDom();
  try {
    for (const [w, h] of [[1280, 720], [1366, 768]]) {
      for (const sx of [555, 640, 744]) {
        const at = { x: sx, y: 300, onScreen: true };
        const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
        const root = dom.document.createElement('div');
        const helm = createFlightHelm(root, state, { worldToScreen: () => at });
        const chip = root.querySelector('.sf-helm-offer');
        setChipSize(chip, 312);
        helm.frame(1 / 60, w, h);
        assert.equal(chip.hidden, false, `${w}x${h} x=${sx}: chip shows`);
        const p = placement(chip);
        const chipBox = { left: p.x, right: p.x + 312, top: p.y, bottom: p.y + 32 };
        const stationBox = { left: sx - 32, right: sx + 32, top: at.y - 32, bottom: at.y + 32 };
        const overlaps = chipBox.left < stationBox.right && chipBox.right > stationBox.left
          && chipBox.top < stationBox.bottom && chipBox.bottom > stationBox.top;
        assert.equal(overlaps, false,
          `${w}x${h} station x=${sx}: chip ${JSON.stringify(chipBox)} overlaps station ${JSON.stringify(stationBox)}`);
        const beside = chipBox.right <= stationBox.left || chipBox.left >= stationBox.right;
        assert.ok(beside, `${w}x${h} station x=${sx}: chip sits beside the station, got x=${p.x}`);
        const gap = chipBox.left >= stationBox.right ? chipBox.left - stationBox.right : stationBox.left - chipBox.right;
        assert.ok(gap <= 16, `${w}x${h} station x=${sx}: chip sits beside the station (gap ${gap}px)`);
        helm.destroy();
      }
    }
  } finally {
    dom.restore();
  }
});

test('when both side seats fail the berth hint sits below the station, never across it', () => {
  const dom = installDom();
  try {
    const at = { x: 300, y: 300, onScreen: true };
    const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
    const root = dom.document.createElement('div');
    const helm = createFlightHelm(root, state, { worldToScreen: (p) => (p.x ? at : { x: 640, y: 560, onScreen: true }) });
    const chip = root.querySelector('.sf-helm-offer');
    setChipSize(chip, 312);
    helm.frame(1 / 60, 1280, 720);
    assert.equal(chip.hidden, false);
    const p = placement(chip);
    assert.ok(p.y >= at.y + 34, `the chip seats below the station, got y=${p.y}`);
    assert.ok(p.y >= 320 || p.x >= 388, 'the below-station seat also clears the top-left furniture');
    const overlaps = p.x < at.x + 32 && p.x + 312 > at.x - 32 && p.y < at.y + 32 && p.y + 32 > at.y - 32;
    assert.equal(overlaps, false, `chip ${p.x},${p.y} does not cover the station`);
    helm.destroy();
  } finally {
    dom.restore();
  }
});

test('when replies overlap the chip near the right edge it steps around them without flipping across the station', () => {
  const dom = installDom();
  try {
    for (const [w, h, at, deck] of [
      [1280, 720, { x: 1160, y: 318, onScreen: true }, { left: 926, top: 61, right: 1260, bottom: 303 }],
      [1920, 1080, { x: 1850, y: 520, onScreen: true }, { left: 1495, top: 61, right: 1900, bottom: 520 }],
    ]) {
      const state = world({ stations: [{ ...station(10, 453, 0), name: 'Helios Station' }] });
      const root = dom.document.createElement('div');
      let open = false;
      const helm = createFlightHelm(root, state, {
        worldToScreen: (p) => (p.x ? at : { x: w / 2, y: h - 160, onScreen: true }),
        decisionRect: () => (open ? { owner: 'decision', ...deck } : null),
      });
      const chip = root.querySelector('.sf-helm-offer');
      setChipSize(chip, 312);
      helm.frame(1 / 60, w, h);
      const before = placement(chip);
      open = true;
      helm.frame(1 / 60, w, h);
      const after = placement(chip);
      assert.equal(after.x, before.x, `${w}x${h}: replies never flip the chip across the station`);
      assert.ok(after.y >= deck.bottom + 8 && after.y + 32 <= h - 268,
        `${w}x${h}: the chip steps just clear of the reply stack (was y=${before.y}, now y=${after.y})`);
      assert.ok(after.y - before.y < 100, `${w}x${h}: the horizontal jump became a small vertical step`);
      assert.ok(after.x + 312 <= at.x, `${w}x${h}: stays on the station's left side instead of flipping across it`);
      helm.destroy();
    }
  } finally {
    dom.restore();
  }
});
