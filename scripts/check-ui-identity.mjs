// check-ui-identity.mjs — SPEC2/06 UI reachability and behavior audit.
//
// This gate protects information hierarchy, targeting/navigation affordances, one-voice routing,
// accessibility semantics, and bounded update cadence. It deliberately does not prescribe a
// universal layout, palette, blur policy, transition duration, or pixel recipe; those require
// player-route screenshots and the dedicated accessibility/performance checks.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createHud,
  contactDisplayBand,
  contactDisplayLimit,
  contactOverflowSummary,
} from '../src/ui/hud.js';
import { HUD_RATES } from '../src/ui/hudRates.js';
import { SCROLL_EXTENT_CSS } from '../src/ui/orrery/scrollExtent.js';

import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { installDom } from '../test/helpers/hud-fake-dom.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const checks = [
  // ---- §1: Persistent flight information remains reachable ---------------
  {
    path: 'src/ui/hud.js',
    label: 'Flight HUD keeps the contact roster and target detail reachable',
    needs: ['sf-overview', 'createTargetPanel(ctx)'],
    forbids: [
      'SHIP CONDITION',
    ],
  },

  // ---- §2: Overview Strip -------------------------------------------------
  {
    path: 'src/ui/hud.js',
    label: 'Contact roster — bounded cadence, useful priority, truthful overflow, click-to-target and memoised DOM work',
    needs: [
      "laneInputWrite(state, 'player.targetId', rec.id)",
      'sf-overview-row',
      // Memoised DOM work is now retained keyed rows (createOverviewRow builds a row once,
      // syncOverviewRow writes only the fields that changed) instead of the old
      // lastOverviewSignature rebuild guard, which embedded rounded distance/closing speed and
      // therefore almost never hit while the player was flying.
      'syncOverviewRow',
      'SEMANTIC_PALETTE',
    ],
    forbids: [
      'overviewTick % 12',
      "elOverview.innerHTML = ''",
    ],
  },

  // ---- §3: Target Panel v2 ------------------------------------------------
  // Health is painted by the shared marker canvas. Check its live inputs below.
  {
    path: 'src/ui/targetPanel.js',
    label: 'Target panel v2 — threat badge, range bar, distance, closing speed, gimmick tag',
    needs: [
      'sf-target__threat',
      'sf-target__rangefill',
      'sf-target__dist',
      'sf-target__closing',
      'gimmick',
    ],
  },
  // The range-bar track markup lives in the shared view frame; the panel drives its fill.
  {
    path: 'src/ui/views/targetFrame.js',
    label: 'Target panel v2 range-bar track — bar + fill markup in the frame',
    needs: [
      'sf-target__rangebar',
      'sf-target__rangefill',
    ],
  },
  {
    path: 'src/ui/marketNews.js',
    label: 'One-voice news — no raw multi-headline ticker fallback into HUD/body',
    needs: [
      "document.getElementById('news-ticker')",
      "createMarketNews",
    ],
    forbids: [
      "document.getElementById('hud')",
      'document.body',
    ],
  },

  // ---- Wave 2: contact identity + damage triangle on target panel ----------
  {
    path: 'src/ui/targetPanel.js',
    label: 'Target panel contact identity — faction, role, threat tier, level row',
    needs: [
      'setText(elIdBits, bits)',
      'targetPhysicalClassLabel',
      'targetBuildBadgeLabel',
      'contactThreatTier',
      'contactStateWord',
      'isHostileToPlayer',
      'tierPips',
    ],
  },
  {
    path: 'src/ui/targetPanel.js',
    label: 'Target panel damage triangle (BP-02 E/K/X)',
    needs: [
      'sf-target__triangle',
      'familyEffectiveness',
      'FAMILY_CHANNELS',
    ],
  },

  // ---- §4: Radar honesty --------------------------------------------------
  {
    path: 'src/ui/chart/chartMinimap.js',
    label: 'Minimap honesty — stations, gates, wrecks, objectives, unknown pings and off-screen hostiles remain distinguishable',
    needs: [
      'isGate',
      "'wreck'",
      'drawOnChartObjective',
      'drawObjectiveRimNotch',
      'waypointLabel',
      'minimapPingCourses',
      'offRangeHostiles',
    ],
  },
  {
    path: 'src/ui/chart/chartScreen.js',
    label: 'Command map waypoint — the active route resolves a labeled click target',
    needs: [
      'waypointMapLabel',
      'waypointClickTarget',
      "kind: 'waypoint'",
      'ACTIVE WAYPOINT',
    ],
  },
  {
    // The chart's marks stage paints what the screen resolves.
    path: 'src/ui/chart/chartMarks.js',
    label: 'Command map waypoint — the endpoint pin is drawn with its label and click target',
    needs: [
      'drawWaypointPin',
      'waypointMapLabel',
      'waypointClickTarget',
    ],
  },

  // ---- §2 IFF palette imported from accessibility.js ----------------------
  {
    path: 'src/ui/hud.js',
    label: 'IFF colours imported from accessibility.js SEMANTIC_PALETTE',
    needs: [
      "from './accessibility.js'",
      'SEMANTIC_PALETTE',
    ],
  },

  // ---- §12: one selection grammar + state color + overflow cue (STATION_STANDARD §4/§6) ----
  // The Hand (amber bead + beam, rail() in stationTabsLayouts.js) is the only row-selection
  // language; a parallel bar/wash or bone cursor made the suite read as per-tab idioms
  // (fresh-eyes 2026-11-15). Market prices speak state (green good for the side traded, red bad); the hold's
  // destructive verb is a hazard key, never an underlined link; scrolling lists carry the
  // MORE rim cue and stand it down at scroll end.
  {
    path: 'src/ui/orrery/station-marketLayouts.js',
    label: 'Market prices speak state color against the usual price — green good for the side traded, red bad',
    needs: [
      ':where(.sx-mkt-row > .is-good) { font-weight:700; color:var(--mk-good); }',
      ':where(.sx-mkt-row > .is-bad) { font-weight:700; color:var(--mk-bad); }',
    ],
  },
  {
    path: 'src/ui/orrery/stationStandard.js',
    label: 'Row selection is the Hand everywhere — no parallel market bar/wash grammar',
    forbids: [
      '.sx-mkt-row:is(.is-selected, .is-active) td:first-child',
      '.sx-mkt .sx-mkt-row::before, ${P} .sx-mkt .sx-mkt-row::after',
    ],
  },
];

