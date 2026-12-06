// W2-HUD-ARCRAIL: the pause dial's arc rail measures every word first and writes every seat once.
// A read of a layout property after a style write forces a whole-page layout; the old loop paid one per
// verb (and one per head) on the frame after Esc. These tests use a fake DOM (this repo has no jsdom)
// whose layout getters and seat setters append to ONE ordered log.
import test from 'node:test';
import assert from 'node:assert/strict';

const log = [];
const sizes = { text: 1, btnH: 36, liW: 140 };

class Style {
  constructor(el) { this.el = el; this.v = {}; this.props = {}; }
  get left() { return this.v.left || ''; }
  set left(x) { log.push({ w: 'left', el: this.el.id }); this.v.left = x; }
  get top() { return this.v.top || ''; }
  set top(x) { log.push({ w: 'top', el: this.el.id }); this.v.top = x; }
  setProperty(k, x) { log.push({ w: `prop:${k}`, el: this.el.id }); this.props[k] = x; }
  removeProperty(k) { delete this.props[k]; }
}
class Classes {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...c) { for (const x of c) { if (!this.set.has(x)) log.push({ w: `class+${x}` }); this.set.add(x); } }
  remove(...c) { for (const x of c) { if (this.set.has(x)) log.push({ w: `class-${x}` }); this.set.delete(x); } }
  contains(c) { return this.set.has(c); }
  toggle(c, on) { if (on) this.add(c); else this.remove(c); }
}
let nextId = 1;
class El {
  constructor(tag, ns) {
    this.tag = tag; this.ns = ns; this.id = `${tag}${nextId++}`; this.children = []; this.parentNode = null;
    this.attrs = {}; this.dataset = {}; this.style = new Style(this); this.classList = new Classes(this);
    this._text = ''; this.hidden = false; this.listeners = {}; this.ownerDocument = null;
  }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() { if (!this.parentNode) return null; const c = this.parentNode.children; return c[c.indexOf(this) + 1] || null; }
  get isConnected() { return true; }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
  set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
  set className(v) { this.attrs.class = v; }
  appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; } }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener() {}
  removeEventListener() {}
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  querySelector(sel) {
    for (const n of this.walk()) {
      if (sel.startsWith('.') && (n.attrs.class || '').split(' ').includes(sel.slice(1))) return n;
      if (sel === 'button' && n.tag === 'button') return n;
      if (sel === '[data-awake]' && n.hasAttribute('data-awake')) return n;
    }
    return null;
  }
  closest() { return null; }
  get offsetWidth() { log.push({ r: 'offsetWidth', el: this.id }); return this.tag === 'li' ? sizes.liW : 0; }
  get offsetHeight() { log.push({ r: 'offsetHeight', el: this.id }); return this.tag === 'button' ? sizes.btnH : 0; }
  getComputedTextLength() { log.push({ r: 'textLength', el: this.id }); return String(this.textContent).length * 12; }
  getBoundingClientRect() { log.push({ r: 'rect', el: this.id }); return { left: 0, top: 0, width: 0, height: 0, bottom: 0 }; }
  get clientWidth() { return sizes.hostW; }
  get clientHeight() { return sizes.hostH; }
}

function makeDoc() {
  const doc = {
    head: new El('head'), documentElement: new El('html'), fonts: { status: 'loaded' },
    createElement: (t) => { const e = new El(t); e.ownerDocument = doc; return e; },
    createElementNS: (ns, t) => { const e = new El(t, ns); e.ownerDocument = doc; return e; },
    getElementById: () => null, activeElement: null, createRange: null,
  };
  doc.documentElement.getAttribute = () => null;
  return doc;
}

function mount() {
  const doc = makeDoc();
  globalThis.document = doc;
  const host = doc.createElement('div'); host.ownerDocument = doc;
  const list = doc.createElement('ul');
  host.appendChild(list);
  const groups = [[null, ['Resume']], ['Game', ['Save', 'Load']], ['Ship', ['Controls', 'Audio', 'Video']], ['Exit', ['Quit']]];
  for (const [g, verbs] of groups) for (const v of verbs) {
    const li = doc.createElement('li'); if (g) li.dataset.group = g;
    const b = doc.createElement('button'); b.textContent = v; li.appendChild(b); list.appendChild(li);
  }
  return { doc, host, list };
}

const { createArcRail } = await import('../src/ui/orrery/arcRail.js');
globalThis.setTimeout = globalThis.setTimeout || (() => 0);

function rail(opts = {}) {
  sizes.hostW = 1280; sizes.hostH = 720; sizes.liW = 140; sizes.btnH = 36;
  const m = mount();
  const r = createArcRail({ host: m.host, list: m.list, grouped: true, dense: true, span: 56, ...opts });
  return { ...m, r };
}
const seatsOf = (list) => list.children.map((li) => [li.style.left, li.style.top, li.dataset.row]);

