// The earned build palette — design law §6.3 (anatomy + the three key states), §6.7 (build mode),
// §9 ("First Core: the build palette mounts with a small settle animation"), §2.5 (word budget).
//
// THIS IS NOT A COMMAND CARD. The StarCraft 3x3 grid that used to live here — always present,
// nine keys, a name printed under every cap — is exactly what the playfield brief calls a FAIL
// ("restyling the current always-visible 3x3 grey grid", "keys for locked machines"). What ships
// instead:
//
//   • The palette has NO DOM until the player owns a Core. Not hidden, not dimmed, not a row of
//     gray placeholders — absent. Before a Core there is exactly one thing you can build on a
//     rock, so build mode arms it implicitly and needs no chrome to choose with. `selected`
//     therefore answers the Core even while unmounted, which is what makes the first install
//     reachable with B + arrows + Enter and nothing else.
//   • On the first Core it mounts with a ~300ms settle (8px rise + fade) and then carries one key
//     per machine that is actually buildable on THIS rock. A unique machine that already exists is
//     absent again — a key you can never press is a lie about the game's size.
//   • A key is a plate, not a label: 46x46, r8, --aw-raised, soft shadow, a 22px filled silhouette
//     that matches the board sprite (same plinth under every machine, exactly as makeMachine
//     bolts one under every real object), and the hotkey numeral in the corner. The NAME is not on
//     the glass — it lives in the hover tip, so the default drive view keeps its 15-word budget.
//     Digits are free to the word counter; letters are not.
import { PACKED_FILL, SITE_MACHINES } from '../../data/sites.js';
import { commodityName, sentenceCase } from './inspector.js';
import { createIndustryPlanner } from './industryPlanner.js';

// The yard ladder (dir.yard-ladder §1): machines read in the order a pilot builds them.
// Rate-only machines (ladder: null, not in the tail) stay in the catalog — an installed one
// keeps working and can still be dismantled — but they earn no key. The tail after the rungs,
// in this order: the Claim Spike (comes with every stake), the Cargo Port (plumbing every
// template claim is seeded with), the Bank Plate (until the Reflector Fin lands).
const LADDER_TAIL = ['sm_massline_core', 'sm_cargo_port', 'sm_bank_plate'];
const ladderRank = (def) => (def.ladder != null ? def.ladder : 100 + LADDER_TAIL.indexOf(def.id));

export const PALETTE_ITEMS = [
  ...SITE_MACHINES
    .filter((def) => def.ladder != null || LADDER_TAIL.includes(def.id))
    .sort((a, b) => ladderRank(a) - ladderRank(b))
    .map((def) => ({
      kind: 'machine',
      id: def.id,
      name: def.name,
      verb: def.verb,
      cost: def.cost,
      unique: !!def.unique,
      ladder: def.ladder ?? null,
    })),
  { kind: 'overlay', id: 'power', name: 'Power Cable', verb: 'route', cost: null },
  { kind: 'overlay', id: 'lane', name: 'Material Lane', verb: 'route', cost: null },
  // One cast block sets one dug cell solid again. It has a cost, so it can read as unaffordable.
  { kind: 'fill', id: PACKED_FILL.id, name: PACKED_FILL.name, verb: 'pack', cost: PACKED_FILL.cost },
  { kind: 'remove', id: 'remove', name: 'Dismantle', verb: 'remove', cost: null },
];

const ITEM_BY_ID = new Map(PALETTE_ITEMS.map((item) => [item.id, item]));

/** The Core is the palette's own precondition, so it is also its pre-mount default selection. */
export const CORE_ID = 'sm_massline_core';

