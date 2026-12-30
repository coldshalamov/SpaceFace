// Station arrival concourse (SCREENS-1-STATION Part A).
// Calm landing view over the 3D berth: station identity + character line, one news line,
// one combined service bar with itemised Repair/Refuel/Rearm, and large numbered doors.

import { ensureStyle } from '../../kit/style.js';
import { escapeHtml } from '../../comms.js';
import { entitySpanHtml } from '../../entityResolver.js';
import { renderKeepingFocus } from '../../restoreFocus.js';
import { stationDoorGlyphSvg } from '../dock.js';
import { stationControlAttrs, stationControlLabel } from '../stationBindingMap.js';
import {
  resolveStationIdentity,
  buildServiceBundle,
  buildConcourseNews,
  buildConcourseDoors,
} from '../concourseModel.js';
import { journalStripHtml, ensureJournalStripStyle } from '../../kit/journalStrip.js';

function fmtCr(n) {
  return Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US');
}

// The service keys hug their words on one row (the shared station sheet stretches each key to
// fill the strip). This screen's own sheet out-specifies the station standard's rule for the
// same keys, so the hub keeps its row without editing that file.
const SERVICE_ROW_STYLE_ID = 'sf-concourse-service-row';
const SERVICE_ROW_CSS =
  'html:root:root:root body #screens > .sx-berth.orr-station.orr-station .sx-concourse .sx-cc-svc__items .sx-cc-svc__item { flex: 0 1 auto; }';

function ensureServiceRowStyle() {
  ensureStyle(globalThis.document, SERVICE_ROW_STYLE_ID, SERVICE_ROW_CSS);
}

function playerEntity(state) {
  return state && state.entities && typeof state.entities.get === 'function' && state.playerId != null
    ? state.entities.get(state.playerId) : null;
}

// The hub's doors and the rail inside every door wear the same glyphs (People is two figures).
const doorGlyphSvg = stationDoorGlyphSvg;

