// Phone flight deck geometry (fh2-look-screens-sizes-flight-phone): every control >= 44px,
// >= 12px gaps, and the invisible DETAILS stretch whole inside its card. At 844x390 landscape
// the bench rects were: power arc gaps 4px, BOMB touching ROPE, MORE 10px from BOMB, the
// pinned wheel nodes 6px apart, the Gear tab 41px wide, and DETAILS (44px) clipped by the
// 29px-tall overflow-hidden tracker card (bench: OFF FRAME, INSET 5px floor 12px).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_CSS } from '../src/systems/mobile/mobileCssSource.js';
import { MOBILE_FLIGHT_LAYOUT_CSS } from '../src/ui/orrery/mobileFlightLayouts.js';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

const rule = (selector) => {
  const at = MOBILE_CSS.indexOf(selector);
  assert.ok(at >= 0, `mobile CSS must declare ${selector}`);
  return MOBILE_CSS.slice(at + selector.length).match(/^\s*\{([^}]+)\}/)?.[1] || '';
};

test('phone flight: the inert desktop-rail lead rule is gone (the rail is hidden on phones)', () => {
  assert.doesNotMatch(MOBILE_CSS, /\.sf-pslot\[data-rail-lead="1"\]\s*\{[^}]*min-width:\s*56px/,
    'no 56px .sf-pslot[data-rail-lead] rule may size a control the phone never shows');
});

test('phone flight: the gun line is dashed until something is on the Rope, then only the throw line is', () => {
  assert.match(rule('#sf-touch-overlay .mf-beam-core'), /stroke-dasharray:\s*3 8/);
  assert.match(rule('#sf-touch-overlay .mf-beam[data-rope="1"] .mf-beam-core'), /stroke-dasharray:\s*none/);
});

