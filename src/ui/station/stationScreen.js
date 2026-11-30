// src/ui/station/stationScreen.js — screen-module adapter for the docked station.
// Wraps the "Orbital Command" app (createStationApp) in the { id, mount, onShow, onHide, refresh }
// contract uiRoot expects, injects the real serviceQuote for dock-action costs, and re-exports the
// exit-gate hook (uiRoot calls mod.installStationExitGate for id==='station').
import { createStationApp } from './stationApp.js';
import { serviceQuote } from './serviceQuotes.js';
export { installStationExitGate, commitStationUndock, setStationExitOwner } from './stationHubModel.js';

let app = null;

export const stationScreen = {
  id: 'station',

  // Helios stands on its authored harbour painting: the live berth scene reads as a dark interior
  // behind the Jobs dashboard, while the painting is the lit working station the opening names.
  // Other stations keep the berth stage until they have painted plates of their own.
  stage: (ctx) => (ctx && ctx.state && ctx.state.ui && ctx.state.ui.dockedStationId === 'station_helios'
    ? null
    : { scene: 'berth' }),
  mount(rootEl, ctx) {
    if (rootEl && rootEl.classList) rootEl.classList.add('sx-fullbleed');
    app = createStationApp(rootEl, ctx, { serviceQuote });
  },
  onShow(ctx) { if (app && app.onShow) app.onShow(ctx); },
  // Esc backs out: inside a door it returns to the hub; on the hub it falls through to the
  // ordinary exit (the departure check, then undock).
  onEscape() { return !!(app && typeof app.back === 'function' && app.back()); },
  // The bench (and any other host) moves between doors the same way a player does: through the
  // station app's navigate, not by clicking rail tiles that no longer exist for every destination.
  navigate(id, options) {
    if (app && typeof app.navigate === 'function') return app.navigate(id, options);
  },
  // The door keys (1 Jobs, 2 Market, 3 Shipyard, 4 People) printed on the hub and the rail. The UI
  // input owner stops a modal's keys at the document and hands them here.
  onKey(ev) { return !!(app && typeof app.handleKey === 'function' && app.handleKey(ev)); },
  onHide() { if (app && app.onHide) app.onHide(); },
  refresh(ctx, options) { if (app && app.refresh) app.refresh(ctx, options); },
  dispose() {
    if (app && app.dispose) app.dispose();
    app = null;
  },
};