export function createConcourseScreen(ctx, hooks = {}) {
  const el = document.createElement('section');
  el.className = 'sx-concourse';
  el.setAttribute('aria-label', 'Station concourse');
  ensureJournalStripStyle();
  ensureServiceRowStyle();

  let lastSignature = '';
  let lastPurse = '';
  let currentDoors = [];

  function render() {
    const state = (ctx && ctx.state) || {};
    const stationId = state.ui?.dockedStationId || null;
    const identity = resolveStationIdentity(state, stationId, ctx?.station || null);
    const ship = playerEntity(state);
    const credits = Math.max(0, Math.round(Number(state.player?.credits) || 0));
    const cargo = state.player?.cargo || {};
    // The hold reads in slots wherever the bag has them (the same count the door head and the
    // manifest use); volume is the fallback for a hull without slot data.
    const slotted = Number.isFinite(cargo.slotCount) && cargo.slotCount > 0;
    const usedHold = slotted ? (Array.isArray(cargo.slots) ? cargo.slots.length : 0) : Math.round(Number(cargo.usedVolume) || 0);
    const capHold = slotted ? cargo.slotCount : Math.round(Number(cargo.capVolume) || 0);
    const fuel = state.fuel || {};
    const fuelPct = fuel.max > 0 ? Math.round(Math.max(0, Math.min(1, (fuel.current || 0) / fuel.max)) * 100) : 100;
    const hullPct = ship && ship.hullMax > 0 ? Math.round(Math.max(0, Math.min(1, (ship.hull || 0) / ship.hullMax)) * 100) : 100;

    const service = buildServiceBundle(state, ship, hooks.serviceQuote);
    const news = buildConcourseNews(state, stationId, identity);
    const handoff = hooks.currentGuide?.();
    const attention = typeof hooks.getAttention === 'function' ? hooks.getAttention() : null;
    const doors = buildConcourseDoors(state, stationId, identity, {
      attention,
      peopleTarget: hooks.peopleTarget || 'bar',
      handoffTarget: handoff?.target?.destination || null,
    });
    currentDoors = doors;

    const authorityHtml = identity.factionName
      ? (identity.factionId
        ? entitySpanHtml('faction:' + identity.factionId, escapeHtml(identity.factionName))
        : escapeHtml(identity.factionName))
      : '';
    const eyebrowParts = [identity.typeLabel ? escapeHtml(identity.typeLabel) : '', authorityHtml].filter(Boolean);
    const nameHtml = identity.id
      ? entitySpanHtml('station:' + identity.id, escapeHtml(identity.name))
      : escapeHtml(identity.name);

    const newsActionAttr = news.actionDoor
      ? ` data-news-door="${escapeHtml(news.actionDoor)}"${news.actionSub ? ` data-news-sub="${escapeHtml(news.actionSub)}"` : ''}`
      : '';
    // One news line, and only when it is news the pilot can act on or must know: a fine on the
    // hull, what happened while away, a danger, a price worth a trip. The ambient wire chatter
    // (the old LOCAL WIRE / Berth Wire crawl) is retired from the hub.
    // While the next-step banner is up it is the one lit line: only an urgent word (a fine, a danger)
    // may sit above it; a price worth a trip waits until the guide is done.
    const newsWorthShowing = !!(news && news.text
      && (news.priority === 'urgent' || (!handoff && (news.priority === 'high' || news.actionDoor))));
    const newsHtml = !newsWorthShowing ? '' : `<div class="sx-cc__news" data-priority="${escapeHtml(news.priority)}">` +
      `<span class="sx-cc__news-tag">${escapeHtml(news.tag)}</span>` +
      `<p class="sx-cc__news-text">${escapeHtml(news.text)}</p>` +
      (news.actionDoor
        ? `<button type="button" ${stationControlAttrs('concourse-news-link')} class="sx-cc__news-go"${newsActionAttr}>Open</button>`
        : '') +
      `</div>`;

    // THE ONE NEXT STEP. While the opening guide is live it is the loudest thing on the deck: a
    // berth plate carrying the step in plain words and one filled key that actually does it. The
    // doors keep their summaries -- a stranger still reads where they are -- but the target door
    // is the only lit one, and Service ship drops to a quiet key so exactly one thing is filled.
    const handoffKey = handoff?.target && handoff.next.verb;

    const handoffHtml = handoff && handoff.next
      // The berth's own line shape, at its strongest tone: the step in plain words, one filled gold
      // key that does it, and the dismissal beside it. It is the only filled key on the deck while
      // it is up (Service ship folds into its item row below), so there is one thing to press.
      ? `<aside class="sx-cc__news" data-priority="high" aria-label="Next step">` +
          `<span class="sx-cc__news-tag">${handoff.completed ? escapeHtml(handoff.completed) + ' · ' : ''}Next · ${escapeHtml(handoff.next.label)}</span>` +
          `<p class="sx-cc__news-text"><strong>${escapeHtml(handoff.next.title)}.</strong> ${escapeHtml(handoff.next.text)}</p>` +
          (handoffKey
            ? `<button type="button" ${stationControlAttrs('handoff-step')} class="sx-cc-svc__primary" data-cc-handoff="${escapeHtml(handoff.next.key)}" data-arrival-focus>` +
                `<span class="sx-cc-svc__primary-label">${escapeHtml(handoffKey)}</span>` +
              `</button>`
            : '') +
          `<button type="button" ${stationControlAttrs('dismiss-handoff')} class="sx-cc__teach-x" data-cc-handoff-dismiss aria-label="${stationControlLabel('dismiss-handoff')} guide">${stationControlLabel('dismiss-handoff')}</button>` +
        `</aside>`
      : '';

    const primaryDisabled = service.ready || service.blocked;
    const serviceItemsHtml = service.items.map((item) => {
      const stateCls = item.done ? ' is-done' : (item.disabled ? ' is-blocked' : ' is-needed');
      const ariaDisabled = item.disabled ? ' aria-disabled="true"' : '';
      const whyAttr = item.why ? ` data-why="${escapeHtml(item.why)}"` : '';
      const title = item.why
        ? `${item.label} unavailable: ${item.why}`
        : (item.done ? `${item.label}: ${item.priceText}` : `${item.label} for ${item.priceText}`);
      return `<button type="button" ${stationControlAttrs(item.id)} class="sx-cc-svc__item${stateCls}"` +
        ` data-cc-service="${escapeHtml(item.id)}"${ariaDisabled}${whyAttr} aria-label="${escapeHtml(title)}">` +
        `<span class="sx-cc-svc__item-label">${escapeHtml(item.label)}</span>` +
        `<span class="sx-cc-svc__item-price">${escapeHtml(item.priceText)}</span>` +
        `</button>`;
    }).join('');

    const decantBtnHtml = service.decant
      ? `<button type="button" ${stationControlAttrs('decant')} class="sx-cc-svc__item is-needed" data-cc-service="decant"` +
          ` aria-label="Use fuel cells (+${service.decant.units} fuel)">` +
          `<span class="sx-cc-svc__item-label">Use fuel cells</span>` +
          `<span class="sx-cc-svc__item-price">+${service.decant.units} fuel</span>` +
        `</button>`
      : '';

    const yardNoticeHtml = service.yard && service.yard.count > 0 && service.yard.head
      ? `<p class="sx-cc-svc__note">Yard working: ${escapeHtml(service.yard.head.type === 'refuel' ? 'Refuelling' : 'Repairing')} — stay docked until finished.</p>`
      : (service.blockedReason
        ? `<p class="sx-cc-svc__note is-warn">${escapeHtml(service.blockedReason)}</p>`
        : '');

    // A guide key reviews a service quote. Only the service buttons spend credits.
    const servicePrimaryHtml = handoffKey
      ? ''
      : `<button type="button" ${stationControlAttrs('service-all')} class="sx-cc-svc__primary${service.ready ? ' is-ready' : ''}${service.blocked ? ' is-blocked' : ''}"` +
          ` data-cc-service-all${primaryDisabled ? ' aria-disabled="true"' : ''}` +
          `${service.blockedReason ? ` data-why="${escapeHtml(service.blockedReason)}"` : ''}` +
          ` aria-label="${escapeHtml(service.primaryLabel + (service.blockedReason ? '. ' + service.blockedReason : ''))}">` +
          `<span class="sx-cc-svc__primary-label">${escapeHtml(service.primaryLabel)}</span>` +
        `</button>`;
    const serviceQuietHtml = handoffKey
      ? `<button type="button" ${stationControlAttrs('service-all')} class="sx-cc-svc__item is-needed"` +
          ` data-cc-service-all${primaryDisabled ? ' aria-disabled="true"' : ''}` +
          `${service.blockedReason ? ` data-why="${escapeHtml(service.blockedReason)}"` : ''}` +
          ` aria-label="${escapeHtml(service.primaryLabel + (service.blockedReason ? '. ' + service.blockedReason : ''))}">` +
          `<span class="sx-cc-svc__item-label">${escapeHtml(service.primaryLabel)}</span>` +
        `</button>`
      : '';

    const serviceHtml = `<section class="sx-cc__service" aria-label="Ship service">` +
      `<div class="sx-cc-svc__top">` +
        servicePrimaryHtml +
        (service.summaryLine ? `<span class="sx-cc-svc__status">${escapeHtml(service.summaryLine)}</span>` : '') +
      `</div>` +
      `<div class="sx-cc-svc__items" role="group" aria-label="Individual ship services">${serviceQuietHtml}${serviceItemsHtml}${decantBtnHtml}</div>` +
      yardNoticeHtml +
    `</section>`;

    const doorsHtml = `<nav class="sx-cc__doors" data-count="${doors.length}" aria-label="Station doors">` +
      doors.map((door, doorIndex) => {
        const badgeHtml = door.badge
          ? `<span class="sx-cc-door__badge is-${escapeHtml(door.tone)}">${escapeHtml(door.badge)}</span>`
          : '';
        const subAttr = door.openOptions?.sub ? ` data-door-sub="${escapeHtml(door.openOptions.sub)}"` : '';
        return `<button type="button" ${stationControlAttrs(door.controlId)} class="sx-cc-door is-${escapeHtml(door.tone)}"` +
          ` data-cc-door="${escapeHtml(door.id)}" data-cc-door-key="${escapeHtml(door.key)}"${subAttr}` +
          (doorIndex === 0 && !handoffKey ? ' data-arrival-focus' : '') +
          ` aria-label="Door ${escapeHtml(door.key)}, ${escapeHtml(door.label)}. ${escapeHtml(door.summary)}">` +
          `<span class="sx-cc-door__head">` +
            `<kbd class="sx-cc-door__key" aria-hidden="true">${escapeHtml(door.key)}</kbd>` +
            `<span class="sx-cc-door__title">${doorGlyphSvg(door.glyph, 16)}<span>${escapeHtml(door.label)}</span></span>` +
            badgeHtml +
          `</span>` +
          `<span class="sx-cc-door__summary">${escapeHtml(door.summary)}</span>` +
        `</button>`;
      }).join('') +
    `</nav>`;

    // Credits, hull, fuel and hold tick while docked. They carry no controls, so they are written in
    // place and never rebuild the keys beside them.
    const purseHtml =
      `<div class="sx-cc__credits"><span class="sx-cc__credits-k">Credits</span><strong class="sx-cc__credits-v">${fmtCr(credits)}</strong></div>` +
      `<div class="sx-cc__vitals">` +
        `<span class="sx-cc__vital${hullPct < 70 ? ' is-warn' : ''}">Hull <b>${hullPct}%</b></span>` +
        `<span class="sx-cc__vital${fuelPct < 45 ? ' is-warn' : ''}">Fuel <b>${fuelPct}%</b></span>` +
        `<span class="sx-cc__vital">Hold <b>${usedHold}/${capHold}</b></span>` +
      `</div>`;

    const html =
      `<header class="sx-cc__hero">` +
        `<div class="sx-cc__identity">` +
          `<p class="sx-cc__eyebrow">${eyebrowParts.join(' · ')}</p>` +
          `<h1 class="sx-cc__name">${nameHtml}</h1>` +
          `<p class="sx-cc__note">${escapeHtml(identity.chartNote)}</p>` +
        `</div>` +
        `<div class="sx-cc__purse" aria-label="Ship account and vitals"></div>` +
      `</header>` +
      // what you are doing and the next step: the same strip Pause and the chart show. While the
      // next-step guide below is up it is the hub's one ask, so the strip keeps its title only.
      journalStripHtml(state, 'concourse', { guideShowing: !!(handoff && handoff.next) }) +
      newsHtml +
      // The guide sits between the berth's own line and the open window over the 3D bay: where you
      // are, then the one thing to do, then the ship you can see. Dismissed or finished, it is gone
      // and the spacer takes the room back.
      handoffHtml +
      `<div class="sx-cc__spacer" aria-hidden="true"></div>` +
      `<div class="sx-cc__lower">` +
        serviceHtml +
        doorsHtml +
      `</div>`;

    if (html !== lastSignature) {
      renderKeepingFocus(el, () => { el.innerHTML = html; }, {
        keys: ['data-cc-service', 'data-station-control', 'data-entity'],
        // a service that is done leaves its neighbour; anything else gone lands where arrival would
        fallback: (at, neighbour) => (at.hasAttribute('data-cc-service') && neighbour)
          || el.querySelector('[data-arrival-focus]'),
      });
      lastSignature = html;
      lastPurse = '';
    }
    if (purseHtml !== lastPurse) {
      el.querySelector('.sx-cc__purse').innerHTML = purseHtml;
      lastPurse = purseHtml;
    }
  }

  el.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-cc-handoff-dismiss]')) {
      hooks.onDismissHandoff?.();
      render();
      return;
    }
    const handoffDoor = ev.target.closest('[data-cc-handoff]');
    if (handoffDoor) {
      hooks.followGuide?.(handoffDoor.getAttribute('data-cc-handoff'));
      return;
    }
    const newsLink = ev.target.closest('[data-news-door]');
    if (newsLink) {
      const dest = newsLink.getAttribute('data-news-door');
      const sub = newsLink.getAttribute('data-news-sub') || undefined;
      hooks.onOpenDoor?.(dest, sub ? { sub } : {});
      return;
    }
    const svcAll = ev.target.closest('[data-cc-service-all]');
    if (svcAll) {
      hooks.onServiceAll?.();
      return;
    }
    const svcOne = ev.target.closest('[data-cc-service]');
    if (svcOne) {
      hooks.onServiceOne?.(svcOne.getAttribute('data-cc-service'));
      return;
    }
    const doorBtn = ev.target.closest('[data-cc-door]');
    if (doorBtn) {
      const dest = doorBtn.getAttribute('data-cc-door');
      const sub = doorBtn.getAttribute('data-door-sub') || undefined;
      hooks.onOpenDoor?.(dest, sub ? { sub } : {});
    }
  });

  function openDoorByKey(num) {
    const door = currentDoors.find((d) => String(d.key) === String(num));
    if (!door) return false;
    hooks.onOpenDoor?.(door.id, door.openOptions || {});
    return true;
  }

  return {
    el,
    onShow() { lastSignature = ''; render(); },
    onHide() {},
    refresh() { render(); },
    openDoorByKey,
    getDoors() { return currentDoors.slice(); },
    dispose() { el.replaceChildren(); },
  };
}
