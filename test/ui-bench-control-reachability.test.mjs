import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom } from './helpers/fake-dom.mjs';
import { readFileSync } from 'node:fs';
import {
  measureControlReachability, resolveBenchControl, snapshotBenchControls,
  parseCssColor, contrastRatio, classifyRing, ringBandContrast, judgeFocusStop, judgeTabOrder, judgePadGraph,
  judgeArrowMoves, imageDiffPixels, formatFocusVerdict, readFocusStop, readFocusStyle, hiddenReason,
  foldedAway, isVisibleElement,
} from '../tools/ui-bench-controls.js';

function fixture() {
  const doc = fakeDom(), nodes = new Map();
  doc.defaultView = { innerWidth: 700, innerHeight: 460,
    getComputedStyle: el => ({ display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto', ...el.style }) };
  doc.querySelectorAll = selector => nodes.get(selector) || [];
  doc.elementFromPoint = () => null;
  const add = (selector, text, box = [520, 410, 100, 26]) => {
    const el = doc.createElement('button');
    el.textContent = text;
    el.contains = node => node === el || el.children.includes(node);
    el.getBoundingClientRect = () => {
      const [left, top, width, height] = box;
      return { left, top, width, height, right: left + width, bottom: top + height };
    };
    nodes.set(selector, [...(nodes.get(selector) || []), el]);
    doc.elementFromPoint = () => el;
    return el;
  };
  return { doc, add };
}

const BUY = '.sx-mkt [data-mode="buy"]';

function control(label, { action = '', parentLabel = 'Crucible' } = {}) {
  const parent = {
    id: '',
    parentElement: null,
    getAttribute: name => name === 'aria-label' ? parentLabel : null,
  };
  return {
    tagName: 'BUTTON', id: '', dataset: { action }, innerText: label, textContent: label,
    parentElement: parent,
    getAttribute: name => name === 'aria-label' ? null : (name === 'data-action' ? action : null),
  };
}

test('a partly off-frame BUY is a finding even when its centre can be clicked', () => {
  const { doc, add } = fixture();
  add(BUY, 'BUY 1', [520, 450, 100, 26]);
  assert.match(measureControlReachability(doc, 'station')[0], /Market BUY.*700×460.*viewport/);
});

test('a receipt covering BUY is named as the failed centre hit', () => {
  const { doc, add } = fixture();
  add(BUY, 'BUY 1');
  doc.elementFromPoint = () => ({ tagName: 'DIV', className: 'sx-receipt', getAttribute: () => null });
  assert.match(measureControlReachability(doc, 'station')[0], /Market BUY.*700×460.*centre.*sx-receipt/);
});

test('hit testing uses the currently visible intersection instead of a clipped center', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1', [20, 30, 100, 30]);
  const clip = doc.createElement('div');
  clip.style.overflowX = 'hidden';
  clip.getBoundingClientRect = () => ({ left: 20, top: 30, right: 60, bottom: 60, width: 40, height: 30 });
  clip.clientWidth = 40; clip.clientHeight = 30;
  clip.appendChild(buy);
  doc.elementFromPoint = (x) => x <= 60 ? buy : null;
  assert.deepEqual(measureControlReachability(doc, 'station'), [],
    'the visible part of a clipped control has a real hit target');
});

test('a display:contents wrapper with computed overflow clips nothing (the phone station tab bar)', () => {
  const { doc, add } = fixture();
  const tab = add(BUY, 'Jobs', [27, 275, 189, 51]);
  const rail = doc.createElement('nav');
  rail.style.display = 'contents';
  rail.style.overflowX = 'auto'; rail.style.overflowY = 'hidden';
  rail.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  rail.clientWidth = 0; rail.clientHeight = 0;
  rail.appendChild(tab);
  assert.deepEqual(measureControlReachability(doc, 'station'), [],
    'a boxless wrapper cannot hide the tab that sits on screen and takes the press');
});

test('a control clipped by a scrollable ancestor is not called intercepted before scrolling', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1', [520, 500, 100, 26]);
  const scroll = doc.createElement('div');
  scroll.style.overflowY = 'auto';
  scroll.getBoundingClientRect = () => ({ left: 500, top: 200, right: 650, bottom: 400, width: 150, height: 200 });
  scroll.clientWidth = 150; scroll.clientHeight = 200;
  scroll.scrollWidth = 150; scroll.scrollHeight = 520;
  scroll.appendChild(buy);
  doc.elementFromPoint = () => scroll;
  assert.deepEqual(measureControlReachability(doc, 'station'), [],
    'the scrollport can reveal this control, so its unscrolled center is not an interception');
});

test('an inner scrollport can reveal a control through an overlapping fixed outer clip', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1', [520, 500, 100, 26]);
  const frame = doc.createElement('div');
  frame.style.overflowY = 'hidden';
  frame.getBoundingClientRect = () => ({ left: 500, top: 200, right: 650, bottom: 400, width: 150, height: 200 });
  frame.clientWidth = 150; frame.clientHeight = 200;
  const scroll = doc.createElement('div');
  scroll.style.overflowY = 'auto';
  scroll.getBoundingClientRect = () => ({ left: 510, top: 210, right: 640, bottom: 370, width: 130, height: 160 });
  scroll.clientWidth = 130; scroll.clientHeight = 160;
  scroll.scrollWidth = 130; scroll.scrollHeight = 520;
  scroll.appendChild(buy);
  frame.appendChild(scroll);
  doc.elementFromPoint = () => scroll;
  assert.deepEqual(measureControlReachability(doc, 'station'), [],
    'the inner scroll can bring the control into the overlapping aperture of both clips');
});