test('phone flight: the powers arc keeps a 12px gap, also on short landscape screens', () => {
  assert.match(rule('#sf-touch-overlay .mf-arc'), /gap:\s*calc\(12px \* var\(--mf-scale\)\)/,
    'arc gap is the deck minimum, not 4px');
  const short = MOBILE_CSS.slice(MOBILE_CSS.indexOf('@media (max-height:400px) and (orientation:landscape)'));
  assert.match(short, /\.mf-arc\s*\{[^}]*gap:\s*calc\(12px/, 'the short-landscape arc keeps the 12px gap');
  assert.match(short, /\.mf-arc\s*\{[^}]*bottom:\s*calc\(208px/, 'the short arc rises so BOMB clears ROPE by 12px+');
  assert.match(short, /\.mf-edge\s*\{[^}]*top:\s*calc\(-52px/, 'MORE keeps its full offset from the arc row');
  assert.match(short, /\.mf-tether\s*\{[^}]*bottom:\s*calc\(88px/, 'ROPE drops 8px: clear of BOMB, still clear of GUN');
});

test('phone flight: the tracker card is 44px tall with 12px padding, so DETAILS is not clipped', () => {
  const tracker = rule('html:root[data-sf-mobile="1"][data-sf-mobile-flight="1"] body #hud#hud .sf-leftcontext > .sf-mission-tracker');
  assert.match(tracker, /padding:\s*12px!important/, 'objective text sits 12px inside its card');
  assert.match(tracker, /min-height:\s*46px!important/, 'the card (44px + its border) holds the 44px DETAILS stretch whole');
  assert.match(tracker, /margin-top:\s*11px!important/, 'the card clears the status strip by the 12px gap');
});

test('phone flight: compact never scales the powers arc or MORE below the 44px touch floor', () => {
  assert.doesNotMatch(MOBILE_CSS,
    /#sf-touch-overlay\[data-layout="compact"\] \.mf-arc\s*\{[^}]*transform:\s*scale/,
    'compact scales the action cluster, not the powers arc: scaling the arc put MORE at 70x40 and could shrink arc keys under 44');
  const edge = rule('#sf-touch-overlay .mf-edge');
  assert.match(edge, /height:\s*44px/, 'MORE stays 44px tall in every layout');
  assert.match(edge, /min-height:\s*44px/);
  const power = rule('#sf-touch-overlay .mf-power');
  assert.match(power, /min-width:\s*44px/, 'arc keys keep the 44px floor');
  assert.match(power, /min-height:\s*44px/);
});

test('phone flight: the open objective DETAILS sheet makes the doctrine tells yield until it closes', () => {
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /#hud:has\(\.sf-mt-details:not\(\[hidden\]\)\) \.sf-tells\s*\{[^}]*visibility:\s*hidden!important/,
    'an open details sheet owns its corner; the FLYBY tell never paints over the sheet or Close');
});

test('phone flight: the pinned wheel panel keeps 12px node gaps and 44px tabs', () => {
  assert.match(rule('#sf-touch-overlay .mf-wheel[data-pinned="1"] .mf-nodes'), /gap:\s*12px/,
    'pinned wheel nodes are 12px apart, not 6px');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-width:\s*44px/,
    'every pinned tab is at least 44px wide (Gear measured 41px)');
  assert.match(MOBILE_CSS, /\.mf-wheel\[data-pinned="1"\]\s+\.mf-tab\s*\{[^}]*min-height:\s*44px/);
});

test('phone flight: in lefty MORE and DOCK ride the arc\'s inboard shoulder, clear of the objective card', () => {
  // In lefty the arc mirrors under the top-left objective card; pinning MORE/DOCK to the arc's
  // left edge sat them on the card (1950 px^2 at 844x390, 2663 px^2 at 667x375).
  const edge = MOBILE_CSS.match(/#sf-touch-overlay\[data-lefty="1"\] \.mf-edge\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(edge, /left:\s*auto/, 'lefty MORE no longer pins to the arc left/card side');
  assert.match(edge, /right:\s*0/, 'lefty MORE anchors to the arc right (card\'s free) side');
  assert.match(edge, /top:\s*calc\(-44px \* var\(--mf-scale\)\)/, 'lefty MORE drops onto the shoulder clear of the centred top tell');
  assert.doesNotMatch(edge, /left:\s*0/, 'lefty MORE never sits over the objective card');
  const dock = MOBILE_CSS.match(/#sf-touch-overlay\[data-lefty="1"\] \.mf-dock\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(dock, /left:\s*auto/);
  assert.match(dock, /right:\s*0/);
});

test('phone objective DETAILS: Close sits whole inside the sheet with a 12px inset and is not clipped by the tracker', () => {
  const panel = MOBILE_FLIGHT_LAYOUT_CSS.match(/#hud \.sf-mt-details:not\(\[hidden\]\)\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(panel, /padding:\s*12px/, 'the details sheet keeps a 12px edge margin around Close');
  const close = [...MOBILE_FLIGHT_LAYOUT_CSS.matchAll(/#hud \.sf-mt-details-close\s*\{([^}]+)\}/g)].map((m) => m[1]).at(-1) || '';
  assert.match(close, /padding:\s*6px 12px/, 'Close text keeps a full 12px inset inside its button');
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /\.sf-mission-tracker:has\(\.sf-mt-details:not\(\[hidden\]\)\)\s*\{[^}]*overflow:\s*visible/,
    'the open fixed details sheet is not clipped by the tracker card');
});

test('phone flight: the open objective DETAILS sheet stacks above the deck through one z-order token', () => {
  assert.match(MOBILE_CSS,
    /--sf-z-deck:\s*65;\s*--sf-z-sheet:\s*calc\(var\(--sf-z-deck\) \+ 5\)/,
    'one deck/sheet z-order token pair, sheet above deck');
  assert.match(rule('#sf-touch-overlay'), /z-index:\s*var\(--sf-z-deck,\s*65\)/,
    'the touch deck reads its z token');
  const sheet = MOBILE_FLIGHT_LAYOUT_CSS.match(/#hud \.sf-mt-details:not\(\[hidden\]\)\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(sheet, /z-index:\s*var\(--sf-z-sheet,\s*70\)/, 'the open sheet reads the sheet z token');
  assert.doesNotMatch(MOBILE_CSS, /\.mf-power\s*\{[^}]*z-index/, 'no per-key z-index numbers');
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /:has\(#sf-objective-details:not\(\[hidden\]\)\) #ui-root\s*\{[^}]*position:\s*absolute!important;\s*z-index:\s*auto!important/,
    'the open sheet yields the ancestor layers so it can stack above the deck');
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /#hud:has\(\.sf-mt-details:not\(\[hidden\]\)\)\s*\{[^}]*z-index:\s*auto!important/);
  assert.match(MOBILE_FLIGHT_LAYOUT_CSS,
    /#hud:has\(\.sf-mt-details:not\(\[hidden\]\)\)\s*>\s*\.sf-leftcontext\s*\{[^}]*z-index:\s*auto!important/);
});

test('phone flight live: the open details sheet covers the deck keys under it, takes their taps, keeps outside keys live, and the closed tell clears the objective card', async (t) => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const cells = [
    { name: 'standard-844x390', width: 844, height: 390, layout: '' },
    { name: 'lefty-844x390', width: 844, height: 390, layout: '&layout=lefty' },
    { name: 'compact-844x390', width: 844, height: 390, layout: '&layout=compact' },
    { name: 'standard-667x375', width: 667, height: 375, layout: '' },
    { name: 'lefty-667x375', width: 667, height: 375, layout: '&layout=lefty' },
    { name: 'compact-667x375', width: 667, height: 375, layout: '&layout=compact' },
  ];
  for (const cell of cells) {
    const context = await browser.newContext({
      viewport: { width: cell.width, height: cell.height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    });
    try {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=mobile-flight&phone=1&chrome=0${cell.layout}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.BENCH && window.BENCH.report && window.__benchMobile);
    await page.waitForTimeout(600); // the chip reseats once the HUD has measured the thumb keys
    if (cell.name === 'standard-844x390') {
      const cue = await page.evaluate(() => {
        const hud = document.querySelector('#hud');
        const shield = document.querySelector('.mf-row[data-k="shield"] .mf-scale');
        const face = () => {
          const css = getComputedStyle(hud);
          return [css.filter, css.transform, css.opacity];
        };
        const before = face();
        hud.classList.add('sf-hud--blowout');
        const after = face();
        const target = getComputedStyle(shield).animationName;
        document.documentElement.classList.add('sf-reduce-flash');
        const reduced = getComputedStyle(shield).animationName;
        hud.classList.remove('sf-hud--blowout');
        document.documentElement.classList.remove('sf-reduce-flash');
        return { before, after, target, reduced };
      });
      assert.deepEqual(cue.after, cue.before, 'shield collapse leaves the rest of the visor alone');
      assert.equal(cue.target, 'sf-shield-break');
      assert.equal(cue.reduced, 'none');
    }
    const closed = await page.evaluate(() => {
      const R = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const tell = document.querySelector('.sf-tell.is-on');
      return tell ? { card: R(document.querySelector('#hud > .sf-leftcontext')), tell: R(tell) } : null;
    });
    assert.ok(closed?.tell, `${cell.name}: a FLYBY tell chip is shown with the sheet closed`);
    const { card, tell } = closed;
    const gapX = Math.max(card.l - tell.r, tell.l - card.r, 0);
    const gapY = Math.max(card.t - tell.b, tell.t - card.b, 0);
    assert.ok(gapX >= 8 - 0.5 || gapY >= 8 - 0.5,
      `${cell.name}: the closed tell plate clears the objective card by >= 8 px (got ${Math.max(gapX, gapY).toFixed(1)} px)`);

    const rects = await page.evaluate(async () => {
      document.querySelector('.sf-mt-details-button')?.click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const sheet = document.querySelector('.sf-mt-details').getBoundingClientRect();
      const keys = [...document.querySelectorAll('.mf-power, .mf-boost, .mf-reverse, .mf-buttons .mf-key')];
      let inside = null;
      for (const key of keys) {
        const r = key.getBoundingClientRect();
        const x1 = Math.max(r.left, sheet.left), x2 = Math.min(r.right, sheet.right);
        const y1 = Math.max(r.top, sheet.top), y2 = Math.min(r.bottom, sheet.bottom);
        if (x2 - x1 > 6 && y2 - y1 > 6) { inside = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }; break; }
      }
      const outKey = keys.find((key) => {
        const r = key.getBoundingClientRect();
        return r.width > 10 && !(r.left < sheet.right && r.right > sheet.left && r.top < sheet.bottom && r.bottom > sheet.top);
      });
      const or = outKey?.getBoundingClientRect();
      const topInside = inside ? document.elementFromPoint(inside.x, inside.y) : null;
      return {
        sheet: { l: sheet.left, t: sheet.top, r: sheet.right, b: sheet.bottom },
        inside,
        insideIsSheet: !!(topInside && topInside.closest('.sf-mt-details')),
        outside: or ? { x: or.left + or.width / 2, y: or.top + or.height / 2 } : null,
      };
    });
    assert.ok(rects.sheet.r - rects.sheet.l > 100 && rects.sheet.b - rects.sheet.t > 100, `${cell.name}: details sheet is open`);
    assert.ok(rects.inside && rects.insideIsSheet, `${cell.name}: a deck key sits under the open sheet and the sheet is the hit target there`);
    // A raw touch pointerdown on the sheet must neither fire a power nor start the gun/stick.
    const rawDown = await page.evaluate(({ x, y }) => {
      const top = document.elementFromPoint(x, y);
      window.__benchModel.reset();
      top?.dispatchEvent(new PointerEvent('pointerdown', {
        pointerId: 91, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
      }));
      return { pointers: window.__benchModel.pointers.size, captionHidden: document.querySelector('.mf-caption').hidden };
    }, rects.inside);
    assert.equal(rawDown.pointers, 0, `${cell.name}: a pointerdown inside the sheet starts no gun/stick contact`);
    assert.equal(rawDown.captionHidden, true, `${cell.name}: a pointerdown inside the sheet shows no gun/stick caption`);
    // A real tap at the overlap point fires no power and leaves the sheet open.
    await page.touchscreen.tap(rects.inside.x, rects.inside.y);
    await page.waitForTimeout(60);
    const afterSheetTap = await page.evaluate(() => ({
      toastHidden: document.querySelector('.mf-toast').hidden,
      toast: document.querySelector('.mf-toast').textContent,
      sheetHidden: document.querySelector('.sf-mt-details').hidden,
    }));
    assert.equal(afterSheetTap.toastHidden, true, `${cell.name}: a tap inside the sheet fires no power (got "${afterSheetTap.toast}")`);
    assert.equal(afterSheetTap.sheetHidden, false, `${cell.name}: the sheet stays open after a tap inside it`);
    // A deck key outside the sheet still works while the sheet is open.
    assert.ok(rects.outside, `${cell.name}: a deck key sits outside the open sheet`);
    await page.touchscreen.tap(rects.outside.x, rects.outside.y);
    await page.waitForTimeout(60);
    const afterOutsideTap = await page.evaluate(() => ({
      toastHidden: document.querySelector('.mf-toast').hidden,
      toast: document.querySelector('.mf-toast').textContent,
    }));
    assert.equal(afterOutsideTap.toastHidden, false, `${cell.name}: a key outside the open sheet still fires`);
    assert.match(afterOutsideTap.toast, /requested$/, `${cell.name}: the outside power key ran its verb`);
    } finally {
      await context.close();
    }
  }
});

test('phone flight: every deck key wears one two-tone focus ring (bright Hand-hot inner ring over a dark void halo)', () => {
  const focus = rule('#sf-touch-overlay button:focus-visible');
  assert.match(focus, /outline:\s*2px solid var\(--mf-hand-hot\)!important/, 'bright inner ring uses the deck Hand-hot token');
  assert.match(focus, /outline-offset:\s*2px!important/);
  assert.match(focus, /box-shadow:\s*0 0 0 7px var\(--mf-void,#05070a\)!important/, 'dark void halo sits outside the bright ring');
  assert.match(MOBILE_CSS,
    /:is\(\.mf-power,\.mf-boost,\.mf-reverse,\.mf-mine,\.mf-node\):focus-visible::before\s*\{[^}]*border:7px solid var\(--mf-void/,
    'round keys paint the same dark halo as a square frame so the band corners clear 3:1');
  assert.doesNotMatch(MOBILE_CSS, /\.mf-power:focus-visible\s*\{/, 'no per-key focus colours');
});
