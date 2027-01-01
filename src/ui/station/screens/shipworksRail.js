import { hullRailIndex } from '../../orrery/shipworksLayouts.js';
import { paintRow } from './fhChrome.js';

// Both the fleet and yard use the same roving selection. Keep live buttons
// under the pointer, and let a pad entering from another control preview a row.
export function paintHullRail(rail, mode, selectedId) {
  const attr = mode === 'fleet' ? 'data-fleet' : 'data-buy';
  for (const row of rail.querySelectorAll('.sx-sw-row')) {
    const selected = row.getAttribute(attr) === String(selectedId);
    row.tabIndex = selected ? 0 : -1;
    row.classList.toggle('is-active', selected);
    row.setAttribute('aria-pressed', String(selected));
    row.setAttribute('aria-selected', String(selected));
    paintRow(row, selected);
  }
}

export function bindHullRail(rail, { portraitSale, preview, revealOffer }) {
  rail.tabIndex = -1; // the selected hull is the rail's one Tab stop
  rail.setAttribute('data-pad-owns-arrows', 'true');

  function select(button, focus) {
    if (!button || !rail.contains(button)) return;
    const fleetIndex = button.getAttribute('data-fleet');
    const buyId = button.getAttribute('data-buy');
    if (fleetIndex == null && buyId == null) return;
    // A click often follows focusin on the same button. Preview once.
    if (button.getAttribute('aria-pressed') !== 'true') preview(fleetIndex, buyId);
    if (focus && button.ownerDocument.activeElement !== button) button.focus({ preventScroll: true });
    if (!focus && portraitSale()) revealOffer();
  }

  rail.addEventListener('keydown', ev => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key)) return;
    const columns = portraitSale() ? 2 : 1;
    // Leave the column sideways or step out at either end.
    if (columns === 1 && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) return;
    const rows = [...rail.querySelectorAll('.sx-sw-row')];
    const current = rows.indexOf(ev.target.closest('.sx-sw-row'));
    if (current < 0) return;
    const next = hullRailIndex(current, rows.length, ev.key, columns);
    if (next === current) return;
    ev.preventDefault();
    ev.stopPropagation();
    select(rows[next], true);
  });
  rail.addEventListener('focusin', ev => select(ev.target.closest('[data-fleet], [data-buy]'), true));
  rail.addEventListener('click', ev => select(ev.target.closest('[data-fleet], [data-buy]'), false));
}