test('an inner scroll can reveal a control when its scrollport only partly overlaps a fixed outer clip', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1', [520, 450, 100, 26]);
  const frame = doc.createElement('div');
  frame.style.overflowY = 'hidden';
  frame.getBoundingClientRect = () => ({ left: 500, top: 200, right: 650, bottom: 340, width: 150, height: 140 });
  frame.clientWidth = 150; frame.clientHeight = 140;
  const scroll = doc.createElement('div');
  scroll.style.overflowY = 'auto';
  scroll.getBoundingClientRect = () => ({ left: 510, top: 300, right: 640, bottom: 460, width: 130, height: 160 });
  scroll.clientWidth = 130; scroll.clientHeight = 160;
  scroll.scrollWidth = 130; scroll.scrollHeight = 520;
  scroll.appendChild(buy);
  frame.appendChild(scroll);
  doc.elementFromPoint = () => scroll;
  assert.deepEqual(measureControlReachability(doc, 'station'), [],
    'the 40px shared aperture can contain the 26px control after inner scrolling');
});

test('non-scrollable clipping remains a reachability failure', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1', [520, 300, 100, 26]);
  const clip = doc.createElement('div');
  clip.style.overflowY = 'hidden';
  clip.getBoundingClientRect = () => ({ left: 500, top: 200, right: 650, bottom: 260, width: 150, height: 60 });
  clip.clientWidth = 150; clip.clientHeight = 60;
  clip.appendChild(buy);
  doc.elementFromPoint = () => clip;
  assert.match(measureControlReachability(doc, 'station').join('\n'), /Market BUY.*non-scrollable ancestor/);
});

test('controls behind an active modal are deferred while its own blocked action is still reported', () => {
  const { doc, add } = fixture();
  const behind = add(BUY, 'BUY 1', [520, 410, 100, 26]);
  const modal = doc.createElement('dialog');
  modal.getBoundingClientRect = () => ({ left: 150, top: 100, right: 550, bottom: 400, width: 400, height: 300 });
  const dialogBuy = doc.createElement('button');
  dialogBuy.textContent = 'BUY confirmation';
  dialogBuy.getBoundingClientRect = () => ({ left: 300, top: 300, right: 400, bottom: 330, width: 100, height: 30 });
  modal.appendChild(dialogBuy);
  modal.contains = node => node === modal || node === dialogBuy;
  dialogBuy.contains = node => node === dialogBuy;
  modal.querySelectorAll = selector => selector.includes('button') ? [dialogBuy] : [];
  doc.querySelectorAll = selector => selector === 'dialog:modal' ? [modal]
    : selector === BUY ? [behind] : [];
  doc.elementFromPoint = () => ({ tagName: 'DIV', className: 'dialog-shield' });
  assert.match(measureControlReachability(doc, 'station').join('\n'), /Active dialog action BUY confirmation.*dialog-shield/);
  assert.doesNotMatch(measureControlReachability(doc, 'station').join('\n'), /Market BUY BUY 1/,
    'the underlying station action is not mislabeled as a dialog failure');
});