// ---------------------------------------------------------------- silhouette glyphs
//
// FILLED masses, not 1.6px line icons: at 22px a hairline drawing reads as a smudge and loses the
// recognition transfer the law asks for. Each machine sits on the same chamfered plinth bar that
// makeMachine() bolts under every installed object in the world, so the family reads as "equipment
// you install" before you can tell which one it is. The three VERBS (cable, lane, dismantle) have
// no plinth on purpose — they are actions, not objects.
const svg = (inner) =>
  `<svg class="aw-build-glyph" viewBox="0 0 24 24" fill="currentColor" `
  + `aria-hidden="true" focusable="false">${inner}</svg>`;

const PLINTH = '<rect x="3.4" y="19.5" width="17.2" height="2.5" rx="0.9"/>';

export const PALETTE_GLYPHS = {
  // Hex pressure column in a machined collar under a cone cap, counterweight arm off the head.
  sm_massline_core: svg(
    '<path d="M12 2.1 15.2 6.3H8.8z"/>'
    + '<rect x="12" y="6.6" width="6.4" height="1.25" rx="0.62"/>'
    + '<circle cx="19.1" cy="7.22" r="1.55"/>'
    + '<path d="M12 8.2l3.9 1.7v6.9L12 18.5l-3.9-1.7V9.9z"/>'
    + '<rect x="6.6" y="10.6" width="10.8" height="1.9" rx="0.95"/>'
    + PLINTH,
  ),
  // Boxed gearcase, finned heat sink on the crown, reciprocating bore rod out the flank.
  sm_extractor: svg(
    '<rect x="7.4" y="2.6" width="9.2" height="1.15" rx="0.5"/>'
    + '<rect x="7.4" y="4.5" width="9.2" height="1.15" rx="0.5"/>'
    + '<rect x="7.4" y="6.4" width="9.2" height="1.15" rx="0.5"/>'
    + '<rect x="6.8" y="8.6" width="10.4" height="9" rx="1.1"/>'
    + '<path d="M7.4 11.5v3.1H4.2l-2.6-1.55z"/>'
    + PLINTH,
  ),
  // Winch: reel drum on its swivel, boom out to the hazard hook that takes the load.
  sm_winch: svg(
    '<rect x="7.5" y="8" width="9" height="6" rx="1.5"/>'
    + '<path d="M11.2 8.6 19 3.2l1 1.6-7.8 5.4z"/>'
    + '<path fill-rule="evenodd" d="M19.5 2.9a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 1 0 0-3.2z'
    + ' M19.5 3.7a.8.8 0 1 1 0 1.6.8.8 0 1 1 0-1.6z"/>'
    + PLINTH,
  ),
  // Pressure vessel in a strap cradle with a real intake turbine on the neck.
  sm_gas_tap: svg(
    '<circle cx="12" cy="4.4" r="1.55"/>'
    + '<rect x="10.95" y="0.6" width="2.1" height="3.7" rx="1.05"/>'
    + '<rect x="10.95" y="0.6" width="2.1" height="3.7" rx="1.05" transform="rotate(120 12 4.4)"/>'
    + '<rect x="10.95" y="0.6" width="2.1" height="3.7" rx="1.05" transform="rotate(240 12 4.4)"/>'
    + '<rect x="10.3" y="6.2" width="3.4" height="2.6" rx="0.8"/>'
    + '<ellipse cx="12" cy="13.9" rx="5.3" ry="5.1"/>'
    + PLINTH,
  ),
  // Furnace housing with a hopper on the shoulder and the tall cowled stack.
  sm_refinery: svg(
    '<rect x="14.6" y="2.1" width="4.4" height="1.9" rx="0.75"/>'
    + '<rect x="15.5" y="3.8" width="2.6" height="13.4" rx="0.8"/>'
    + '<path d="M5.4 5.2h6.6l-2.3 3.6H7.7z"/>'
    + '<rect x="4.3" y="9.2" width="9.6" height="8" rx="1.1"/>'
    + PLINTH,
  ),
  // Sealed bay with a real viewport (a knockout, never a glowing panel) over a gantry rail.
  sm_fabricator: svg(
    '<path fill-rule="evenodd" d="M3.5 4.1h17v10.3H3.5z M6.9 6.9h10.2v2.7H6.9z"/>'
    + '<rect x="4.9" y="16.2" width="14.2" height="1.7" rx="0.85"/>'
    + '<rect x="13.2" y="14.7" width="4.4" height="4.1" rx="0.9"/>'
    + PLINTH,
  ),
  // Launch collar with guide rails and a berthed pod in the bore.
  sm_cargo_port: svg(
    '<path fill-rule="evenodd" d="M12 3.5a5.9 5.9 0 1 1 0 11.8 5.9 5.9 0 0 1 0-11.8z'
    + ' M12 6.4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>'
    + '<path d="M12 6.9c1.05 0 1.9 1.15 1.9 2.55S13.05 12 12 12s-1.9-1.15-1.9-2.55S10.95 6.9 12 6.9z"/>'
    + '<rect x="5.5" y="13.4" width="1.8" height="5.4" rx="0.8"/>'
    + '<rect x="16.7" y="13.4" width="1.8" height="5.4" rx="0.8"/>'
    + PLINTH,
  ),
  // Shuttle berth: clamp arms either side of a berthed drone hull on its pad.
  sm_shuttle_dock: svg(
    '<path d="M10.2 3.4h3.6l1.6 4.2H8.6z"/>'
    + '<path d="M8.6 7.6h6.8l1.1 3.2H7.5z"/>'
    + '<rect x="5.2" y="5.4" width="2" height="6.4" rx="0.8"/>'
    + '<rect x="16.8" y="5.4" width="2" height="6.4" rx="0.8"/>'
    + '<path d="M7 12.4h10l1.4 4.4H5.6z"/>'
    + PLINTH,
  ),
  // Assembly bay: gantry housing with a robot hull on the bed and its digger arm raised.
  sm_robot_factory: svg(
    '<rect x="4.4" y="3.2" width="15.2" height="2.2" rx="0.9"/>'
    + '<rect x="4.4" y="5.4" width="2.4" height="11.6" rx="0.9"/>'
    + '<rect x="17.2" y="5.4" width="2.4" height="11.6" rx="0.9"/>'
    + '<rect x="9.2" y="9.6" width="5.6" height="4.2" rx="1"/>'
    + '<path d="M12 9.6V6.8h3.4l1.8-2"/>'
    + '<circle cx="17.2" cy="4.8" r="1.1"/>'
    + PLINTH,
  ),
  // Gantry: twin uprights and crossbar with welding arms reaching in over the cradle.
  sm_gantry: svg(
    '<rect x="5" y="4.8" width="14" height="2.2" rx="0.8"/>'
    + '<rect x="5" y="6" width="2.2" height="13" rx="0.8"/>'
    + '<rect x="16.8" y="6" width="2.2" height="13" rx="0.8"/>'
    + '<path d="M7 8l4 3.4-1.4 1.6L6 9.6z"/>'
    + '<path d="M17 8l-4 3.4 1.4 1.6L18 9.6z"/>'
    + PLINTH,
  ),
  // Press frame: crosshead over twin uprights, ram with a shaped tip, one charge blank on the bed.
  sm_charge_press: svg(
    '<rect x="4.4" y="2.6" width="15.2" height="2.2" rx="0.9"/>'
    + '<rect x="4.4" y="4.8" width="2.4" height="12.2" rx="0.9"/>'
    + '<rect x="17.2" y="4.8" width="2.4" height="12.2" rx="0.9"/>'
    + '<rect x="10.5" y="4.8" width="3" height="8" rx="0.7"/>'
    + '<path d="M9.4 12.8h5.2L12 16.1z"/>'
    + '<circle cx="12" cy="17.7" r="1.25"/>'
    + PLINTH,
  ),
  // Bore motor on a mast, side feed arms, chuck and bit feeding the plinth line.
  sm_auto_drill: svg(
    '<rect x="8.6" y="2.2" width="6.8" height="3.4" rx="1"/>'
    + '<rect x="10.9" y="5.6" width="2.2" height="8.2" rx="0.7"/>'
    + '<rect x="6" y="6.6" width="3.9" height="1.6" rx="0.8"/>'
    + '<rect x="14.1" y="6.6" width="3.9" height="1.6" rx="0.8"/>'
    + '<rect x="9.6" y="13.8" width="4.8" height="1.9" rx="0.7"/>'
    + '<path d="M10.8 15.7h2.4L12 18.9z"/>'
    + PLINTH,
  ),
  // Relay mast: beacon head, twin crossarms, a signal pip each side of the head.
  sm_relay: svg(
    '<circle cx="12" cy="4.6" r="2.1"/>'
    + '<rect x="10.9" y="6.7" width="2.2" height="12.8" rx="0.8"/>'
    + '<rect x="5.6" y="8.4" width="4.4" height="1.6" rx="0.8"/>'
    + '<rect x="14" y="8.4" width="4.4" height="1.6" rx="0.8"/>'
    + '<circle cx="4.4" cy="5.2" r="1.05"/>'
    + '<circle cx="19.6" cy="5.2" r="1.05"/>'
    + PLINTH,
  ),
  // Cryo condenser: snowflake crystal manifold over chilled tank.
  sm_cryo_condenser: svg(
    '<rect x="11" y="2.4" width="2" height="14.2" rx="0.8"/>'
    + '<rect x="5.4" y="8.5" width="13.2" height="2" rx="0.8"/>'
    + '<rect x="6.6" y="5.1" width="10.8" height="1.6" rx="0.8"/>'
    + '<rect x="6.6" y="12.5" width="10.8" height="1.6" rx="0.8"/>'
    + PLINTH,
  ),
  // Hydraulic pillar brace: wide truss beam holding cavern ceiling.
  sm_seismic_brace: svg(
    '<rect x="3.8" y="2.4" width="16.4" height="2.4" rx="0.8"/>'
    + '<rect x="7" y="4.8" width="2.6" height="14.2" rx="0.6"/>'
    + '<rect x="14.4" y="4.8" width="2.6" height="14.2" rx="0.6"/>'
    + '<rect x="6.2" y="9.8" width="11.6" height="2" rx="0.6"/>'
    + PLINTH,
  ),
  // Capacitor bank: twin high-voltage bus cells.
  sm_capacitor_bank: svg(
    '<rect x="4.8" y="4.2" width="5.4" height="13.8" rx="1"/>'
    + '<rect x="13.8" y="4.2" width="5.4" height="13.8" rx="1"/>'
    + '<rect x="9.6" y="8.6" width="4.8" height="2.6" rx="0.7"/>'
    + PLINTH,
  ),
  // Exotic lattice synthesizer: diamond reaction chamber in collar frame.
  sm_deep_synthesizer: svg(
    '<path fill-rule="evenodd" d="M12 2.4 18.6 9.8 12 17.6 5.4 9.8z M12 7.2a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z"/>'
    + PLINTH,
  ),
  // Sub-surface mass driver: twin magnetic accelerator rails.
  sm_mass_driver: svg(
    '<path d="M5.4 17.6 15.2 2.8h3.4L8.8 17.6z"/>'
    + '<rect x="4.6" y="8.2" width="6.2" height="2.2" rx="0.8"/>'
    + '<rect x="13.2" y="13.2" width="6.2" height="2.2" rx="0.8"/>'
    + PLINTH,
  ),
  // Geodesic vein exciter: concentric seismic emission dish.
  sm_harmonic_resonator: svg(
    '<circle cx="12" cy="10.2" r="2.4"/>'
    + '<path d="M7.2 5.4a6.8 6.8 0 0 1 9.6 0M5 12.6a7.2 7.2 0 0 0 14 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    + PLINTH,
  ),
  // Bank plate: a leaned reflective slab on braced feet, mirror stripe knocked out of the face.
  sm_bank_plate: svg(
    '<path fill-rule="evenodd" d="M5.2 3.4h11.4l2.2 11.4H7.4z'
    + ' M11.4 6.6h2.2l1.1 5.6h-2.2z"/>'
    + '<rect x="4.4" y="15.6" width="15.2" height="1.8" rx="0.7"/>'
    + '<path d="M6.4 17.4h3v2.1h-3zM14.6 17.4h3v2.1h-3z"/>'
    + PLINTH,
  ),
  // Radiator mast: fin stack climbing a ducted spine, anchored in the rock.
  sm_radiator_mast: svg(
    '<rect x="10.9" y="2.2" width="2.2" height="15.8" rx="0.7"/>'
    + '<rect x="5.2" y="3.2" width="13.6" height="1.7" rx="0.8"/>'
    + '<rect x="6.6" y="6.4" width="10.8" height="1.7" rx="0.8"/>'
    + '<rect x="8" y="9.6" width="8" height="1.7" rx="0.8"/>'
    + '<rect x="9.4" y="12.8" width="5.2" height="1.7" rx="0.8"/>'
    + '<path d="M6.4 18h11.2l-1.4 1.5H7.8z"/>'
    + PLINTH,
  ),
  // Coolant loop: twin risers joined by a crown pipe over the pump housing.
  sm_coolant_loop: svg(
    '<path d="M6.2 15.5V8.2a5.8 5.8 0 0 1 11.6 0v7.3h-2.6V8.2a3.2 3.2 0 0 0-6.4 0v7.3z"/>'
    + '<rect x="7.6" y="14.6" width="8.8" height="4.4" rx="1"/>'
    + '<circle cx="12" cy="16.8" r="1.15"/>'
    + PLINTH,
  ),
  // Battery bank: three stacked cells with terminal caps and charge bars.
  sm_battery_bank: svg(
    '<rect x="5" y="3.2" width="14" height="3.6" rx="1"/>'
    + '<rect x="9.5" y="2.1" width="5" height="1.4" rx="0.6"/>'
    + '<rect x="5" y="8.4" width="14" height="3.6" rx="1"/>'
    + '<rect x="9.5" y="7.3" width="5" height="1.4" rx="0.6"/>'
    + '<rect x="5" y="13.6" width="14" height="3.6" rx="1"/>'
    + '<rect x="9.5" y="12.5" width="5" height="1.4" rx="0.6"/>'
    + '<rect x="7" y="4.6" width="3.4" height="1.1" rx="0.55"/>'
    + '<rect x="7" y="9.8" width="3.4" height="1.1" rx="0.55"/>'
    + '<rect x="7" y="15" width="3.4" height="1.1" rx="0.55"/>'
    + PLINTH,
  ),
  // Verbs: no plinth. Nothing is installed by these.
  power: svg('<path d="M13.9 1.9 5.9 13.6h4.9l-1.4 8.5 8-12h-4.9z"/>'),
  lane: svg(
    '<rect x="2.6" y="5.6" width="18.8" height="2.8" rx="1.4"/>'
    + '<rect x="2.6" y="15.6" width="18.8" height="2.8" rx="1.4"/>'
    + '<path d="M8.8 9.1 16 12l-7.2 2.9z"/>',
  ),
  // A block lowered into the gap between two standing walls.
  fill: svg(
    '<rect x="2.4" y="6.4" width="4.4" height="15.2" rx="0.9"/>'
    + '<rect x="17.2" y="6.4" width="4.4" height="15.2" rx="0.9"/>'
    + '<rect x="8.4" y="10.6" width="7.2" height="11" rx="0.9"/>'
    + '<path d="M12 8.6 8.9 4.9h2V1.9h2.2v3h2z"/>',
  ),
  remove: svg(
    '<path fill-rule="evenodd" d="M3.4 3.4h17.2v17.2H3.4z'
    + ' M8.4 6.3 6.3 8.4 9.9 12l-3.6 3.6 2.1 2.1L12 14.1l3.6 3.6 2.1-2.1L14.1 12l3.6-3.6-2.1-2.1'
    + 'L12 9.9z"/>',
  ),
};

