// META-01: where a pilot spends Scrap between Swarm runs. One board, two places: a strip of five
// tiles over Play again on Run Over, and five rows behind the Upgrades key on the Swarm door.
// The profile owns the money (swarmScrap.js, buyCrucibleUpgrade); the board reads it and draws it.
import { swarmUpgradeAfter } from '../data/swarmUpgrades.js';
import { ownedUpgradeSteps, scrapBalance, swarmUpgradeRows } from '../data/swarmScrap.js';
import { swarmThreatScrapPct } from '../data/swarmThreats.js';
import { buyCrucibleUpgrade, loadCrucibleMeta } from '../systems/survivalRecords.js';
import { ensureStyle } from './kit/style.js';
import { formatCount } from './numberFormat.js';
import { fitUnits } from './orrery/houseParts.js';

const FLECKS = 14;
const FLIGHT_MS = 720;
const WAIT_MS = 5000;

/** The buy the board points at: the upgrade with the fewest steps among those the pilot can pay for. */
export function leadUpgrade(rows) {
  const able = rows.filter((row) => row.buyable);
  if (able.length) return able.reduce((best, row) => (row.steps < best.steps ? row : best));
  const open = rows.filter((row) => row.price != null);
  return open.length ? open.reduce((best, row) => (row.toGo < best.toGo ? row : best)) : null;
}

/** Why this run paid what it did, in one line. Early on it is the rule itself. */
export function scrapNote(result, kind, profile) {
  const why = [];
  if (kind === 'win') why.push('+50% for winning');
  if (kind === 'extracted') why.push('+50% for walking out');
  const threats = Math.min(50, swarmThreatScrapPct(result?.threats || []));
  if (threats) why.push(`+${threats}% for Threats`);
  if (why.length) return `${why.join(', ')}.`;
  const runs = profile?.scrap?.settled?.length || 0;
  if (runs <= 1) return 'You keep all the Scrap you earned, spent or not.';
  return runs <= 3 ? 'Deeper rounds pay more Scrap.' : '';
}

// What was bought since the last launch. The next run that carries upgrades says it once.
const fresh = new Set();

/** The line under a run's first round title: what is new on the ship, or that nothing is on it. */
export function firstRoundUpgradeLine(run, wave) {
  if (run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.telemetry?.circuit) return '';
  if (wave !== (run.telemetry?.startWave || 1)) return '';
  if (run.telemetry?.plainShip) return 'Plain ship. No upgrades.';
  if (!fresh.size) return '';
  const line = `New: ${[...fresh].join(', ')}.`;
  fresh.clear();
  return line;
}

/** The line under a new run's first round title when it paid the saved run it replaced. */
export function replacedRunLine(paid) {
  return paid > 0 ? `Last run paid ${formatCount(paid)} Scrap.` : '';
}

/**
 * form 'tiles' | 'rows' | 'purse' (the count alone). `kept` is what the finished run paid: the board
 * opens on the old total and the pieces carry it in, once (`count`). `arrived(profile)` says the payout has reached
 * this copy of the profile; until then the board holds the old total and looks again on sync().
 */
