import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL('../' + p, import.meta.url));
const hudStylesSrc = readFileSync(root('src/ui/views/hudStyles.js'), 'utf8');
// The authored mobile deck sheet is mobileCssSource.js; styles.js only exports the sidecar path.
const mobileFlightSrc = readFileSync(root('src/ui/orrery/mobileFlightLayouts.js'), 'utf8');

// The phone rules live inside one media block; slice it so each assertion reads that block only.
function smallScreenBlock() {
  const open = /@media\s*\(\s*max-width:\s*959px\s*\)\s*,\s*\(\s*max-height:\s*599px\s*\)\s*\{/.exec(hudStylesSrc);
  assert.ok(open, 'must declare the (max-width: 959px), (max-height: 599px) block');
  const from = open.index + open[0].length;
  const next = hudStylesSrc.indexOf('\n  @media', from);
  return hudStylesSrc.slice(from, next > from ? next : undefined);
}

test('D202b: a real phone keeps a text-scale floor of >= 0.75 below 960x600; a small desktop window keeps its authored fit', () => {
  // Pre-change defect: below 960x600 the HUD edge-fit scale shrank blocks to .62, so declared 12px
  // text landed at 7.44px (0.372x once nested in the cluster). The floor is scoped to the mobile
  // deck: a small desktop window keeps the authored .62 fit (raising it there made the larger radar
  // cover the V-MAX label and the keytag legends were lost).
  const block = smallScreenBlock();
  const base = /^\s*#hud\s*\{[^}]*--sf-hud-edge-fit:\s*([0-9.]+)[^}]*--sf-vtape-fit:\s*([0-9.]+)/m.exec(block);
  assert.ok(base, 'small-window base fit must be declared');
  assert.equal(parseFloat(base[1]), 0.62, 'a small desktop window keeps edge fit .62');
  assert.equal(parseFloat(base[2]), 0.68, 'a small desktop window keeps vtape fit .68');
  const mobile = /\[data-sf-mobile="1"\]\s+#hud\s*\{[^}]*--sf-hud-edge-fit:\s*([0-9.]+)[^}]*--sf-vtape-fit:\s*([0-9.]+)/.exec(block);
  assert.ok(mobile, 'the mobile deck must declare its own text-scale floor');
  assert.ok(parseFloat(mobile[1]) >= 0.75, `phone --sf-hud-edge-fit (${mobile[1]}) must be >= 0.75 so 12px text lands at >= 9px effective`);
  assert.ok(parseFloat(mobile[2]) >= 0.78, `phone --sf-vtape-fit (${mobile[2]}) must be >= 0.78`);
});

test('D261: at phone widths the alert lane (dock cue) sits below the top-left waypoint card; desktop keeps the 22px header line', async () => {
  // Pre-change defect: the unscoped `#alerts { top:22px }` header rule came after the <=760px block
  // and cancelled its top:84px, so at 390x844 the centred "[E] DOCK AT STATION" lamp and key printed
  // over the waypoint card's "457 u · ETA 13s" line (card spans ~y20-48 at phone width).
  const header = hudStylesSrc.indexOf('#alerts { top:22px; }');
  assert.ok(header > 0, 'the wide-screen 22px alert header line must remain (desktop unchanged)');
  const phone = /@media \(max-width: 760px\)\s*\{\s*:root:not\(\[data-sf-mobile-flight="1"\]\) #alerts \{ top:calc\((\d+)px \+ var\(--sf-safe-inset-top, 0px\)\); \}/.exec(hudStylesSrc);
  assert.ok(phone, 'a <=760px rule must re-seat #alerts below the waypoint card');
  assert.ok(phone.index > header, 'the phone re-seat must come after the unscoped 22px rule, or it is cancelled again');
  assert.ok(Number(phone[1]) >= 72, `phone alert lane top (${phone[1]}px) must clear the waypoint card band`);
  // Phone flight's alert lane is a measured seat now, not a translated offset: the mobile
  // flight layout strips the desktop transform and hud.js places the lane in measured bands.
  assert.match(mobileFlightSrc, /#alerts \{ transform:none/,
    'mobile flight still owns its alert-lane offset');
  // Live game: placeFlightReadouts pins the dock cue to flightInstrumentRects().dockPrompt.
  const { flightInstrumentRects } = await import('../src/ui/hudAttention.js');
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const dock = flightInstrumentRects(w, h).dockPrompt;
    assert.ok(dock.y >= 72, `${w}x${h}: live dock cue top ${dock.y} must clear the waypoint card band`);
    assert.ok(dock.x >= 0 && dock.x + dock.width <= w, `${w}x${h}: live dock cue stays on screen`);
  }
});