test('hidden or non-interactive controls stay in the measure instead of disappearing', () => {
  for (const [property, value] of [['pointerEvents', 'none'], ['visibility', 'hidden'], ['opacity', '0'], ['display', 'none']]) {
    const { doc, add } = fixture();
    add(BUY, 'BUY 1').style[property] = value;
    assert.match(measureControlReachability(doc, 'station')[0], /Market BUY.*700×460.*style/);
  }
});

test('an invisible ancestor fails visibility, while a descendant hit passes', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1'), label = doc.createElement('span');
  buy.appendChild(label);
  doc.elementFromPoint = () => label;
  assert.deepEqual(measureControlReachability(doc, 'station'), []);
  const parent = doc.createElement('div');
  parent.appendChild(buy);
  parent.style.opacity = '0';
  assert.match(measureControlReachability(doc, 'station')[0], /style.*opacity/);
});

test('a control can explicitly restore visibility inside a hidden ancestor', () => {
  const { doc, add } = fixture();
  const buy = add(BUY, 'BUY 1'), parent = doc.createElement('div');
  parent.appendChild(buy);
  parent.style.visibility = 'hidden';
  buy.style.visibility = 'visible';
  assert.deepEqual(measureControlReachability(doc, 'station'), []);
});

test('every station destination is measured by its player-facing name', () => {
  const { doc, add } = fixture();
  add('.sx-dock__group--nav [role="tab"]', 'LEDGER', [-5, 410, 80, 26]);
  assert.match(measureControlReachability(doc, 'station')[0], /Station tab LEDGER.*viewport/);
});

test('absent and not-yet-present receipts do not create findings; visible receipts are checked', () => {
  const { doc, add } = fixture();
  assert.deepEqual(measureControlReachability(doc, 'station'), []);
  const receipt = add('.sx-receipt', 'TRADE CLEARED', [700, 400, 180, 26]);
  receipt.hidden = true;
  assert.deepEqual(measureControlReachability(doc, 'station'), []);
  receipt.hidden = false;
  assert.match(measureControlReachability(doc, 'station')[0], /TRADE CLEARED.*viewport/);
});

test('title and pause menu primaries use the same reachability rules', () => {
  for (const [surface, selector] of [['mainMenu', '.orr-title [data-action], .orr-title--phone [data-action]'], ['pause', '.orr-pause [data-action], .orr-pause--phone [data-action]']]) {
    const { doc, add } = fixture();
    add(selector, 'Resume', [520, 450, 100, 26]);
    assert.match(measureControlReachability(doc, surface)[0], /Resume.*700×460.*viewport/);
  }
});

test('an action the product removed on purpose (hidden row) is not a fault, but CSS-hiding an applicable action is', () => {
  const { doc, add } = fixture();
  const quit = add('.orr-title [data-action], .orr-title--phone [data-action]', 'Quit');
  quit.hidden = true;
  assert.deepEqual(measureControlReachability(doc, 'mainMenu'), []);
  const row = { nodeType: 1, hidden: true };
  const inRow = fixture();
  const cont = inRow.add('.orr-title [data-action], .orr-title--phone [data-action]', 'Continue');
  cont.parentNode = row;
  assert.deepEqual(measureControlReachability(inRow.doc, 'mainMenu'), [], 'a hidden containing row is the same intent');
  const css = fixture();
  css.add('.orr-title [data-action], .orr-title--phone [data-action]', 'New Game').style.display = 'none';
  assert.match(measureControlReachability(css.doc, 'mainMenu')[0], /Title menu New Game.*style prevents reachability/);
});

