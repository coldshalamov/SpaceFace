import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  doctrineTellGeometryKey,
  doctrineTellKind,
  queueDoctrineTellGeometryRead,
  resolveDoctrineTellPlacement,
  resolveObjectiveHudLayout,
} from '../src/ui/hud.js';
import { runAfterLayout } from '../src/ui/hudAvoidRects.js';

const hudSource = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');

function overlaps(a, b) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

function chipRect(placement) {
  return {
    x: placement.x - placement.width / 2,
    y: placement.y - placement.height / 2,
    width: placement.width,
    height: placement.height,
  };
}

function doctrineGeometryFixture({ compact = false } = {}) {
  const events = [];
  const doc = { defaultView: { ResizeObserver: class {}, setTimeout() {}, performance: { now: () => 0 } } };
  const parentNode = {
    sample: null,
    appendChild(el) { this.sample = el; el.isConnected = true; events.push('mount hidden full chip'); },
  };
  const chip = (name, classes) => ({
    hidden: false, isConnected: true, parentNode, style: { display: 'inline-flex' },
    classList: { contains: key => classes.has(key), remove: (...keys) => keys.forEach(key => classes.delete(key)) },
    cloneNode() { return chip('specimen', new Set(classes)); },
    remove() { this.isConnected = false; events.push('remove specimen'); },
    getBoundingClientRect() {
      assert.equal(classes.has('is-compact'), false);
      events.push(`read ${name}`);
      return { width: 275, height: 24 };
    },
  });
  const el = chip('live chip', new Set(compact ? ['is-compact'] : []));
  const slot = { el, geometry: { width: 328, height: 40 },
    geometryKey: doctrineTellGeometryKey('INCOMING', 'Sidestep or send it back') };
  return { doc, slot, cache: new Map(), events, parentNode };
}

test('a new tell can seat its first picture before the DOM read and reuse the laid-out full box', () => {
  const { doc, slot, cache, events } = doctrineGeometryFixture();
  events.push('write final tell words and show');
  queueDoctrineTellGeometryRead(slot, cache, doc);
  assert.deepEqual(events, ['write final tell words and show']);
  const seat = resolveDoctrineTellPlacement(1024, 576, { x: 0, y: 260, onScreen: false },
    0, [], null, slot.geometry, { edgeAnchor: true });
  assert.ok(chipRect(seat).x >= 8 && slot.el.style.display === 'inline-flex');

  runAfterLayout(doc);
  assert.deepEqual(events, ['write final tell words and show', 'read live chip']);
  assert.deepEqual(slot.geometry, { width: 283, height: 32 });
  queueDoctrineTellGeometryRead(slot, cache, doc);
  assert.equal(runAfterLayout(doc), false, 'the same words need no further reads');
});

test('a compact tell stays visible while the hidden full geometry is read and then removed', () => {
  const { doc, slot, cache, events, parentNode } = doctrineGeometryFixture({ compact: true });
  queueDoctrineTellGeometryRead(slot, cache, doc);
  assert.equal(parentNode.sample.style.visibility, 'hidden');
  assert.equal(slot.el.classList.contains('is-compact'), true);
  assert.deepEqual(events, ['mount hidden full chip']);

  runAfterLayout(doc);
  assert.deepEqual(events, ['mount hidden full chip', 'read specimen', 'remove specimen']);
  assert.equal(parentNode.sample.isConnected, false);
  assert.equal(slot.el.classList.contains('is-compact'), true);
  assert.deepEqual(cache.get(slot.geometryKey), { width: 283, height: 32 });
});

test('retired or reconfigured tell geometry cannot publish into a reused chip', () => {
  const { doc, slot, cache, events } = doctrineGeometryFixture();
  queueDoctrineTellGeometryRead(slot, cache, doc);
  slot.geometryRead = null;
  slot.geometryKey = doctrineTellGeometryKey('INCOMING', 'Cambie de rumbo');
  queueDoctrineTellGeometryRead(slot, cache, doc);
  runAfterLayout(doc);
  assert.deepEqual(events, ['read live chip']);
  assert.deepEqual([...cache.keys()], [slot.geometryKey]);
});

test('live doctrine telegraphs map to the three player-readable tells', () => {
  assert.equal(doctrineTellKind({ kind: 'engine_flare' }), 'FLYBY');
  assert.equal(doctrineTellKind({ kind: 'attach_spool' }), 'TETHER');
  assert.equal(doctrineTellKind({ kind: 'weapon_charge' }), 'CHARGE');
  assert.equal(doctrineTellKind({ doctrineId: 'interceptor_flyby' }), 'FLYBY');
  assert.equal(doctrineTellKind({ doctrineId: 'tether_control_raider' }), 'TETHER');
  assert.equal(doctrineTellKind({ doctrineId: 'ranged_disengager' }), 'CHARGE');
  assert.equal(doctrineTellKind({ kind: 'ambient' }), null);
});

