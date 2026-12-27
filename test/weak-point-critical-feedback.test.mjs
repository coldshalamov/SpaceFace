import { createImpactHit } from '../src/combat/damage.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { WEAK_POINTS_BY_CLASS } from '../src/data/weakPoints.js';
import { combat } from '../src/systems/combat.js';
import { createFloatingText, weakPointFloatingTextSpec } from '../src/ui/floatingText.js';

const HIT = { targetId: 2, ownerId: 1, damage: 10, damageType: 'kinetic', pos: { x: -10, z: 0 } };

function fixture(t, { shipClass = 'freighter' } = {}) {
  const player = makeEntity({ type: 'ship', team: 0, pos: { x: -30, z: 0 }, hull: 1000, hullMax: 1000 });
  player.id = 1;
  const target = makeEntity({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, rot: 0,
    hull: 1000, hullMax: 1000, shield: 0, armorHp: 0, data: { shipClass } });
  target.id = 2;
  const state = { playerId: 1, entities: new Map([[1, player], [2, target]]),
    entityList: [player, target], tick: 0, simTime: 0,
    rng() { throw new Error('weak-point hits must not draw simulation RNG'); },
    settings: { gameplay: { difficulty: 'veteran' }, video: { motionReduce: false } } };
  const bus = createBus();
  const receipts = [];
  const damage = [];
  bus.on('combat:weakPointHit', p => receipts.push(p));
  bus.on('combat:damage', p => damage.push(p));
  const system = Object.create(combat);
  system.init({ state, bus, helpers: {} });
  t.after(() => system.kernel.dispose());
  return { state, bus, system, target, receipts, damage };
}

function mountText(t, ctx) {
  const previousDocument = globalThis.document;
  const elements = [];
  const doc = {
    createElement() {
      const el = { id: '', style: {}, className: '', children: [],
        // Drawn-mark pass: the root's text lives in a label child (the mark is an SVG
        // sibling), so the stub derives textContent the way a real element does.
        get textContent() { return this._text !== undefined ? this._text : this.children.map((c) => c.textContent).join(''); },
        set textContent(v) { this.children.length = 0; this._text = v; },
        appendChild(child) { this.children.push(child); return child; } };
      elements.push(el);
      return el;
    },
    getElementById(id) { return elements.find(el => el.id === id) || null; },
  };
  doc.head = doc.createElement();
  doc.body = doc.createElement();
  globalThis.document = doc;
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  // Cosmetic spawn drift is fixed in this fixture; simulation RNG above must never be used.
  t.mock.method(Math, 'random', () => 0.5);
  let projections = 0;
  const text = createFloatingText({ ...ctx, helpers: { worldToScreen(pos) {
    projections++;
    return { x: 100 + pos.x, y: 100 + pos.z, onScreen: true };
  } } });
  // G16-04 shares the visible-word ledger between HUD layers. End each mount's
  // lifetime here, just as the runtime does when replacing the HUD.
  t.after(() => text.destroy());
  const pool = doc.getElementById('sf-floattext').children;
  return { text, pool, doc, visible: () => pool.filter(el => el.style.display === 'block'),
    allocations: () => elements.length, projections: () => projections };
}

test('every existing weak-point class emits deterministic critical metadata with its unchanged bonus', t => {
  const f = fixture(t);
  for (const [shipClass, wp] of Object.entries(WEAK_POINTS_BY_CLASS)) {
    f.target.data.shipClass = shipClass;
    const before = structuredClone(f.target);
    const first = f.system._weakPointMult(HIT.targetId, HIT.ownerId, HIT.pos);
    const second = f.system._weakPointMult(HIT.targetId, HIT.ownerId, HIT.pos);
    assert.equal(first, wp.bonusMult);
    assert.equal(second, wp.bonusMult);
    const receipt = f.receipts.at(-1);
    assert.deepEqual(receipt, { targetId: 2, ownerId: 1, label: wp.label, mult: wp.bonusMult,
      critical: true, criticalLabel: 'CRIT', pos: { x: -10, z: 0 } });
    assert.deepEqual(receipt, f.receipts.at(-2));
    assert.notEqual(receipt.pos, HIT.pos, 'receipt snapshots the hit position');
    assert.deepEqual(structuredClone(f.target), before, 'receipt creation must not mutate the target');
  }
  assert.equal(f.receipts.length, Object.keys(WEAK_POINTS_BY_CLASS).length * 2);
});

