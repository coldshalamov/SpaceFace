// Bespoke tactical vector schematics for Swarm / Adventure Pilot Tree cards.
// Pure string markup (no DOM, no glow filters, no decorative rings): every card shows
// a crisp 2026 arcade-industrial diagram of the mechanic it grants, tinted with --pc / --pc2.

import { SWARM_SHOT_LANE_WU } from '../data/swarmRanks.js';

const GRID = `<g stroke="currentColor" stroke-opacity=".09" stroke-width="1">`
  + `<line x1="0" y1="22" x2="240" y2="22"/><line x1="0" y1="44" x2="240" y2="44"/><line x1="0" y1="66" x2="240" y2="66"/>`
  + `<line x1="60" y1="0" x2="60" y2="88"/><line x1="120" y1="0" x2="120" y2="88"/><line x1="180" y1="0" x2="180" y2="88"/>`
  + `</g>`
  + `<g fill="none" stroke="currentColor" stroke-opacity=".28" stroke-width="1.2">`
  + `<path d="M8 14V8h6M232 14V8h-6M8 74v6h6M232 74v6h-6"/>`
  + `</g>`;

function wrap(inner) {
  return `<svg class="pc__art-svg" viewBox="0 0 240 88" aria-hidden="true" focusable="false">${GRID}${inner}</svg>`;
}

// Reusable sharp geometric silhouettes (no circles-as-decoration, pure directional iconography)
const SHIP = (x, y, s = 1, fill = 'var(--pc)', opacity = '1') =>
  `<polygon points="${x + 12 * s},${y} ${x - 9 * s},${y - 7 * s} ${x - 5 * s},${y} ${x - 9 * s},${y + 7 * s}" fill="${fill}" fill-opacity="${opacity}"/>`;

const ENEMY = (x, y, s = 1, stroke = '#f6f4ee', fill = 'rgb(246 244 238 / .12)') =>
  `<polygon points="${x - 10 * s},${y} ${x + 8 * s},${y - 8 * s} ${x + 4 * s},${y} ${x + 8 * s},${y + 8 * s}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="miter"/>`;

// One plate, one scale. The dim volley is leaving the current muzzle and
// the lit volley is what a paid rank fires. The Rig shows only what is fitted.
function parallelShots(count, start, end, color) {
  let cuts = '';
  for (let i = 0; i < count; i++) {
    const y = 44 + (i - (count - 1) / 2) * SWARM_SHOT_LANE_WU;
    cuts += `<path d="M${start} ${y}H${end - 6}m0 -4 8 4-8 4" stroke="${color}" stroke-width="2.8" fill="none"/>`;
  }
  return cuts;
}