test('title keys behind Continue\'s open load veil are deferred', () => {
  const { doc, add } = fixture();
  add('.orr-title [data-action], .orr-title--phone [data-action]', 'Swarm — start round 1');
  const fade = doc.createElement('div');
  fade.className = 'sf-continue-fade open';
  fade.style.opacity = '1';
  fade.getBoundingClientRect = () => ({ left: 0, top: 0, right: 700, bottom: 460, width: 700, height: 460 });
  const originalQuery = doc.querySelectorAll;
  doc.querySelector = selector => selector === '.sf-continue-fade' ? fade : null;
  doc.querySelectorAll = selector => selector === '.sf-continue-fade' ? [fade] : originalQuery(selector);
  doc.elementFromPoint = () => fade;
  assert.deepEqual(measureControlReachability(doc, 'mainMenu'), [],
    'Continue covers the title on purpose while the veil is the picture');
});

test('a lifted Continue veil does not silence title keys; a lingering hit target is a finding', () => {
  const { doc, add } = fixture();
  add('.orr-title [data-action], .orr-title--phone [data-action]', 'Swarm — start round 1');
  const fade = doc.createElement('div');
  fade.className = 'sf-continue-fade';
  fade.style.opacity = '0';
  fade.getBoundingClientRect = () => ({ left: 0, top: 0, right: 700, bottom: 460, width: 700, height: 460 });
  const originalQuery = doc.querySelectorAll;
  doc.querySelector = selector => selector === '.sf-continue-fade' ? fade : null;
  doc.querySelectorAll = selector => selector === '.sf-continue-fade' ? [fade] : originalQuery(selector);
  doc.elementFromPoint = () => fade;
  assert.match(measureControlReachability(doc, 'mainMenu').join('\n'), /Title menu.*centre hit reaches/,
    'an invisible lingering veil that still eats hits is a walk defect, not a cover');
});

test('pause keys under photo/replay/clips are deferred while body.k-photo owns the picture', () => {
  const { doc, add } = fixture();
  add('.orr-pause [data-action], .orr-pause--phone [data-action]', 'Resume');
  doc.body = { classList: { contains: name => name === 'k-photo' } };
  doc.elementFromPoint = () => null;
  assert.deepEqual(measureControlReachability(doc, 'pause'), [],
    'photo mode hides the pause sheet; remaining keys are not a walk defect');
});

test('phone title and pause menus are measured: an off-frame phone Resume is a finding', () => {
  const pause = fixture();
  pause.add('.orr-pause [data-action], .orr-pause--phone [data-action]', 'Resume', [20, 470, 120, 40]);
  assert.match(measureControlReachability(pause.doc, 'pause')[0], /Pause menu Resume.*viewport/);
  const title = fixture();
  title.add('.orr-title [data-action], .orr-title--phone [data-action]', 'New Game', [20, 455, 120, 40]);
  assert.match(measureControlReachability(title.doc, 'mainMenu')[0], /Title menu New Game.*viewport/);
});

test('control identity resolves after reinventory shifts indices and reports a missing control', () => {
  const original = snapshotBenchControls([control('Continue', { action: 'continue' }), control('Training opening', { action: 'training' })]);
  const target = original[1];
  const currentTraining = control('Training opening', { action: 'training' });
  const currentContinue = control('Continue', { action: 'continue' });

  const resolved = resolveBenchControl([control('Back', { action: 'back' }), currentTraining, currentContinue], target.identity);
  assert.equal(resolved.element, currentTraining, 'the recorded control is found by semantic identity after its index changes');
  assert.equal(resolveBenchControl([control('Continue', { action: 'continue' })], target.identity), null,
    'a control absent after reset is explicit instead of falling through to another index');
});

test('control identity includes semantic container context for repeated labels', () => {
  const left = control('Continue', { action: 'continue', parentLabel: 'Draft options' });
  const right = control('Continue', { action: 'continue', parentLabel: 'Run controls' });
  const rows = snapshotBenchControls([left, right]);
  assert.notEqual(rows[0].identity, rows[1].identity);
  assert.equal(resolveBenchControl([right, left], rows[1].identity).element, right);
});

test('indistinguishable controls remain untried when a duplicate disappears on reset', () => {
  const first = control('Continue'), second = control('Continue');
  const rows = snapshotBenchControls([first, second]);
  assert.equal(resolveBenchControl([first, second], rows[0].identity), null);
  assert.equal(resolveBenchControl([second], rows[0].identity), null,
    'the remaining duplicate must not impersonate the missing original');
});

// ---- the focus walk's pure judges ------------------------------------------------------------------

