// Original, shared optical-grid artwork; no network or sprite decoding.
// Unknown icon names deliberately resolve to cargo; never interpolate arbitrary markup.
//
// The station's chrome is drawn here — the berth's vitals and its launch, comms and help keys. Its
// TABS are not: each tab's glyph rides inside its own label from src/ui/icons/stationGlyphs.js, the
// one set for the seven places. A second and a third drawing of those seven lived here and in
// station/icons.js and neither was shown.
const names = new Set(["search", "launch", "close", "hull", "fuel", "hold", "muni", "comms", "help", "chevron", "check", "signal", "cargo"]);
export function stationIcon(name, className = '') {
  const id = names.has(name) ? name : 'cargo';
  // Class argument is internal, but still constrained to CSS identifier characters.
  const cls = String(className).replace(/[^a-zA-Z0-9_ -]/g, '');
  return `<svg class="so-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="#so-${id}"/></svg>`;
}
export function stationSymbolsHtml() { return `
<svg xmlns="http://www.w3.org/2000/svg" class="so-symbols" aria-hidden="true" width="0" height="0"><defs><symbol id="so-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></symbol><symbol id="so-launch" viewBox="0 0 24 24"><path d="M3 12h16M13 5l7 7-7 7"/><path d="M3 5v14"/></symbol><symbol id="so-close" viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></symbol><symbol id="so-hull" viewBox="0 0 24 24"><path d="M12 2 20 6v7c0 4-8 9-8 9s-8-5-8-9V6Z"/><path d="m8 12 3 3 5-6"/></symbol><symbol id="so-fuel" viewBox="0 0 24 24"><path d="M12 2c-2 5-7 8-7 13a7 7 0 0 0 14 0c0-5-5-8-7-13Z"/><path d="M9 14c-2 3 0 5 3 5"/></symbol><symbol id="so-hold" viewBox="0 0 24 24"><path d="M3 6h18v14H3ZM3 10h18M8 6V3h8v3M9 14h6v3H9Z"/></symbol><symbol id="so-muni" viewBox="0 0 24 24"><path d="m7 2 3 5v13H4V7ZM17 2l3 5v13h-6V7Z M4 16h6m4 0h6"/></symbol><symbol id="so-comms" viewBox="0 0 24 24"><path d="M4 5h16v12h-9l-5 4v-4H4ZM8 9h8M8 13h5"/></symbol><symbol id="so-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2M12 17v.1"/></symbol><symbol id="so-chevron" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol><symbol id="so-check" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></symbol><symbol id="so-signal" viewBox="0 0 24 24"><path d="M3 15v3m5-8v8m5-12v12m5-16v16"/></symbol><symbol id="so-cargo" viewBox="0 0 24 24"><path d="m12 3 8 5v9l-8 4-8-4V8ZM4 8l8 5 8-5M12 13v8"/></symbol></defs></svg>`; }
export function stationSealHtml() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none" class="so-orbit" aria-hidden="true">
<circle cx="60" cy="60" r="54" stroke="currentColor" stroke-opacity=".16"/>
<circle cx="60" cy="60" r="46" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="1 9"/>
<g class="so-orbit__rotor" stroke="currentColor"><path d="M60 6A54 54 0 0 1 112.17 46M60 114A54 54 0 0 1 7.83 74" stroke-width="2"/><circle cx="112.17" cy="46" r="3" fill="currentColor"/><circle cx="7.83" cy="74" r="3" fill="currentColor"/></g>
<path class="so-orbit__trace" d="M60 24 69.19 50.81 96 60 69.19 69.19 60 96 50.81 69.19 24 60 50.81 50.81Z" stroke="currentColor" stroke-width="1.4" pathLength="1"/>
<path d="M24 60h72M60 24v72M50.81 50.81 60 57.5 69.19 50.81M50.81 69.19 60 62.5 69.19 69.19" stroke="currentColor" stroke-opacity=".38"/>
<path d="M60 49 69 60 60 71 51 60Z" fill="currentColor" fill-opacity=".17" stroke="currentColor"/>
<path d="M0 60h14m92 0h14M60 0v14m0 92v14" stroke="currentColor" stroke-opacity=".6"/>
</svg>`; }
