// The station on the game's flat system (the one the title, the Swarm screens and the popups already speak):
// flat neutral plates with one hairline weight and 8px corners, flat dark keys and one flat gold primary, a
// chosen thing marked by a 1px gold edge on a flat gold tint. No clipped corners, sheens, inset bevels, scanlines,
// text halos or lamp glows on anything the station draws.
//
// The tab sheets (stationTabsLayouts.js, shipworksLayouts.js, …) each rebuild the deckplate grammar per tab; this
// sheet sits above all of them. It is kept last in <head> (a tab sheet injected later moves it back to the end) and
// its selectors carry eight :root pseudo-classes, so a rule here wins against any tab rule of the same shape
// without repeating class names. Geometry is desktop-only; colour and flatness hold on every size.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-station-flat';

// Six of each here sits above all of them. The same system dresses the in-flight Shipworks (shipScreen.js), the
// station's component over the hangar: its root is .sf-ship.
const TOP = `html${':root'.repeat(8)} body ${'#screens'.repeat(6)}`;
const S = `${TOP} > :is(.sx-berth.orr-station, .sf-ship)`;
// the station alone: what belongs to its shell (the well behind a tab's stage, the dial's seat in its side column)
const ST = `${TOP} > .sx-berth.orr-station`;
// desktop (the phone layout is mobileScreenLayouts.js's)
const D = S.replace('html', 'html:not([data-sf-mobile="1"])');
const GEAR = `${ST} .sx-sw__chooser [data-rig="adventure"]`;

// the palette is the deckplate's (--dp-flat-* in deckplate/tokens.js); this sheet names it, it does not spell it
const PANEL = 'var(--dp-flat-panel)';
const WELL = 'var(--dp-flat-well)';
const KEY = 'var(--dp-flat-key)';
const KEY_HOT = 'var(--dp-flat-key-hot)';
const LINE = 'rgb(255 255 255 / .13)';
const LINE_SOFT = 'rgb(255 255 255 / .08)';
const INK = 'var(--dp-flat-ink)';
const MUTE = 'rgb(242 240 234 / .64)';
const GOLD = '#f2b950';
const GOLD_HOT = '#ffcf5c';
const GOLD_TINT = 'rgb(242 185 80 / .14)';
const GOLD_TEXT = '#ffd98c';
// the station's paint motion, named once (layout motion — a drawer, a press, a door — keeps the deckplate's own
// --dp-d-* and --dp-ease-* tokens): a key's colour and edge answer in 140ms, a list row's ground in 120ms
const D_KEY = '140ms';
const D_ROW = '120ms';
const E_KEY = 'ease-out';

// everything that can be a key, a cap, a field or a row
const CTRL = ':is(button, .k-word, .k-row, kbd, input, select, .orr-extent--foot)';
// a key that is switched on: a tab, a filter, a segment
const ON = ':is(.is-on, .is-active, [aria-selected="true"], [aria-pressed="true"], [aria-current="true"])';
const SELECTED_ROW = '.k-row:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"])';
// the one filled key of a pane (Undock is the shell's own verb and stays a dark key with a gold label)
const PRIMARY = ':is(.fh-key--primary, .k-word--primary, .orr-lampkey, .sx-btn-primary, .sx-cc-svc__primary, .sx-trade__go--buy):not(.sxb-launch)';
// a key drawn as a box
const BOXED = ':is(.fh-key, .sx-dock__back, .sx-tile, .sxb-launch, .sx-sw-verb, .sx-cc-svc__item)';
// the plates the tabs draw inside the shell (cards, reading panels, side columns, the verbs strip)
// Industry owns the riveted .sx-fab and its desktop stencils. Keep other labels at their usual weight.
const CAPS = '.k-caps:not(:where(html:not([data-sf-mobile="1"]) .sx-ind :is(.sx-ind-process__head, .sx-fab-head__cat, .sx-fab-col-k)))';
const PLATE = ':is(.sx-sw__rail, .sx-sw__nameplate, .sx-sw__stats, .sx-sw__side, .sx-sw-verbs, .orr-sw-node, .sx-fac-reading, .orr-fac-orbit,'
  + ' .sx-talk__id, .st-panel, .orr-ledger-tape, .orr-ledger-purse, .dust-em, .st-ledger-empty, .st-ledger-board-head, .sx-mkt__specimen, .sx-trade,'
  + ' .orr-ct-route, .sx-dossier, .sx-cc__service, .sx-cc__purse, .sx-cc__hero, .sx-cc-door)';