const rectOf = (width, height) => ({ left: 10, top: 10, right: 10 + width, bottom: 10 + height, width, height });
const goodStop = (over = {}) => ({ label: 'Resume', tag: 'button', rect: rectOf(120, 40), hiddenBy: '', offFrame: false,
  hitParentMin: null, ring: { kind: 'outline' }, ringContrast: 5, ...over });
const kinds = (verdict) => verdict.traps.map(t => t.kind);

test('parseCssColor and contrastRatio: exact black on white, identical colours, translucent ring, transparent rejected', () => {
  const black = parseCssColor('rgb(0, 0, 0)'), white = parseCssColor('#fff');
  assert.deepEqual(white, { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(Math.round(contrastRatio(black, white)), 21);
  assert.equal(contrastRatio(white, white), 1);
  assert.equal(parseCssColor('transparent'), null, 'transparent is not a colour a ring can be judged by');
  assert.equal(contrastRatio(parseCssColor('rgba(0, 0, 0, 0)'), white), null, 'a fully transparent ring has no contrast');
  const half = contrastRatio(parseCssColor('rgba(0, 0, 0, 0.5)'), white);
  assert.ok(half > 3 && half < 5, `half black over white composites to mid grey, got ${half}`);
  assert.deepEqual(parseCssColor('color(srgb 1 0 0 / 0.5)'), { r: 255, g: 0, b: 0, a: 0.5 });
});

test('judgeFocusStop: hidden, zero size, off frame, no ring, weak ring each fail; unmeasured rings are notes', () => {
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ hiddenBy: 'display:none' }))), ['HIDDEN']);
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ rect: rectOf(0, 20) }))), ['ZERO-SIZE']);
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ offFrame: true }), { viewport: { width: 960, height: 540 } })), ['OFF-FRAME']);
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ ring: { kind: 'none' }, ringContrast: null }))), ['NO RING']);
  const weak = judgeFocusStop(goodStop({ ringContrast: 2.1 }));
  assert.deepEqual(kinds(weak), ['NO RING']);
  assert.match(weak.traps[0].detail, /2\.1:1/);
  const unmeasured = judgeFocusStop(goodStop({ ringContrast: null }));
  assert.deepEqual(unmeasured.traps, []);
  assert.equal(unmeasured.notes.length, 1, 'a ring with no screenshot is a note, never a trap');
  assert.deepEqual(judgeFocusStop(goodStop({ ring: { kind: 'fill' }, ringContrast: null })).traps, []);
});

test('judgeFocusStop: TOO SMALL at 23 px on desktop and 43 px on a phone; 24 and 44 pass; a big hit parent excuses a small glyph', () => {
  const desk = { viewport: { width: 1920, height: 1080 } }, phone = { phone: true, viewport: { width: 390, height: 844 } };
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ rect: rectOf(80, 23) }), desk)), ['TOO SMALL']);
  assert.deepEqual(judgeFocusStop(goodStop({ rect: rectOf(80, 24) }), desk).traps, []);
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ rect: rectOf(80, 43) }), phone)), ['TOO SMALL']);
  assert.deepEqual(judgeFocusStop(goodStop({ rect: rectOf(80, 44) }), phone).traps, []);
  assert.deepEqual(kinds(judgeFocusStop(goodStop({ rect: rectOf(30, 30) }), { viewport: { width: 600, height: 900 } })), ['TOO SMALL'],
    'a viewport under 700 px wide takes the phone limit');
  assert.deepEqual(judgeFocusStop(goodStop({ rect: rectOf(18, 18), hitParentMin: 48 }), phone).traps, []);
});

