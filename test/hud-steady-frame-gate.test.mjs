// Steady-frame gate for the flight HUD (fh2-engine-render-hud-steady-frame-gate).
//
// Scope, honestly: the zero-writes assertion covers the createHud subtree only (the DOM under
// #hud: helm, cluster, floating text, damage indicators and marker DOM mounted inside it).
// fieldHud and crucibleCombatReadout are scan-only coverage (the ratchet below); canvas marker
// repaints are not DOM writes. Measured writes that match a named known site in
// hud-write-budget.json are excluded from the zero assertion by exact kind+detail+element and
// separately bounded — never silently dropped.
//
// The gate drives the real producer: createHud(ctx, alerts) with alerts created as uiRoot does,
// then hud.frame(1/60) x30 to settle and x300 measured, advancing the fake clock by dt per frame
// so time-based writers (alerts expiry, quiet tracker) cannot look falsely quiet. Writes that
// change nothing count as writes (see test/helpers/hud-fake-dom.mjs).
//
// Run: node --test test/hud-steady-frame-gate.test.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createAlerts } from '../src/ui/alerts.js';
import { createHud } from '../src/ui/hud.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const BUDGET = JSON.parse(readFileSync(new URL('./hud-write-budget.json', import.meta.url), 'utf8'));

// --- scanner begin ---
// Source ratchet over the per-frame HUD modules. A site is a raw write pattern
// (.textContent=, .data=, setAttribute(, .style.<prop>=, .style.setProperty(, .style[..]=)
// outside construction code. Construction = top-level code and writes whose nearest named
// enclosing function is a build/mount/init/create-style function; writes inside a nested
// per-frame function (frame/update/paint/tick) count even when that function is defined
// inside a create* mount function. Strings and comments are masked before matching.
const FLIGHT_FRAME_FILES = [
  'src/ui/hud.js',
  'src/ui/masslineHud.js',
  'src/ui/orrery/flightCluster.js',
  'src/ui/orrery/lineRatchet.js',
  'src/ui/flightHelm.js',
  'src/ui/bandHud.js',
  'src/ui/markerCanvas.js',
  'src/ui/floatingText.js',
  'src/ui/alerts.js',
  'src/ui/fieldHud.js',
  'src/ui/damageIndicators.js',
  'src/ui/crucibleCombatReadout.js',
];

const CONSTRUCTION_RE = /^(?:_?(?:build|mount|init|create|make|setup|install|construct|ensure))/;
const CONTROL_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'function', 'else', 'do', 'return', 'typeof', 'new']);

function maskSource(src) {
  let out = '';
  let i = 0;
  const blank = (ch) => (ch === '\n' ? '\n' : ' ');
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') { out += blank(src[i]); i += 1; }
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += blank(src[i]); i += 1; }
      if (i < src.length) { out += '  '; i += 2; }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += blank(c); i += 1;
      while (i < src.length) {
        const ch = src[i];
        out += blank(ch); i += 1;
        if (ch === '\\' && i < src.length) { out += blank(src[i]); i += 1; continue; }
        if (ch === quote) break;
        if (quote !== '`' && ch === '\n') break;
      }
      continue;
    }
    out += c; i += 1;
  }
  return out;
}

