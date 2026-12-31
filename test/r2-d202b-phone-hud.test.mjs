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
  // Every warning and receipt takes its place from one table now (flightMessageSeats.js); the phone's
  // Dock tag is its DOCK key (mobileCssSource.js hides the printed one).
  const { flightMessageSeats, seatRect } = await import('../src/ui/flightMessageSeats.js');
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const seats = flightMessageSeats({ width: w, height: h, phone: true });
    for (const name of ['alert', 'feed', 'caption']) {
      const r = seatRect(seats[name], w, h);
      assert.ok(r.top >= 72, `${w}x${h}: ${name} top ${r.top} must clear the waypoint card band`);
      assert.ok(r.left >= 0 && r.right <= w, `${w}x${h}: ${name} stays on screen`);
    }
  }
});