test('judgeTabOrder: a closed cycle passes; a cycle that never closes is a keyboard trap; reverse must be the exact reverse; unreached controls are named', () => {
  const stops = ['A', 'B', 'C'].map((label, key) => ({ key, label }));
  const rev = [stops[0], stops[2], stops[1]];
  const inventory = [...stops.map(s => ({ ...s, keyboardStop: true })), { key: 3, label: 'Tab-less', keyboardStop: false }];
  assert.deepEqual(judgeTabOrder({ forward: stops, reverse: rev, closed: true, inventory }), []);
  assert.deepEqual(judgeTabOrder({ forward: stops, reverse: rev, closed: false, inventory }).map(t => t.kind), ['KEYBOARD-TRAP']);
  assert.deepEqual(judgeTabOrder({ forward: stops, reverse: stops, closed: true, inventory }).map(t => t.kind), ['REVERSE ORDER']);
  assert.deepEqual(judgeTabOrder({ forward: stops, reverse: [stops[0], stops[2]], closed: true, inventory }).map(t => t.kind), ['KEYBOARD-TRAP']);
  const missing = [...inventory, { key: 4, label: 'Delete save', keyboardStop: true }];
  const unreached = judgeTabOrder({ forward: stops, reverse: rev, closed: true, inventory: missing });
  assert.deepEqual(unreached.map(t => t.kind), ['UNREACHABLE (tab)']);
  assert.match(unreached[0].detail, /Delete save/);
  assert.deepEqual(judgeTabOrder({ forward: stops, reverse: rev, closed: true, inventory: missing, arrowReached: [4] }), [],
    'a roving sibling reached by an arrow from a visited stop is reached');
});

test('judgePadGraph: connected passes; an island is unreachable; an edgeless node among others is a dead end; one item is fine', () => {
  const node = (id, edges = {}) => ({ id, label: `n${id}`, edges: { up: null, down: null, left: null, right: null, ...edges } });
  const line = [node(0, { down: 1 }), node(1, { up: 0, down: 2 }), node(2, { up: 1, down: 3 }), node(3, { up: 2 })];
  assert.deepEqual(judgePadGraph(line).traps, []);
  assert.equal(judgePadGraph(line).reached, 4);
  const island = judgePadGraph([node(0, { down: 1 }), node(1, { up: 0 }), node(2, { right: 3 }), node(3, { left: 2 })]);
  assert.deepEqual(island.traps.map(t => t.kind), ['UNREACHABLE (pad)', 'UNREACHABLE (pad)']);
  const dead = judgePadGraph([node(0, { down: 1 }), node(1, { up: 0 }), node(2)]);
  assert.deepEqual(dead.traps.map(t => t.kind).sort(), ['DEAD END (pad)', 'UNREACHABLE (pad)']);
  assert.equal(dead.deadEnds, 1);
  assert.deepEqual(judgePadGraph([node(0)]).traps, [], 'a single-item screen is not a dead end');
});

test('judgeArrowMoves: focus dropped to the page is LOST, focus on a hidden node is HIDDEN, a button that stays put is fine', () => {
  const moves = [
    { from: 'A', key: 'ArrowRight', to: 'A', toState: 'same' },
    { from: 'A', key: 'ArrowDown', to: 'B', toState: 'stop' },
    { from: 'B', key: 'ArrowLeft', to: '', toState: 'body' },
    { from: 'B', key: 'ArrowUp', to: 'Ghost', toState: 'stop', hiddenBy: 'opacity:0' },
  ];
  assert.deepEqual(judgeArrowMoves(moves).map(t => t.kind), ['LOST', 'HIDDEN']);
});

test('formatFocusVerdict prints the exact blocks the lead reads', () => {
  const ok = { id: 'title', viewport: { width: 1920, height: 1080 },
    tab: { labels: ['Continue', 'New Game', 'Swarm', 'Settings', 'Codex', 'Quit'] }, reverse: { count: 6, matches: true },
    arrows: { moves: 24, lost: 0 }, pad: { items: 6, reached: 6, deadEnds: 0 }, accept: { tried: 6, acted: 6 },
    back: 'none (root screen)', boxes: { smallest: { width: 38, height: 32, label: 'Quit' }, limit: 24 },
    ring: { visible: 6, total: 6, weakest: { ratio: 4.1, label: 'New Game' }, unmeasured: 1, unmeasuredWhy: 'no screenshot' }, traps: [] };
  assert.equal(formatFocusVerdict(ok), [
    '  FOCUS title 1920x1080',
    '    tab      6 stops   Continue > New Game > Swarm > Settings > Codex > Quit',
    '    reverse  6 stops   matches',
    '    arrows   24 moves  0 lost',
    '    pad      6 items   6 reached  0 dead ends',
    '    accept   6 of 6 act   back none (root screen)',
    '    boxes    smallest 38x32 (Quit)  limit 24  phone-limit 44 not applied',
    '    ring     6 of 6 visible  weakest 4.1:1 (New Game)  1 unmeasured (no screenshot)',
    '  FOCUS ok  title',
  ].join('\n'));
  const failing = { ...ok, traps: [
    { kind: 'UNREACHABLE (tab)', label: 'Delete save', detail: '"Delete save" is shown but no Tab or arrow reaches it' },
    { kind: 'NO RING', label: 'Resume', detail: 'focused, no outline and no shadow change' },
    { kind: 'TOO SMALL', label: 'Close', detail: '18x18 at 1920x1080, limit 24' },
  ] };
  const lines = formatFocusVerdict(failing).split('\n');
  assert.deepEqual(lines.slice(-4), [
    '    TRAP  UNREACHABLE (tab)  "Delete save" is shown but no Tab or arrow reaches it',
    '    TRAP  NO RING            "Resume" focused, no outline and no shadow change',
    '    TRAP  TOO SMALL          "Close" 18x18 at 1920x1080, limit 24',
    '  FOCUS FAIL title  3 traps',
  ], 'a failing screen prints one TRAP line per defect and ends on the verdict');
});

