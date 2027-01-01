// The parts every painted screen is built from, as CSS text: the stencil voice, the dark steel plate a
// reading sits on, the one amber key and the quiet key. A screen's own sheet says where they go.
export const WIDE = '@media (min-width:1100px) and (min-height:640px)';
export const STENCIL = 'font-family:var(--dp-face-stencil) !important; font-weight:900 !important; font-synthesis:none !important; font-stretch:normal !important; font-variation-settings:normal !important; text-transform:uppercase !important; letter-spacing:0 !important;';
export const PLATE = 'background:rgb(8 10 13 / .87) !important; border:0 !important; border-radius:0 !important; box-shadow:0 18px 40px rgb(0 0 0 / .45) !important;';

// One enlargement per window size, so fixed-size words stay readable on a big monitor. CSS `zoom` multiplies
// vw and vh too, and these sheets already grow with the window: a scaled room divides the enlargement back out
// (--rvw/--rvh), and `fitUnits` makes a sheet read those instead of the raw units.
const SCALES = [['(min-width:1800px) and (min-height:1000px)', 1.12], ['(min-width:2200px) and (min-height:1200px)', 1.3], ['(min-width:3400px) and (min-height:1900px)', 1.92]];
/** The rooms named by `sel` take the house enlargement, in place of whatever their older sheets ask for.
 *  `from` 1 starts at the 1440p size, for a room that needs all of a 1080p window. */
export const roomScale = (sel, from = 0) => `@layer base {
  ${sel} { zoom:var(--room-z, 1) !important; --rvw:calc(1vw / var(--room-z, 1)); --rvh:calc(1vh / var(--room-z, 1)); }
${SCALES.slice(from).map(([size, z]) => `  @media ${size} { ${sel} { --room-z:${z};${z > 1.2 ? ' --k-s:1 !important;' : ''} } }`).join('\n')}
}
`;
export const fitUnits = (css) => css.replace(/(-?(?:\d+\.)?\.?\d+)v([wh])\b/g, 'calc($1 * var(--rv$2, 1v$2))');

/** The press that matters: one per screen. */
export const KEY = (sel) => `
  ${sel} { min-height:0 !important; padding:0 clamp(20px, 1.9vw, 36px) !important; display:flex !important; align-items:center !important; justify-content:center !important; background:#f7b83d !important; border:0 !important; border-radius:0 !important; box-shadow:0 14px 30px rgb(0 0 0 / .4) !important; }
  ${sel} .orr-lampkey__word { ${STENCIL} font-size:inherit !important; line-height:1 !important; color:#110f0a !important; }
  ${sel} .orr-lampkey__rim { display:none !important; }
  ${sel}:is(:hover, :focus-visible) { background:#ffcf5c !important; }
  ${sel}:focus-visible { outline:2px solid #17140e !important; outline-offset:-5px !important; }`;
/** Every other press. */
export const QUIET = (sel) => `
  ${sel} { padding:0 clamp(14px, 1.3vw, 24px) !important; background:rgb(8 10 13 / .9) !important; border:2px solid rgb(243 234 214 / .42) !important; border-radius:0 !important; box-shadow:none !important; color:#f3ead6 !important; font-size:clamp(15px, 1.15vw, 19px) !important; font-weight:700 !important; }
  ${sel}:is(:hover, :focus-visible) { background:#f3ead6 !important; border-color:#f3ead6 !important; color:#110f0a !important; }`;
