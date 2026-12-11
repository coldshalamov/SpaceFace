// Chart style — the neon-clockwork skin of the zoomable chart.
//
// One owner for the chart's colours and instruments: the machined dark plate,
// the holder hues the terrain basins wear (DOMINION, moved here from the old
// orrery chart world painter), the contact-class key shared with the radar,
// ticked range rings, and the small marks (rock polygons, token auras, lane
// bands, glow sprites) the chart view draws live every frame.
//
// Pure canvas drawing helpers only: no DOM access except pre-rendered glow
// sprites, created lazily through `document` when present (headless tests
// pass a stub context and simply get no sprite).

import { TACTICAL_MAP_PALETTE } from '../map/tacticalMapGrammar.js';

export const CHART_STYLE = Object.freeze({
  plate: '11,15,20',          // machined dark plate under every baked tile
  plateAlpha: 0.74,           // the atlas relief ghosts through, never shouts
  plateLine: '150,196,216',   // machined grid hairlines
  ink: '236,230,216',         // bone — names and bearing words
  mute: '154,168,188',        // blue-grey — secondary words
  neon: '110,225,255',        // the one neon: instruments, rings, live marks
  neonSoft: '150,196,216',
  danger: '255,80,56',        // threat red keeps its one meaning
  ore: '196,150,104',
});

/**
 * The hue each holder wears on the chart's ground. Chosen against a near-black
 * field for separation from one another AND from the reserved colours: no
 * entry sits in the Hand's amber band (about 36-50 deg) or in threat red
 * (about 350-12 deg), so territory is never mistaken for the course or danger.
 */
export const DOMINION = Object.freeze({
  faction_scn: '#4F86FF',          // Concord — blue
  faction_mts: '#D4CC5C',          // Meridian — yellow-lime (its gold sat on the Hand's amber)
  faction_dmc: '#C98B52',          // Drift — copper
  faction_reach: '#C9468A',        // Reach — rose (its crimson sat on threat red)
  faction_quiet: '#8C6FD6',        // Quiet — violet
  faction_vael: '#2FCFA0',         // Vael — mint
  faction_free: '#4ECBE0',         // Frontier — cyan
  faction_choir: '#D86CE8',        // Choir — orchid
  faction_helix: '#8FA2C4',        // Helix — steel
  faction_understory: '#9CBA3C',   // Understory — olive-lime
  faction_fulfillment: '#E6E2D2',  // Fulfillment — warm white
  faction_archive: '#6E62C8',      // Archive — indigo (its own ink is too dark for a ground)
  faction_pitborn: '#B9733F',      // Pitborn — rust, softened off the red
  faction_verge_layers: '#B7AEC4', // Verge-Layers — pale lilac
});

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const NEUTRAL_TINT = [154, 168, 188];
const BONE = [236, 230, 216];

/** A holder's ground hue as [r, g, b]. `fallbackHex` is the faction's own colour, used for an unknown id. */
export function dominionRgb(factionId, fallbackHex = null) {
  return hexToRgb(DOMINION[factionId]) || hexToRgb(fallbackHex) || NEUTRAL_TINT;
}

export function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export const rgbStr = (c) => `${c[0]},${c[1]},${c[2]}`;
export const rgbaStr = (c, a) => (Array.isArray(c) ? `rgba(${c[0]},${c[1]},${c[2]},${a})` : `rgba(${c},${a})`);

/** The ground's per-holder colours: `tint` for washes and basins, `lane` (tint over bone) for lanes, `ink` for names. */
export function dominionColours(factionId, fallbackHex = null) {
  const tint = dominionRgb(factionId, fallbackHex);
  return { tint, lane: mixRgb(tint, BONE, 0.34), ink: mixRgb(tint, [255, 255, 255], 0.3) };
}

// ─── One key for the chart and the radar ──────────────────────────────────────
// A contact class wears the same hue on the chart as on the radar
// (TACTICAL_MAP_PALETTE is the one key): a station is cyan, a gate violet, a
// hostile red, a wreck rust, an ally green, traffic blue-grey, the objective
// amber. Shape still carries the class; hue is the fast second channel.