test('classifyRing and ringBandContrast read the ring the player sees', () => {
  const none = { outlineStyle: 'none', outlineWidth: 0, outlineOffset: 0, outlineColor: 'rgb(0, 0, 0)', boxShadow: 'none', borderColor: 'rgb(1, 1, 1)', backgroundColor: 'rgb(2, 2, 2)' };
  const outlined = { ...none, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 3, outlineColor: 'rgb(255, 200, 0)' };
  const ring = classifyRing(outlined, none);
  assert.equal(ring.kind, 'outline');
  assert.equal(ring.expand, 5);
  assert.equal(classifyRing(none, none).kind, 'none');
  assert.equal(classifyRing(outlined, outlined).kind, 'none', 'an outline that is always on is not a focus indicator');
  const shadowed = classifyRing({ ...none, boxShadow: 'rgb(255, 255, 255) 0px 0px 0px 3px, rgba(0, 0, 0, 0.5) 0px 0px 4px 0px' }, none);
  assert.equal(shadowed.kind, 'shadow');
  assert.equal(shadowed.width, 3);
  assert.equal(classifyRing({ ...none, backgroundColor: 'rgb(9, 9, 9)' }, none).kind, 'fill');
  const lifted = classifyRing({ ...none, borderColor: 'rgb(242, 185, 80)', boxShadow: 'rgb(242, 185, 80) 0px 0px 0px 1px, rgba(0, 0, 0, 0.48) 0px 14px 32px 0px' }, none);
  assert.equal(lifted.kind, 'shadow');
  assert.equal(lifted.color.r, 242, 'a drop shadow is depth, the crisp spread is the ring');
  assert.equal(classifyRing({ ...none, boxShadow: 'rgba(0, 0, 0, 0.48) 0px 14px 32px 0px' }, none).kind, 'none', 'a drop shadow alone is not a focus ring');
  // 8x8 image: a dark picture around a ring at x,y 2..5 -> white ring over black band is 21:1, over white band 1:1
  const image = (value) => ({ width: 8, height: 8, data: Uint8ClampedArray.from({ length: 8 * 8 * 4 }, (_, i) => (i % 4 === 3 ? 255 : value)) });
  const white = parseCssColor('rgb(255, 255, 255)');
  const outer = { left: 2, top: 2, right: 6, bottom: 6 };
  assert.equal(Math.round(ringBandContrast(image(0), { x: 0, y: 0 }, outer, white).ratio), 21);
  assert.equal(ringBandContrast(image(255), { x: 0, y: 0 }, outer, white).ratio, 1);
  assert.equal(ringBandContrast(null, { x: 0, y: 0 }, outer, white), null, 'no screenshot, no measurement');
});

test('imageDiffPixels counts the pixels a focus ring changed', () => {
  const flat = (v) => ({ width: 4, height: 4, data: Uint8ClampedArray.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : v)) });
  const ringed = flat(0);
  for (const px of [0, 1, 2]) ringed.data[px * 4] = 200;
  assert.equal(imageDiffPixels(flat(0), flat(0)), 0);
  assert.equal(imageDiffPixels(flat(0), ringed), 3);
  assert.equal(imageDiffPixels(flat(0), { ...flat(0), width: 2 }), -1);
});

