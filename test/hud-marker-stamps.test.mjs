import test from 'node:test';
import assert from 'node:assert/strict';

import { createMarkerCanvas, paintFlightMarkers } from '../src/ui/markerCanvas.js';
import { fakeDom } from './helpers/fake-dom.mjs';

// A context that records each paint in device pixels, with the state that shapes it.
function recorder(canvas, log) {
  let state = { m: [1, 0, 0, 1, 0, 0], globalAlpha: 1, shadowBlur: 0, shadowOffsetY: 0, shadowColor: '',
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', dash: '' };
  const stack = [];
  let path = [];
  const round = v => Math.round(v * 1e4) / 1e4;
  const at = (x, y) => [state.m[0] * x + state.m[2] * y + state.m[4], state.m[1] * x + state.m[3] * y + state.m[5]];
  const paint = (op, extra) => log.push({ op, path: path.slice(), alpha: round(state.globalAlpha), blur: state.shadowBlur,
    offset: state.shadowOffsetY, shadow: state.shadowBlur ? state.shadowColor : '', style: op === 'fill' ? state.fillStyle : state.strokeStyle,
    width: op === 'stroke' ? round(state.lineWidth * state.m[0]) : 0, join: state.lineJoin, cap: state.lineCap, dash: state.dash, ...extra });
  const methods = {
    canvas,
    save() { stack.push({ ...state, m: state.m.slice() }); },
    restore() { state = stack.pop(); },
    setTransform(a, b, c, d, e, f) { state.m = [a, b, c, d, e, f]; },
    translate(x, y) { const [e, f] = at(x, y); state.m[4] = e; state.m[5] = f; },
    scale(x, y) { const m = state.m; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; },
    rotate() {},
    beginPath() { path = []; },
    moveTo(x, y) { path.push(at(x, y)); },
    lineTo(x, y) { path.push(at(x, y)); },
    closePath() {},
    arc(x, y, r) { path.push([...at(x, y), r * state.m[0]]); },
    setLineDash(d) { state.dash = d.join(); },
    fill() { paint('fill'); },
    stroke() { paint('stroke'); },
    clearRect() {},
    fillText() {},
    measureText: () => ({ width: 7 }),
    drawImage(image, x, y, w, h) { const [dx, dy] = at(x, y); log.push({ op: 'blit', image, dx, dy, w: w * state.m[0], h: h * state.m[3] }); },
  };
  return new Proxy(methods, {
    get: (t, p) => (p in t ? t[p] : state[p]),
    set: (t, p, v) => { state[p] = v; return true; },
  });
}

function withCanvas(dpr, stamped, run) {
  const saved = { document: globalThis.document, window: globalThis.window, getComputedStyle: globalThis.getComputedStyle };
  const page = [];
  const host = fakeDom().createElement('div');
  const make = log => {
    const canvas = { style: {}, setAttribute() {}, log };
    const context = recorder(canvas, log);
    canvas.getContext = () => context;
    return canvas;
  };
  let first = true;
  const main = make(page);
  globalThis.document = { documentElement: {}, createElement: () => {
    if (first) { first = false; return main; }
    return stamped ? make([]) : main;
  } };
  host.appendChild = () => {};
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: dpr };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  try { return run(createMarkerCanvas(host), page); }
  finally { Object.assign(globalThis, saved); }
}

const marks = Array.from({ length: 20 }, (_, i) => ({
  x: Math.round((101 + i * 47.3) * 10) / 10, y: Math.round((80 + i * 21.7) * 10) / 10,
  relation: ['hostile', 'friendly', 'neutral'][i % 3], shape: ['triangle', 'square', 'diamond'][i % 4 % 3],
  variant: ['', 'on-you', 'down'][i % 5 % 3],
}));
const pads = { count: 6, dots: Array.from({ length: 6 }, (_, i) => ({ x: 300 + i * 31.4, y: 500.6, denied: i === 2 })) };
const scene = () => ({ contactMarkRecs: marks, contactMarkCount: marks.length, floorPads: pads, sensePipCount: 0 });

for (const dpr of [1, 1.25, 1.5, 2]) {
  test(`glowing marks are stamped from sprites that paint what the live strokes painted, DPR ${dpr}`, () => {
    const live = withCanvas(dpr, false, (layer, page) => { paintFlightMarkers(layer, scene()); return page.splice(0); });
    assert.ok(live.length > 60 && live.every(op => op.op !== 'blit'));
    withCanvas(dpr, true, (layer, page) => {
      paintFlightMarkers(layer, scene());
      page.length = 0;
      paintFlightMarkers(layer, scene());
      assert.equal(page.filter(op => op.blur > 0).length, 0, 'no blurred draw on the page canvas');
      assert.equal(page.length, 26, 'one blit a mark');
      const replay = [];
      for (const blit of page) {
        assert.ok(Math.abs(blit.dx - Math.round(blit.dx)) < 1e-6 && Math.abs(blit.dy - Math.round(blit.dy)) < 1e-6);
        assert.ok(Math.abs(blit.w - blit.image.width) < 1e-6, 'sprite pixels land one to one');
        for (const op of blit.image.log) {
          replay.push({ ...op, path: op.path.map(([x, y, ...r]) => [x + blit.dx, y + blit.dy, ...r]) });
        }
      }
      assert.equal(replay.length, live.length);
      replay.forEach((op, i) => {
        const { path, ...state } = op;
        const { path: want, ...wanted } = live[i];
        assert.deepEqual(state, wanted, `paint ${i}`);
        // Centres are placed to the quarter device pixel.
        path.forEach((point, k) => point.forEach((v, n) => assert.ok(Math.abs(v - want[k][n]) <= 0.125 + 1e-6, `paint ${i}: ${v} ${want[k][n]}`)));
      });
    });
  });
}

