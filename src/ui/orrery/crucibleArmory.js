// The armory's visual inspection and explicit transaction surface. Owns no wallet or fitting:
// the caller supplies a fresh offer and sends the existing purchase intent when the key is used.
import { equipmentSvg } from './equipmentGlyphs.js';
import { armoryPlate, equipmentPlate } from './armoryIllustrations.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { weaponClipUrl } from '../weaponClips.js';
import { hullPosterUrl } from '../hullPosters.js';
import { injectCruciblePreparation } from './cruciblePreparationLayouts.js';
import { createPipSpannerCrew } from './pipSpannerCrew.js';
import { createArmoryPreviewMedia } from './armoryPreviewMedia.js';

// Missing/unsupported clips are requested once per session. Aborted loads and transient
// network errors are not permanent catalog misses.
const missingClips = new Set();

export function createVisualArmory({ root, reading, parts, onPurchase } = {}) {
  const doc = root?.ownerDocument;
  if (!doc?.createElementNS || !reading || !parts) return null;
  injectCruciblePreparation(doc); root.classList.add('orr-visual-armory');
  reading.removeAttribute('aria-hidden'); reading.setAttribute('aria-label', 'Inspect equipment and purchase');
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag); n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const visual = make('div', 'orr-armory-visual');
  const item = make('div', 'orr-armory-item');
  const label = make('p', 'orr-armory-object-label', 'Equipment schematic');
  const build = make('details', 'orr-armory-build');
  const buildSummary = make('summary', '', 'Current build');
  const buildList = make('ul', ''); build.append(buildSummary, buildList);
  visual.append(item, label); reading.prepend(visual);
  const support = make('div', 'orr-armory-support');
  build.appendChild(parts.jig);
  support.appendChild(build);
  const crew = createPipSpannerCrew({ host: support, doc });
  reading.appendChild(support);
  const fitline = make('p', 'orr-armory-fitline', '');
  fitline.id = 'sf-armory-install-consequence';
  const afterPurchase = make('p', 'orr-armory-fitline', '');
  afterPurchase.id = 'sf-armory-install-balance';
  // The words remain accessible even when the catalog is empty or no illustration is available.
  const buy = make('button', 'orr-armory-purchase', 'Install'); buy.addEventListener('click', onPurchase);
  // The button's name is its verb only; what it acts on rides in the description. A name that
  // changed with every focused card made Tab and Shift+Tab walk "different" Install buttons.
  const target = make('span', 'sr-only', ''); target.id = 'sf-armory-install-target';
  buy.setAttribute('aria-describedby', `${target.id} ${fitline.id} ${afterPurchase.id}`);
  const refusal = make('p', 'orr-armory-refusal', '');
  parts.buy.replaceChildren(fitline, afterPurchase, buy, target, refusal);
  const wallet = make('div', 'orr-armory-wallet');
  const balance = make('strong', '', '');
  const amount = make('span', 'orr-wallet-amount');
  const unit = make('small', '', 'cr');
  const caption = make('span', 'orr-wallet-caption', 'Run credits');
  balance.append(amount, unit);
  wallet.append(caption, balance);
  const header = root.querySelector('.k-title');
  header.appendChild(wallet);
  const stage = root.querySelector('.sf-cru-stage');
  const body = make('div', 'orr-armory-body');
  const motionQuery = doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)');
  const motionReduced = () => !!doc.documentElement?.classList.contains('sf-reduce-motion')
    || !!motionQuery?.matches;
  const preview = createArmoryPreviewMedia({ motionReduced });
  let lastArt = null, lastFit = null, lastOffer = null, disposed = false;
  return {
    wallet(credits, visible = true, scrap = false) {
      wallet.hidden = !visible;
      amount.textContent = Math.max(0, Number(credits) || 0).toLocaleString('en-US');
      caption.textContent = scrap ? 'Run Scrap' : 'Run credits';
      wallet.setAttribute('aria-label', caption.textContent);
      unit.hidden = scrap;
      // One narrow scrollport contains header, catalog and detail. The action rail owns
      // its measured height; the same cached screen restores Rearm's original DOM on exit.
      if (visible && !body.parentNode) {
        root.insertBefore(body, header);
        body.append(header, stage, reading);
      } else if (!visible && body.parentNode) {
        for (const child of [header, stage, reading]) root.insertBefore(child, body);
        body.remove();
      }
    },
    show(offer, lines, { hullId = '', rows = [], armed = true, receipt = null, generation = null, credits, scrap = false } = {}) {
      if (disposed) return;
      const offerKey = JSON.stringify([offer.kind, offer.id ?? offer.defId ?? offer.hullId, offer._ownedIndex]);
      if (offerKey !== lastOffer) {
        lastOffer = offerKey;
        // A new selection starts at its sentence, not at the previous item's scrolled schematic.
        // Do not scroll the outer phone page or reset inspection during a wallet/receipt refresh.
        reading.scrollTop = 0;
      }
      const fitKey = JSON.stringify([hullId, rows.map(row => [row.defId, row.name, row.slotIndex,
        row.slotType, row.slotSize, row.intrinsicDefId, row.intrinsicName])]);
      if (fitKey !== lastFit) {
        lastFit = fitKey; buildList.replaceChildren();
        const filledSlots = rows.filter(row => row.defId).length;
        buildSummary.textContent = `Installed equipment · ${filledSlots} of ${rows.length} slots filled`
          + (rows.some(row => row.intrinsicDefId) ? ' · includes built-in emitters' : '');
        for (const row of rows) {
          const li = make('li', '');
          const def = row.defId || row.intrinsicDefId;
          const art = def
            ? itemThumbElement({ defId: def, slotSize: row.slotSize }, { size: 'sm', showCrest: true }, doc)
            : equipmentSvg({ defId: row.slotType }, doc);
          if (art) li.appendChild(art);
          const text = make('span', '');
          text.append(make('small', '', `${row.slotIndex + 1} / ${row.slotType} ${row.slotSize}`),
            make('span', '', row.defId ? row.name || row.defId : row.intrinsicDefId ? `${row.intrinsicName} · built in` : 'Empty'));
          li.appendChild(text); buildList.appendChild(li);
        }
      }
      const reduceMotion = motionReduced();
      const artId = JSON.stringify([offer.kind, offer.defId || offer.hullId || offer.id, reduceMotion]);
      if (lastArt !== artId) {
        lastArt = artId;
        const token = preview.begin();
        item.replaceChildren();
        const url = offer.kind === 'hull' ? hullPosterUrl(offer.defId || offer.hullId) : null;
        // A recorded firing pass plays where a clip exists (src/ui/weaponClips.js names the
        // file); the schematic stands until the first frame is playable, so a missing clip is
        // never a blank box. Reduced motion keeps the still schematic.
        const clip = !reduceMotion && offer.kind !== 'hull' && offer.kind !== 'service' && offer.defId
          && !missingClips.has(offer.defId)
          ? weaponClipUrl(offer.defId)
          : null;
        if (clip) {
          item.appendChild(equipmentPlate(offer, doc));
          const video = make('video', '');
          video.muted = true; video.loop = true;
          video.playsInline = true; video.preload = 'auto';
          preview.attach(token, video);
          video.setAttribute('aria-label', `${lines.name} firing`);
          video.addEventListener('error', () => {
            if (!preview.owns(token)) return;
            if (video.error?.code === 4) missingClips.add(offer.defId);
            preview.clear();
            item.replaceChildren(equipmentPlate(offer, doc));
            label.textContent = armoryPlate(offer) ? 'Hardware family' : 'Equipment schematic';
          }, { once: true });
          video.addEventListener('canplay', () => {
            if (!preview.owns(token)) return;
            item.replaceChildren(video);
            label.textContent = 'In action';
            preview.ready(token, video);
          }, { once: true });
          video.src = clip;
        } else if (url) {
          item.appendChild(equipmentPlate(offer, doc));
          const image = make('img', ''); image.alt = ''; image.decoding = 'async';
          image.addEventListener('load', () => {
            if (preview.owns(token)) item.replaceChildren(image);
          }, { once: true });
          // The schematic remains visible if the image is slow or missing.
          image.src = url;
        } else item.appendChild(equipmentPlate(offer, doc));
        label.textContent = offer.kind === 'hull' ? 'Ship preview' : armoryPlate(offer) ? 'Hardware family' : 'Equipment schematic';
      }
      const status = offer.purchaseStatus;
      fitline.textContent = status === 'In spares' || (!offer.purchased && (offer.available || offer.borrowAvailable))
        ? lines.slot : '';
      fitline.hidden = !fitline.textContent;
      const price = Math.max(0, Number(offer.price) || 0);
      // Swarm's Bench says Scrap everywhere — the wallet, the price note and the buy word.
      const moneyWord = scrap ? 'Scrap' : 'cr';
      afterPurchase.textContent = offer.available && !offer.purchased && price > 0 && Number.isFinite(credits) && credits >= price
        ? `${(credits - price).toLocaleString('en-US')} ${moneyWord} left after purchase.` : '';
      afterPurchase.hidden = !afterPurchase.textContent;
      buy.disabled = !offer.available || !!offer.purchased || !armed;
      buy.setAttribute('aria-disabled', String(buy.disabled));
      const purchasedWord = status && status !== 'Fitted' ? status : 'Already fitted';
      buy.textContent = offer.purchased ? purchasedWord : !offer.available ? 'Unavailable' : !armed ? 'Select an item to prepare'
        : offer.startingEquipment ? 'Fit free'
          : `${offer.kind === 'hull' ? (Number.isInteger(offer._ownedIndex) ? 'Switch ship' : 'Buy & fly') : offer.kind === 'service' ? 'Purchase' : 'Install'} · ${price.toLocaleString('en-US')} ${moneyWord}`;
      buy.setAttribute('aria-label', buy.textContent.split(' · ')[0]);
      target.textContent = `${lines.name}${buy.textContent.includes(' · ') ? `, ${buy.textContent.split(' · ')[1]}` : ''}.`;
      refusal.textContent = offer.purchased
        ? status === 'In spares' ? '' : status === 'Purchased' ? 'Already purchased this visit.' : 'This item is part of your current build.'
        : !offer.available ? offer.unavailableReason || 'This offer cannot be fitted to the current build.'
          : '';
      crew?.scope(generation); crew?.inspect(offer); crew?.receipt(receipt);
    },
    pending(offer) { crew?.pending(offer); buy.disabled = true; buy.setAttribute('aria-disabled', 'true'); },
    setActive(value) { if (!disposed) { preview.setActive(value); crew?.setActive(value); } },
    dispose() {
      if (disposed) return;
      disposed = true; lastArt = null;
      preview.dispose();
      buy.removeEventListener('click', onPurchase);
      crew?.dispose();
    },
    buy,
  };
}