const ART_BY_ID = Object.freeze({
  // ── Evolutions (dual-branch fused schematics: --pc + --pc2) ─────────────────────────────────
  evolution_orbital_saw: () => wrap(
    // Curved Line tether swinging player ship while a blazing golden piercing lance saws through 3 hulls
    `<path d="M24 72 Q58 24 88 32" fill="none" stroke="var(--pc2, #4fd3e8)" stroke-width="2.4" stroke-dasharray="6 4"/>`
    + `<rect x="18" y="66" width="12" height="12" transform="rotate(45 24 72)" fill="var(--pc2, #4fd3e8)"/>`
    + SHIP(84, 34, 1.15, '#f6f4ee')
    + `<path d="M96 34 L224 54" stroke="var(--pc, #f2b950)" stroke-width="3.2" stroke-linecap="square"/>`
    + `<path d="M96 34 L224 54" stroke="#fff7dc" stroke-width="1.1"/>`
    + ENEMY(136, 40, 1.0, 'var(--pc2, #4fd3e8)', 'rgb(79 211 232 / .14)')
    + ENEMY(172, 46, 1.0, 'var(--pc, #f2b950)', 'rgb(242 185 80 / .16)')
    + ENEMY(208, 52, 1.0, '#f6f4ee', 'rgb(246 244 238 / .14)')
    + `<path d="M130 30l12 20M166 36l12 20M202 42l12 20" stroke="var(--pc, #f2b950)" stroke-width="1.8"/>`
  ),
  evolution_wrecking_ball: () => wrap(
    `<path d="M26 56 Q72 20 112 44" fill="none" stroke="var(--pc2, #4fd3e8)" stroke-width="2.4"/>`
    + `<polygon points="112,30 126,44 112,58 98,44" fill="var(--pc, #ff6f4a)"/>`
    + `<path d="M126 44 L218 44" stroke="var(--pc, #ff6f4a)" stroke-width="2.6" stroke-dasharray="7 4"/>`
    + `<polyline points="154,34 166,44 154,54" fill="none" stroke="var(--pc, #ff6f4a)" stroke-width="2.2"/>`
    + `<polyline points="188,34 200,44 188,54" fill="none" stroke="var(--pc2, #4fd3e8)" stroke-width="2.2"/>`
    + ENEMY(168, 44, 0.95, '#f6f4ee')
    + ENEMY(204, 44, 0.95, '#f6f4ee')
  ),
  evolution_freight_train: () => wrap(
    `<path d="M22 44 L86 44" stroke="var(--pc2, #4fd3e8)" stroke-width="2.4" stroke-dasharray="5 3"/>`
    + `<polygon points="122,44 88,24 96,44 88,64" fill="var(--pc, #86d96f)"/>`
    + `<polyline points="128,28 144,44 128,60" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + ENEMY(168, 34, 0.9, 'var(--pc, #86d96f)')
    + ENEMY(194, 54, 0.9, 'var(--pc2, #4fd3e8)')
  ),
  evolution_meteor_shower: () => wrap(
    `<path d="M40 24 L68 44 L40 64" fill="none" stroke="var(--pc, #b68cff)" stroke-width="3"/>`
    + `<polygon points="82,30 96,26 102,38 88,42" fill="var(--pc2, #f2b950)"/>`
    + `<polygon points="88,48 104,45 108,58 92,62" fill="var(--pc, #b68cff)"/>`
    + `<path d="M104 34 L218 28M110 53 L222 58" stroke="var(--pc2, #f2b950)" stroke-width="2.4"/>`
    + ENEMY(164, 31, 0.9, '#f6f4ee')
    + ENEMY(198, 56, 0.9, '#f6f4ee')
  ),
  evolution_black_hole: () => wrap(
    SHIP(52, 44, 1.1, 'var(--pc2, #9fb6dc)', '.35')
    + `<path d="M68 44 L118 44" stroke="var(--pc2, #9fb6dc)" stroke-width="1.6" stroke-dasharray="4 4"/>`
    + `<polygon points="154,32 166,44 154,56 142,44" fill="var(--pc, #b68cff)"/>`
    + `<polyline points="126,22 142,34 128,38" fill="none" stroke="var(--pc, #b68cff)" stroke-width="2.2"/>`
    + `<polyline points="182,22 166,34 180,38" fill="none" stroke="var(--pc, #b68cff)" stroke-width="2.2"/>`
    + `<polyline points="126,66 142,54 128,50" fill="none" stroke="var(--pc2, #9fb6dc)" stroke-width="2.2"/>`
    + `<polyline points="182,66 166,54 180,50" fill="none" stroke="var(--pc2, #9fb6dc)" stroke-width="2.2"/>`
  ),
  evolution_slingshot: () => wrap(
    // The Line swings a rock round the ship; the mind's box closes on it and hurls it, faster.
    SHIP(34, 60, 1.05, '#f6f4ee')
    + `<path d="M46 58 Q70 18 104 30" fill="none" stroke="var(--pc, #4fd3e8)" stroke-width="2.4" stroke-dasharray="6 4"/>`
    + `<polygon points="104,22 116,26 118,38 106,42 98,34" fill="var(--pc, #4fd3e8)"/>`
    + `<path d="M90 16h-6v6M126 16h6v6M90 48h-6v-6M126 48h6v-6" fill="none" stroke="var(--pc2, #b68cff)" stroke-width="2"/>`
    + `<path d="M130 32 L206 46" stroke="var(--pc2, #b68cff)" stroke-width="3"/>`
    + `<path d="M136 42 L180 50M140 24 L176 30" stroke="var(--pc, #4fd3e8)" stroke-width="1.4" stroke-opacity=".6"/>`
    + `<polyline points="196,36 210,46 196,56" fill="none" stroke="var(--pc2, #b68cff)" stroke-width="2.4"/>`
    + ENEMY(224, 48, 0.85, '#f6f4ee')
  ),
  evolution_pile_driver: () => wrap(
    // The hull rams the first ship; the mind's box takes it and drives it through the next.
    `<polygon points="70,44 30,26 40,44 30,62" fill="var(--pc, #86d96f)"/>`
    + `<polyline points="76,30 88,44 76,58" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<path d="M98 28h-6v6M126 28h6v6M98 60h-6v-6M126 60h6v-6" fill="none" stroke="var(--pc2, #b68cff)" stroke-width="2"/>`
    + ENEMY(112, 44, 0.95, 'var(--pc2, #b68cff)', 'rgb(182 140 255 / .18)')
    + `<path d="M134 44 L196 44" stroke="var(--pc2, #b68cff)" stroke-width="3" stroke-dasharray="8 4"/>`
    + `<polyline points="186,32 198,44 186,56" fill="none" stroke="var(--pc, #86d96f)" stroke-width="2.4"/>`
    + ENEMY(216, 38, 0.9, '#f6f4ee')
    + `<path d="M204 24l8 8M226 24l-6 8M210 58l6-8" stroke="var(--pc, #86d96f)" stroke-width="1.8"/>`
  ),

  // ── Knockback (bruiser) ─────────────────────────────────────────────────────────────────────
  bruiser_newtons_cradle: () => wrap(
    // Kinetic impulse slams through 5 aligned bodies, ejecting the fifth with bold shock chevrons
    `<path d="M18 44 L44 44" stroke="var(--pc)" stroke-width="3"/>`
    + `<polyline points="36,36 46,44 36,52" fill="none" stroke="var(--pc)" stroke-width="2.4"/>`
    + `<polygon points="56,34 68,44 56,54 48,44" fill="var(--pc)" fill-opacity=".85"/>`
    + `<polygon points="82,34 94,44 82,54 74,44" fill="var(--pc)" fill-opacity=".65"/>`
    + `<polygon points="108,34 120,44 108,54 100,44" fill="var(--pc)" fill-opacity=".5"/>`
    + `<polygon points="134,34 146,44 134,54 126,44" fill="var(--pc)" fill-opacity=".4"/>`
    + `<path d="M150 44 L196 44" stroke="#f6f4ee" stroke-width="2.6"/>`
    + `<polyline points="172,34 184,44 172,54" fill="none" stroke="var(--pc)" stroke-width="2.2"/>`
    + `<polyline points="184,34 196,44 184,54" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
    + `<polygon points="214,32 226,44 214,56 202,44" fill="#f6f4ee" stroke="var(--pc)" stroke-width="2"/>`
  ),
  bruiser_billiards: () => wrap(
    SHIP(40, 58, 1.05, 'var(--pc)')
    + `<path d="M56 54 L112 44 L182 32" fill="none" stroke="var(--pc)" stroke-width="2.4" stroke-dasharray="6 4"/>`
    + `<polygon points="118,34 130,44 118,54 106,44" fill="var(--pc)"/>`
    + `<path d="M132 42 L182 32" stroke="#f6f4ee" stroke-width="2.6"/>`
    + `<polyline points="164,26 178,32 168,42" fill="none" stroke="var(--pc)" stroke-width="2.2"/>`
    + ENEMY(198, 29, 1.05, '#f6f4ee')
    + `<path d="M192 18l14 22M206 18l-14 22" stroke="var(--pc)" stroke-width="1.8"/>`
  ),

  // ── Guns (gunner) ───────────────────────────────────────────────────────────────────────────
  gunner_gold_thread: () => wrap(
    // One blazing golden lance punching straight through two enemy hulls and out the far side
    SHIP(34, 44, 1.15, '#f6f4ee')
    + `<path d="M48 44 L224 44" stroke="var(--pc)" stroke-width="3.6"/>`
    + `<path d="M48 44 L224 44" stroke="#fff7dc" stroke-width="1.2"/>`
    + ENEMY(112, 44, 1.15, 'var(--pc)', 'rgb(242 185 80 / .16)')
    + ENEMY(168, 44, 1.15, '#f6f4ee', 'rgb(246 244 238 / .12)')
    + `<polyline points="208,35 222,44 208,53" fill="none" stroke="var(--pc)" stroke-width="2.4"/>`
    + `<path d="M108 26l10 36M164 26l10 36" stroke="var(--pc)" stroke-width="1.6" stroke-opacity=".85"/>`
  ),
  gunner_hollow_point: () => wrap(
    // Split broadhead bolt tearing through an exposed hull plate
    `<path d="M24 44 L120 44" stroke="var(--pc)" stroke-width="3.2"/>`
    + `<polygon points="134,44 114,33 120,44 114,55" fill="var(--pc)"/>`
    + `<path d="M144 20 L152 38 L142 44 L154 52 L144 68" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<path d="M164 26 L194 18M168 44 L212 44M164 62 L194 70" stroke="var(--pc)" stroke-width="2.2" stroke-linecap="square"/>`
    + `<polygon points="184,30 194,35 186,40" fill="#f6f4ee" fill-opacity=".8"/>`
    + `<polygon points="188,52 198,58 186,60" fill="var(--pc)"/>`
  ),
  gunner_plus_shot: ({ volley, rank }) => wrap(
    SHIP(23, 44, 1.1, '#f6f4ee')
    + (volley ? parallelShots(volley.before, 45, 100, 'rgb(246 244 238 / .66)')
      + '<path d="M116 36l8 8-8 8" fill="none" stroke="#f6f4ee" stroke-width="2"/>'
      + parallelShots(volley.after, 142, 217, 'var(--pc)')
      : parallelShots(1 + (rank?.held ?? 1), 46, 217, 'var(--pc)'))
  ),
  gunner_bounce: () => wrap(
    SHIP(30, 66, 1.0, '#f6f4ee')
    + `<path d="M20 20 L220 20" stroke="#f6f4ee" stroke-width="2.4" stroke-opacity=".6"/>`
    + `<polyline points="46,62 88,20 130,62 172,20 214,62" fill="none" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<polygon points="84,24 92,24 88,16" fill="#f6f4ee"/><polygon points="168,24 176,24 172,16" fill="#f6f4ee"/>`
  ),
  gunner_pierce: () => wrap(
    SHIP(30, 44, 1.0, '#f6f4ee')
    + `<path d="M46 44 L226 44" stroke="var(--pc)" stroke-width="3.4"/>`
    + `<path d="M46 44 L226 44" stroke="#fff7dc" stroke-width="1.1"/>`
    + ENEMY(100, 44, 1.1, 'var(--pc)', 'rgb(246 244 238 / .12)')
    + ENEMY(150, 44, 1.1, 'var(--pc)', 'rgb(246 244 238 / .12)')
    + ENEMY(200, 44, 1.1, 'var(--pc)', 'rgb(246 244 238 / .12)')
  ),
  gunner_flame: () => wrap(
    SHIP(30, 56, 1.0, '#f6f4ee')
    + `<path d="M46 56 L120 50" stroke="var(--pc)" stroke-width="3"/>`
    + ENEMY(150, 46, 1.3, '#f6f4ee', 'rgb(246 244 238 / .1)')
    + `<path d="M140 36 C134 24 148 20 146 8 C160 16 166 28 158 38 C164 34 166 28 164 24 C176 34 172 46 160 50Z" fill="var(--pc)" fill-opacity=".85"/>`
    + `<path d="M150 38 C148 30 154 28 154 22 C160 28 162 34 156 40Z" fill="#fff7dc"/>`
  ),
  bruiser_knockback: () => wrap(
    SHIP(30, 44, 1.0, '#f6f4ee')
    + `<path d="M46 44 L96 44" stroke="var(--pc)" stroke-width="3.2"/>`
    + ENEMY(116, 44, 1.2, '#f6f4ee', 'rgb(246 244 238 / .12)')
    + `<path d="M132 44 L222 44" stroke="var(--pc)" stroke-width="2.6" stroke-dasharray="8 5"/>`
    + `<polyline points="206,32 222,44 206,56" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
  ),
  juggernaut_plating: () => wrap(
    `<polygon points="120,44 70,22 82,44 70,66" fill="var(--pc)" fill-opacity=".35"/>`
    + `<polyline points="132,20 100,20 78,44 100,68 132,68" fill="none" stroke="var(--pc)" stroke-width="3.4" stroke-linejoin="miter"/>`
    + `<polyline points="146,28 122,28 108,44 122,60 146,60" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
    + `<path d="M170 44 L214 44M170 34 L206 34M170 54 L206 54" stroke="var(--pc)" stroke-width="2" stroke-opacity=".6"/>`
  ),
  conjurer_strong_mind: () => wrap(
    // An open hand lifting a rock, the throw lined out behind it
    `<path d="M40 66 L52 50 L60 56 L68 40 L76 48 L84 36 L92 46 L100 44 L106 62 L92 72 L56 72Z" fill="var(--pc)" fill-opacity=".28" stroke="var(--pc)" stroke-width="2.4" stroke-linejoin="miter"/>`
    + `<polygon points="126,30 146,24 160,36 154,54 134,56 122,44" fill="#f6f4ee" fill-opacity=".14" stroke="#f6f4ee" stroke-width="2"/>`
    + `<path d="M104 30 L118 24M100 40 L114 38" stroke="var(--pc)" stroke-width="2" stroke-linecap="square"/>`
    + `<path d="M170 40 L222 40M176 48 L214 48" stroke="var(--pc)" stroke-width="2.6" stroke-dasharray="8 5"/>`
    + `<polyline points="208,30 224,40 208,50" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
  ),
  juggernaut_shield: () => wrap(
    // A hex shell round the ship, one cell struck
    `<polygon points="120,10 160,28 160,60 120,78 80,60 80,28" fill="var(--pc)" fill-opacity=".14" stroke="var(--pc)" stroke-width="3.2" stroke-linejoin="miter"/>`
    + `<polygon points="120,22 148,35 148,53 120,66 92,53 92,35" fill="none" stroke="#f6f4ee" stroke-width="1.8" stroke-opacity=".8"/>`
    + SHIP(116, 44, 1.1, '#f6f4ee')
    + `<path d="M196 30 L166 40M200 52 L166 48" stroke="var(--pc)" stroke-width="2.2" stroke-linecap="square"/>`
  ),
  gunner_ricochet: () => wrap(
    SHIP(32, 62, 1.0, '#f6f4ee')
    + `<polygon points="108,12 146,16 138,34 102,28" fill="rgb(246 244 238 / .14)" stroke="#f6f4ee" stroke-width="1.6"/>`
    + `<polyline points="46,58 122,30 198,60" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
    + `<polyline points="186,48 198,60 182,63" fill="none" stroke="var(--pc)" stroke-width="2.2"/>`
    + ENEMY(208, 63, 1.0, 'var(--pc)')
  ),

  // ── Line (rigger) ───────────────────────────────────────────────────────────────────────────
  rigger_hurricane: () => wrap(
    // Whip-curved Line launching a heavy body at 2× speed with triple thrust chevrons
    `<rect x="28" y="54" width="12" height="12" transform="rotate(45 34 60)" fill="#f6f4ee"/>`
    + `<path d="M40 58 C66 20, 108 18, 134 40" fill="none" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<path d="M134 40 L214 40" stroke="var(--pc)" stroke-width="2.4" stroke-dasharray="6 4"/>`
    + `<polyline points="154,28 168,40 154,52" fill="none" stroke="var(--pc)" stroke-width="2.2"/>`
    + `<polyline points="170,28 184,40 170,52" fill="none" stroke="var(--pc)" stroke-width="2.2"/>`
    + `<polyline points="186,28 200,40 186,52" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<polygon points="216,30 228,40 216,50 204,40" fill="var(--pc)"/>`
  ),
  rigger_whip_snap: () => wrap(
    `<path d="M24 66 Q76 16 122 44 T208 32" fill="none" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<polyline points="194,24 210,31 198,44" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<polygon points="122,36 130,44 122,52 114,44" fill="#f6f4ee"/>`
    + `<path d="M148 26l10 8M156 54l12-4" stroke="var(--pc)" stroke-width="1.8"/>`
  ),
  rigger_crane: () => wrap(
    // Heavy grapple clamp locking onto a dense cargo/ship mass with twin weight arrows
    SHIP(34, 44, 1.05, '#f6f4ee')
    + `<line x1="48" y1="44" x2="128" y2="44" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<polyline points="122,30 138,44 122,58" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
    + `<polygon points="158,24 188,24 200,44 188,64 158,64 146,44" fill="rgb(79 211 232 / .16)" stroke="var(--pc)" stroke-width="2.2"/>`
    + `<path d="M164 36 L182 36M164 44 L182 44M164 52 L182 52" stroke="#f6f4ee" stroke-width="2"/>`
  ),

  // ── Powers (conjurer) ───────────────────────────────────────────────────────────────────────
  // ── Telekinesis (right mouse): a lit box round the bodies, one arrow to throw them along ────
  conjurer_telekinesis: () => wrap(
    `<rect x="40" y="18" width="84" height="52" fill="var(--pc)" fill-opacity=".12" stroke="var(--pc)" stroke-width="2"/>`
    + `<path d="M40 30V18h12M112 18h12v12M124 58v12h-12M52 70H40V58" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + ENEMY(66, 36, 0.9, '#f6f4ee')
    + ENEMY(92, 54, 0.9, '#f6f4ee')
    + ENEMY(106, 32, 0.8, '#f6f4ee')
    + `<path d="M136 44 L214 44" stroke="var(--pc)" stroke-width="3.2"/>`
    + `<polyline points="198,32 214,44 198,56" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
  ),
  conjurer_quick_cast: () => wrap(
    // Stacked fast-cycle power chevrons surging forward
    `<polyline points="48,22 72,44 48,66" fill="none" stroke="var(--pc)" stroke-opacity=".42" stroke-width="3"/>`
    + `<polyline points="78,22 102,44 78,66" fill="none" stroke="var(--pc)" stroke-opacity=".72" stroke-width="3.2"/>`
    + `<polyline points="108,22 132,44 108,66" fill="none" stroke="var(--pc)" stroke-width="3.4"/>`
    + `<polygon points="164,26 184,44 164,62 148,44" fill="var(--pc)"/>`
    + `<path d="M188 32 L212 32M192 44 L220 44M188 56 L212 56" stroke="#f6f4ee" stroke-width="2.2"/>`
  ),
  conjurer_implode: () => wrap(
    // Four fierce inward-crushing vector arrows slamming onto a hyper-dense diamond core (zero rings)
    `<polygon points="120,28 136,44 120,60 104,44" fill="var(--pc)"/>`
    + `<polygon points="120,36 128,44 120,52 112,44" fill="#f6f4ee"/>`
    + `<path d="M36 44 L94 44M204 44 L146 44" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<polyline points="82,35 94,44 82,53" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<polyline points="158,35 146,44 158,53" fill="none" stroke="#f6f4ee" stroke-width="2.4"/>`
    + `<path d="M74 16 L104 34M166 16 L136 34M74 72 L104 54M166 72 L136 54" stroke="var(--pc)" stroke-width="2.2"/>`
  ),
  conjurer_vortex: () => wrap(
    `<polygon points="120,32 132,44 120,56 108,44" fill="var(--pc)"/>`
    + `<path d="M58 24 Q94 14 114 32M182 24 Q194 48 134 52M182 64 Q146 74 126 56M58 64 Q46 40 106 36" fill="none" stroke="var(--pc)" stroke-width="2.4"/>`
    + `<polyline points="104,24 114,32 102,36" fill="none" stroke="#f6f4ee" stroke-width="2"/>`
    + `<polyline points="136,64 126,56 138,52" fill="none" stroke="#f6f4ee" stroke-width="2"/>`
  ),
  conjurer_heavy_shove: () => wrap(
    SHIP(42, 44, 1.05, '#f6f4ee')
    + `<polyline points="82,18 112,44 82,70" fill="none" stroke="var(--pc)" stroke-width="3.6"/>`
    + `<polyline points="106,24 132,44 106,64" fill="none" stroke="var(--pc)" stroke-opacity=".75" stroke-width="2.8"/>`
    + `<path d="M138 44 L198 44" stroke="#f6f4ee" stroke-width="2.4" stroke-dasharray="6 4"/>`
    + ENEMY(204, 44, 1.05, 'var(--pc)')
  ),
  conjurer_shove_wave: () => wrap(
    SHIP(38, 44, 1.0, '#f6f4ee')
    + `<polyline points="78,14 108,44 78,74" fill="none" stroke="var(--pc)" stroke-width="3.2"/>`
    + `<polyline points="106,18 136,44 106,70" fill="none" stroke="var(--pc)" stroke-opacity=".7" stroke-width="2.6"/>`
    + `<polyline points="134,24 160,44 134,64" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
    + ENEMY(194, 26, 0.85, 'var(--pc)')
    + ENEMY(204, 60, 0.85, 'var(--pc)')
  ),
  conjurer_avalanche: () => wrap(
    `<path d="M36 18 L72 44 L36 70" fill="none" stroke="var(--pc)" stroke-width="3.4"/>`
    + `<polygon points="82,24 98,20 104,34 86,38" fill="var(--pc)"/>`
    + `<polygon points="86,44 104,40 110,54 90,58" fill="#f6f4ee"/>`
    + `<polygon points="78,62 94,60 98,72 82,74" fill="var(--pc)" fill-opacity=".75"/>`
    + `<path d="M114 30 L214 26M116 48 L220 48M108 66 L208 68" stroke="var(--pc)" stroke-width="2.2"/>`
  ),

  // ── Stealth (ghost) ─────────────────────────────────────────────────────────────────────────
  ghost_phantom: () => wrap(
    // Cloaked dashed phantom silhouette firing a crisp needle shot while remaining dark
    `<polygon points="78,44 42,26 52,44 42,62" fill="rgb(159 182 220 / .10)" stroke="var(--pc)" stroke-width="2" stroke-dasharray="5 3"/>`
    + `<polygon points="94,44 74,34 80,44 74,54" fill="var(--pc)" fill-opacity=".35"/>`
    + `<path d="M98 44 L210 44" stroke="#f6f4ee" stroke-width="2.6"/>`
    + `<path d="M112 36 L128 44 L112 52" fill="none" stroke="var(--pc)" stroke-width="2"/>`
    + ENEMY(208, 44, 1.05, 'var(--pc)')
  ),
  ghost_cloak: () => wrap(
    `<polygon points="104,44 68,26 78,44 68,62" fill="rgb(159 182 220 / .12)" stroke="var(--pc)" stroke-width="2" stroke-dasharray="5 3"/>`
    + `<path d="M126 30 L174 30M136 44 L194 44M126 58 L174 58" stroke="var(--pc)" stroke-opacity=".55" stroke-width="2" stroke-dasharray="8 5"/>`
  ),

  // ── Ramming (juggernaut) ────────────────────────────────────────────────────────────────────
  juggernaut_juggernaut: () => wrap(
    `<polygon points="132,44 72,18 86,44 72,70" fill="var(--pc)"/>`
    + `<polyline points="138,24 158,44 138,64" fill="none" stroke="#f6f4ee" stroke-width="3"/>`
    + `<path d="M24 32 L64 32M18 44 L68 44M24 56 L64 56" stroke="var(--pc)" stroke-width="2.2"/>`
    + ENEMY(190, 32, 0.9, '#f6f4ee')
    + ENEMY(198, 56, 0.9, 'var(--pc)')
  ),
});