// Drive the same frames as flight. The HUD owns the samples, markerCanvas owns their paint.
{
  const state = createGameState(1);
  state.mode = 'flight';
  state.playerId = 1;
  state.player.targetId = 2;
  state.world.currentSectorId = 'sector_helios_prime';
  state.nav.waypoint = { label: 'Test Beacon', pos: { x: 450, z: 40 } };
  const player = makeEntity({ id: 1, type: 'ship', team: 1 });
  const target = makeEntity({ id: 2, type: 'ship', team: 3, pos: { x: 100, z: 40 }, radius: 14 });
  Object.assign(target, { shield: 40, shieldMax: 80, armorHp: 10, armorMax: 40, hull: 90, hullMax: 120 });
  for (const entity of [player, target]) {
    state.entityList.push(entity);
    state.entities.set(entity.id, entity);
  }
  const dom = installDom({ countWrites: true, advanceClock: true });
  let hud;
  try {
    const worldToScreen = (p, out = {}) => Object.assign(out, { x: 640 + p.x, y: 360 + p.z, onScreen: true });
    hud = createHud({ state, bus: createBus(), helpers: { worldToScreen } });
    function frame() {
      state.simTime += .05;
      state.tick++;
      dom.advanceTime(50);
      hud.frame(.05);
      return hud.getWorldMarkerState().source.targetBars;
    }
    const bars = frame();
    assert.ok(bars.visible && bars.width > 0, 'the live selection has a target status marker');
    assert.deepEqual([bars.shield, bars.armor, bars.hull], [bars.width / 2, bars.width / 4, bars.width * .75]);
    const x = bars.x;
    dom.resetWrites();
    target.pos.x += 25;
    target.shield = 0;
    assert.ok(frame() === bars && bars.x === x + 25 && bars.shield === 0, 'the retained marker follows the hit ship');
    player.vel.x = 40;
    frame();
    const heading = hud.getWorldMarkerState().source.proTick.rotateDeg;
    player.vel.x = 0;
    player.vel.z = 40;
    frame();
    const tick = hud.getWorldMarkerState().source.proTick;
    assert.ok(tick.opacity > 0 && tick.rotateDeg !== heading, 'the prograde mark turns with the flight vector');
    assert.deepEqual(dom.writes.filter(w => w.kind === 'style' && /^(left|top)$/.test(w.detail))
      .map(w => [w.el.className, w.detail]), [], 'moving flight markers must not trigger layout');
    target.alive = false;
    assert.equal(frame().visible, false, 'a dead target loses its bars immediately');
    const tracker = dom.hudRoot.querySelector('.sf-mission-tracker');
    assert.notEqual(tracker.style.display, 'none');
    assert.match(tracker.textContent, /Test Beacon/i, 'the active destination reaches the flight tracker');
  } finally {
    hud?.destroy();
    dom.restore();
  }
  console.log('ok   mounted HUD — destination, moving target, damage layers and death');
}