const triplet = (hex) => { const c = hexToRgb(hex); return c ? `${c[0]},${c[1]},${c[2]}` : '154,168,188'; };

export const CLASS_RGB = Object.freeze({
  station: triplet(TACTICAL_MAP_PALETTE.station),
  gate: triplet(TACTICAL_MAP_PALETTE.gate),
  hostile: triplet(TACTICAL_MAP_PALETTE.hostile),
  friendly: triplet(TACTICAL_MAP_PALETTE.friendly),
  neutral: triplet(TACTICAL_MAP_PALETTE.neutral),
  wreck: triplet(TACTICAL_MAP_PALETTE.wreck),
  objective: triplet(TACTICAL_MAP_PALETTE.objective),
  ore: CHART_STYLE.ore,
});

// ─── Deterministic helpers ────────────────────────────────────────────────────

/** Stable 0..1 hash of a string id — scatter and shape seeds, never Math.random. */
export function hash01(text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** Angular outline of one rock: 5-7 vertices whose radii jitter by seed. Returns unit points. */
export function rockOutline(seed01) {
  const sides = 5 + Math.floor(seed01 * 3); // 5..7
  const pts = [];
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    const jitter = 0.62 + hash01(`${seed01}:${i}`) * 0.55;
    pts.push({ x: Math.cos(a) * jitter, y: Math.sin(a) * jitter });
  }
  return pts;
}

// ─── Ticked range rings ───────────────────────────────────────────────────────

/** Round world radii (WU) a range ring may sit on, outermost last. */
export const RANGE_RING_RADII_WU = Object.freeze([125, 250, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000]);

/**
 * The ring radii on screen at this span: the ones between 8% and 78% of the
 * minor-axis span (in WU), at most four, widest first. As the player zooms the
 * set changes only when a ring crosses those bounds — the rings themselves
 * never jump size.
 */
export function radiiForSpan(spanWU) {
  const span = Number(spanWU) || 0;
  if (!(span > 0)) return [];
  const lo = span * 0.08;
  const hi = span * 0.78;
  const picked = RANGE_RING_RADII_WU.filter((r) => r >= lo && r <= hi);
  return picked.slice(-4).reverse();
}

/**
 * Ticked range rings about a screen centre, with bearing ticks. The tick
 * phase turns slowly with log-span (`turn`), so the marks visibly rotate as
 * the camera zooms and rest when it rests — no clock of their own. Cardinal
 * ticks are longer; the outward word is the ring's radius in WU, drawn by the
 * caller when it wants it (kept out of the ring stroke itself).
 */
export function drawTickedRings(g, { cx = 0, cy = 0, pxPerWU = 0, spanWU = 0, turn = 0, alpha = 1 } = {}) {
  if (!g || !(pxPerWU > 0) || !(spanWU > 0)) return [];
  const radii = radiiForSpan(spanWU);
  if (!radii.length) return radii;
  g.save();
  g.strokeStyle = rgbaStr(CHART_STYLE.neonSoft, 0.16 * alpha);
  g.lineWidth = 1;
  const phase = (Number(turn) || 0) * 0.35;
  for (const radiusWU of radii) {
    const r = radiusWU * pxPerWU;
    if (!(r > 6)) continue;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    // ticks every 15 degrees, long at the cardinals (0/90/180/270)
    g.beginPath();
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180 + phase;
      const cardinal = deg % 90 === 0;
      const len = cardinal ? 9 : 5;
      const x1 = cx + Math.cos(a) * (r - len);
      const y1 = cy + Math.sin(a) * (r - len);
      const x2 = cx + Math.cos(a) * r;
      const y2 = cy + Math.sin(a) * r;
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
    }
    g.strokeStyle = rgbaStr(CHART_STYLE.neon, (radiusWU === radii[0] ? 0.34 : 0.2) * alpha);
    g.stroke();
    g.strokeStyle = rgbaStr(CHART_STYLE.neonSoft, 0.16 * alpha);
  }
  g.restore();
  return radii;
}

// ─── Glow sprites, token auras, dominion lanes ────────────────────────────────