const SCROLL_FACE = 'background:transparent !important; border-radius:0 !important; box-shadow:none !important;';
const INDEX_EDGE = `border:0 !important; border-right:1px solid ${LINE_SOFT} !important;`;
const RACK = '.dp-work__index.dp-frame__scroll.sx-ind__list';

const buildStyles = () => `
/* ==== shared finish vocabulary (--dp-fin-*) across the whole station ========================== */
${S} { font-synthesis:none; font-variant-numeric:tabular-nums; }
${S} :where(*) { text-shadow:none !important; }
${S} ${CTRL},
${S} ${CTRL}::before,
${S} ${CTRL}::after { clip-path:none !important; filter:none !important; }
${S} ${CTRL}::before,
${S} ${CTRL}::after { background-image:none !important; }

/* ==== keys ==================================================================================== */
/* a dark key: outdented keycap face, crisp top bevel, 2px step down, subtle hover lift & press */
${S} :is(button, .k-word):not(${PRIMARY}):not(${ON}):not(.k-row)${BOXED} {
  background:var(--dp-fin-key-face), ${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important;
  color:${INK} !important; box-shadow:var(--dp-fin-key) !important;
  transition:color ${D_KEY} ${E_KEY}, border-color ${D_KEY} ${E_KEY}, background-color ${D_KEY} ${E_KEY},
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${S} :is(button, .k-word):not(${PRIMARY}):not(${ON}):not(.k-row)${BOXED}:not(:disabled):is(:hover, :focus-visible) {
  background:var(--dp-fin-key-face), ${KEY_HOT} !important; border-color:rgb(255 255 255 / .28) !important;
  transform:translateY(-1px); }
${S} :is(button, .k-word):not(${PRIMARY}):not(${ON}):not(.k-row)${BOXED}:not(:disabled):active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
${S} :is(button, .k-word):not(${PRIMARY}):not(.k-row)${BOXED}:is(:disabled, [aria-disabled="true"]) {
  background:#141519 !important; box-shadow:var(--dp-fin-well) !important; transform:none !important; }
/* switched on: a 1px gold edge on a top-lit gold tint with crisp bevel */
${S} :is(button, .k-word):not(${PRIMARY}):not(.k-row):is(${ON}) {
  background:var(--dp-fin-sheen), ${GOLD_TINT} !important; border:1px solid ${GOLD} !important; border-radius:2px !important;
  color:${GOLD_TEXT} !important;
  box-shadow:0 0 0 1px rgb(242 185 80 / .32), inset 0 1px 0 rgb(255 236 196 / .22), 0 4px 12px rgb(0 0 0 / .35) !important; }
/* the one filled key: top-lit gold, outdented bevel, static warm cast, hover lift & press. Its word wears the
   finish layer's warm ink, not a neutral grey on the lamp (the bar's reply key and the board's Accept read
   GREY ON LAMP until this followed the Lamp Key) */
${S} :is(button, .k-word)${PRIMARY} {
  background:var(--dp-fin-lit), ${GOLD} !important; border:1px solid ${GOLD} !important; border-radius:2px !important;
  color:var(--dp-fin-lamp-ink, #1c1406) !important; box-shadow:var(--dp-fin-key), 0 8px 20px rgb(242 185 80 / .22) !important;
  transition:background-color ${D_KEY} ${E_KEY}, transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${ST} .sx-ind :is(button, .k-word)${PRIMARY} { border-radius:0 !important; }
${S} :is(button, .k-word)${PRIMARY}:not(:disabled):is(:hover, :focus-visible) {
  background:var(--dp-fin-lit), ${GOLD_HOT} !important; transform:translateY(-1px); }
${S} :is(button, .k-word)${PRIMARY}:not(:disabled):active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down), 0 4px 10px rgb(242 185 80 / .18) !important; }
${S} :is(button, .k-word)${PRIMARY}:is(:disabled, [aria-disabled="true"]) {
  background:#1a1b20 !important; border-color:rgb(255 255 255 / .1) !important; color:${MUTE} !important;
  box-shadow:var(--dp-fin-well) !important; transform:none !important; }
${S} :is(button, .k-word)${PRIMARY} kbd {
  background:rgb(255 255 255 / .22) !important; border:1px solid rgb(20 20 20 / .54) !important; color:#141414 !important;
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .45), 0 1px 0 rgb(20 20 20 / .35) !important; }
${S} :is(button, .k-word).k-word--danger { color:#ff7b6e !important; }
/* a keycap: shared outdented HUD keycap finish */
${S} kbd {
  font-family:var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace) !important;
  background:var(--dp-fin-key-face), #15171d !important; border:1px solid rgb(255 255 255 / .18) !important;
  border-radius:4px !important; color:#e6e8ee !important; box-shadow:var(--dp-fin-key) !important; }
${S} :is(button, .k-word):not(${PRIMARY}):not(.k-row):is(${ON}) kbd {
  border-color:${GOLD} !important; color:${GOLD_TEXT} !important;
  background:rgb(0 0 0 / .35) !important; box-shadow:var(--dp-fin-well) !important; }
${S} :is(button, .k-word):focus-visible { outline:2px solid ${GOLD} !important; outline-offset:2px !important; }
/* a market filter word rings inside itself: its row sits 12 px under the one above, and the ring must not rest on what is outside it */
${S} .sx-mkt-filter:focus-visible { outline-offset:-2px !important; }
${S} :is(button, .k-word)${PRIMARY}:focus-visible { outline-color:#fff !important; }

/* a list row: chosen is the 1px gold edge on a top-lit tint with crisp bevel */
${S} ${SELECTED_ROW} {
  background:var(--dp-fin-sheen), ${GOLD_TINT} !important; border-radius:2px !important; border-bottom-color:transparent !important;
  outline:1px solid ${GOLD} !important; outline-offset:-1px !important;
  box-shadow:inset 0 1px 0 rgb(255 236 196 / .18) !important; }
${ST} .sx-ind ${SELECTED_ROW} { border-radius:0 !important; }
${S} .k-row:not(.k-row--static):not(.is-active):not(.is-selected):is(:hover, :focus-visible) { background:rgb(255 255 255 / .05) !important; }
${S} .k-row { background-image:none !important; transition:background-color ${D_ROW} ${E_KEY}; }
/* a switched-on key inside a chosen row stays a dark key with a gold word (gold on gold is a doubled edge) */
${S} .k-row:is(.is-active, .is-selected) :is(button, .k-word)${ON} {
  background:var(--dp-fin-key-face), ${KEY} !important; border-color:${LINE} !important; color:${GOLD_TEXT} !important;
  box-shadow:var(--dp-fin-key) !important; }
/* the bar's contacts are keys shaped like rows */
${S} .sx-bar-row { border-radius:2px !important; }

/* the rim cue over a list that continues */
${S} .orr-extent--foot::before { content:"More ▾"; font:600 12px var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif); letter-spacing:0; color:${INK};
  background:var(--dp-fin-key-face), ${KEY}; border:1px solid ${LINE}; border-radius:2px; padding:3px 9px;
  box-shadow:var(--dp-fin-key); }

/* ==== the shell =============================================================================== */
${S}:not([data-operation="concourse"]) .dp-veil.sxb-veil { background:rgb(6 7 10 / .84) !important; }
${S} .sx-dh, ${S}:not([data-operation="concourse"]) footer.sxb-ops {
  background:var(--dp-fin-sheen), ${PANEL} !important; border:1px solid ${LINE} !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-plate) !important; }
${S}:not([data-operation="concourse"]) .dp-frame__body > .sx-screen__body {
  background:${WELL} !important; outline:1px solid ${LINE_SOFT}; outline-offset:-1px; border-radius:2px;
  box-shadow:var(--dp-fin-well) !important; }
${S}:not([data-operation="concourse"]) .dp-frame__body > .sx-screen__body > .k-panel { background:transparent !important; border:0 !important; border-radius:0 !important; }
/* Industry owns the rack plate only at its desktop breakpoint. */
${S} :is(.dp-work__index, .dp-work__stage).dp-frame__scroll:not(:where(${RACK})) { ${SCROLL_FACE} }
${S} .dp-work__index.dp-frame__scroll:not(:where(${RACK})) { ${INDEX_EDGE} }
@media not all and (min-width:901px) and (min-height:641px) {
  ${S} ${RACK} { ${SCROLL_FACE} ${INDEX_EDGE} }
}
${S.replace('html', 'html[data-sf-mobile="1"]')} ${RACK} { ${SCROLL_FACE} ${INDEX_EDGE} }
${S} .dp-work__stage.dp-frame__scroll { border:0 !important; }

/* the head's title block */
${S} .sx-dh__station, ${S} .sx-dh__credits-k { color:${GOLD_TEXT} !important; }
${S} .sx-dh__vital { color:${MUTE} !important; }
${S} .sx-dh__vital b { color:${INK} !important; }
${S} .sx-dh__vital--hold { text-decoration:none !important; }
/* the hold readout and the Track key wear the station's one solid ring (the tab sheets set outline:none on them and swap the colour) */
${S} :is(.sx-dh__vital--hold, .sx-job__track):focus-visible { outline:2px solid ${GOLD} !important; outline-offset:-2px !important; }

/* the foot's keys */
${S} .sx-tile::before, ${S} .sx-tile::after, ${S} .sx-dock__back::after { content:none !important; display:none !important; }
${S} .sx-tile__badge { color:${GOLD_TEXT} !important; }
${S} .sxb-launch { color:${GOLD_TEXT} !important; }
${S} .sxb-launch__state { color:${MUTE} !important; }
${S} .sx-dock__back-label, ${S} .sx-tile__label { color:inherit !important; }

${S} :is(button, .k-word)${PRIMARY}::before, ${S} :is(button, .k-word)${PRIMARY}::after { content:none !important; display:none !important; border:0 !important; }

/* ==== words =================================================================================== */
/* keys, legends and labels read in sentence case, untracked (STATION_STANDARD §2): the tracked caps were the
   station's second voice, and in a 100px column they broke words ("CHEAPEST", "KNOWN BUYERS") */
${S} :is(button, .k-word, .fh-legend, ${CAPS}, .k-62, dt, th, .sx-cc__eyebrow, .sx-dh__station, .sx-dh__credits-k,
  .sxb-launch__label, .sxb-launch__state, .orr-sw-node__state, .sx-cc-door, .sx-cc-door__title, .sx-cc-door__title > span) {
  text-transform:none !important; letter-spacing:0 !important; }
/* a label is one muted tone; the old ice cyan was a third accent. The trade ticket's price cells ink their
   own label (the lit one goes warm with its edge), so they stand outside this rule */
${S} :is(.fh-legend, ${CAPS}, .k-62, dt, th, .sfs__name, .sfs__role, .sfs__class, .sx-cc__eyebrow):not(.k-word):not(button):not(.sx-tile__label):not(.sx-dh__station):not(.sx-dh__credits-k):not(h1, h2, h3, h4, h5, h6, [class*="__name"], [class*="-name"], strong, b):not(.sx-trade__prices dt) {
  color:${MUTE} !important; }
${S} .sx-trade__prices dt { color:${MUTE} !important; }
${S} .sx-trade__prices dd { color:${INK} !important; }
${S} .sx-trade__prices > .is-live dt { color:${GOLD_TEXT} !important; }
${S} .sx-trade__prices > .is-live dd { color:#fff1d6 !important; }
/* the jobs dossier's risk and standing scales are two more rows of its terms list: their SVG words kept the
   tracked capitals the HTML labels above lost, so "RISK / STANDING" read as a second list over "Time /
   Collateral / Next" (bench 1920x1080). The words are sentence case at the source; this drops the tracking. */
${S} .orr-ct-scales text:is(.orr-ct-scale__key, .orr-ct-scale__word, .orr-ct-scale__end) { letter-spacing:0 !important; text-transform:none !important; }
${S} .orr-ct-scales text.orr-ct-scale__key { fill:${MUTE} !important; }

/* ==== the plates the tabs draw inside the shell ================================================ */
${S} ${PLATE} { background:var(--dp-fin-sheen), ${PANEL} !important; box-shadow:var(--dp-fin-plate) !important;
  border-color:${LINE} !important; border-radius:2px !important; }
${S} ${PLATE}::before, ${S} ${PLATE}::after { background-image:none !important; box-shadow:none !important; }
/* the ledger's column is the index itself: no second plate inside it */
${S} .st-panel { background:transparent !important; border:0 !important; box-shadow:none !important; }
${S} .sx-fac-reading, ${S} .sx-talk__id, ${S} .orr-fac-orbit { border-radius:2px !important; }

/* a thumb: recessed dark well with crisp edge */
${S} .sf-thumb { background:#0c0d10 !important; background-image:none !important; border:1px solid ${LINE} !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-well) !important; }
${S} .sf-thumb__img { filter:none !important; }
${S} img.sx-sw__poster { filter:none !important; }
/* an input: the same well. The ship's name field is not one: it is renamed in place on an underline under
   the display-size name (the tab sheet draws it), and a dark empty well there read as a disabled input
   (bench rig-adventure 1280x720) */
${S} input.k-input:not(.sx-sw__nameEdit) { background:#0c0d10 !important; background-image:none !important; border:1px solid ${LINE} !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-well) !important; }
${S} input.k-input:not(.sx-sw__nameEdit):focus { border-color:${GOLD} !important; box-shadow:var(--dp-fin-well), 0 0 0 1px rgb(242 185 80 / .32) !important; }

/* ==== jobs ==================================================================================== */
/* the standing gauge's box grew with its drawing (contracts.js): 96px, 70px on a short window */
${S} .orr-ct-scales { height:96px !important; }
@media (max-height:800px) { ${S} .orr-ct-scales { height:70px !important; } }

/* ==== market ================================================================================== */
${S} .sx-mkt-table th { background:transparent !important; background-image:none !important; box-shadow:none !important; border-bottom:1px solid ${LINE} !important; }
${S} .sx-mkt-row td { background:transparent !important; background-image:none !important; box-shadow:none !important; }
${S} .sx-mkt-row.is-active td { background:${GOLD_TINT} !important; }
${S} .sx-mkt-row.is-active td:first-child { box-shadow:inset 2px 0 0 ${GOLD} !important; }
${S} .sx-mkt-brief__cell { background:#0c0d10 !important; background-image:none !important; border:1px solid ${LINE} !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-well) !important; }
/* the trade ticket's two price cells: the side being traded wears the chosen mark (a 1px gold edge on a flat
   gold tint), so the price the key acts on is the lit one */
${S} .sx-trade__prices > .is-live { background:${GOLD_TINT} !important; border-color:${GOLD} !important; box-shadow:none !important; }
/* the price tape is a ticker: its items dissolve at the rim instead of being cut mid-word */
${S} .orr-mkt-tape { background-image:none !important;
  -webkit-mask-image:linear-gradient(90deg, transparent, #000 18px, #000 calc(100% - 18px), transparent);
  mask-image:linear-gradient(90deg, transparent, #000 18px, #000 calc(100% - 18px), transparent); }
${S} .orr-mkt-tape__it { letter-spacing:.03em !important; }

/* ==== industry ================================================================================ */
/* the "needs a refinery" notice sat 22px above the chain, across the head's last line: it stands inside the chain */
${S} .orr-ind-chain > .orr-chain__label:has(.orr-chain__wayout) { top:8px !important; }

/* ==== factions ================================================================================ */
/* the crest is a watermark, not a backing: at a fifth it fought the name and the tagline over it */
${S} .sx-fac-crest { opacity:.05 !important; }

/* ==== concourse =============================================================================== */
${S} .sx-cc__hero { border-radius:2px !important; }
${S} .sx-cc__purse { background:#0c0d10 !important; background-image:none !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-well) !important; }
${S} .sx-cc__service { background:var(--dp-fin-sheen), ${PANEL} !important; border-radius:2px !important; }
/* the service plate is as wide as its three keys: a full-width slab with three chips at one end read as an empty band */
${S} .sx-cc__lower > .sx-cc__service { align-self:flex-start !important; width:max-content !important; max-width:100% !important; box-sizing:border-box !important; }
${S} .sx-cc-door { border:1px solid ${LINE} !important; border-radius:2px !important;
  transition:border-color ${D_KEY} ${E_KEY}, transform var(--dp-d-pop, 180ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${S} .sx-cc-door:is(:hover, :focus-visible) { border-color:rgb(255 255 255 / .28) !important; transform:translateY(-2px); }
${S} .sx-cc-door:active { transform:translateY(1px); }
${S} .sx-cc-door.is-attention { border-top:2px solid ${GOLD} !important; }
${S} .sx-cc-door__key { border-radius:4px !important; }
${S} .sx-cc__eyebrow .sf-entity-link { text-decoration:none !important; color:inherit !important; }
html.sf-reduce-motion ${S} :is(button, .k-word, .sx-cc-door, .k-row) { transition:none !important; }
html.sf-reduce-motion ${S} :is(button, .k-word, .sx-cc-door):is(:hover, :focus-visible, :active) { transform:none !important; }

/* ==== people ================================================================================== */
/* the portrait is the reading's other half: it starts on the identity card's top line */
${D} .sx-talk__avatar { align-self:start !important; }
/* a contact with no picture gets the drawn stand-in: shown whole as a flat card, not faded to an empty frame */
${S} .sx-talk__avatar:has(> canvas) { border-radius:2px !important; overflow:hidden !important; -webkit-mask-image:none !important; mask-image:none !important; }
${S} .sx-talk__avatar:has(> canvas)::before, ${S} .sx-talk__avatar:has(> canvas)::after { content:none !important; display:none !important; }
${S} .sx-talk__avatar:has(> canvas) > canvas { -webkit-mask-image:none !important; mask-image:none !important; }
${S} .sx-bar .k-word.k-word--fine:not(.fh-key) { background:${KEY} !important; border:1px solid ${LINE} !important; border-radius:2px !important; color:${INK} !important; }
/* a name that has to wrap breaks evenly ("Captain Maera / Vols" left one word alone) */
${S} .sx-talk__name { text-wrap:balance !important; }
${S} .sx-bar-offer { background:${PANEL} !important; border-radius:2px !important; }

/* ==== ledger ================================================================================== */
/* an empty ledger says so once, in the middle of its column, not at the top of a blank one */
${S} .st-ledger > .st-ledger-empty { border:0 !important; background:transparent !important; padding:0 !important;
  box-shadow:none !important; max-width:none !important; } /* it is a line of text, not a plate: no shadow band that stops short of the column */

/* ==== shipyard ================================================================================ */
${ST} .sx-sw__stage, ${ST} .sx-sw__stage::before, ${ST} .sx-sw__stage::after { background:${WELL} !important; background-image:none !important; box-shadow:none !important; border:0 !important; }
${S} .sx-sw__nameplate { background:${PANEL} !important; }
/* Keep the yard in view around the ship. A lit welding torch can sit directly behind
   the scroll column, so match the inspector's ink and give prices a solid field. */
${S} .sx-sw__chooser.dp-work__index.dp-frame__scroll {
  background:rgb(10 14 19 / .96) !important; border:1px solid ${LINE} !important;
  border-top:2px solid ${GOLD} !important; padding:12px !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__list { background:none !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__list .sx-chooser__kicker {
  padding:10px 0 5px !important; border-top:1px solid ${LINE} !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__list .sx-chooser__kicker > span:only-child {
  display:inline-block; margin-left:12px !important; color:${GOLD_TEXT} !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__list .sx-chooser__hold > span {
  color:var(--dp-ice, #8fcbff) !important; }
${S} .sx-sw__chooser [data-rig="adventure"] [data-fit-inv],
${S} .sx-sw__chooser [data-rig="adventure"] [data-buyfit] {
  display:flex !important; align-items:center; justify-content:center; flex-wrap:wrap; gap:3px 8px;
  min-height:34px !important; width:100% !important; padding:6px 8px !important; }
${S} .sx-sw__chooser [data-rig="adventure"] [data-buyfit] small { white-space:nowrap !important; }
${S} .sx-sw__chooser [data-rig="adventure"] :is(.sx-modrow__name, .sx-modrow__buy) { font-size:14px !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-modrow__head {
  display:grid !important; grid-template-columns:auto minmax(0,1fr); max-width:100%; column-gap:6px !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-modrow__name,
${S} .sx-sw__chooser [data-rig="adventure"] .sx-modrow__name .sf-entity-link {
  min-width:0 !important; white-space:normal !important; overflow-wrap:anywhere; line-height:1.22 !important; }
${S} .sx-sw__chooser [data-rig="adventure"] .sx-modrow__why { -webkit-line-clamp:3; line-height:1.36 !important; }
/* Keep the hardpoint, current readings and the first offer in one sightline. */
${GEAR} .sx-chooser__head {
  display:flex !important; flex-wrap:wrap; align-items:center; gap:4px 10px;
  margin-bottom:0 !important; }
${GEAR} .sx-chooser__head > .sx-chooser__title {
  flex:1 1 165px; gap:4px; margin:0 !important; color:${INK} !important;
  font-size:clamp(15px,1vw,19px) !important; letter-spacing:.02em !important; }
${GEAR} .sx-chooser__count { font-size:14px !important; letter-spacing:.02em !important; margin-left:0; }
${GEAR} .sx-goal-slot:empty { display:none; }
${GEAR} > .k-words, ${GEAR} > .sx-chooser__list { margin-top:6px !important; }
${GEAR} :is(.sx-chooser__x,.sx-chooser__unfit) {
  padding:4px 9px !important; font-size:14px !important; min-height:32px !important; white-space:normal !important; }
${GEAR} .sx-chooser__terms {
  list-style:none; padding:12px 6px; margin:8px 0 0; border-top:1px solid ${LINE};
  font-size:14px !important; line-height:1.35; color:#c8c6be; }
${GEAR} .sx-chooser__list .sx-chooser__kicker > span:only-child {
  font:400 clamp(15px,.94vw,18px)/1.2 var(--dp-face-stencil) !important; letter-spacing:.03em !important; }
${GEAR} .sx-modrow .sx-modrow__name, ${GEAR} .sx-modrow .sx-modrow__name .sf-entity-link {
  font-size:clamp(16px,1vw,20px) !important; font-weight:750 !important; color:#fff8e8 !important; }
${GEAR} .sx-modrow :is(.sx-modrow__why,.sx-modrow__role,.sx-modrow__metrics,.sx-modrow__chip,.sx-modrow__eq,.sx-modrow__lock) {
  font-size:14px !important; line-height:1.3 !important; }
${GEAR} .sx-modrow .sx-modrow__why { color:#e0e1de !important; }
${GEAR} .sx-modrow .sx-modrow__role { color:#bbc6ca !important; }
${GEAR} .sx-modrow .sx-modrow__metrics {
  display:flex !important; flex-wrap:wrap; gap:2px 12px; font-weight:700; font-variant-numeric:tabular-nums; }
${GEAR} .sx-modrow .sx-modrow__chip.is-up, ${GEAR} .sx-modrow .sx-modrow__eq { color:#9ce8ff !important; }
${GEAR} .sx-modrow .sx-modrow__chip.is-down { color:#ffad92 !important; }
${GEAR} .sx-modrow .sx-modrow__meta .sx-modrow__chip { color:#e6c8a4 !important; }
${GEAR} .sx-modrow .sx-modrow__act :is([data-buyfit],[data-fit-inv]) {
  min-height:44px !important; font-size:clamp(14px,.84vw,16px) !important; letter-spacing:.02em !important; }
${GEAR} .sx-modrow .sx-modrow__act [data-buyfit] small { font-size:1em !important; font-variant-numeric:tabular-nums; }
@media (min-width:1450px) and (min-height:701px) {
  ${D} .orr-sw--jig.is-choosing { grid-template-columns:var(--chooser-width,clamp(268px, 16.5vw, 350px)) minmax(0, 1fr) 285px !important; }
  ${D} .orr-sw--jig.is-choosing:has([data-rig="adventure"]) { --chooser-width:clamp(290px, 20vw, 396px); }
}
/* On short displays a fixed description used to squeeze the actual parts into a few
   lines. Fit the heading, the pricing rule and the controls in the same scroll area. */
@media (max-height:768px) and (min-width:561px) {
  ${S} .sx-sw__chooser.dp-work__index.dp-frame__scroll { padding:8px !important; }
  ${S} .sx-sw__chooser .sx-chooser__panel[data-rig="adventure"] {
    overflow-y:auto !important; overscroll-behavior:contain; scroll-padding-block:10px;
    padding:0 5px 4px 0 !important; gap:5px !important; }
  ${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__list {
    flex:none !important; height:auto !important; overflow:visible !important;
    mask-image:none !important; padding-bottom:0 !important; }
  ${S} .sx-sw__chooser [data-rig="adventure"] .sx-chooser__head,
  ${S} .sx-sw__chooser [data-rig="adventure"] > .k-sentence { margin:0 !important; }
}
/* the fleet rail shows a small fleet whole: two and three hulls had their last row cut by a 164px cap, and the
   readings under it follow the rail's foot */
${D} .orr-sw--jig:not(.sx-sw--buying) .sx-sw__rail:has(.sx-sw-row:nth-of-type(2):last-of-type) { max-height:224px !important; }
${D} .orr-sw--jig:not(.sx-sw--buying) .sx-sw__rail:has(.sx-sw-row:nth-of-type(3):last-of-type) { max-height:296px !important; }
@media (min-width:1101px) and (min-height:801px) {
  ${D} .orr-sw--jig:not(.sx-sw--buying):has(.sx-sw-row:nth-of-type(2):last-of-type) .sx-sw__stats:not(.sx-sw__stats--unseated) { top:234px !important; }
  ${D} .orr-sw--jig:not(.sx-sw--buying):has(.sx-sw-row:nth-of-type(3):last-of-type) .sx-sw__stats:not(.sx-sw__stats--unseated) { top:306px !important; }
}
/* the systems dial keeps its ring words inside the side column ("WEAPON 0/2" began 3px outside it) */
${ST} .sx-sw-circuit__core { width:calc(100% - 22px) !important; margin-left:11px !important; }
${S} .sfs__pip { transform:none !important; border-radius:2px !important; }
${S} .sfs__pip.is-lit { background:${GOLD} !important; border-color:${GOLD} !important; }
${S} .sx-sw-verbs { padding:5px !important; gap:6px !important; }
/* a used hull's callsign takes its own line under the hull's name (shipworks.js): joined in the 229px column
   the title broke as "Used" / "Wasp ·" / "Marrow", and balanced it opened the second line with the dot */
${S} .sx-sw-side__callsign { display:block !important; font-size:22px !important; line-height:1.2 !important; margin:0 0 4px !important;
  letter-spacing:0 !important; color:${INK} !important; }

/* the side column is as tall as its reading: a full-height card with nothing under the rack is a blank box */
${D} .orr-sw--jig .sx-sw__side { align-self:start !important; height:auto !important; max-height:100% !important; }
${S} .sx-sw__rail .orr-extent--foot { display:none !important; }

/* ==== the law desk: a fine on the counter is a notice in the head, between the title and the purse ====== */
@media (min-width:1101px) {
  ${D} .sxb-berth.dp-frame__head > .sxb-crown:has(> .sxb-law-fine:not([hidden])) { display:contents !important; }
  ${D} .sxb-law-fine:not([hidden]) { position:absolute !important; left:352px !important; right:auto !important; top:50% !important;
    transform:translateY(-50%) !important; width:max-content !important; max-width:min(640px, calc(100% - 640px)) !important;
    flex-wrap:wrap !important; align-items:center !important; gap:4px !important; margin:0 !important; padding:4px 4px 4px 12px !important;
    border:1px solid ${LINE} !important; border-radius:2px !important; background:#0c0c0d !important; }
  ${D} .sxb-law-fine > [role='status'] { flex:0 0 auto !important; margin:0 8px 0 0 !important; white-space:nowrap; text-transform:none !important;
    letter-spacing:0 !important; font-size:13px !important; font-weight:600 !important; font-stretch:100% !important; color:${GOLD_TEXT} !important; }
  ${D} .sxb-law-fine > button { flex:0 0 auto !important; padding:4px 10px !important; border:1px solid ${LINE} !important; border-radius:2px !important;
    background:${KEY} !important; text-transform:none !important; letter-spacing:0 !important; font-size:13px !important; font-weight:600 !important;
    font-stretch:100% !important; color:${INK} !important; }
  ${D} .sxb-law-fine > button::before { content:none !important; }
  ${D} .sxb-law-fine > button:is(:hover, :focus-visible) { background:${KEY_HOT} !important; color:${INK} !important; }
  ${D} .sxb-law-fine > button:disabled { color:${MUTE} !important; }
}

/* ==== the in-flight Shipworks (.sf-ship): the same component over the hangar ===================== */
/* its readings fill their plate: five ran down a 340px column and left the plate's right half empty, and the
   column ran under the plate's foot; in rows of cells the plate holds them whole */
${S} .sx-sw--flight .sx-sw__stats { background:${WELL} !important; border:1px solid ${LINE} !important; border-radius:2px !important; }
${D} .sx-sw--flight .sx-sw__stats .sfs { max-width:none !important; }
/* six readings, always (shipStats.js): an auto-fill track count gave five at 1920 and stranded Ram power alone on a
   second row. Six across where the plate holds them, three by two below that */
${D} .sx-sw--flight .sfs__stats { grid-template-columns:repeat(3, minmax(0, 1fr)) !important; column-gap:24px !important; }
@media (min-width:1600px) { ${D} .sx-sw--flight .sfs__stats { grid-template-columns:repeat(6, minmax(0, 1fr)) !important; } }
/* 1200–1599 at 720p: at 1280×720 the second row (Handling, Endurance, Ram power) stood in the scroller's foot fade, its
   names washed to 4.4:1 and half gone. The six readings stand in one row of closer cells, all above the fade. */
@media (min-width:1200px) and (max-width:1599px) and (max-height:760px) { ${D} .sx-sw--flight .sfs__stats { grid-template-columns:repeat(6, minmax(0, 1fr)) !important; column-gap:16px !important; } }
${D} .sx-sw--flight .sfs__stat { grid-template-columns:minmax(0, 1fr) auto !important; }
/* a chosen fleet row is marked once, by its gold edge (the lamp square it also drew at its left edge doubled it) */
${S} .sx-sw-row::before { content:none !important; display:none !important; }
/* the readings' own labels (a reading's name is a label here, not a name: the rule above keeps names bright) */
${S} :is(.sfs__name, .sfs__role, .sfs__class, .sx-sw-row__flag, .sx-sw-circuit__sub, .sx-sw-band__meta, .sx-hardpoint__copy, .sx-hardpoint__copy *) {
  text-transform:none !important; letter-spacing:0 !important; }
${S} .sfs__name { color:${MUTE} !important; }
`;

export function injectOrreryStationFlat(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  // ensureStyle returns null when the sheet is already in this document: its keep-last observer is
  // already watching <head>, so a second station or ship-screen mount must not stack another one.
  const sheet = ensureStyle(doc, STYLE_ID, buildStyles);
  if (!sheet) return;
  // a tab sheet injected the first time its tab renders lands after this one; move back to the end so the
  // flat system stays the top layer at equal specificity
  const keepLast = () => { if (sheet.parentElement === doc.head && sheet.nextElementSibling) doc.head.appendChild(sheet); };
  if (typeof MutationObserver === 'function') {
    new MutationObserver((records) => { if (records.some(r => [...r.addedNodes].some(n => n !== sheet && n.nodeName === 'STYLE'))) keepLast(); })
      .observe(doc.head, { childList: true });
  }
}
