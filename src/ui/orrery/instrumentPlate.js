import { svg, arcD, polar, ticksD } from './svg.js';

let serial = 0;

// Static underpainting. Live needles and pick targets stay in screen coordinates.
export function instrumentPlate(x, y, radius, kind) {
  const root = svg('g', { transform: `translate(${x} ${y}) scale(${radius / 200})`,
    'aria-hidden': 'true', 'pointer-events': 'none', fill: 'none' });
  const defs = svg('defs');
  root.appendChild(defs);
  function tint(colors, radial = false) {
    const id = 'engraving-' + ++serial;
    const paint = svg(radial ? 'radialGradient' : 'linearGradient', radial ? { id } : { id, x2: '.32', y2: '1' });
    colors.forEach((color, i) => paint.appendChild(svg('stop', { offset: i / (colors.length - 1), 'stop-color': color })));
    defs.appendChild(paint);
    return 'url(#' + id + ')';
  }
  const disk = (r, fill, stroke = 'none', width = 1) => root.appendChild(svg('circle', { r, fill, stroke, 'stroke-width': width }));
  const cut = (d, stroke, width, opacity = 1) => root.appendChild(svg('path', { d, stroke, 'stroke-width': width, opacity }));
  const solid = (d, fill, opacity) => root.appendChild(svg('path', { d, fill, opacity }));
  const repeat = (count, draw) => Array.from({ length: count }, (_, i) => draw(i * 360 / count, i)).join(' ');
  const pt = (r, a) => polar(0, 0, r, a).map(v => +v.toFixed(2)).join(' ');
  const tracks = (r, n, gap) => repeat(n, a => arcD(0, 0, r, a + gap, a + 360 / n - gap));
  const ticks = (r, n, major, len, majorLen) => ticksD(0, 0, r, n, { len, major, majorLen, inward: true });
  const gold = tint(['#916441', '#ffe0a0', '#c0873c', '#70401e', '#eab863', '#946337']);
  const steel = tint(['#c0d0cf', '#56636a', '#273239', '#869194', '#394146']);
  const ink = '#080d11';
  disk(200, tint(['#091218', '#20343e', '#14232b', '#0c161d', '#070c10'], true), ink, 4);
  if (kind === 'authority') {
    disk(199, 'none', steel, 13);
    disk(199, 'none', ink, 9);
    cut(tracks(199, 14, 4), gold, 2);
    disk(180, 'none', '#465158');
    cut(tracks(175, 14, 3), '#020609', 6);
    cut(tracks(175, 14, 4), steel, 2, .74);
    solid(repeat(56, a => `M${pt(83,a-2)} L${pt(158,a-1)} L${pt(152,a+1)} L${pt(83,a+2)}Z`), '#88b7ca', .075);
    cut(tracks(144, 14, 2), '#687b80', .85, .6);
    cut(tracks(110, 14, 1), '#9babb0', .8, .35);
    cut(ticks(103, 112, 8, 3, 9), '#d2ac71', 1.4, .61);
    disk(89, ink, steel, 3);
    cut(tracks(84, 14, 2), gold, 6);
    disk(78, '#192029', '#06090d', 4);
    disk(72, ink, gold, 4);
    disk(67, '#172532', '#624723', 2);
    cut(ticks(63, 64, 8, 4, 7), gold, 1.5);
  } else if (kind === 'route') {
    // A fixed bearing scale. The gold wedges meet the indexed points on the rim.
    disk(196, 'none', ink, 12);
    cut(tracks(195, 8, 1.5), steel, 6);
    cut(tracks(195, 8, 3), ink, 2);
    solid(repeat(8, a => `M${pt(197,a-1.3)} L${pt(197,a+1.3)} L${pt(185,a)}Z`), gold, .96);
    cut(repeat(8, a => `M${pt(24,a)} L${pt(194,a)}`), '#859ea5', 1.3, .4);
    cut(tracks(86, 8, 3), '#5f838e', 1, .6);
    cut(ticks(81, 64, 8, 2, 6), '#8cb0ba', 1.25, .61);
    cut(tracks(182, 8, 2), '#7a9aa4', 1.6, .65);
    cut(ticks(178, 120, 15, 4, 12), '#88afbf', 1.7, .62);
    for (const side of [-1, 1]) {
      solid(repeat(8, (a,i) => `M0 0 L${pt(22,a+side*21)} L${pt(i%2 ? 53 : 78,a)}Z`), side < 0 ? '#9fcad4' : '#396477', .54);
    }
    disk(22, ink, gold, 3);
  } else {
    cut(tracks(196, 12, 1), steel, 6);
    cut(tracks(196, 12, 2), ink, 3);
    cut(ticks(189, 120, 10, 2, 6), gold, 1);
    cut(repeat(24, a => `M${pt(29,a)} L${pt(181,a)}`), '#75919c', .55, .26);
    disk(26, ink, steel, 1.4);
    cut(tracks(22, 8, 3), gold, 2.2);
  }
  return root;
}
