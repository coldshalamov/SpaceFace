// Owner 2026-11-19: "the game looks kind of blurry". On the owner's Intel laptop (125 % Windows
// scaling), an Auto-only 1x pixel-ratio ceiling drew the world at 1536 px and let the browser stretch
// it to 1920 — a soft picture. Measured headed on that machine (Swarm round 1, the 30 Hz Auto cap,
// interleaved runs): the native 1920 px buffer held the same present rate as 1x, because the frame
// is submission-bound, not fill-bound. Integrated graphics render native up to 1.5x in EVERY quality
// mode; a busy machine's relief ladder trims post-FX first and never softens the raster.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

function functionBody(name) {
  const at = src.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} exists in renderer.js`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open, i + 1); }
  }
  throw new Error(`${name}: unbalanced braces`);
}

function constValue(name) {
  const m = src.match(new RegExp(`const ${name}\\s*=\\s*([0-9.]+)\\s*;`));
  assert.ok(m, `${name} is a numeric constant`);
  return Number(m[1]);
}

test('integrated graphics render native up to 1.5x in every quality mode (no Auto-only 1x ceiling)', () => {
  const body = functionBody('rendererPixelRatio');
  const capLine = body.split(/\r?\n/).find((line) => /const tierCap\s*=/.test(line));
  assert.ok(capLine, 'the renderer computes a per-tier pixel-ratio cap');
  assert.match(capLine, /tier === 'integrated' \? 1\.5/, 'the integrated tier caps the pixel ratio at 1.5');
  assert.doesNotMatch(capLine, /auto/i,
    'the cap must not depend on the Auto quality mode: an Auto-only 1x ceiling is what made the owner\'s picture blurry');
  assert.doesNotMatch(body, /autoIntegrated/, 'no Auto-only integrated pixel-ratio ceiling');
});

test('the parked viewport and live backing use the same pixel-ratio policy', () => {
  assert.match(functionBody('applyRendererSize'), /renderer\.setPixelRatio\(rendererPixelRatio\(state\)\)/);
  assert.match(src, /const pixelRatio = rendererPixelRatio\(this\.state\);\s*this\.state\.render\.windowGpuParkedViewport = \{/);
});

test('nothing softens the raster below the drawing buffer at runtime', () => {
  // Owner rule 2026-11-29: the integrated relief and the hitch ladder were deleted; the preset's
  // scale holds for the whole session.
  assert.doesNotMatch(src, /INTEGRATED_RELIEF_RASTER_CAP|HITCH_RELIEF_|hitchReliefScale/);
});
