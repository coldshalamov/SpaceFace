// test/j07-hud-contract.test.mjs — J07 Tactical HUD Overhaul, cross-file contracts.
//
// These assertions exist because every one of them names a pair of numbers that live in different
// files and MUST agree. A comment saying "keep these in sync" has never once prevented that drift
// in this repo, and a green check that inspects only one side of a pair proves nothing.
//
// Each test below is written so that breaking EITHER side turns it red. Verified by mutation, not
// by reading it and agreeing with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL('../' + p, import.meta.url));
const minimapSrc = readFileSync(root('src/ui/chart/chartMinimap.js'), 'utf8');
const uiRootSrc = readFileSync(root('src/ui/uiRoot.js'), 'utf8');
const hudCssSrc = readFileSync(root('src/ui/views/hudStyles.js'), 'utf8');
const uiCssSrc = readFileSync(root('styles/ui.css'), 'utf8');

test('uiRoot uses the linked HUD stylesheet without importing its authored CSS text', () => {
  assert.match(uiRootSrc, /from '\.\/views\/hudStylesheet\.js'/);
  assert.match(uiRootSrc, /ensureHudStylesheet\(\)/);
  assert.doesNotMatch(uiRootSrc, /from '\.\/views\/hudStyles\.js'/);
});

test('the right dock is one column: no surface hard-codes its own width', () => {
  // The J07 defect: .sf-target__bars was a fixed 220px inside a 212px content box, so it overhung
  // the card at every viewport. Any fixed px width on a dock child re-introduces a stagger.
  const offenders = [];
  const scan = (label, src) => {
    const re = /\.(sf-target__bars|sf-overview|sf-target|sf-radar-objective-key)\s*(?:,[^{]*)?\{([^}]*)\}/g;
    for (let m; (m = re.exec(src));) {
      const body = m[2];
      const w = /(?:^|[;\s])width\s*:\s*(\d+)px/.exec(body);
      if (w) offenders.push(`${label}: .${m[1]} { width:${w[1]}px }`);
    }
  };
  scan('views/hudStyles.injectHudCss', hudCssSrc);
  scan('styles/ui.css', uiCssSrc);
  assert.deepEqual(offenders, [], 'dock surfaces must be width:100% against --sf-dock-w:\n' + offenders.join('\n'));
});

