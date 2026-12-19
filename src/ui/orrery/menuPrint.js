// Printed menu elements shared by the pause sheet and the screens opened from it.
// A wide dry-brush pass. The clear scratches and flecks stay at the ends, away from text.
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

// Re-evaluate on arrival. The cached screen can also be opened from the title or during flight.
export function menuBackLabel(root) {
  return root?.hasAttribute?.('data-from-pause') ? 'Back to pause' : 'Back';
}

const spray = runtimeAssetUrl('assets/ui/brand/punk-mark.webp', import.meta.url);

/** One dry-brush pass as a CSS image. The clear scratches and flecks stay at the ends, away from text. */
function brush(fill, light) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 64" preserveAspectRatio="none">
  <path fill="${fill}" d="M7 7 83 5 48 4 186 4 265 3 385 3 465 1 439 4 475 4 452 7 469 8 466 11 480 11 435 15 468 14 455 18 473 18 460 20 475 21 470 24 477 24 449 28 471 28 460 30 476 32 456 35 469 35 466 39 479 40 462 42 475 42 468 45 427 47 462 47 458 50 476 51 458 53 467 56 340 57 399 59 211 59 61 61 14 60 24 57 4 58 8 54 3 54 14 51 6 49 10 46 0 46 7 43 4 42 11 40 5 37 17 35 3 34 10 31 6 25 2 25 9 21 4 18 16 16 6 15 9 11 3 11Z"/>
  <path fill="${light}" d="M8 4 42 2 70 3 16 5ZM158 3 356 0 329 2ZM412 1h19l-13 1ZM28 62 151 61 87 63ZM324 61l104-3-27 3ZM436 59h19l-12 2Z"/>
  <path fill="#17120a" opacity=".6" d="m9 13 31-2-23 3ZM7 46l35-1-29 2ZM456 24l-42 3 33-1ZM463 52l-84 2 63-3ZM419 9l34-3-10 2Z"/>
</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const swipe = brush('#f7b83d', '#ffc455');
/** The same pass in the hazard red: a destructive verb is painted only on intent. */
const MENU_SWIPE_HAZARD = brush('#ff5e48', '#ff8a70');

/** The print's tokens: warm bone, the amber lamp, the stencil stamp, the code face, the swipe, the spray tag. */
export const MENU_PRINT_TOKENS = `
  --menu-bone:#f5efdf;
  --menu-yellow:#f7b83d;
  --menu-ink:#110f0a;
  --menu-faint:#bcbdb7;
  --menu-rule:rgb(236 230 216 / .21);
  --menu-stamp:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", sans-serif);
  --menu-type:var(--dp-face-read, "Instrument Sans", sans-serif);
  --menu-code:var(--dp-face-code, "Spline Sans Mono", monospace);
  --menu-swipe:${swipe};
  --menu-swipe-hazard:${MENU_SWIPE_HAZARD};
  --menu-tag:url("${spray}");`;

/** A brief head's rule: a hairline that stops short of the hatched block at its far end. */
export const menuHatch = (color) => 'linear-gradient(' + color + ',' + color + ') left center / calc(100% - 62px) 1px no-repeat,'
  + ' repeating-linear-gradient(120deg,transparent 0 4px,' + color + ' 4px 8px) right center / 54px 100% no-repeat';

