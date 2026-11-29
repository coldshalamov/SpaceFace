// The HUD finds its panels through kept lists (hud.js keptQueryList / liveLaneChildren / the
// find-once panel handles). Tests that run the HUD's placement owners in a vm context with a
// selector-stub DOM supply these stand-ins: each answers the same question with the fixture's
// querySelector(All) stubs, so the placement order and geometry under test stay the shipped code
// while element discovery rides the fixture.
export const HUD_ELEMENT_QUERY_STAND_INS = `
  var KEPT_EMPTY = Object.freeze([]);
  function keptQueryList(scope, selector) { return Array.from(scope?.querySelectorAll?.(selector) || []); }
  function keptEl(scope, selector) { return scope?.querySelector?.(selector) || null; }
  function keptGeometryQuery(scope, selector) { return Array.from(scope?.querySelectorAll?.(selector) || []); }
  function liveLaneChildren(host, cls, rejectCls) {
    const sel = '.' + cls + (rejectCls ? ':not(.' + rejectCls + ')' : '');
    return Array.from(host?.querySelectorAll?.(sel) || []);
  }
  function liveToastEls(host) {
    host = host || (typeof toastsLaneEl !== 'undefined' && toastsLaneEl) || document.getElementById?.('toasts');
    return Array.from(host?.querySelectorAll?.('.sf-toast:not(.sf-toast--out)') || []);
  }
  function liveAlertEls(host) {
    host = host || (typeof alertsEl !== 'undefined' && alertsEl) || document.getElementById?.('alerts');
    return host?.querySelectorAll
      ? Array.from(host.querySelectorAll('.sf-alert:not([hidden])'))
      : Array.from(document.querySelectorAll?.('#alerts .sf-alert:not([hidden])') || []);
  }
  function swarmColumnElement() { return document.querySelector?.('.sf-sj__col') || null; }
  function contactCrunElement() { return root.querySelector?.('.sf-crun') || null; }
  function touchOverlayAvoidEls(touch) {
    return Array.from(touch?.querySelectorAll?.('.mf-status, .mf-pause, .mf-edge, .mf-buttons, .mf-dock, .mf-ghost:not([hidden]) svg, .mf-ghost:not([hidden]) .mf-ghost-label, .mf-stick:not([hidden]) .mf-readout, .mf-caption:not([hidden])') || []);
  }
`;