test('weak-point flashes keep measured height or use the elevated target for a planar hit', t => {
  const f = fixture(t);
  f.target.pos.y = 18;
  const heights = [];
  f.bus.on('combat:damage', p => heights.push(p.pos.y));
  for (const y of [undefined, 0, 21]) {
    f.bus.emit('projectile:hit', createImpactHit({ ...HIT, pos: { ...HIT.pos, y } }));
  }
  assert.deepEqual(f.receipts.map(cue => cue.pos.y), [18, 0, 21]);
  assert.deepEqual(heights, [18, 0, 21]);
});

test('projectile hit produces one critical callout and one correctly multiplied damage number', t => {
  const f = fixture(t);
  const dom = mountText(t, f);
  f.bus.emit('projectile:hit', createImpactHit(HIT));
  assert.equal(f.receipts.length, 1);
  assert.equal(f.damage.length, 1);
  assert.equal(f.damage[0].applied, 16);
  assert.equal(f.target.hull, 984);
  // FB-019: a player-caused hull hit also paints its layer pip between the callout and the
  // number (a flat mark — no rise velocity). The entrance pop is no longer a class: the ORRERY
  // sweep folded it into the JS snap-spring popScale, so every spawn is exactly 'sf-ft ' + cls.
  assert.deepEqual(dom.visible().map(el => [el.textContent, el.className]), [
    ['CRIT · DRIVE COIL', 'sf-ft sf-ft--weak sf-ft--critical'],
    ['', 'sf-ft sf-ft--pip sf-ft--pip-hull'],
    ['16', 'sf-ft sf-ft--hull'],
  ]);
  // An ordinary hit in the same burst still aggregates solely into the numeric receipt.
  f.bus.emit('projectile:hit', createImpactHit({ ...HIT, pos: { x: 10, z: 0 } }));
  assert.equal(f.receipts.length, 1);
  assert.equal(f.target.hull, 974);
  assert.deepEqual(dom.visible().map(el => el.textContent), ['CRIT · DRIVE COIL', '', '26']);
  assert.equal(dom.visible()[2].className, 'sf-ft sf-ft--hull sf-ft--big');
});

// FB-019: player-caused hull hits paint their layer pip beside the number (a control receipt,
// not a crit path) — only the non-player-attacker case keeps a pip-free list.
const ORDINARY = [['10', 'sf-ft sf-ft--hull']];
const WITH_PIP = [['', 'sf-ft sf-ft--pip sf-ft--pip-hull'], ['10', 'sf-ft sf-ft--hull']];
for (const [name, options, hit, expected] of [
  ['outside the weak arc', {}, { ...HIT, pos: { x: 10, z: 0 } }, WITH_PIP],
  ['a hull without a weak point', { shipClass: 'fighter' }, HIT, WITH_PIP],
  ['a non-player attacker', {}, { ...HIT, ownerId: 3 }, ORDINARY],
  ['no hit position', {}, { ...HIT, pos: null }, WITH_PIP],
]) {
  test(`${name} keeps ordinary damage and floating text unchanged`, t => {
    const f = fixture(t, options);
    const dom = mountText(t, f);
    const result = f.system.onHit(createImpactHit(hit));
    assert.equal(result.ok, true);
    assert.deepEqual(f.receipts, []);
    assert.equal(f.damage.length, 1);
    assert.equal(f.damage[0].applied, 10);
    assert.equal(f.target.hull, 990);
    assert.deepEqual(dom.visible().map(el => [el.textContent, el.className]), expected);
  });
}