// NOTE: the old `costText` full-cost formatter is deleted, not kept "just in case". Law §6.3 puts a
// cost on a key only when you cannot pay it, so the affordable case has no consumer — and an
// exported helper nothing calls is the kind of quiet lie this file's header argues against.

/** The SHORT amount law §6.3 puts in coral on an unaffordable key: what you are actually missing. */
export function shortfallText(missing) {
  const goods = Object.keys(missing || {}).sort();
  if (!goods.length) return '';
  return goods.map((g) => `${missing[g]} ${sentenceCase(commodityName(g)).toLowerCase()}`).join(' + ');
}

const SETTLE_MS = 300;

/**
 * @param {HTMLElement} host      a positioned element (the stage) — the palette places itself.
 * @param {object} opts
 *   onSelect(item, index)        the armed key changed (any cause).
 *   onUserSelect(item, index)    a human pressed a key — the shell arms BUILD from DRIVE.
 *   pickLabel(index)             the number that picks this key, '' when it has none.
 *   motionReduce                 skip the §9 settle.
 */
export function createBuildPalette(host, { onSelect, onUserSelect, onPlan, getPlanContext, pickLabel, motionReduce = false } = {}) {
  const planner = createIndustryPlanner(host, { onOpen: onPlan, getContext: getPlanContext });
  const root = document.createElement('div');
  root.className = 'aw-palette';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Build palette');

  /** @type {Map<string, HTMLButtonElement>} */
  const keys = new Map();
  let visible = [];              // ids with a key on the glass, in catalog order
  let selectedId = CORE_ID;      // answers even while unmounted — the pre-Core implicit arm
  let mounted = false;
  let reduce = !!motionReduce;
  let settleTimer = 0;

  function makeKey(item) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'aw-build-key';
    b.dataset.itemId = item.id;
    b.dataset.keyKind = item.kind;
    b.dataset.keyState = 'ready';
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = PALETTE_GLYPHS[item.id] || PALETTE_GLYPHS.remove;

    const hk = document.createElement('span');
    hk.className = 'aw-build-hotkey';
    b.appendChild(hk);

    // The name lives here and nowhere else (law §2.5). Hidden — not merely transparent — so the
    // word-budget walker never counts it, and revealed on hover/focus only.
    const tip = document.createElement('span');
    tip.className = 'aw-build-tip';
    tip.setAttribute('aria-hidden', 'true');
    const tipName = document.createElement('span');
    tipName.className = 'aw-build-tip-name';
    tipName.textContent = sentenceCase(item.name);
    const tipCost = document.createElement('span');
    tipCost.className = 'aw-build-tip-cost';
    tip.append(tipName, tipCost);
    b.appendChild(tip);

    b.addEventListener('click', () => {
      const i = visible.indexOf(item.id);
      if (i < 0) return;
      select(i);
      if (onUserSelect) onUserSelect(item, i);
    });
    return { button: b, tipCost, tipName };
  }

  const tipCosts = new Map();
  const tipNames = new Map();
  /** id -> short "4 regocrete + 1 control unit", '' when the key is affordable. */
  let shortfalls = Object.create(null);
  /** id -> true when a Building skill has not opened this machine kind yet (greyed, its line in the tip). */
  let lockedIds = Object.create(null);

  function ensureKey(id) {
    let b = keys.get(id);
    if (b) return b;
    const item = ITEM_BY_ID.get(id);
    if (!item) return null;
    const made = makeKey(item);
    keys.set(id, made.button);
    tipCosts.set(id, made.tipCost);
    tipNames.set(id, made.tipName);
    return made.button;
  }

  // The three states of law §6.3, mutually exclusive and published on one attribute so a headless
  // check reads what the eye reads: armed (gold ring + gold glyph) beats unaffordable (flat
  // surface, ink-3 glyph, coral shortfall on hover) beats ready (raised, ink-2 glyph).
  function paint() {
    // The ladder's next rung (dir.yard-ladder §1): the lowest rung no claim anywhere carries
    // yet. Read fresh from the plan context each render so installing moves the underline on
    // the next HUD beat. Nothing is locked by it — the key stays pressable like every other.
    let ctx = {};
    try { ctx = (typeof getPlanContext === 'function' && getPlanContext()) || {}; } catch { ctx = {}; }
    const installed = ctx.installedEverywhere;
    const hasInstalled = installed && typeof installed.has === 'function'
      ? (id) => installed.has(id)
      : Array.isArray(installed) ? (id) => installed.includes(id) : () => false;
    const nextItem = PALETTE_ITEMS.find((it) => it.kind === 'machine' && it.ladder != null && !hasInstalled(it.id));
    const claimsInSector = typeof ctx.claimsInSector === 'number' ? ctx.claimsInSector : null;
    visible.forEach((id, i) => {
      const b = keys.get(id);
      if (!b) return;
      const armed = id === selectedId;
      const short = shortfalls[id] || '';
      const isNext = !!nextItem && nextItem.id === id;
      // The Mass Driver fires slugs at a linked second claim; with no second claim on a line
      // in this sector it greys at 40% and says why. Still selectable — the tip is the lesson.
      const needsClaim = id === 'sm_mass_driver' && claimsInSector !== null && claimsInSector < 2;
      const tipText = needsClaim
        ? (short ? `${short} Needs a second claim on a line.` : 'Needs a second claim on a line.')
        : short;
      b.dataset.keyState = armed ? 'armed' : (lockedIds[id] ? 'locked' : short ? 'unaffordable' : 'ready');
      b.classList.toggle('armed', armed);
      b.classList.toggle('poor', !!short);
      b.classList.toggle('aw-build-next', isNext);
      b.classList.toggle('aw-build-dim', needsClaim);
      b.setAttribute('aria-pressed', String(armed));
      const hotkey = pickLabel ? pickLabel(i) : i < 9 ? String(i + 1) : '';
      const hk = b.querySelector('.aw-build-hotkey');
      if (hk) hk.textContent = hotkey;
      const costEl = tipCosts.get(id);
      if (costEl && costEl.textContent !== tipText) costEl.textContent = tipText;
      const item = ITEM_BY_ID.get(id);
      const label = sentenceCase(item ? item.name : id);
      const nameEl = tipNames.get(id);
      const tipLabel = isNext ? `Next: ${label}.` : label;
      if (nameEl && nameEl.textContent !== tipLabel) nameEl.textContent = tipLabel;
      // The tip is aria-hidden, so the next-rung and dim reasons ride the label too — a
      // screen-reader player hears the same lesson the hover tip teaches by eye.
      const keyHint = hotkey ? `, key ${hotkey}` : '';
      const ariaLabel = `${isNext ? `Next: ${label}` : label}${keyHint}`
        + `${needsClaim ? '. Needs a second claim on a line.' : ''}`;
      b.setAttribute('aria-label', ariaLabel);
    });
  }

  /**
   * Reconcile the row with the world.
   * @param {object} view
   *   present   {string[]} ids that have earned a key, in any order (catalog order is imposed here)
   *   shortfall {Record<string, Record<string, number>>} id -> missing goods (unaffordable state)
   *   settle    {boolean} allow the §9 mount animation (false while a session is booting)
   */
  function sync({ present = [], shortfall = {}, locked = {}, settle = true } = {}) {
    const want = PALETTE_ITEMS.map((it) => it.id).filter((id) => present.includes(id));
    const changed = want.length !== visible.length || want.some((id, i) => visible[i] !== id);

    if (changed) {
      visible = want;
      root.replaceChildren(...want.map((id) => ensureKey(id)).filter(Boolean));
    }

    // Affordability is a per-key STATE, not a per-key existence rule: you can see what you cannot
    // yet pay for (law §6.3 unaffordable). Only a machine you could never build here is absent.
    shortfalls = Object.create(null);
    for (const id of visible) {
      const miss = shortfall[id];
      shortfalls[id] = locked[id] || (miss && Object.keys(miss).length ? shortfallText(miss) : '');
      lockedIds[id] = !!locked[id];
    }

    if (!visible.length) { unmount({ keepPlanner: true }); return { mounted: false, changed }; }
    // A unique machine that just got built loses its key; the arm has to land somewhere real.
    if (!visible.includes(selectedId)) selectTo(visible[0]);
    paint();

    if (!mounted) {
      host.appendChild(root);
      mounted = true;
      // Law §9: the interface visibly grows because the site grew. One beat, once, and never on a
      // cold session start (re-entering a producing site must not replay the birth of the palette).
      if (settle && !reduce) {
        root.classList.add('settle');
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => root.classList.remove('settle'), SETTLE_MS + 80);
      }
      return { mounted: true, changed: true };
    }
    return { mounted: true, changed };
  }

  function selectTo(id) {
    if (!ITEM_BY_ID.has(id) || selectedId === id) return false;
    selectedId = id;
    paint();
    if (onSelect) onSelect(ITEM_BY_ID.get(selectedId), visible.indexOf(selectedId));
    return true;
  }

  /**
   * Index into the VISIBLE row — exactly what the hotkey numerals print. Out of range answers
   * FALSE rather than wrapping: pressing 9 on an eight-key row must leave the digit to whatever
   * else on the page wants it, not quietly arm key 1.
   */
  function select(index) {
    const i = Math.trunc(index);
    if (!(i >= 0 && i < visible.length)) return false;
    if (visible[i] !== selectedId) selectTo(visible[i]);
    return true;
  }

  function unmount({ keepPlanner = false } = {}) {
    // Internal pre-Core sync hides only machine keys; session exit also closes the planner.
    if (!keepPlanner) planner.setVisible(false);
    // The arm goes back to the Core whether or not a row was on the glass: a rock with no Core has
    // exactly one legal build, and `selected` is what BUILD mode places. Leaving a stale extractor
    // armed here would make Enter refuse forever on a rock that has lost its Core.
    selectedId = CORE_ID;
    if (!mounted) return;
    clearTimeout(settleTimer);
    root.classList.remove('settle');
    root.remove();
    mounted = false;
  }

  return {
    root,
    get mounted() { return mounted; },
    get keyCount() { return visible.length; },
    get selected() { return ITEM_BY_ID.get(selectedId) || ITEM_BY_ID.get(CORE_ID); },
    get selectedIndex() { return visible.indexOf(selectedId); },
    select,
    selectId: selectTo,
    cycle(dir) {
      const n = visible.length;
      if (!n) return false;
      const at = visible.indexOf(selectedId);
      const next = ((((at < 0 ? 0 : at) + (dir > 0 ? 1 : -1)) % n) + n) % n;
      return select(next);
    },
    sync,
    openPlan(kitId) {
      planner.setVisible(true);
      return planner.open(kitId);
    },
    /** BUILD engaged: the row goes live (armed ring reads, keys accept the pointer). */
    setBuildActive(active) {
      root.classList.toggle('live', !!active);
      planner.setVisible(active);
    },
    setMotionReduce(v) { reduce = !!v; },
    unmount,
    destroy() {
      clearTimeout(settleTimer);
      unmount();
      planner.destroy();
      keys.clear();
      tipCosts.clear();
      tipNames.clear();
      visible = [];
    },
  };
}
