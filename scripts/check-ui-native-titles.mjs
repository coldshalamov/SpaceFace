// What counts as a native browser tooltip in UI source. Live instruments explain themselves through
// the one shared [data-why] reveal (src/ui/whyReveal.js), which keyboard focus reaches too; an OS
// tooltip is hover-only, unstyled, slow and absent on touch. Screen tests import these two probes.

// A native title in markup: `title="…"` / `title='…'` with an unspaced equals (the HTML form —
// JS assignments like `title = 'Open Star Map'` have spaces and are covered by the property form
// below). The lookbehind rejects `data-career-title=` and prefixed/property reads; the packet's
// 66-count included exactly one such false positive (data-career-title in missionLog.js); the real
// count was 65.
export const NATIVE_TITLE_RE = /(?<![\w.-])title=(?=['"])/;

// The same OS tooltip delivered as a DOM property: `el.title = '…'`. Clearing writes
// (null / undefined / '' / ``) are legitimate teardown and are exempt — the RHS is inspected per
// match because a pure negative-lookahead regex backtracks past the exemption (`= ''` matched by
// shrinking the trailing \s*).
export const NATIVE_TITLE_PROP_RE = /\.title\s*=\s*/g;
const TITLE_CLEAR_RE = /^(?:null\b|undefined\b|''|""|``)/;

/** Non-clearing `.title =` writes in `body`, as { line, rhs } — the real defect set. */
export function nativeTitlePropWrites(body) {
  const out = [];
  for (const m of body.matchAll(NATIVE_TITLE_PROP_RE)) {
    const rhs = body.slice(m.index + m[0].length, m.index + m[0].length + 48).trim();
    if (TITLE_CLEAR_RE.test(rhs)) continue;
    const line = body.slice(0, m.index).split('\n').length;
    out.push({ line, rhs });
  }
  return out;
}