test('legacy and malformed weak-point payloads retain their existing text and class behavior', () => {
  assert.equal(weakPointFloatingTextSpec(null), null);
  assert.equal(weakPointFloatingTextSpec({ critical: true }), null);
  for (const critical of [undefined, false, 1, 'true']) {
    assert.deepEqual(weakPointFloatingTextSpec({ ...HIT, label: 'DRIVE COIL', critical }),
      { text: 'DRIVE COIL', cls: 'sf-ft--weak' });
  }
  assert.deepEqual(weakPointFloatingTextSpec(HIT), { text: 'WEAK POINT', cls: 'sf-ft--weak' });
  assert.deepEqual(weakPointFloatingTextSpec({ ...HIT, critical: true }),
    { text: 'CRIT · WEAK POINT', cls: 'sf-ft--weak sf-ft--critical' });
});

test('critical text uses the pool and existing reduced-motion lifetime without new frame work', t => {
  const f = fixture(t);
  const dom = mountText(t, f);
  const allocated = dom.allocations();
  f.state.settings.video.motionReduce = true;
  f.state.settings.accessibility = { flashReduce: true };
  f.bus.emit('combat:weakPointHit', { ...HIT, label: 'DRIVE COIL', critical: true });
  f.bus.emit('combat:weakPointHit', { ...HIT, label: 'DRIVE COIL' });
  dom.text.update(0.02);
  const [critical, legacy] = dom.visible();
  assert.equal(critical.style.transform, legacy.style.transform, 'critical uses the existing motion path');
  assert.match(critical.style.transform, /scale\(1\)$/);
  assert.equal(critical.style.opacity, legacy.style.opacity);
  assert.equal(legacy.className, 'sf-ft sf-ft--weak');
  assert.equal(legacy.textContent, 'DRIVE COIL');
  f.state.settings.video.motionReduce = false;
  dom.text.update(0.02);
  const scale = Number(critical.style.transform.match(/scale\(([^)]+)\)$/)[1]);
  // The entrance is the ORRERY §3.5 snap spring (stiffness 420, damping 38, mass 1) solved
  // closed-form in popScale: 1 + 0.3·e^(-ζωt)(cos ωd t + (ζω/ωd) sin ωd t), with ζω = 19
  // exactly. At age 0.04 (two 20 ms update steps) the numeral is still settling from its
  // 1.3 landing — derive the pinned value from the spring's own constants, not a stale
  // ease-out figure. update() writes the scale quantized to 1/200
  // (Math.round(sc * 200) / 200), so quantize the expected value the same way (1.24 here).
  const springW = Math.sqrt(420);
  const springZeta = 38 / (2 * springW);
  const springWd = springW * Math.sqrt(1 - springZeta * springZeta);
  const springAge = 0.04;
  const expectedScale = Math.round((1 + 0.3 * Math.exp(-19 * springAge)
    * (Math.cos(springWd * springAge) + (19 / springWd) * Math.sin(springWd * springAge))) * 200) / 200;
  assert.equal(scale, expectedScale);
  assert.equal(critical.style.transform, legacy.style.transform);
  dom.text.update(1);
  assert.equal(dom.text._activeCount(), 0);
  const projected = dom.projections();
  dom.text.update(1 / 60);
  assert.equal(dom.projections(), projected, 'expired callouts go back to sleep');
  // Fill and wrap the pool, ensuring critical classes cannot leak onto ordinary numbers.
  // (No targetId on these damage events means no layer pip — pips need a resolved target.)
  for (let i = 0; i < dom.pool.length + 1; i++) {
    f.bus.emit('combat:damage', { amount: 5, pos: HIT.pos });
  }
  assert.ok(dom.visible().every(el => el.textContent === '5' && el.className === 'sf-ft sf-ft--hull'));
  assert.equal(dom.allocations(), allocated, 'spawns and updates reuse the existing DOM pool');
});

{
  const settings = { gameplay: { damageNumbers: false } };
  test(`critical callouts respect the damage-number preference ${JSON.stringify(settings)}`, t => {
    const f = fixture(t);
    const dom = mountText(t, f);
    f.state.settings = { ...settings, gameplay: { difficulty: 'veteran', ...settings.gameplay, hitPips: false } };
    f.bus.emit('projectile:hit', createImpactHit(HIT));
    assert.equal(f.receipts.length, 1, 'presentation preferences do not change earned hits');
    assert.equal(f.target.hull, 984);
    assert.equal(dom.text._activeCount(), 0);
  });
}
