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
      // On-screen near the replies side: the first frame already reserves the reply column.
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
        assert.ok(first.x + 312 <= deck.left - 8,
          `${w}x${h}: first placement keeps the replies column clear, got x=${first.x}`);
        for (let i = 0; i < 4; i++) {
          helm.frame(1 / 60, w, h);
          assert.deepEqual(placement(chip), first, `${w}x${h}: steady frames keep the first placement`);
        }
        // Opening the Hinge Works decision later must not move it at all.
        open = true;
        helm.frame(1 / 60, w, h);
        assert.deepEqual(placement(chip), first,
          `${w}x${h}: opening the replies keeps the chip in its final place`);
        for (let i = 0; i < 4; i++) {
          helm.frame(1 / 60, w, h);
          assert.deepEqual(placement(chip), first);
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
      const at = w === 1280 ? { x: 900, y: 400, onScreen: true } : { x: 1200, y: 400, onScreen: true };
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
        worldToScreen: () => at,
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