const glowSprites = new Map();
function glowSprite(rgb, radius) {
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  const key = `${rgb}|${radius}|${dpr}`;
  let sprite = glowSprites.get(key);
  if (sprite !== undefined) return sprite;
  sprite = null;
  try {
    if (typeof document !== 'undefined') {
      const px = Math.max(4, Math.ceil(radius * 2 * dpr));
      const c = document.createElement('canvas');
      c.width = px; c.height = px;
      const sg = c.getContext('2d');
      if (sg && typeof sg.createRadialGradient === 'function') {
        const grad = sg.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
        if (grad && typeof grad.addColorStop === 'function') {
          grad.addColorStop(0, `rgba(${rgb},0.9)`);
          grad.addColorStop(0.22, `rgba(${rgb},0.46)`);
          grad.addColorStop(0.55, `rgba(${rgb},0.13)`);
          grad.addColorStop(1, `rgba(${rgb},0)`);
          sg.fillStyle = grad;
          sg.fillRect(0, 0, px, px);
          sprite = c;
        }
      }
    }
  } catch (_) { sprite = null; }
  glowSprites.set(key, sprite);
  return sprite;
}

/** A soft halo under a mark, additive, from a pre-rendered sprite (no shadow, no filter). */
export function drawGlow(g, x, y, radius, rgb, alpha = 0.5) {
  if (!(alpha > 0.02) || !g || typeof g.drawImage !== 'function') return;
  const sprite = glowSprite(rgb, radius);
  if (!sprite) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = Math.min(1, alpha);
  g.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  g.restore();
}

/** A token's halo in its holder's hue: a soft glow standing outside the ring, never a coloured ring. */
export function drawTokenAura(g, x, y, r, colours, ownerId, { a = 1, danger = 0 } = {}) {
  const col = colours && colours.get(ownerId);
  if (!col || !g || typeof g.createRadialGradient !== 'function') return;
  const R = r * 1.95;
  const grad = g.createRadialGradient(x, y, r * 0.86, x, y, R);
  if (!grad || typeof grad.addColorStop !== 'function') return;
  grad.addColorStop(0, rgbaStr(col.tint, 0.42 * a));
  grad.addColorStop(0.4, rgbaStr(col.tint, 0.16 * a));
  grad.addColorStop(1, rgbaStr(col.tint, 0));
  g.save();
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
  g.strokeStyle = rgbaStr(col.ink, 0.5 * a);
  g.lineWidth = 1.3;
  g.beginPath(); g.arc(x, y, r + 5.5, 0, Math.PI * 2); g.stroke();
  g.restore();
}

/**
 * A lane between two sectors: a band with body under a crisp edge, running
 * from one holder's hue to the other's (bone-led, so it still reads as the
 * chart's own structure), with a halo of the same. `a`/`b` are screen points
 * carrying `ownerId`; `colours` is a Map ownerId -> dominionColours().
 */
export function drawDominionLane(g, a, b, colours, { war = false } = {}) {
  if (!g || !a || !b) return;
  const ca = (colours && colours.get(a.ownerId)) ? colours.get(a.ownerId).lane : mixRgb(NEUTRAL_TINT, BONE, 0.5);
  const cb = (colours && colours.get(b.ownerId)) ? colours.get(b.ownerId).lane : mixRgb(NEUTRAL_TINT, BONE, 0.5);
  const grad = (alpha) => {
    const gr = typeof g.createLinearGradient === 'function' ? g.createLinearGradient(a.x, a.y, b.x, b.y) : null;
    if (!gr || typeof gr.addColorStop !== 'function') return rgbaStr(mixRgb(ca, cb, 0.5), alpha);
    gr.addColorStop(0, rgbaStr(ca, alpha));
    gr.addColorStop(0.5, rgbaStr(war ? mixRgb(hexToRgb('#FF5038') || [255, 80, 56], mixRgb(ca, cb, 0.5), 0.35) : mixRgb(ca, cb, 0.5), alpha));
    gr.addColorStop(1, rgbaStr(cb, alpha));
    return gr;
  };
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(8,12,16,.76)'; g.lineWidth = 3.4;
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  g.strokeStyle = grad(war ? 0.77 : 0.58); g.lineWidth = 1.3;
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  g.restore();
}