test('--sf-dock-w is declared for every breakpoint that repositions the dock', () => {
  // Locking the column at 1440 and forgetting the narrow breakpoints ships a half-lock.
  const declared = [...hudCssSrc.matchAll(/--sf-dock-w:\s*(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(declared.length >= 3, `expected a --sf-dock-w per breakpoint, found ${declared.length}`);
  for (const w of declared) assert.ok(w >= 150 && w <= 320, `implausible dock width ${w}px`);
});

test('the threat badge styles the tier values scanner.js actually emits', () => {
  // contactThreatTier returns a NUMBER 0..3 keyed off mass. A rule written as
  // [data-tier="high"] matches nothing, renders as an unstyled badge, and no check can see it --
  // this exact mistake was written and caught by hand during J07. Pin both ends of the pair.
  // 41c9ea2e7c moved the read model (and its tier cut points) out of scanner.js.
  const scanner = readFileSync(root('src/systems/scannerReadModel.js'), 'utf8');
  const tiers = /const THREAT_MASS_TIERS = \[([^\]]*)\]/.exec(scanner);
  assert.ok(tiers, 'scannerReadModel.js no longer declares THREAT_MASS_TIERS');
  const maxTier = tiers[1].split(',').filter((x) => x.trim()).length;   // tier 1..N
  const selectors = [...hudCssSrc.matchAll(/\.sf-target__threat\[data-tier="([^"]+)"\]/g)].map((m) => m[1]);
  assert.ok(selectors.length > 0, 'the threat badge has no tier styling at all');
  for (const sel of selectors) {
    assert.match(sel, /^\d+$/, `[data-tier="${sel}"] is not a number; contactThreatTier emits 0..${maxTier}`);
    const n = Number(sel);
    assert.ok(n >= 1 && n <= maxTier, `[data-tier="${sel}"] is outside the 1..${maxTier} range scanner.js can produce`);
  }
  // And the word map must cover every tier the scanner can emit, or a real capital ship shows a
  // fallback label.
  const panel = readFileSync(root('src/ui/targetPanel.js'), 'utf8');
  const words = /const THREAT_TIER_WORD = \[([^\]]*)\]/.exec(panel);
  assert.ok(words, 'targetPanel.js no longer declares THREAT_TIER_WORD');
  assert.equal(words[1].split(',').length, maxTier + 1, 'THREAT_TIER_WORD must have one entry per tier, including 0');
});

test('the target card does not duplicate health that the world already draws', () => {
  // J07 moved shield/armour/hull onto the in-world arcs. Putting the bars back on the card spends
  // the whole card width re-answering a question the reticle already answers.
  const panel = readFileSync(root('src/ui/targetPanel.js'), 'utf8');
  const frame = readFileSync(root('src/ui/views/targetFrame.js'), 'utf8');
  const markup = `${panel}\n${frame}`;
  assert.ok(!/sf-bar--segmented/.test(markup), 'the segmented health bars are back on the target card');
  assert.match(markup, /sf-target__threat/, 'the threat badge that replaced them is missing');
  // Assert the element AND its wiring. Matching one class name once is too weak: the mutation
  // that deleted half the range bar left this green, which is exactly the "passed for the wrong
  // reason" failure this suite exists to avoid. Markup lives in the extracted frame; the panel
  // still owns the distance write.
  assert.match(panel, /targetFrameHtml/, 'the card markup is no longer mounted from the extracted frame');
  assert.match(frame, /class="sf-target__rangebar"/, 'the range bar element is missing from the card');
  assert.match(panel, /elRangeFill\.style\.transform = rangeScale/, 'the range bar is never driven by distance');
});

test('the contact roster does not wear a leftover instrument title', () => {
  // HUD attention: a title on an instrument means the instrument failed. Collapsed roster is the
  // count line; expanded roster is the rows. A "Local contacts" / "LOCAL CONTACTS" ::before was
  // leftover chrome sitting on both.
  assert.equal(/content\s*:\s*['"][^'"]*contacts[^'"]*['"]/i.test(hudCssSrc), false);
  assert.match(hudCssSrc, /\.sf-overview::before\s*\{[^}]*content\s*:\s*none/);
});

test('the minimap pulses are gated in JS, not by a CSS media query', () => {
  // A canvas cannot answer prefers-reduced-motion. Gating it in CSS looks correct and does nothing.
  assert.match(minimapSrc, /import \{ prefersReducedMotion \}/);
  assert.match(minimapSrc, /const reducedMotion = prefersReducedMotion\(\)/);
  assert.match(minimapSrc, /const pingPhase = reducedMotion \? 0/);
  assert.match(minimapSrc, /drawHitRimFlash\([^)]*reducedMotion/);
});

test('every de-boxed surface draws brackets from the one shared recipe', () => {
  // Five stylesheets inject HUD surfaces. A bracket recipe copied into each drifts; this pins them
  // all to src/ui/hudBrackets.js.
  const consumers = [
    'src/ui/views/hudStyles.js',
    'src/ui/sectorLawPresenter.js',
    'src/systems/onboarding.js',
  ];
  for (const file of consumers) {
    const src = readFileSync(root(file), 'utf8');
    assert.match(src, /from '\.\.?\/(?:ui\/)?hudBrackets\.js'/, `${file} must import the shared bracket recipe`);
  }
});

test('the generated bracket CSS contains no backtick', async () => {
  // Consumers interpolate this into template literals. One backtick closes the string and takes the
  // whole HUD stylesheet with it — this build has shipped that bug, in a CSS *comment*, this week.
  // Assert on the generated output, which is what actually gets interpolated, not on source text.
  const { bracketCss, deboxCss, INK_SHADOW } = await import('../src/ui/hudBrackets.js');
  for (const css of [bracketCss(), bracketCss('#fff', 6), deboxCss(), INK_SHADOW]) {
    assert.ok(!String(css).includes('`'), 'generated CSS must not contain a backtick');
  }
});

test('bracketCss draws all four corners', async () => {
  // Eight layers: a horizontal and a vertical arm at each of four corners. Seven means a corner is
  // missing and the surface reads as a broken frame rather than open telemetry.
  const { bracketCss } = await import('../src/ui/hudBrackets.js');
  const css = bracketCss();
  const positions = /background-position:([^;]*);/.exec(css);
  assert.ok(positions, 'bracketCss must set background-position');
  const slots = positions[1].split(',').map((s) => s.trim());
  assert.equal(slots.length, 8);
  for (const corner of ['left top', 'right top', 'left bottom', 'right bottom']) {
    assert.equal(slots.filter((s) => s === corner).length, 2, `corner "${corner}" needs both arms`);
  }
});

test('the selected-target edge arrow gates on framing.targetOffFrame, not the raw projection', async () => {
  // fh2-feel-frame-26: past the hull-size ceiling the camera stops at the readable limit and
  // framing.targetOffFrame (insets-aware) is the only correct gate. The raw |ndc|<=1 test calls
  // a target inside the bottom HUD inset "on screen" while the deck covers it, and would keep
  // an arrow for a lock the framing has already brought inside the frame.
  const { resolveSelectedTargetMarker } = await import('../src/ui/flightViewProjection.js');
  const { formatDistance } = await import('../src/ui/units.js');
  const hudSrc = readFileSync(root('src/ui/hud.js'), 'utf8');

  const player = { pos: { x: 0, z: 0 }, rot: 0 };
  const target = { alive: true, pos: { x: 3000, z: 4000 } };   // 5000 wu away

  // Past the ceiling: the raw projection sits on the raw screen (inside the bottom inset) yet
  // the arrow must show, edge-clamped inside the frame margin.
  const inset = resolveSelectedTargetMarker(player, target, { x: 640, y: 700, onScreen: true }, 1280, 720, {}, true);
  assert.equal(inset.offscreen, true, 'targetOffFrame true shows the arrow even when the raw projection is on the raw screen');
  assert.equal(inset.targetOffFrame, true);
  assert.equal(inset.edge, 'bottom');
  assert.ok(inset.x >= 0 && inset.x <= 1280 && inset.y > 360 && inset.y <= 720 - 66 + 1e-9,
    `the inset placement stays inside the 66px edge margin (x=${inset.x}, y=${inset.y})`);
  assert.equal(inset.distance, 5000);
  assert.equal(formatDistance(inset.distance), '5.0 km', 'the arrow distance is the shared formatDistance reading, not raw metres');

  // Framed: targetOffFrame false deletes the arrow — even for a raw off-screen projection
  // (the transient while the zoom spring settles, or a selection the lock fit does not own).
  const framedOff = resolveSelectedTargetMarker(player, target, { x: 1500, y: 360, onScreen: false }, 1280, 720, {}, false);
  assert.equal(framedOff.offscreen, false, 'targetOffFrame false hides the arrow even when the raw projection is off screen');
  assert.equal(framedOff.edge, null);
  const framedOn = resolveSelectedTargetMarker(player, target, { x: 640, y: 360, onScreen: true }, 1280, 720, {}, false);
  assert.equal(framedOn.offscreen, false, 'a framed lock never wears the arrow');
  assert.equal(framedOn.x, 640);

  // No camera controller to ask (bench mounts): the raw projection fallback is unchanged.
  const legacy = resolveSelectedTargetMarker(player, target, { x: 1500, y: 360, onScreen: false }, 1280, 720, {});
  assert.equal(legacy.offscreen, true, 'without a framing verdict the raw projection still gates');
  assert.equal(legacy.edge, 'right');

  // Wiring: the HUD reads the live framing verdict from the camera controller and passes it to
  // the marker; the old raw gate and the raw-metres label are gone.
  assert.match(hudSrc, /state\.camera\.zoomDiagnostics\(\)/, 'hud must read framing from the live camera controller');
  assert.match(hudSrc, /framingDiag\.framing\.targetOffFrame/, 'hud must read framing.targetOffFrame');
  assert.match(hudSrc, /resolveSelectedTargetMarker\(p, tgt, proj, window\.innerWidth, window\.innerHeight, targetMarkerRecord, targetOffFrame\)/);
  assert.doesNotMatch(hudSrc, /marker && !proj\.onScreen/, 'the raw onScreen gate must not survive');
  assert.match(hudSrc, /formatDistance\(marker\.distance\)/, 'the arrow label must use the shared distance format');
  assert.doesNotMatch(hudSrc, /Math\.round\(marker\.distance\)/, 'the arrow label must not re-derive raw metres');
});

test('the edge arrow chevron wears the lock class colour (hostile red, object grey, friendly blue)', async () => {
  // The class comes from the selection itself: the sim chooser stamps player.targetKind on the
  // pick (the sigil reads the same stamp), and the contact classifier answers otherwise. Each
  // class the resolver can return has a hud toggle in hud.js AND a chevron rule in hudStyles —
  // a class with no rule renders in the objective arrow's signal colour and the pin fails.
  const { resolveTargetEdgeLockClass } = await import('../src/ui/flightViewProjection.js');
  const hudSrc = readFileSync(root('src/ui/hud.js'), 'utf8');

  assert.equal(resolveTargetEdgeLockClass('hostile', 'neutral'), 'hostile', 'the selection stamp wins, as the sigil reads it');
  assert.equal(resolveTargetEdgeLockClass('object', 'hostile'), 'object', 'an object pick stays grey even on a hostile hull');
  assert.equal(resolveTargetEdgeLockClass(null, 'hostile'), 'hostile');
  assert.equal(resolveTargetEdgeLockClass(null, 'friendly'), 'friendly');
  assert.equal(resolveTargetEdgeLockClass(null, 'self'), 'friendly');
  assert.equal(resolveTargetEdgeLockClass(null, 'neutral'), 'object');

  assert.match(hudSrc, /state\.player \? state\.player\.targetKind : null/,
    'hud must take the lock class from the live selection stamp');
  assert.match(hudSrc, /classifyContact\(state, tgt, targetEdgeClassify/,
    'hud must take the fallback relation from the live contact classifier');
  for (const klass of ['hostile', 'object', 'friendly']) {
    assert.match(hudSrc, new RegExp(`setClass\\(targetEdge, 'sf-target-edge--${klass}'`),
      `hud must toggle sf-target-edge--${klass}`);
    assert.match(hudCssSrc, new RegExp(`\\.sf-target-edge--${klass} \\.sf-objarrow__chev \\{ fill:`),
      `hudStyles must colour the chevron for sf-target-edge--${klass}`);
  }
  // The objective arrow keeps its own signal colour: the base rule is untouched.
  assert.match(hudCssSrc, /\.sf-objarrow__chev \{ fill:var\(--k-signal\); \}/);
});
