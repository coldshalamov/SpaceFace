// Which room each station desk stands in. The hub keeps the station's own portrait; every desk behind it
// has a painted room, and changing desk walks from one to the next.
import { mountPlace } from '../placeBackdrop.js';
import { injectStationPlaceLayouts } from '../orrery/stationPlaceLayouts.js';

const DESK_PLACE = Object.freeze({
  contracts: 'dispatch-hall',
  market: 'trade-floor',
  shipworks: 'dry-dock',
  bar: 'bar-room',
  factions: 'embassy',
  ledger: 'counting-house',
  industry: 'works-floor',
});

export function createStationPlaces(root) {
  injectStationPlaceLayouts(root?.ownerDocument);
  const place = mountPlace(root);
  return {
    show(desk) {
      const id = DESK_PLACE[desk] || null;
      if (id) root.dataset.place = id; else delete root.dataset?.place;
      place?.set(id);
    },
    dispose() { place?.dispose(); delete root.dataset?.place; },
  };
}