// One way back everywhere: Research (.con-research, the pilot tree's twin) and Credits wear the same printed Back.
const screens = '#screens > :is(.of-pause, .of-settings, .of-help, .con-pilot, .con-research, .orr-statistics, .con-achievements, .of-codex, .of-saveload, .sf-mlog, .of-credits)';
export const MENU_PRINT_CSS = `
${screens} {${MENU_PRINT_TOKENS}
}
@layer screens {
  /* Keep the existing header slots: even narrow help pages can fit the hand-cut type. */
  ${screens} > .k-title h1.k-t-title {
    font-family:var(--menu-stamp) !important; font-weight:800 !important; text-transform:uppercase !important;
    line-height:1 !important; letter-spacing:.01em !important; color:var(--menu-bone) !important; text-shadow:none !important; }
  ${screens} .k-foot .sf-back {
    display:inline-flex !important; align-items:center !important; justify-content:flex-start !important; gap:0 !important;
    padding:0 6px 0 0 !important; min-height:42px !important; border:none !important; border-radius:0 !important;
    background:none !important; box-shadow:none !important; color:var(--menu-bone) !important;
    font:800 clamp(15px, 1.9vh, 21px)/1.1 var(--menu-stamp) !important; letter-spacing:.025em !important;
    text-transform:uppercase !important; cursor:pointer !important; white-space:nowrap !important; }
  ${screens} .k-foot .sf-back::before {
    content:"" !important; display:block !important; position:static !important; width:1.35em !important; height:1em !important;
    font-size:inherit !important; margin:0 .65em 0 0 !important; background:var(--menu-yellow) !important;
    clip-path:polygon(0 50%, 38% 0, 60% 0, 30% 39%, 100% 39%, 100% 61%, 30% 61%, 60% 100%, 38% 100%) !important; }
  ${screens} .k-foot .sf-back::after {
    background:none !important; box-shadow:none !important; border-radius:2px !important;
    font:500 14px/1 var(--menu-code) !important; color:var(--menu-faint) !important; }
  ${screens} .k-foot .sf-back:is(:hover, :focus-visible) { color:var(--menu-yellow) !important; }
  ${screens} .k-foot .sf-back:focus-visible { outline:2px solid currentColor !important; outline-offset:2px !important; }
  /* Give the reading surfaces the same material as the live settings preview. */
  #screens > .con-pilot .con-side,
  #screens > .orr-statistics .orr-statistics__career {
    border:0 !important; border-top:2px solid var(--menu-yellow) !important; border-radius:0 !important;
    background:linear-gradient(180deg, #1a2127e0, #10182055) !important; box-shadow:none !important; }
  #screens > .con-pilot :is(.con-dossier, .con-read, .con-actions .con-why),
  #screens > .orr-statistics :is(.orr-statistics__mark-group, .sf-statistics__group) {
    border:0 !important; border-radius:0 !important; box-shadow:none !important; background:none !important; }
  #screens > .con-pilot .con-read + .con-read { border-left:1px solid var(--menu-rule) !important; }
  #screens > .con-pilot .con-read__n { font-family:var(--menu-code) !important; color:var(--menu-yellow) !important; }
  #screens > .con-pilot :is(.con-dossier__kicker,.con-caps), #screens > .orr-statistics .orr-statistics__hero-label {
    font:500 clamp(14px,1.68vh,18px)/1.2 var(--menu-code) !important; color:var(--menu-yellow) !important; }
  #screens > .con-pilot .con-dossier__name { color:var(--menu-bone) !important; text-shadow:none !important; }
  #screens > .con-pilot .con-dossier__state[data-state="researched"] { color:var(--menu-yellow) !important; }
  #screens > .orr-statistics .orr-statistics__career::before { display:none !important; }
  #screens > .orr-statistics :is(.orr-statistics__mark-group, .sf-statistics__group) {
    padding-inline:0 !important; border-top:1px solid var(--menu-rule) !important; }
  #screens > .orr-statistics .k-caps { color:var(--menu-yellow) !important; font:750 clamp(16px,2.1vh,23px)/1.2 var(--dp-face-display) !important; }
  #screens > .orr-statistics :is(.orr-statistics__mark-value,.k-row__num,.orr-statistics__fact-n) {
    font:500 clamp(15px,1.95vh,21px)/1.2 var(--menu-code) !important; color:var(--menu-bone) !important; }
  #screens > .orr-statistics .orr-statistics__mark-next { font-size:clamp(14px,1.7vh,18px) !important; }
  #screens > .orr-statistics .orr-statistics__empty { margin-bottom:1.8vh !important; }
  @media (max-height:540px) {
    ${screens} .k-foot .sf-back { min-height:32px !important; }
  }
  @media (forced-colors:active) {
    ${screens} .k-foot .sf-back::before { forced-color-adjust:none; background:ButtonText !important; }
  }
}
`;