test('off-screen tell placement stays visible, points truthfully, and avoids persistent HUD anchors', () => {
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const layout = resolveObjectiveHudLayout(width, height);
    const reserved = [layout.objective, layout.vitals, layout.action, layout.rightDock];
    const samples = [
      { x: -600, y: height + 400, onScreen: false },
      { x: width + 700, y: height + 350, onScreen: false },
      { x: width / 2, y: -500, onScreen: false },
      { x: width / 2, y: height + 500, onScreen: false },
    ];
    for (const projected of samples) {
      const placement = resolveDoctrineTellPlacement(width, height, projected, 0);
      assert.ok(placement, 'finite off-screen projection produces a placement');
      const rect = chipRect(placement);
      assert.ok(rect.x >= 0 && rect.y >= 0, 'chip begins inside viewport');
      assert.ok(rect.x + rect.width <= width && rect.y + rect.height <= height,
        'chip ends inside viewport');
      assert.ok(Number.isFinite(placement.directionDeg), 'direction angle is explicit');
      for (const anchor of reserved) {
        assert.equal(overlaps(rect, anchor), false, 'transient tell does not cover a persistent HUD anchor');
      }
    }
  }
});

test('on-screen tells stay enemy-linked but move clear of the one-objective stack', () => {
  const width = 1280;
  const height = 720;
  const layout = resolveObjectiveHudLayout(width, height);
  const projected = {
    x: layout.objective.x + layout.objective.width / 2,
    y: layout.objective.y + layout.objective.height / 2 + 36,
    onScreen: true,
  };
  const placement = resolveDoctrineTellPlacement(width, height, projected, 1);
  assert.equal(placement.onScreen, true);
  assert.equal(overlaps(chipRect(placement), layout.objective), false,
    'enemy-linked chip yields to the persistent objective');
});

test('tell callouts never cover the projected body they warn about', () => {
  const width = 1280;
  const height = 720;
  for (const { edgeAnchor, projected, subjectRect } of [
    {
      edgeAnchor: false,
      projected: { x: 640, y: 360, onScreen: true },
      subjectRect: { x: 586, y: 306, width: 108, height: 108 },
    },
    {
      edgeAnchor: true,
      projected: { x: 640, y: 86, onScreen: true },
      subjectRect: { x: 586, y: 32, width: 108, height: 108 },
    },
  ]) {
    const placement = resolveDoctrineTellPlacement(width, height, projected, 0, null, null, null, {
      edgeAnchor,
      origin: { x: 640, y: 360 },
      subjectRect,
    });
    assert.ok(placement, 'a subject-aware tell still seats');
    assert.equal(overlaps(chipRect(placement), subjectRect), false,
      edgeAnchor ? 'the edge warning yields to the Bruiser silhouette' : 'the world warning yields to the Bruiser silhouette');
  }
});

test('clustered upper-edge threats keep separate bounded labels and stable body offsets', () => {
  for (const [width,height,points,controls] of [
    [1460,900,[[875,48],[910,52],[950,70]],[]],
    [844,390,[[440,24],[458,35],[475,44]],[{x:0,y:250,width:180,height:140},{x:670,y:230,width:174,height:160}]],
  ]) {
    const placed=[];
    for (let i=0;i<points.length;i++) {
      const p={x:points[i][0],y:points[i][1],onScreen:true};
      const result=resolveDoctrineTellPlacement(width,height,p,i,[...controls,...placed]);
      assert.ok(result);
      const rect=chipRect(result);
      assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height);
      for(const other of [...controls,...placed])assert.equal(overlaps(rect,other),false);
      placed.push(rect);
      const moved={...p,x:p.x+2,y:p.y+1};
      const held=resolveDoctrineTellPlacement(width,height,moved,i,[...controls,...placed.slice(0,-1)],
        {x:result.x-p.x,y:result.y-p.y});
      const translated={...rect,x:rect.x+2,y:rect.y+1};
      const layout=resolveObjectiveHudLayout(width,height);
      const blocked=[layout.objective,layout.vitals,layout.action,layout.rightDock,layout.commandDeck,
        ...controls,...placed.slice(0,-1)].filter(Boolean);
      if(translated.x>=8&&translated.y>=8&&translated.x+translated.width<=width-8
        &&translated.y+translated.height<=height-8&&!blocked.some(other=>overlaps(translated,other))){
        assert.equal(held.x-result.x,2);assert.equal(held.y-result.y,1);
      }
    }
  }
});

test('HUD uses one accessible announcement and a max-three reduced-effects chip pool', () => {
  const start = hudSource.indexOf('// ---- M1 doctrine player-tells');
  const end = hudSource.indexOf('// ---- HUD meta-arc', start);
  assert.ok(start >= 0 && end > start, 'M1 tell implementation has an auditable boundary');
  const section = hudSource.slice(start, end);

  assert.match(hudSource, /const TELL_POOL_SIZE = 3;/);
  assert.match(section, /tellRoot\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(section, /tellLiveAssertive\.textContent = announce/);
  assert.equal((section.match(/setAttribute\('aria-live'/g) || []).length, 1,
    'only the shared fallback announcer may declare a live region');
  assert.match(section, /getMotionReduced\(\)/);
  assert.match(section, /getFlashReduced\(\)/);
  assert.match(section, /setStyle\(slot\.dirEl, 'transform', `rotate\(/,
    'off-screen direction glyph rotates toward the projected threat');
  assert.match(section, /resolveDoctrineTellPlacement\(/,
    'runtime uses the tested objective-safe placement helper');
  assert.match(section, /if \(!placement\)[\s\S]*?setDisplay\(slot\.el, true, 'inline-flex'\)/,
    'a tell hidden while projection is unavailable remounts when authoritative placement returns');
  assert.doesNotMatch(section, /\[F\]|\bKeyF\b/,
    'tell/tether copy does not hard-code the default tether key');
});
