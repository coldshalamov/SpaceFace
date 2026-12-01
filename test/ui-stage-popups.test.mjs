// INFERENCE_CLASSES ui-stage-popups class — visible page elements (popups, panels, plates)
// are created by the UI layer (src/ui/), never ad-hoc inside render/systems/features code.
// focusPausePlate moved to src/ui/focusPausePlate.js closing the named offender; this scan
// keeps the class closed. Canvas/img/video/a/script are media, not popups; style tags are
// invisible; dev-only diagnostic overlays and labs are excluded with reasons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');

// Media and non-visible tags are not popups.
const ALLOWED_TAGS = new Set(['canvas', 'img', 'image', 'video', 'audio', 'a', 'script', 'style']);

// Pinned residual inventory — every entry needs a reason; shrinking this list is the direction.
const EXEMPT = new Map([
  ['src/core/frameTruth.js', 'dev-only frame-truth diagnostics overlay, off by default, never player-facing'],
  ['src/render/diagnostics.js', 'dev-only diagnostics overlay, off by default, never player-facing'],
  ['src/render/feel.js', 'render-layer effect surfaces (vignette/hull-crit/edge flash) mounted under #hud — visual feedback layers, not UI panels'],
  ['src/render/graphicsLab.js', 'dev-only graphics lab playground'],
  ['src/render/statusLab.js', 'dev-only status lab: its own control panel and never mounted on the player route'],
  ['src/testing/perf/spectorIntegration.js', 'dev-only SpectorJS perf capture integration'],
  ['src/features/cinderglassJob/integration.js', 'RESIDUAL DEBT: station contacts panel — feature-mounted DOM pending relocation into src/ui'],
  ['src/features/stormChase/presentation.js', 'RESIDUAL DEBT: glasswake HUD instrument — feature-mounted DOM pending relocation into src/ui'],
  ['src/systems/legacyTouch.js', 'RESIDUAL DEBT: legacy touch overlay controls pending relocation into src/ui'],
  ['src/systems/onboarding.js', 'style-tag injection for the onboarding card glyphs — invisible stylesheet, not a popup'],
]);

function jsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('npu')) { // dev-only NPU lab playgrounds (files or folders)
      const full0 = path.join(dir, entry);
      if (!statSync(full0).isDirectory()) continue;
    }
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...jsFiles(full));
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

test('no visible page element is created outside src/ui', () => {
  const offenders = [];
  for (const file of jsFiles(SRC)) {
    const rel = file.slice(ROOT.length + 1).split(path.sep).join('/');
    if (rel.startsWith('src/ui/')) continue;
    if (/src\/render\/npu/.test(rel)) continue; // dev-only NPU playgrounds
    if (EXEMPT.has(rel)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const m = /document\.createElement\(\s*['"`]([a-zA-Z0-9]+)['"`]/.exec(line);
      if (m && !ALLOWED_TAGS.has(m[1].toLowerCase())) {
        offenders.push(`${rel}:${i + 1}: document.createElement('${m[1]}')`);
      }
    });
  }
  assert.deepEqual(offenders, [],
    'popups/panels belong to src/ui — move the DOM creation there (see src/ui/focusPausePlate.js)');
});

test('the pinned residual inventory still matches reality (no silent growth, no stale entries)', () => {
  for (const [rel, reason] of EXEMPT) {
    assert.ok(reason.length > 10, `${rel} needs a real reason`);
    const full = path.join(ROOT, rel);
    let text = '';
    try { text = readFileSync(full, 'utf8'); } catch { assert.fail(`exempt file missing: ${rel} — remove the stale entry`); }
    if (!rel.includes('onboarding')) {
      assert.ok(/document\.createElement/.test(text), `${rel} no longer creates DOM — remove the stale exemption`);
    }
  }
});

test('the focus-pause plate is owned by src/ui and the render path is only a shim', () => {
  const shim = readFileSync(path.join(SRC, 'render', 'focusPausePlate.js'), 'utf8');
  assert.ok(!/document\.createElement/.test(shim), 'render/focusPausePlate.js creates no DOM');
  const owner = readFileSync(path.join(SRC, 'ui', 'focusPausePlate.js'), 'utf8');
  assert.ok(/document\.createElement/.test(owner), 'src/ui/focusPausePlate.js owns the plate');
});