function functionNameFor(segment) {
  const kw = CONTROL_KEYWORDS;
  let m = segment.match(/function\s+([A-Za-z_$][\w$]*)\s*\(/);
  if (m) return m[1];
  m = segment.match(/([A-Za-z_$][\w$]*)\s*:\s*(?:async\s+)?function\b/);
  if (m && !kw.has(m[1])) return m[1];
  m = segment.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*)?\(/);
  if (m) return m[1];
  m = segment.match(/([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\b/);
  if (m && !kw.has(m[1])) return m[1];
  m = segment.match(/([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?[A-Za-z_$][\w$]*\s*=>/);
  if (m && !kw.has(m[1])) return m[1];
  m = segment.match(/([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\([^)]*\)\s*=>/);
  if (m && !kw.has(m[1])) return m[1];
  m = segment.match(/([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?:async\s*)?$/);
  if (m && !kw.has(m[1])) return m[1];
  return null;
}

function scanRawWriteSites(src) {
  const masked = maskSource(src);
  const frames = [];
  const stack = [];
  let segStart = 0;
  for (let i = 0; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === '{') stack.push({ name: functionNameFor(masked.slice(segStart, i)), start: i });
    else if (ch === '}') {
      const frame = stack.pop();
      if (frame) frames.push({ name: frame.name, start: frame.start, end: i });
    }
    if (ch === ';' || ch === '{' || ch === '}') segStart = i + 1;
  }
  const nearestNamed = (index) => {
    let best = null;
    for (const frame of frames) {
      if (!frame.name || index <= frame.start || index >= frame.end) continue;
      if (!best || (frame.end - frame.start) < (best.end - best.start)) best = frame;
    }
    return best ? best.name : null;
  };
  const patterns = [
    /\.textContent\s*=(?!=)/g,
    /\.data\s*=(?!=)/g,
    /setAttribute\s*\(/g,
    /\.style\.[A-Za-z_$][\w$-]*\s*=(?!=)/g,
    /\.style\.setProperty\s*\(/g,
    /\.style\[[^\]\n]+\]\s*=(?!=)/g,
  ];
  let count = 0;
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(masked)) !== null) {
      const name = nearestNamed(match.index);
      if (name && !CONSTRUCTION_RE.test(name)) count += 1;
    }
  }
  return count;
}
// --- scanner end ---

// --- the real HUD on the counting fake DOM ---------------------------------------------------
function mountSteadyFixture() {
  const dom = installDom({ countWrites: true, advanceClock: true });
  const doc = dom.doc;
  // Static shelves the game page provides and hud.js looks up: the aim reticle and #alerts.
  const aimReticle = doc.createElement('div');
  aimReticle.id = 'aim-reticle';
  aimReticle.appendChild(doc.createElement('svg'));
  doc.body.appendChild(aimReticle);
  const alertsRoot = doc.createElement('div');
  alertsRoot.id = 'alerts';
  doc.body.appendChild(alertsRoot);

  const bus = createBus();
  const player = {
    id: 'player', type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angle: 0, angVel: 0,
    turnRate: 3.0, hull: 100, hullMax: 100, shield: 60, shieldMax: 60, cap: 100, capMax: 100,
    boost: { energy: 100, max: 100, dashImpulse: 10, dashCdT: 0 },
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };
  const state = {
    mode: 'flight', playerId: 'player', simTime: 0, tick: 0,
    entities: new Map([[player.id, player]]), entityList: [player],
    player: { targetId: null, credits: 500, cargo: { items: {}, usedVolume: 0, capVolume: 40 }, weaponRange: 900, heat: 0 },
    settings: {
      ui: { overviewOpen: false },
      video: { motionReduce: false, flashReduce: false },
      accessibility: { colorblindMode: 'none', reducedMotion: false, reducedFlash: false },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: { boost: false }, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] }, story: { beatIndex: -1 }, nav: {},
    world: { currentSectorId: 'helios', scanPings: {} }, fuel: { current: 100, max: 100 },
  };
  const helpers = {
    worldToScreen: (pos, out) => {
      const o = out || {};
      o.x = 960 + (pos?.x || 0); o.y = 540 + (pos?.z || 0); o.onScreen = true;
      return o;
    },
  };
  const ctx = { bus, state, helpers };
  const hud = createHud(ctx, createAlerts(ctx));
  const hudRoot = doc.getElementById('hud');
  assert.ok(hudRoot, 'the HUD mounts #hud');
  return {
    dom, doc, hud, hudRoot, player, state, bus,
    step(dt = 1 / 60) {
      dom.advanceTime(dt * 1000);
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt);
    },
    steps(n, dt = 1 / 60) { for (let i = 0; i < n; i += 1) this.step(dt); },
    restore() {
      hud.destroy();
      dom.restore();
    },
  };
}

function describeEl(el) {
  if (!el || el.nodeType === 3) return '#text';
  const cls = String(el.className || '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
  return `${String(el.tagName || '?').toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}`;
}

function underRoot(el, root) {
  for (let n = el; n; n = n.parentNode) if (n === root) return true;
  return false;
}

function partitionWrites(writes, hudRoot, knownSites) {
  const under = writes.filter((w) => underRoot(w.el, hudRoot));
  const knownCounts = knownSites.map(() => 0);
  const rest = [];
  for (const write of under) {
    const idx = knownSites.findIndex((site) => write.kind === site.kind
      && write.detail === site.detail
      && describeEl(write.el).includes(site.element));
    if (idx >= 0) knownCounts[idx] += 1;
    else rest.push(write);
  }
  return {
    under,
    rest,
    knownCounts,
    describe: (w) => `${w.kind}:${w.detail} on ${describeEl(w.el)}`,
  };
}

function assertKnownBounds(partitioned, knownSites, label) {
  knownSites.forEach((site, i) => {
    assert.ok(partitioned.knownCounts[i] <= site.maxWritesIn300,
      `${label}: known site ${site.kind}:${site.detail} on ${site.element} (${site.module}) wrote `
      + `${partitioned.knownCounts[i]} times, over its bound ${site.maxWritesIn300} — a bounded one-time `
      + 'transition is past, this is churn now');
  });
}

test('steady gate (createHud subtree only): 300 settled frames write nothing under #hud beyond named bounded known sites', () => {
  const fx = mountSteadyFixture();
  try {
    const startNow = fx.dom.now();
    fx.steps(30);
    assert.ok(fx.dom.writes.length > 0, 'the counter engaged during settle (not falsely quiet)');
    assert.ok(fx.dom.now() > startNow, 'the fake performance clock advanced with the frames');
    fx.dom.resetWrites();
    fx.steps(300);
    const partitioned = partitionWrites(fx.dom.writes, fx.hudRoot, BUDGET.knownSites || []);
    assert.deepEqual(partitioned.rest.map(partitioned.describe), [],
      `a calm flight frame must write nothing under #hud; first writes: `
      + `${partitioned.rest.slice(0, 12).map(partitioned.describe).join(', ')}`);
    assertKnownBounds(partitioned, BUDGET.knownSites || [], '300 settled frames');
  } finally {
    fx.restore();
  }
});

test('hull change shows through the live frame, then the writes stop (createHud subtree only)', () => {
  const fx = mountSteadyFixture();
  try {
    fx.steps(30);
    const shownBefore = fx.hudRoot.textContent;
    fx.dom.resetWrites();
    fx.player.hull = 50;
    fx.steps(3);
    const painted = partitionWrites(fx.dom.writes, fx.hudRoot, []);
    assert.ok(painted.under.length > 0, 'the hull change paints within three frames');
    assert.notEqual(fx.hudRoot.textContent, shownBefore, 'the painted hull readout changed');
    // The hull plate damage trail animates for a few dozen frames (values genuinely moving);
    // after it plays out, settled frames are quiet again apart from named bounded sites.
    fx.steps(300);
    fx.dom.resetWrites();
    fx.steps(30);
    const settled = partitionWrites(fx.dom.writes, fx.hudRoot, BUDGET.knownSites || []);
    assert.deepEqual(settled.rest.map(settled.describe), [],
      `after the change settles, frames must go quiet; first writes: `
      + `${settled.rest.slice(0, 12).map(settled.describe).join(', ')}`);
    assertKnownBounds(settled, BUDGET.knownSites || [], '30 frames after settling');
  } finally {
    fx.restore();
  }
});

test('the counting fake DOM counts style.removeProperty and delete el.style.x writes (no counter bypass)', () => {
  const dom = installDom({ countWrites: true, advanceClock: true });
  try {
    const el = dom.doc.createElement('div');
    dom.hudRoot.appendChild(el);
    dom.resetWrites();
    el.style.setProperty('color', 'red');
    assert.ok(dom.writes.some((w) => w.kind === 'style' && w.detail === 'color'),
      'style.setProperty counts as a style write');
    dom.resetWrites();
    el.style.removeProperty('color');
    assert.ok(dom.writes.some((w) => w.kind === 'style:removeProperty' && w.detail === 'color'),
      `style.removeProperty must count, got: ${dom.writes.map((w) => `${w.kind}:${w.detail}`).join(', ')}`);
    assert.equal(el.style.color, undefined, 'removeProperty still removes the value');
    el.style.opacity = '0.5';
    dom.resetWrites();
    delete el.style.opacity;
    assert.ok(dom.writes.some((w) => w.kind === 'style:delete' && w.detail === 'opacity'),
      `delete el.style.x must count, got: ${dom.writes.map((w) => `${w.kind}:${w.detail}`).join(', ')}`);
    assert.equal(el.style.opacity, undefined, 'delete still removes the value');
  } finally {
    dom.restore();
  }
  const off = installDom();
  try {
    const el = off.doc.createElement('div');
    off.hudRoot.appendChild(el);
    el.style.color = 'red';
    el.style.removeProperty('color');
    delete el.style.color;
    assert.equal(off.writes.length, 0, 'the counter stays off by default; existing helper consumers are unchanged');
  } finally {
    off.restore();
  }
});

test('ratchet: raw per-frame write sites in the flight HUD modules may only fall', () => {
  const budgetModules = BUDGET.modules || {};
  assert.deepEqual(Object.keys(budgetModules).sort(), [...FLIGHT_FRAME_FILES].sort(),
    'the budget covers exactly the flight-frame modules');
  for (const rel of FLIGHT_FRAME_FILES) {
    const src = readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    const actual = scanRawWriteSites(src);
    assert.ok(actual <= budgetModules[rel],
      `${rel}: ${actual} raw write sites outside construction code, over budget `
      + `${budgetModules[rel]} — new raw writers must go through the change-only binder `
      + '(src/ui/kit/bind.js); counts may only fall (test/hud-write-budget.json)');
  }
});