// Exercise the roster contract through exported behavior rather than pinning its implementation
// spelling or a particular visual composition.
{
  const selected = { e: { id: 'selected' }, isWreck: true };
  const threat = { e: { id: 'threat' }, hostile: true };
  const ally = { e: { id: 'ally' }, ally: true };
  const wreck = { e: { id: 'wreck' }, isWreck: true };
  const ambient = { e: { id: 'ambient' } };
  const ordered = [ambient, wreck, ally, threat, selected]
    .sort((a, b) => contactDisplayBand(a, 'selected') - contactDisplayBand(b, 'selected'))
    .map((contact) => contact.e.id);
  assert.deepEqual(ordered, ['selected', 'threat', 'ally', 'wreck', 'ambient'],
    'contact roster must prioritize the selected contact, threats and allies over ambient traffic');

  const narrowLimit = contactDisplayLimit(800, 600);
  const wideLimit = contactDisplayLimit(1920, 1080);
  assert.ok(narrowLimit > 0 && wideLimit >= narrowLimit,
    'contact roster row capacity must remain positive and responsive');
  assert.match(contactOverflowSummary([selected, threat, ally, wreck, ambient], 2), /^\+3\b/,
    'contact roster overflow must disclose the omitted count');

  assert.ok(HUD_RATES.contactRoster > 0 && HUD_RATES.contactRoster <= 5,
    'contact roster must refresh at its bounded <=5 Hz presentation cadence');
  console.log('ok   contact roster behavior — priority, responsive capacity, truthful overflow and bounded cadence');
}

// The overflow language must SAY "more": the fold alone read as broken clipping to fresh eyes
// (2026-11-15), so every wired list carries the MORE rim cue and stands it down at scroll end.
assert.match(SCROLL_EXTENT_CSS, /orr-extent--foot/, 'scroll extent CSS must carry the MORE foot cue');
assert.match(SCROLL_EXTENT_CSS, /data-ext-end="1"/, 'the MORE cue must stand down at scroll end');
assert.match(SCROLL_EXTENT_CSS, /data-overflow="0"\] \+ \.orr-extent--foot/, 'the MORE cue must hide on non-overflowing lists');
console.log('ok   scroll extent behavior — MORE rim cue present, gated on overflow and scroll end');

let ok = 0, fail = 0;
for (const check of checks) {
  const src = await readFile(join(ROOT, check.path), 'utf8');
  const missing = (check.needs || []).filter((needle) => !src.includes(needle));
  const forbidden = (check.forbids || []).filter((needle) => src.includes(needle));
  if (missing.length || forbidden.length) {
    const reasons = [];
    if (missing.length) reasons.push(`missing: ${missing.join(', ')}`);
    if (forbidden.length) reasons.push(`forbidden: ${forbidden.join(', ')}`);
    console.log(`FAIL ${check.path} — ${check.label}: ${reasons.join('; ')}`);
    fail++;
  } else {
    console.log(`ok   ${check.path} — ${check.label}`);
    ok++;
  }
}

console.log(`\n${ok + fail} checks: ${ok} ok, ${fail} fail`);
if (fail > 0) process.exit(1);
