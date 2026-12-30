// The chart's trade table: ranked routes as columns of goods, route, trip profit and risk.
// Pure markup from buildTradeLanesModel rows (src/ui/navigation/cargoDeck.js); the chart owns the node.

import { escapeMapHtml } from './chartPlaces.js';
import { mapControlAttrs } from './chartInput.js';

const RISK_BANDS = [
  { from: 0.68, id: 'hot', word: 'High' },
  { from: 0.36, id: 'watched', word: 'Some' },
  { from: 0, id: 'calm', word: 'Low' },
];

/** The trade table is worth opening by itself once both ends of some route have been priced. */
export function hasPricedRoute(routes) {
  return (routes || []).some((route) => !route.estimated);
}

/** Expected takings for the trip. Always approximate: risk and price age have already been taken off. */
export function tripProfitText(route) {
  const profit = Math.max(0, Number(route.expectedProfit) || 0);
  const shown = profit >= 100 ? Math.round(profit / 10) * 10 : Math.round(profit);
  return `~${shown.toLocaleString('en-US')} cr`;
}

/** What the prices behind a route rest on. */
export function priceBasisText(route) {
  if (route.estimated) return 'price guess';
  const minutes = Math.floor((Number(route.ageS) || 0) / 60);
  return minutes < 1 ? 'fresh prices' : `prices ${minutes} min old`;
}

function rowHtml(route, index) {
  const risk = RISK_BANDS.find((band) => (Number(route.risk) || 0) >= band.from) || RISK_BANDS[2];
  const units = `${Math.max(0, Math.floor(route.units || 0))} units`;
  const from = route.originSynthetic ? 'from your hold' : `from ${route.originName}`;
  const profit = tripProfitText(route);
  const basis = priceBasisText(route);
  const label = `Plot ${units} of ${route.commodityName} ${from} to ${route.destinationName}, `
    + `about ${profit.slice(1)}, ${basis}, ${risk.word.toLowerCase()} risk`;
  return `
    <button ${mapControlAttrs('deck-route')} class="gm-deck-row k-row" type="button" data-deck-route="${index}" aria-label="${escapeMapHtml(label)}">
      <span class="gm-deck-commodity">${escapeMapHtml(route.commodityName)}<small>${units}</small></span>
      <span class="gm-deck-lane">${escapeMapHtml(route.destinationName)}<small>${escapeMapHtml(from)}</small></span>
      <span class="gm-deck-profit">${profit}<small>${basis}</small></span>
      <span class="gm-deck-risk" data-risk="${risk.id}">${risk.word}</span>
    </button>`;
}

export function tradeTableHtml(routes) {
  if (!routes || !routes.length) {
    return `
      <div class="gm-deck-empty">
        <div class="gm-deck-empty-title">No route pays from here</div>
        <div class="gm-deck-empty-body">Dock at more stations and open their markets to find one.</div>
      </div>`;
  }
  return `
    <div class="gm-deck-cols" aria-hidden="true"><span>Goods</span><span>Sell at</span><span>Trip profit</span><span>Risk</span></div>
    ${routes.map(rowHtml).join('')}`;
}