const ART_BY_BRANCH = Object.freeze({
  gunner: () => wrap(
    SHIP(36, 44, 1.1, '#f6f4ee')
    + `<path d="M56 36 L176 36M56 44 L208 44M56 52 L176 52" stroke="var(--pc)" stroke-width="2.6" stroke-dasharray="14 6"/>`
    + ENEMY(208, 44, 1.05, 'var(--pc)')
  ),
  bruiser: () => wrap(
    SHIP(42, 44, 1.05, 'var(--pc)')
    + `<path d="M62 44 L148 44" stroke="var(--pc)" stroke-width="3"/>`
    + `<polyline points="132,32 148,44 132,56" fill="none" stroke="#f6f4ee" stroke-width="2.6"/>`
    + ENEMY(178, 44, 1.05, 'var(--pc)')
    + `<line x1="204" y1="18" x2="204" y2="70" stroke="#f6f4ee" stroke-width="3"/>`
  ),
  rigger: () => wrap(
    SHIP(36, 56, 1.05, '#f6f4ee')
    + `<path d="M48 52 Q102 22 152 38" fill="none" stroke="var(--pc)" stroke-width="2.6"/>`
    + `<polygon points="164,28 178,38 164,48 150,38" fill="var(--pc)"/>`
    + `<polyline points="186,28 200,38 186,48" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
  ),
  conjurer: () => wrap(
    `<polygon points="96,26 114,44 96,62 78,44" fill="var(--pc)"/>`
    + `<polyline points="130,24 150,44 130,64" fill="none" stroke="var(--pc)" stroke-width="2.8"/>`
    + `<polyline points="154,28 170,44 154,60" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
    + `<path d="M36 44 L70 44" stroke="var(--pc)" stroke-width="2.2" stroke-dasharray="4 4"/>`
  ),
  juggernaut: () => wrap(
    `<polygon points="124,44 74,22 86,44 74,66" fill="var(--pc)"/>`
    + `<polyline points="132,26 150,44 132,62" fill="none" stroke="#f6f4ee" stroke-width="2.6"/>`
    + `<path d="M26 36 L66 36M26 52 L66 52" stroke="var(--pc)" stroke-width="2.2"/>`
    + ENEMY(186, 44, 1.0, '#f6f4ee')
  ),
  ghost: () => wrap(
    `<polygon points="88,44 50,26 60,44 50,62" fill="rgb(159 182 220 / .12)" stroke="var(--pc)" stroke-width="2" stroke-dasharray="5 3"/>`
    + `<path d="M104 44 L196 44" stroke="var(--pc)" stroke-width="2.4" stroke-dasharray="10 5"/>`
    + `<polyline points="182,34 196,44 182,54" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
  ),
  trader: () => wrap(
    `<rect x="44" y="50" width="22" height="20" fill="var(--pc)" fill-opacity=".35" stroke="var(--pc)" stroke-width="1.6"/>`
    + `<rect x="78" y="38" width="22" height="32" fill="var(--pc)" fill-opacity=".55" stroke="var(--pc)" stroke-width="1.6"/>`
    + `<rect x="112" y="24" width="22" height="46" fill="var(--pc)"/>`
    + `<polyline points="42,46 88,32 122,18 188,24" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
    + `<polyline points="178,16 190,24 178,32" fill="none" stroke="#f6f4ee" stroke-width="2.2"/>`
  ),
  prospector: () => wrap(
    SHIP(34, 44, 1.0, '#f6f4ee')
    + `<line x1="48" y1="44" x2="146" y2="44" stroke="var(--pc)" stroke-width="3"/>`
    + `<polygon points="150,22 192,28 202,48 184,68 148,60 142,40" fill="rgb(219 164 102 / .18)" stroke="var(--pc)" stroke-width="2"/>`
    + `<polygon points="166,36 180,40 174,54 162,48" fill="#f6f4ee"/>`
  ),
  builder: () => wrap(
    `<polygon points="84,26 110,26 122,44 110,62 84,62 72,44" fill="rgb(143 199 168 / .18)" stroke="var(--pc)" stroke-width="2"/>`
    + `<polygon points="134,26 160,26 172,44 160,62 134,62 122,44" fill="var(--pc)" fill-opacity=".4" stroke="#f6f4ee" stroke-width="2"/>`
    + `<line x1="42" y1="44" x2="72" y2="44" stroke="var(--pc)" stroke-width="2.2"/>`
    + `<line x1="172" y1="44" x2="202" y2="44" stroke="var(--pc)" stroke-width="2.2"/>`
  ),
});

/** Render crisp inline SVG schematic art for a Pilot Tree card face. Pure. */
export function pilotCardArtSvg(face) {
  if (!face) return '';
  const specific = ART_BY_ID[face.id];
  if (specific) return specific(face);
  const branchId = face.kind === 'evolution' ? 'gunner' : (face.branches?.[0]?.id || 'gunner');
  const fallback = ART_BY_BRANCH[branchId] || ART_BY_BRANCH.gunner;
  return fallback();
}
