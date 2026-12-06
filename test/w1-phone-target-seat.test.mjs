import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/ui/views/hudStyles.js', import.meta.url)), 'utf8');

// The short-screen seat: the LAST (max-height:480px) block in the HUD sheet.
function shortBlock() {
  const at = src.lastIndexOf('@media (max-height:480px) {');
  assert.ok(at > 0, 'the HUD sheet must declare a (max-height:480px) short-screen block');
  const start = src.indexOf('{', at) + 1;
  let depth = 1; let i = start;
  while (depth > 0 && i < src.length) { const c = src[i++]; if (c === '{') depth++; else if (c === '}') depth--; }
  return src.slice(start, i - 1);
}

test('short screens: the dock hangs from the top, the radar is 132 px, the target card is compact and stays in the top half', () => {
  const block = shortBlock();
  const dock = /#hud \.sf-rightdock \{([^}]*)\}/.exec(block);
  assert.ok(dock, 'the block must seat .sf-rightdock');
  assert.match(dock[1], /top:var\(--sf-short-dock-top\)\s*!important/, 'dock anchors to the top');
  assert.match(dock[1], /bottom:auto\s*!important/, 'dock lets go of the bottom edge');
  assert.match(block, /--sf-radar-size:132px/, 'radar custom property is 132 px');
  assert.match(block, /\.sf-radar canvas \{ width:132px !important; height:132px !important; \}/, 'radar canvas is 132 px');
  assert.match(block, /\.sf-radar-wrap > \.sf-radar-wrap|\.sf-rightdock > \.sf-radar-wrap \{ order:-1;/, 'radar is above the target');

  const topPx = Number(/--sf-short-dock-top:calc\((\d+)px/.exec(block)?.[1]);
  const radar = Number(/--sf-radar-size:(\d+)px/.exec(block)?.[1]);
  const card = Number(/\.sf-target:not\(\.sf-target--detail\) \{\s*max-height:(\d+)px/.exec(block)?.[1]);
  const gap = Number(/gap:(\d+)px;\s*\}/.exec(dock[1])?.[1] ?? /gap:(\d+)px/.exec(dock[1])?.[1]);
  assert.ok(topPx > 0 && radar > 0 && card > 0 && gap >= 0, 'top, radar, card and gap are all numbers');
  assert.equal(radar, 132);
  assert.ok(radar + card + topPx <= 195, `132 + card ${card} + top ${topPx} must fit in half of 390 (195)`);
  assert.ok(radar + card + topPx + gap <= 195 + 5, 'with the dock gap the stack still ends at the half-height line');
});

test('short screens: touch flight keeps its own seats', () => {
  const block = shortBlock();
  for (const line of block.split('\n').filter((l) => /\{/.test(l) && /sf-/.test(l))) {
    assert.match(line, /:root:not\(\[data-sf-mobile-flight="1"\]\)/, `rule must exclude touch flight: ${line.trim()}`);
  }
});