test('readFocusStop reads outline, shadow, hidden chain and hit parent over a stubbed computed style', () => {
  const styles = new Map();
  const view = { innerWidth: 1000, innerHeight: 600, getComputedStyle: (node) => ({ display: 'block', visibility: 'visible', opacity: '1',
    overflow: 'visible', outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '1px', outlineColor: 'rgb(255, 0, 0)',
    boxShadow: 'none', borderColor: 'rgb(0, 0, 0)', backgroundColor: 'rgb(0, 0, 0)', ...(styles.get(node) || {}) }) };
  const doc = { defaultView: view, activeElement: null };
  const node = (extra = {}) => ({ nodeType: 1, ownerDocument: doc, hidden: false, parentElement: null, tagName: 'BUTTON', id: '',
    dataset: {}, innerText: 'Close', textContent: 'Close', getAttribute: () => null, closest: () => null, ...extra });
  const parent = node({ tagName: 'DIV', getBoundingClientRect: () => rectOf(200, 60) });
  const el = node({ parentElement: parent, getBoundingClientRect: () => rectOf(18, 18),
    parentElementClosest: null });
  parent.closest = () => parent;
  el.parentElement = Object.assign(parent, { closest: () => parent });
  const stop = readFocusStop(el, view);
  assert.equal(stop.label, 'Close');
  assert.equal(stop.hitParentMin, 60);
  assert.equal(stop.style.outlineWidth, 2);
  assert.equal(stop.style.outlineOffset, 1);
  assert.equal(stop.hiddenBy, '');
  styles.set(parent, { opacity: '0' });
  assert.equal(readFocusStop(el, view).hiddenBy, 'opacity:0', 'a hidden ancestor hides the stop');
  assert.equal(hiddenReason(node({ hidden: true }), view), 'hidden');
  assert.equal(readFocusStyle(el, view).outlineColor, 'rgb(255, 0, 0)');
});

test('the focus walker uses the game\'s own pad targeting', () => {
  const source = readFileSync(new URL('../scripts/ui-bench.mjs', import.meta.url), 'utf8');
  assert.match(source, /import\('\/src\/ui\/input\.js'\)/, 'ui-bench.mjs imports the game input module in the page');
  assert.match(source, /padFocusTarget/);
  assert.match(source, /listGamepadFocusables/);
  assert.doesNotMatch(source, /function\s+(padFocusTarget|listGamepadFocusables|spatialFocusTarget)\b/,
    'the focus walker uses the game\'s own pad targeting, not a copy');
});

test('a closed details folds its content away from the walk; its summary stays a stop', () => {
  // The browser neither draws nor focuses a closed fold's content, yet that content keeps its computed display
  // and a layout box: read by style and rect alone, New Game's Options fold counted as four unreachable fields.
  const view = { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) };
  const box = () => ({ left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 });
  const node = (tagName, parent, extra = {}) => ({ tagName, nodeType: 1, hidden: false, parentNode: parent, parentElement: parent,
    getAttribute: () => null, getBoundingClientRect: box, ...extra });
  const details = node('DETAILS', null, { open: false });
  const summary = node('SUMMARY', details);
  const summaryWord = node('SPAN', summary);
  const field = node('DIV', details);
  const input = node('INPUT', field);
  assert.equal(foldedAway(input), true);
  assert.equal(isVisibleElement(input, view), false, 'a field inside the closed fold is not shown');
  assert.equal(hiddenReason(input, view), 'folded in a closed details');
  assert.equal(isVisibleElement(summary, view), true, 'the fold\'s summary is the word that opens it');
  assert.equal(foldedAway(summaryWord), false, 'and what it carries is shown with it');
  details.open = true;
  assert.equal(isVisibleElement(input, view), true, 'opened, the fold shows its fields');
  assert.equal(hiddenReason(input, view), '');
  const outer = node('DETAILS', null, { open: false });
  details.parentNode = details.parentElement = outer;
  assert.equal(foldedAway(summary), true, 'a fold inside a closed fold is folded away, summary and all');
});