export function createUpgradeBoard({
  doc, form = 'tiles', kept = 0, count = true, note = () => '', arrived = () => true, locked = () => false,
  now = () => 0, motion = () => false, cue = () => {}, landed = () => {}, onCount = () => {}, onBought = () => {},
}) {
  const make = (tag, cls, text) => {
    const node = doc.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  ensureStyle(doc, 'sf-upgrade-board-style', boardCss);
  const root = make('section', 'sf-upg');
  root.dataset.form = form;
  root.setAttribute('data-pad-owns-arrows', 'true');
  root.setAttribute('aria-label', 'Upgrades');
  const purse = make('div', 'sf-upg__purse');
  const earned = make('p', 'sf-upg__earned');
  earned.appendChild(make('span', 'sf-upg__n', `+${formatCount(kept)}`));
  earned.appendChild(make('span', 'sf-upg__w', 'Scrap'));
  const say = make('p', 'sf-upg__say');
  const total = make('p', 'sf-upg__total');
  total.appendChild(make('span', 'sf-upg__w', 'You have'));
  const totalN = make('span', 'sf-upg__n');
  total.appendChild(totalN);
  if (kept > 0) purse.appendChild(earned);
  purse.appendChild(say);
  purse.appendChild(total);
  root.appendChild(purse);
  const strip = make('div', 'sf-upg__strip');
  if (form !== 'purse') root.appendChild(strip);

  let profile = loadCrucibleMeta();
  let waiting = kept > 0 && !arrived(profile);
  const askedAt = now();
  let balance = scrapBalance(profile);
  let shown = balance;
  let rows = [];
  let tiles = [];
  let flecks = [];
  let told = '';
  let disposed = false;
  let feedback = null;

  const counts = () => count && kept > 0 && motion();
  const lineFor = (row) => `${row.line}${row.price == null ? ' Fitted.'
    : row.buyable ? '' : ` ${formatCount(row.toGo)} to go.`}`;

  function speak(row = null, live = '') {
    say.setAttribute('aria-live', live ? 'polite' : 'off');
    if (live) { told = row; say.textContent = row; root.dataset.said = live; return; }
    delete root.dataset.said;
    if (row) { say.textContent = lineFor(row); return; }
    const lead = leadUpgrade(rows);
    say.textContent = told || note(profile)
      || (form === 'purse' ? '' : lead ? `${lead.name}. ${lead.line}` : 'All fitted.');
  }

  function paintTotal(value) {
    shown = value;
    totalN.textContent = formatCount(value);
    // A tile lights as the count passes its price.
    for (const tile of tiles) {
      tile.node.dataset.state = tile.row.price == null ? 'full' : tile.row.price <= shown ? 'buy' : 'short';
    }
  }

  function buildTiles() {
    tiles = swarmUpgradeRows(profile).map((row) => {
      const node = make('button', 'sf-upg__tile');
      node.type = 'button';
      node.dataset.upgrade = row.id;
      const pips = make('span', 'sf-upg__pips');
      pips.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < row.max; i++) pips.appendChild(make('i', 'sf-upg__pip'));
      const price = make('span', 'sf-upg__price');
      node.appendChild(make('span', 'sf-upg__name', row.name));
      node.appendChild(make('span', 'sf-upg__line', row.line));
      node.appendChild(pips);
      node.appendChild(price);
      const tile = { node, pips, price, row };
      node.addEventListener('click', () => buy(tile));
      node.addEventListener('focus', () => { told = ''; speak(tile.row); });
      node.addEventListener('blur', () => { if (!told) speak(); });
      node.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        told = '';
        speak(tile.row);
      });
      node.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'touch' && !told) speak();
      });
      strip.appendChild(node);
      return tile;
    });
  }

  function paint() {
    rows = swarmUpgradeRows(profile);
    const lead = leadUpgrade(rows);
    root.dataset.full = String(!lead);
    tiles.forEach((tile, i) => {
      const row = tile.row = rows[i];
      const isLead = row.id === lead?.id;
      tile.node.dataset.lead = String(isLead);
      [...tile.pips.children].forEach((pip, n) => { pip.dataset.on = String(n < row.steps); });
      const near = isLead && !row.buyable;
      tile.price.textContent = row.price == null ? 'Fitted' : near ? `${formatCount(row.toGo)} ` : formatCount(row.price);
      if (near) tile.price.appendChild(make('span', 'sf-upg__togo', 'to go'));
      tile.node.style?.setProperty?.('--fill', near ? String(Math.max(0, 1 - row.toGo / row.price)) : '0');
      tile.node.setAttribute('aria-label', `${row.name}. ${row.line} ${row.steps} of ${row.max} fitted. ${
        row.price == null ? '' : `${formatCount(row.price)} Scrap.${row.buyable ? '' : ` ${formatCount(row.toGo)} to go.`}`}`.trim());
    });
  }

  function endPour() {
    const flying = flecks;
    flecks = [];
    for (const { node, flight } of flying) {
      if (flight) flight.onfinish = null;
      flight?.cancel?.();
      node.remove?.();
    }
    if (shown !== balance) paintTotal(balance);
  }

  /** The run's Scrap leaves its own figure and flies into the total, which counts up as it lands. */
  function pour() {
    const from = Math.max(0, balance - kept);
    if (!counts() || typeof root.animate !== 'function') { paintTotal(balance); return; }
    paintTotal(from);
    const start = { x: 34, y: 16 };
    let end = null;
    // Measured once, on the frame the plate has a size.
    const box = root.getBoundingClientRect(), a = earned.getBoundingClientRect(), b = totalN.getBoundingClientRect();
    if (box.width > 0) {
      const zoom = box.width / (root.offsetWidth || box.width);
      start.x = (a.left + a.width / 2 - box.left) / zoom;
      start.y = (a.top + a.height / 2 - box.top) / zoom;
      end = { x: (b.left + b.width / 2 - box.left) / zoom, y: (b.top + b.height / 2 - box.top) / zoom };
    }
    if (!end) { paintTotal(balance); return; }
    onCount();
    let home = 0;
    flecks = Array.from({ length: FLECKS }, (_, i) => {
      const node = make('i', 'sf-upg__fleck');
      node.setAttribute('aria-hidden', 'true');
      root.appendChild(node);
      // An even fan: the same burst every time, no dice.
      const turn = (i * 2.399) % (Math.PI * 2);
      const reach = 26 + (i % 4) * 9;
      const out = { x: start.x + Math.cos(turn) * reach * 1.7, y: start.y + Math.sin(turn) * reach };
      const over = { x: (out.x + end.x) / 2, y: Math.min(out.y, end.y) - 34 };
      const at = (p, scale) => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${(i * 47) % 180}deg) scale(${scale})`;
      const flight = node.animate([
        { transform: at(start, 0.3), opacity: 0, easing: 'cubic-bezier(.1,.8,.3,1)' },
        { transform: at(out, 1), opacity: 1, offset: 0.38, easing: 'linear' },
        { transform: at(out, 1), opacity: 1, offset: 0.48, easing: 'cubic-bezier(.5,0,.8,.7)' },
        { transform: at(over, 1), opacity: 1, offset: 0.78, easing: 'cubic-bezier(.3,.3,.8,.7)' },
        { transform: at(end, 0.7), opacity: 1 },
      ], { duration: FLIGHT_MS, delay: 260 + i * 46, fill: 'both' });
      const fleck = { node, flight };
      flight.onfinish = () => {
        if (disposed || !flecks.includes(fleck)) return;
        home += 1;
        flecks = flecks.filter((other) => other !== fleck);
        node.remove();
        paintTotal(home === FLECKS ? balance : from + Math.round(kept * home / FLECKS));
        total.animate?.([{ scale: 1.07 }, { scale: 1 }], { duration: 110 });
        landed(home / FLECKS);
      };
      return fleck;
    });
  }

  // Only a committed purchase stamps a new notch into the rank. A refusal
  // nudges the price, leaving the spendable balance and the tile in place.
  function answer(tile, step) {
    feedback?.cancel();
    feedback = null;
    if (!motion() || doc.documentElement?.classList?.contains('sf-reduce-flash')
        || doc.defaultView?.matchMedia?.('(forced-colors: active)').matches) return;
    feedback = step == null
      ? tile.price.animate?.([{ translate: '0' }, { translate: '-5px' }, { translate: '3px' }, { translate: '0' }], { duration: 155 })
      : tile.pips.children[step]?.animate?.([
        { scale: '1.9 2.4', translate: '0 -6px' }, { scale: '.87 .8', translate: '0 1px', offset: .55 },
        { scale: '1.18 1.2', translate: '0' }, { scale: '1', translate: '0' },
      ], { duration: 310, easing: 'ease-out' });
  }

  function buy(tile) {
    if (locked()) return;
    endPour();
    const { row } = tile;
    if (row.price == null || !row.buyable) { cue('deny'); told = ''; speak(row); root.dataset.said = 'short'; answer(tile); return; }
    const bought = buyCrucibleUpgrade(row.id);
    if (!bought.ok) {
      cue('deny');
      answer(tile);
      speak(bought.reason === 'short' ? 'Not enough Scrap yet.' : 'That did not save. Try again.', 'failed');
      return;
    }
    profile = bought.profile;
    fresh.add(row.name);
    cue('confirm');
    read();
    speak(swarmUpgradeAfter(row.id, ownedUpgradeSteps(profile)[row.id]), 'bought');
    answer(tile, row.steps);
    onBought(bought.price);
  }

  function read() {
    balance = scrapBalance(profile);
    paint();
    paintTotal(balance);
  }

  if (form !== 'purse') buildTiles();
  paint();
  paintTotal(!waiting && counts() ? Math.max(0, balance - kept) : balance);
  speak();

  return {
    el: root,
    /** Start the count once the board is on the page. */
    open() {
      if (!waiting && !disposed && flecks.length === 0 && shown !== balance) pour();
    },
    /** Look again for a payout that had not reached this page yet. Cheap once it has. */
    sync() {
      if (!waiting || disposed) return;
      profile = loadCrucibleMeta();
      const here = arrived(profile);
      if (!here && now() - askedAt < WAIT_MS) return;
      waiting = false;
      read();
      speak();
      if (here) pour();
    },
    reread() {
      if (waiting || disposed) return;
      profile = loadCrucibleMeta();
      endPour();
      read();
      speak();
    },
    get waiting() { return waiting; },
    get buttons() { return tiles.map((tile) => tile.node); },
    get lead() {
      const id = leadUpgrade(rows)?.id;
      return (tiles.find((tile) => tile.row.id === id) || tiles[0])?.node || null;
    },
    /** Left and right walk the strip; down hands back to `exit`. True when the key was used. */
    onArrow(key, active, exit) {
      const at = tiles.findIndex((tile) => tile.node === active);
      if (at < 0) return false;
      const target = key === 'ArrowDown' ? exit : key === 'ArrowLeft' ? tiles[Math.max(0, at - 1)].node
        : key === 'ArrowRight' ? tiles[Math.min(tiles.length - 1, at + 1)].node : null;
      if (!target) return false;
      target.focus({ preventScroll: true });
      return true;
    },
    dispose() {
      disposed = true;
      feedback?.cancel();
      feedback = null;
      for (const { node, flight } of flecks) { flight?.cancel?.(); node.remove?.(); }
      flecks = [];
    },
  };
}

const READ = 'var(--dp-face-read, "Instrument Sans"), sans-serif';
const CUT = 'var(--dp-face-stencil)';
const B = '.sf-upg.sf-upg';
const T = `${B} .sf-upg__tile`;
const boardCss = () => fitUnits(`
@layer base {
${B} { --scrap:#7dffb4; position:relative; display:flex; flex-direction:column; gap:clamp(6px,1vh,10px); min-width:0; color:#f6f1e4; font-variant-numeric:tabular-nums; }
${B} p { margin:0; }
${B} .sf-upg__purse { display:flex; align-items:center; justify-content:space-between; gap:4px clamp(10px,1.4vw,22px); min-width:0; }
${B} :is(.sf-upg__earned,.sf-upg__total) { flex:none; display:flex; align-items:baseline; gap:.4em; white-space:nowrap; }
${B} .sf-upg__n { font:400 clamp(20px,3.5vh,34px)/1 ${CUT} !important; letter-spacing:0 !important; color:var(--scrap) !important; }
${B} .sf-upg__w { font:400 clamp(14px,1.85vh,16px)/1.2 ${CUT} !important; letter-spacing:.025em !important; text-transform:uppercase !important; color:#c8c6be !important; }
${B} .sf-upg__say { flex:1 1 0; min-width:0; font:500 clamp(14px,1.95vh,18px)/1.18 ${READ} !important; color:#e2e1d9 !important; text-wrap:balance; }
${B}[data-said="bought"] .sf-upg__say { color:var(--scrap) !important; font-weight:700 !important; }
${B} .sf-upg__earned + .sf-upg__say { text-align:center; }
${B} .sf-upg__fleck { --s:clamp(13px,2.1vh,22px); position:absolute; left:calc(var(--s) / -2); top:calc(var(--s) / -2); width:var(--s); height:var(--s); z-index:3; pointer-events:none;
  background:radial-gradient(circle,#07140d 0 22%,#2fe07e 24% 48%,#a9ffcf 50%); border:0; clip-path:polygon(50% 0,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%); }

${B} .sf-upg__strip { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:clamp(4px,.5vw,8px); }
${T} { position:relative; display:grid !important; grid-template-columns:minmax(0,1fr); align-content:space-between; justify-items:start; gap:5px;
  box-sizing:border-box !important; min-width:0 !important; width:100% !important; min-height:clamp(66px,9.6vh,96px) !important; margin:0 !important; padding:8px 9px 9px !important; text-align:left !important; cursor:pointer;
  background:#0b1013e6 !important; border:0 !important; border-radius:0 !important; box-shadow:inset 0 0 0 1px #ece6d82e !important; color:#a9aaa4 !important; overflow:hidden;
  clip-path:polygon(0 0,calc(100% - 8px) 0,100% 8px,100% 100%,0 100%); letter-spacing:0 !important; text-transform:none !important; }
${T} .sf-upg__name { max-width:100%; font:700 clamp(14px,1.95vh,18px)/1.08 ${READ} !important; letter-spacing:0 !important; text-transform:none !important; color:inherit !important; }
${T} .sf-upg__line { display:none; }
${T} .sf-upg__pips { display:flex; gap:3px; height:7px; }
${T} .sf-upg__pip { display:block; width:clamp(7px,.72vw,12px); height:7px; background:#ece6d833; transform:skewX(-18deg); }
${T} .sf-upg__pip[data-on="true"] { background:var(--scrap); }
${T} .sf-upg__price { font:700 clamp(14px,2.05vh,19px)/1 ${READ} !important; letter-spacing:0 !important; color:inherit !important; }
${T} .sf-upg__togo { white-space:nowrap; }
${T}::after { content:""; position:absolute; left:0; bottom:0; height:4px; width:100%; background:#ece6d8aa; transform:scaleX(var(--fill,0)); transform-origin:0 50%; }
${T}[data-state="buy"] { background:#0f2a20f0 !important; color:#fff !important; box-shadow:inset 0 0 0 1px #7dffb48c !important; }
${T}[data-state="buy"] .sf-upg__price { color:var(--scrap) !important; }
${T}[data-state="buy"][data-lead="true"] { background:var(--scrap) !important; color:#07140d !important; box-shadow:none !important; }
${T}[data-state="buy"][data-lead="true"] .sf-upg__price { color:#07140d !important; }
${T}[data-state="buy"][data-lead="true"] .sf-upg__pip { background:#07140d3d; }
${T}[data-state="buy"][data-lead="true"] .sf-upg__pip[data-on="true"] { background:#07140d; }
${T}[data-state="short"][data-lead="true"] { color:#f3ead6 !important; }
${T}:hover { box-shadow:inset 0 0 0 2px #ece6d8 !important; }
${T}:focus-visible, ${T}[data-state="buy"][data-lead="true"]:focus-visible { outline:3px solid #fff !important; outline-offset:-3px !important; box-shadow:inset 0 0 0 5px #07140d !important; clip-path:none !important; }

/* A striped leading edge uses the board's own Scrap colour. Hover previews
   the next empty notch without ever lighting it as an owned step. */
@media (forced-colors:none) {
  ${T}::before { content:""; position:absolute; pointer-events:none; inset:0 auto 0 0; width:6px;
    background:repeating-linear-gradient(115deg,currentColor 0 4px,transparent 4px 8px);
    transform-origin:bottom; scale:1 0; }
  ${T}:is(:hover,:focus-visible)::before { scale:1; }
  ${T}[data-state="buy"]:is(:hover,:focus-visible) .sf-upg__pip[data-on="false"]:nth-child(1 of [data-on="false"]) {
    outline:1px solid currentColor; outline-offset:1px;
  }
  html:not(.sf-reduce-motion,.sf-reduce-flash) ${T} {
    &::before { transition:scale 170ms cubic-bezier(.16,.8,.28,1); }
    &::after { transition:transform 260ms ease-out; }
    & :is(.sf-upg__price,.sf-upg__pips) { transition:translate 160ms cubic-bezier(.2,1.4,.35,1),scale 150ms ease-out; }
    &:is(:hover,:focus-visible) .sf-upg__pips { translate:3px 0; }
    &:is(:hover,:focus-visible) .sf-upg__price { scale:1.06; }
    &:active .sf-upg__price { scale:.95 .85; transition-duration:55ms; }
  }
}

/* On the door the same five read down the wall, each with its sentence. */
${B}[data-form="rows"] .sf-upg__strip { grid-template-columns:minmax(0,1fr); gap:4px; }
${B}[data-form="rows"] .sf-upg__tile { min-height:clamp(52px,6.2vh,68px) !important; padding:8px 14px !important; gap:3px 12px; align-items:center; align-content:center;
  grid-template-columns:auto minmax(0,1fr) auto; grid-template-areas:"name pips price" "line line price"; clip-path:none; }
${B}[data-form="rows"] .sf-upg__name { grid-area:name; }
${B}[data-form="rows"] .sf-upg__pips { grid-area:pips; }
${B}[data-form="rows"] .sf-upg__price { grid-area:price; }
${B}[data-form="rows"] .sf-upg__line { grid-area:line; display:block; font:500 clamp(14px,1.6vh,18px)/1.2 ${READ} !important; letter-spacing:0 !important; color:inherit !important; opacity:.86; }
${B}[data-form="rows"] .sf-upg__say { min-height:2.36em; display:flex; align-items:center; }
/* The rows carry their own sentences, so the head speaks only after a buy. */
${B}[data-form="rows"]:not([data-said]):not([data-full="true"]) .sf-upg__say { visibility:hidden; }
}
@layer base {
@media (max-height:640px) {
  ${B} { gap:5px; }
  ${B} .sf-upg__n { font-size:20px !important; }
  ${B} .sf-upg__say { font-size:14px !important; line-height:1.1 !important; }
  ${B} .sf-upg__purse { gap:4px 10px; }
  ${B}:not([data-form="rows"]) .sf-upg__tile { min-height:50px !important; padding:5px 7px 6px !important; gap:3px; }
  ${B}:not([data-form="rows"]) :is(.sf-upg__pips,.sf-upg__pip) { height:5px; }
}
/* Small screens: two across, so Launch stays in view under them. The sentence is said by the pressed row. */
@media (width < 1000px), (height < 600px) {
  ${B}[data-form="rows"] { gap:5px; margin-top:4px; }
  ${B}[data-form="rows"] .sf-upg__strip { grid-template-columns:repeat(2,minmax(0,1fr)); }
  ${B}[data-form="rows"] .sf-upg__line { display:none; }
  ${B}[data-form="rows"] .sf-upg__tile { min-height:44px !important; padding:5px 9px !important; gap:3px 8px;
    grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"name name" "pips price"; }
  ${B}[data-form="rows"] .sf-upg__tile:last-child { grid-column:1 / -1; }
  ${B}[data-form="rows"] :is(.sf-upg__name,.sf-upg__price) { font-size:14px !important; line-height:1.05 !important; }
  ${B}[data-form="rows"] .sf-upg__say { min-height:0; visibility:visible !important; font-size:14px !important; line-height:1.1 !important; }
}
@media (max-height:440px) {
  ${B} .sf-upg__n { font-size:18px !important; }
  ${B} .sf-upg__say { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
}
@media (max-width:760px) {
  ${B}:not([data-form="rows"]) .sf-upg__purse { flex-wrap:wrap; }
  ${B}:not([data-form="rows"]) .sf-upg__n { font-size:20px !important; }
  ${B}:not([data-form="rows"]) .sf-upg__w { font-size:14px !important; }
  ${B}:not([data-form="rows"]) .sf-upg__say { order:3; flex-basis:100%; text-align:left !important; }
  ${B}:not([data-form="rows"]) .sf-upg__tile { min-height:78px !important; padding:7px 3px 8px 6px !important; }
  ${B}:not([data-form="rows"]) :is(.sf-upg__name,.sf-upg__price) { font-size:14px !important; }
}
/* "Magnet" is 52px wide at 14px. Five across hold it down to a 350px screen; narrower ones get three and two. */
@media (max-width:349px) {
  ${B}:not([data-form="rows"]) .sf-upg__strip { grid-template-columns:repeat(3,minmax(0,1fr)); }
  ${B}:not([data-form="rows"]) .sf-upg__tile { min-height:62px !important; }
}
}
`);