test('every layout read comes before every seat write inside one build', () => {
  const { r } = rail();
  log.length = 0;
  r.layout();
  const firstSeat = log.findIndex((e) => e.w === 'left' || e.w === 'top');
  assert.ok(firstSeat > 0, 'the build wrote seats');
  const lastRead = log.map((e, i) => (e.r ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
  assert.ok(lastRead >= 0, 'the build read sizes');
  assert.ok(lastRead < firstSeat, `a read at ${lastRead} follows a seat write at ${firstSeat}`);
  // and no layout read follows the structural writes of the head pass either: reads cluster in one block
  const reads = log.map((e, i) => (e.r ? i : -1)).filter((i) => i >= 0);
  const writesBetween = log.slice(reads[0], reads[reads.length - 1]).filter((e) => e.w && e.w !== undefined);
  assert.equal(writesBetween.filter((e) => e.w === 'left' || e.w === 'top').length, 0);
  r.dispose();
});

const { pumpUiFrame, resetUiFrameClockForTests } = await import('../src/ui/uiFrameClock.js');
globalThis.requestAnimationFrame = () => 0;
class FakeRO {
  static all = [];
  constructor(cb) { this.cb = cb; FakeRO.all.push(this); }
  observe() {}
  disconnect() {}
}
globalThis.ResizeObserver = FakeRO;

function railWithFonts() {
  resetUiFrameClockForTests();
  FakeRO.all.length = 0;
  // a re-armable fonts.ready: each fire() is one plain build() (the relayout path), not a forced layout()
  const callbacks = [];
  const ready = { then(fn) { callbacks.push(fn); } };
  const resolveReady = () => callbacks.forEach((fn) => fn());
  sizes.hostW = 1280; sizes.hostH = 720; sizes.liW = 140; sizes.btnH = 36;
  const m = mount();
  m.doc.fonts = { status: 'loading', ready };
  const r = createArcRail({ host: m.host, list: m.list, grouped: true, dense: true, span: 56 });
  return { ...m, r, resolveReady, ro: FakeRO.all[FakeRO.all.length - 1] };
}

test('a build always reads; with unchanged measurements it writes nothing, and one changed verb width reseats', () => {
  const { r, list, ro, resolveReady } = railWithFonts();
  pumpUiFrame(); pumpUiFrame();   // the two-frame relayout
  resolveReady(); resolveReady(); // converge: the dial reads its own painted result until it stops moving
  const seatedBefore = seatsOf(list);
  log.length = 0;
  resolveReady();                  // the plain build path (fonts.ready), nothing changed
  assert.ok(log.some((e) => e.r), 'the read pass still runs');
  assert.deepEqual(log.filter((e) => e.w), [], 'unchanged measurements: zero style writes');
  const firstWrite = log.findIndex((e) => e.w);
  assert.equal(firstWrite, -1);
  assert.deepEqual(seatsOf(list), seatedBefore);
  // the same size reported again is not a resize
  log.length = 0;
  ro.cb([]);
  assert.deepEqual(log, [], 'an observer report of the built size does nothing');
  // a verb's measured width changes (the dial's type rules applied): the seats are rewritten
  log.length = 0;
  sizes.liW = 200;
  resolveReady();
  assert.ok(log.some((e) => e.w === 'left'), 'a changed measured width rewrites the seats');
  const firstW = log.findIndex((e) => e.w === 'left' || e.w === 'top');
  assert.ok(log.slice(firstW).every((e) => !e.r), 'every read is still before the seat writes');
  // a changed host width rebuilds too
  log.length = 0;
  sizes.hostW = 1100;
  ro.cb([]);
  assert.ok(log.some((e) => e.w === 'left'), 'a new host width reseats the verbs');
  r.dispose();
});

test('seats equal the pre-change maths for the same sizes', () => {
  const { r, list } = rail();
  r.layout(); r.layout();
  const geo = r.geometry;
  const seats = seatsOf(list);
  // grouped + stacked or one-line: every verb sits at round(cursor) / round(ly - bh/2), row = its stop
  list.children.forEach((li, i) => {
    const row = Number(li.dataset.row);
    const { y } = geo.anchors[row];
    const ly = li.style.top === `${Math.round(y - 36 / 2)}px` ? y : y + 13;
    assert.equal(li.style.top, `${Math.round(ly - 18)}px`, `verb ${i} top`);
    assert.ok(/^\d+px$/.test(li.style.left), `verb ${i} left is a whole px`);
  });
  // verbs on one row advance by width + gap in order
  const byRow = new Map();
  list.children.forEach((li) => { const k = li.dataset.row; byRow.set(k, [...(byRow.get(k) || []), parseFloat(li.style.left)]); });
  for (const lefts of byRow.values()) for (let k = 1; k < lefts.length; k += 1) assert.ok(lefts[k] - lefts[k - 1] >= 140, 'a verb starts after the last one ends');
  assert.ok(seats.length === 7);
  // snapshot of what the pre-batching build (HEAD 848c1dbdfc1) wrote for these exact sizes
  assert.deepEqual(seats, [['317px', '271px', '0'], ['360px', '356px', '1'], ['522px', '356px', '1'], ['360px', '441px', '2'],
    ['522px', '441px', '2'], ['684px', '441px', '2'], ['331px', '526px', '3']]);
  r.dispose();
});
