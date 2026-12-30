// Crucible preparation is a presentation adapter, not another launch path. Existing controls are
// moved intact; their handlers, unlocks, share codes and seed validation remain the screen owner's.
import { COMBAT_LAB_STARTER_PACKAGES } from '../../data/combatLabSetups.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { FITTING_BY_ID } from '../../data/fittings.js';
import { catalogBlurbFor } from '../../data/swarmCatalog.js';
import { swarmStakeFor } from '../../data/swarmStakes.js';
import { gamepadGlyphForAction, getPromptDevice, onPromptControlsChanged } from '../bindings.js';
import { SWARM_BOSS_EVERY, SWARM_REFIT_EVERY } from '../../data/swarmMode.js';
import { applyWeaponsColdLoadout } from '../../systems/survivalMutators.js';
import { buildSlotList } from '../../data/rigShelves.js';
import { hullPosterUrl } from '../hullPosters.js';
import { swarmHullPoster } from '../swarmHullPoster.js';
import { setDoorThumbnail } from '../swarmDoorThumbnails.js';
import { equipmentSvg } from './equipmentGlyphs.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { BUILD_SIGILS, STAKE_MARKS, sigilSvg } from './buildSigils.js';
import { createHullRing } from './hullRing.js';
import { rollTo } from './text.js';
import { createSpring, reducedMotion } from './motion.js';
import { createSlotJig } from './slotJig.js';
import { openSwarmRig } from '../screens/rig.js';
import { ensureShipSheetStyles, shipSheetHtml } from '../ship/shipSheet.js';
import { injectCruciblePreparation } from './cruciblePreparationLayouts.js';
import { requestUiFrame } from '../uiFrameClock.js';
import { seatPlace } from '../placeBackdrop.js';
import { createDoorDemo } from './swarmDoorDemo.js';
import { injectPitDoorLayouts } from './pitDoorLayouts.js';

const modeName = rules => ({ swarm: 'Swarm', scored: 'Gauntlet', block: 'Foundry Block' })[rules] || 'Swarm';
const SLOT_SIZE_LABELS = { S: 'Small', M: 'Medium', L: 'Large' };

/** One hull of each starter, for the stat ring's fractions against the largest of them. */
const STARTER_HULLS = COMBAT_LAB_STARTER_PACKAGES
  .map(s => SHIP_BY_ID.get(s.hullId)).filter(Boolean);
const RING_MAX = {
  mass: Math.max(1, ...STARTER_HULLS.map(h => h.mass || 0)),
  energyCap: Math.max(1, ...STARTER_HULLS.map(h => h.energyCap || 0)),
  hull: Math.max(1, ...STARTER_HULLS.map(h => h.hull || 0)),
};
const ringFrac = (v, max) => Math.max(0.08, Math.min(1, (v || 0) / max));

/** Mass left, energy over the top, hull right — the chosen hull against the whole roster. */
function hullRingStats(hull) {
  const ghosts = key => STARTER_HULLS.filter(h => h.id !== hull.id).map(h => ringFrac(h[key], RING_MAX[key]));
  return [
    { name: 'Mass', unit: '', reading: String(hull.mass), frac: ringFrac(hull.mass, RING_MAX.mass), ghosts: ghosts('mass') },
    { name: 'Energy', unit: '', reading: String(hull.energyCap), frac: ringFrac(hull.energyCap, RING_MAX.energyCap), ghosts: ghosts('energyCap') },
    { name: 'Hull', unit: '', reading: String(hull.hull), frac: ringFrac(hull.hull, RING_MAX.hull), ghosts: ghosts('hull') },
  ];
}

const STARTERS = new Map(COMBAT_LAB_STARTER_PACKAGES.map(row => [row.id, row]));
function preparationHull(starterId) {
  const id = STARTERS.get(starterId)?.hullId
    || (String(starterId).startsWith('hull:') ? starterId.slice(5) : null);
  return SHIP_BY_ID.get(id);
}

/** Pure and shared by the preview and its tests; slot identity is the game's canonical identity. */
export function preparationLoadout(starterId, weeklyMutatorId = null) {
  const hull = preparationHull(starterId);
  if (!hull) return null;
  const starter = STARTERS.get(starterId);
  const entries = (starter?.loadout || []).map(s => ({ ...s }));
  const effective = weeklyMutatorId === 'weapons_cold' ? applyWeaponsColdLoadout(entries) : entries;
  const fit = new Map(effective.map(s => [s.slotIndex, s.defId]));
  return { hull, name: starter?.label || `${hull.name} · bare hull`, slots: buildSlotList(hull).map(slot => {
    const defId = fit.get(slot.index) || null;
    return { ...slot, defId, name: FITTING_BY_ID.get(defId)?.name || (defId ? defId : 'Empty') };
  }) };
}

export function createCruciblePreparation({ root, stage, title, foot, enter, read, onPreviewVisibility = () => {} } = {}) {
  const doc = root?.ownerDocument;
  // Minimal node test documents keep the pre-existing screen path rather than a half-built widget.
  if (!doc?.createElementNS || !root.querySelector || !stage?.replaceChildren) return null;
  injectCruciblePreparation(doc);
  root.classList.add('orr-preparation');
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag); n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const visibility = (node, visible) => {
    node.hidden = !visible;
    node.style.setProperty('display', visible ? '' : 'none', visible ? '' : 'important');
  };
  const settings = stage.querySelector('.sf-crd-settings');
  // Each step names its ONE decision up front: the door reads as "the fight, then the ship,
  // then the armory" instead of a wall of tile rows. Big choice first, small fittings last.
  const HEADS = [
    { label: 'Match setup', line: 'Pick your rules, difficulty and arena.' },
    { label: 'Starting ship', line: 'Choose a starting build. Builds on the same ship come with different equipment. You can change it next.' },
  ];
  const panels = ['encounter', 'ship'].map((id, i) => {
    const panel = make('section', 'orr-prep-panel');
    panel.id = `sf-prep-${id}`; panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `sf-prep-tab-${i}`);
    const head = make('div', 'orr-prep-panelhead');
    const instruction = make('p', 'orr-prep-panelhead-line', HEADS[i].line);
    head.append(make('h2', 'orr-prep-panelhead-step', HEADS[i].label), instruction);
    const list = make('ul', 'sf-crd-settings orr-prep-settings');
    panel.append(head, list); return { panel, list, instruction };
  });
  const challengesWrap = make('details', 'orr-prep-disclosure');
  challengesWrap.appendChild(make('summary', '', 'Challenges — weekly, ghosts'));
  const extras = make('details', 'orr-prep-disclosure');
  extras.appendChild(make('summary', '', 'Seed & records'));
  const extraRows = make('ul', 'sf-crd-settings orr-prep-settings');
  extras.appendChild(extraRows);
  const rows = [...settings.children];
  for (const row of rows) {
    // The Zone row rides the Encounter rail under Arena: the checkpoint pick is the ladder's
    // entry point — which part of the authored climb this run starts from — not a side door
    // like the seed field (SWARM-04).
    const first = row.matches('.sf-crd-row--mode,.sf-crd-row--stake,.sf-crd-row--arena,.sf-crd-row--zone');
    const second = row.matches('.sf-crd-row--hull,.sf-crd-row--modifiers');
    (first ? panels[0].list : second ? panels[1].list : extraRows).appendChild(row);
  }
  // Keep challenge modes available, but out of the first decision's primary rail.
  const challenges = make('ul', 'k-words k-words--row orr-prep-challenges');
  for (const button of panels[0].panel.querySelectorAll('.sf-crd-weekly,.sf-crd-ghost')) {
    challenges.appendChild(button.parentElement.tagName === 'LI' ? button.parentElement : button);
  }
  challengesWrap.appendChild(challenges);
  for (const child of [...stage.children]) if (child !== settings) extras.appendChild(child);
  stage.replaceChildren(panels[0].panel, panels[1].panel);
  panels[0].panel.append(challengesWrap, extras);
  const dailyReading = make('p', 'k-t-fine orr-prep-daily');
  panels[0].panel.insertBefore(dailyReading, panels[0].list);
  const bare = root.querySelector('.sf-crd-anyhull');
  if (bare) {
    const bareDisclosure = make('details', 'orr-prep-disclosure orr-prep-bare');
    bareDisclosure.appendChild(make('summary', '', 'All hulls'));
    bare.parentNode.insertBefore(bareDisclosure, bare); bareDisclosure.appendChild(bare);
  }

  const nav = make('nav', 'orr-prep-nav'); nav.setAttribute('aria-label', 'Swarm setup');
  const tablist = make('div', 'orr-prep-tabs'); tablist.setAttribute('role', 'tablist');
  const tabs = HEADS.map(({ label }, i) => {
    const tab = make('button', 'orr-prep-tab'); tab.id = `sf-prep-tab-${i}`;
    tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', panels[i].panel.id);
    tab.append(make('span', 'orr-prep-step', `0${i + 1}`), make('span', '', label));
    tab.addEventListener('click', () => show(i));
    tablist.appendChild(tab); return tab;
  });
  // The third step is not a tab yet, but its number sits in the same chip as the first two (it was plain
  // "03 Review equipment", so the stepper read two chips and one run of text). Only the label is ever
  // rewritten (update() below) — writing the whole element's text would flatten the chip again.
  const nextStep = make('span', 'orr-prep-nextstep');
  const nextStepLabel = make('span', '', 'Review equipment');
  nextStep.append(make('span', 'orr-prep-step', '03'), nextStepLabel);
  const summary = make('p', 'orr-prep-summary', '');
  const stakeNumbers = [];
  nav.append(tablist, nextStep, summary); root.insertBefore(nav, stage);
  tablist.addEventListener('keydown', e => {
    const current = tabs.indexOf(doc.activeElement);
    if (current < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1 - current;
    show(next); tabs[next].focus({ preventScroll: true });
  });

  const arenaHero = root.querySelector('.orr-door-hero');
  const attractHost = make('div', 'orr-cabinet-preview');
  attractHost.hidden = true;
  if (arenaHero) arenaHero.appendChild(attractHost);
  const shipHero = make('section', 'orr-prep-ship');
  shipHero.setAttribute('aria-label', 'Selected ship and starting equipment');
  const shipHead = make('header', 'orr-prep-shiphead');
  const name = make('h2', 'orr-prep-hullname', '');
  const subtitle = make('p', 'orr-prep-hullline', '');
  shipHead.append(make('p', 'orr-label', 'Your starting build'), name, subtitle);
  const visual = make('div', 'orr-prep-shipvisual');
  const img = make('img', 'orr-prep-shipart'); img.alt = ''; img.decoding = 'async';
  const fallback = equipmentSvg({ kind: 'hull' }, doc); fallback.classList.add('orr-prep-fallback');
  const jigHost = make('div', 'orr-prep-shipjig');
  let jig = null;
  const views = make('div', 'orr-prep-views'); views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'Ship view');
  const viewButtons = ['Ship', 'Equipment slots'].map((label, i) => {
    const b = make('button', 'orr-prep-view', label); b.addEventListener('click', () => showView(i));
    views.appendChild(b); return b;
  });
  visual.append(img, fallback, jigHost, views);
  img.addEventListener('error', () => { visibility(img, false); visibility(fallback, true); });
  // The weigh-in instrument: the chosen hull's numbers read AT the render, each filled against the
  // largest starter, the rest of the roster as ghost ticks. Redrawn when the render's box lands.
  let ring = null;
  img.addEventListener('load', () => ring?.layout());
  const manifest = make('div', 'orr-prep-manifest'); manifest.setAttribute('role', 'group');
  manifest.setAttribute('aria-label', 'Starting equipment. Select an item to see what it does and where it fits.');
  const fitNote = make('p', 'orr-prep-fitnote', ''); fitNote.setAttribute('role', 'status');
  shipHero.append(shipHead, visual, manifest, fitNote); root.insertBefore(shipHero, foot);
  const brief = make('div', 'orr-prep-brief');
  const purse = make('strong', 'orr-prep-purse', '');
  const purseN = make('span', 'orr-prep-purse-n', '');
  const purseUnit = make('span', 'orr-prep-purse-unit', '');
  purse.append(purseN, purseUnit);
  const cadence = make('p', 'orr-prep-cadence', '');
  brief.append(purse, cadence); if (arenaHero) arenaHero.appendChild(brief);

  const continueButton = make('button', 'k-word k-word--emph k-word--primary orr-prep-continue', 'Choose ship →');
  const enterLi = enter.parentNode;
  const nextLi = make('li', ''); nextLi.appendChild(continueButton); enterLi.parentNode.insertBefore(nextLi, enterLi);
  continueButton.addEventListener('click', () => { show(1); tabs[1].focus({ preventScroll: true }); });
  const hint = root.querySelector('.orr-door-hint');
  const roPool = [];
  let step = 0, view = 0, lastBuild = null, latest = null, lit = -1;
  function showView(next) {
    view = next;
    const url = latest && hullPosterUrl(latest.hull.id);
    visibility(img, view === 0 && !!url);
    visibility(fallback, view === 0 && !url);
    visibility(jigHost, view === 1);
    viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(view === i)));
    if (view === 1) paintJig();
  }
  function paintJig() {
    if (!latest) return;
    jig ??= createSlotJig({ host: jigHost });
    jig.show({ hullId: latest.hull.id, slots: latest.slots.map(s => s.type),
      filled: latest.slots.map(s => !!s.defId), target: lit,
      label: lit >= 0 ? `Hardpoint ${lit + 1}` : '', sub: latest.slots[lit]?.name || '',
      engraving: `${latest.hull.name} · ${latest.slots.filter(s => s.defId).length}/${latest.slots.length} fitted` });
  }
  function show(next) {
    step = next; root.dataset.prepStep = String(step);
    panels.forEach(({ panel }, i) => visibility(panel, i === step));
    tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === step)); tab.tabIndex = i === step ? 0 : -1; });
    if (arenaHero) visibility(arenaHero, step === 0);
    visibility(shipHero, step === 1); visibility(enterLi, step === 1); visibility(nextLi, step === 0);
    if (step === 1) prepareHullTiles();
    stage.scrollTop = 0;
    if (hint) hint.textContent = step === 0 ? 'Your ship comes next.' : 'This setup uses no Adventure credits.';
    update();
  }
  function update() {
    const state = read();
    panels[1].instruction.textContent = state.hullFirst
      ? 'Choose the ship you want to fly. Pick its equipment on the next screen.'
      : HEADS[1].line;
    visibility(dailyReading, state.daily && !!state.dailySnapshot);
    if (state.daily && state.dailySnapshot) dailyReading.textContent = `Daily challenge · ${state.dailySnapshot.dateKey} UTC`;
    onPreviewVisibility(step === 0 && state.ruleset === 'swarm');
    const stake = swarmStakeFor(state.daily ? 'contender' : state.stake);
    const isSwarm = state.ruleset === 'swarm';
    const startsAtZero = isSwarm && state.zeroScrapOpening === true;
    const purse = startsAtZero ? 0 : stake.purse;
    for (const { node, credits } of stakeNumbers) {
      // A zero-Scrap opening has no purse to headline: the tile shows the line only when there is one.
      node.hidden = startsAtZero;
      node.textContent = startsAtZero ? '' : `${credits.toLocaleString('en-US')} Scrap`;
    }
    const hull = preparationHull(state.starterId);
    if (!hull) return;
    // The run at a glance, always on screen: where, what, and what it costs. A pick that never
    // lands (a locked hull, a denied tile) reads here immediately — the summary is the receipt.
    const purseBits = startsAtZero ? ' · 0 Scrap to start'
      : isSwarm ? ` · ${purse.toLocaleString('en-US')} Scrap to spend` : '';
    summary.textContent = `${state.daily ? 'Daily · ' : ''}${modeName(state.ruleset)} · ${state.arenaLabel || 'Arena'} · ${hull.name}${purseBits}${state.plainShip ? ' · Plain ship. No upgrades.' : ''}`;
    nextStepLabel.textContent = isSwarm ? 'Review equipment' : 'Launch';
    if (isSwarm) enter.textContent = 'Review equipment →';
    // The purse is a mechanical counter: it rolls to the new stake and settles. Non-swarm terms
    // have no number to roll, so they arrive as plain readings.
    const canRoll = typeof globalThis.document?.createElement === 'function';
    if (isSwarm) { purseUnit.textContent = 'Scrap'; if (canRoll) rollTo(purseN, purse); else purseN.textContent = purse.toLocaleString('en-US'); }
    else {
      purseUnit.textContent = state.ruleset === 'scored' ? 'waves' : state.ruleset === 'block' ? 'waves' : 'champions';
      purseN.textContent = state.ruleset === 'scored' ? '30' : state.ruleset === 'block' ? '10' : '5';
    }
    cadence.textContent = isSwarm
      ? `Buy guns and upgrades at lit pads.\nBoss every ${SWARM_BOSS_EVERY} rounds · Refit every ${SWARM_REFIT_EVERY}`
      : 'Your starter kit is ready before launch.';
    // The first step needs the summary, not the ship instrument or fittings.
    if (step !== 1) return;
    const buildKey = `${state.starterId}:${state.weeklyMutatorId || ''}:${state.ruleset}:${state.hullFirst}`;
    if (lastBuild !== buildKey) {
      const loadout = preparationLoadout(state.starterId, state.weeklyMutatorId);
      latest = loadout;
      lastBuild = buildKey; lit = -1;
      name.textContent = loadout.hull.name;
      subtitle.textContent = state.hullFirst
        ? `${loadout.slots.length} equipment slots`
        : `${loadout.name} · ${loadout.slots.filter(s => s.defId).length} of ${loadout.slots.length} equipment slots filled`;
      const url = hullPosterUrl(loadout.hull.id);
      if (url) img.src = url; else img.removeAttribute('src');
      ring ??= createHullRing({ host: visual, anchor: img });
      ring.paint(hullRingStats(loadout.hull));
      manifest.replaceChildren();
      let fitIndex = 0;
      for (const slot of loadout.slots) {
        const b = make('button', 'orr-prep-fitting'); b.dataset.slotIndex = String(slot.index);
        b.setAttribute('aria-pressed', 'false');
        b.style.setProperty('--i', String(fitIndex));
        fitIndex += 1;
        const thumb = slot.defId
          ? itemThumbElement({ defId: slot.defId, slotSize: slot.size }, { size: 'md' }, doc)
          : equipmentSvg({ defId: slot.type }, doc);
        if (thumb) b.appendChild(thumb);
        const size = SLOT_SIZE_LABELS[slot.size] || slot.size;
        const mount = [size, slot.type].filter(Boolean).join(' ');
        const label = `Slot ${slot.index + 1} · ${mount}`;
        const text = make('span', ''); text.append(make('small', '', label), make('strong', '', slot.name));
        b.appendChild(text); if (!slot.defId) b.classList.add('is-empty');
        b.addEventListener('click', () => {
          lit = slot.index; showView(1);
          for (const sibling of manifest.children) sibling.setAttribute('aria-pressed', String(sibling === b));
          const description = catalogBlurbFor(FITTING_BY_ID.get(slot.defId));
          fitNote.textContent = [label, slot.name, description].filter(Boolean).join(' · ');
        });
        manifest.appendChild(b);
      }
      fitNote.textContent = state.hullFirst ? 'Select a slot to see what fits there.'
        : isSwarm ? 'Select an item to see what it does. You can fly with this equipment as-is.' : 'This is the equipment you take into the arena.';
      showView(view);
      // The weigh-in: the render rises and settles, the name snaps, the manifest staggers in.
      shipHero.classList.remove('is-arriving');
      if (typeof requestAnimationFrame === 'function') {
        requestUiFrame(() => shipHero.classList.add('is-arriving'));
      } else shipHero.classList.add('is-arriving');
    } else if (view === 1) paintJig();
    if (placeHand) placeHand();
  }
  // Character-select faces: one authored sigil per build (seven of the ten starters share two
  // hulls, so a hull render cannot be their face) with the hull it rides as the sub-line.
  const preparedTiles = new WeakSet();
  function prepareHullTiles() {
    for (const b of root.querySelectorAll('.sf-crd-hull')) {
      if (preparedTiles.has(b)) continue;
      preparedTiles.add(b);
      const kit = preparationLoadout(b.dataset.starterId);
      const art = b.querySelector('.fh-tile-art');
      if (!kit || !art) continue;
      if (b.dataset.starterId.startsWith('hull:')) {
        const image = hullPosterUrl(kit.hull.id, 'top');
        if (image) {
          const thumb = make('img', ''); thumb.src = image; thumb.alt = ''; thumb.loading = 'lazy';
          art.replaceChildren(thumb);
        }
        b.appendChild(make('span', 'orr-prep-hullsub', `${kit.slots.length} equipment slots`));
        continue;
      }
      if (b.dataset.locked === '1') b.appendChild(make('span', 'orr-prep-locknote', b.dataset.earn || 'Locked'));
      const fitted = kit.slots.filter(s => s.defId).length;
      b.appendChild(make('span', 'orr-prep-hullsub', `${kit.hull.name} · ${fitted}/${kit.slots.length} fitted`));
      const sigil = sigilSvg(BUILD_SIGILS, b.dataset.starterId, doc) || equipmentSvg({ kind: 'hull' }, doc);
      const hullThumb = itemThumbElement({ hullId: kit.hull.id, kind: 'hull', hullView: 'hero' }, { size: 'sm', className: 'orr-prep-hullbadge', showPips: false }, doc);
      if (sigil && hullThumb) art.replaceChildren(sigil, hullThumb);
      else if (sigil) art.replaceChildren(sigil);
    }
  }
  const delta = (ratio, unit) => {
    const amount = Math.round((ratio - 1) * 100);
    if (!amount) return unit === 'ships' ? 'Regular waves' : 'Full Scrap';
    return (amount > 0 ? '+' : '−') + Math.abs(amount) + '% ' + unit;
  };
  // The stake's mark: a service ladder of chevrons, lit when its run is the chosen contract.
  for (const b of root.querySelectorAll('.sf-crd-stake')) {
    const stake = swarmStakeFor(b.dataset.stakeId);
    const art = b.querySelector('.fh-tile-art');
    const markSvg = sigilSvg(STAKE_MARKS, b.dataset.stakeId, doc, 'orr-sigil orr-prep-stake-mark');
    if (art && markSvg) art.replaceChildren(markSvg);
    const number = make('span', 'orr-prep-stake-number');
    stakeNumbers.push({ node: number, credits: stake.purse });
    b.append(number,
      make('span', 'orr-prep-stake-pressure', delta(stake.pressure, 'ships')),
      make('span', 'orr-prep-stake-yield', delta(stake.earn, 'Scrap')));
  }
  for (const b of root.querySelectorAll('.sf-crd-mode,.sf-crd-block')) {
    const art = b.querySelector('.fh-tile-art');
    if (art) art.replaceChildren(equipmentSvg({ ruleset: b.dataset.ruleset || 'block' }, doc));
  }
  // The Hand (ORRERY §4 #2): one amber marker riding the roster's rail, swinging to whichever
  // build is the choice. It is the screen's one warm pointer; everything else stays bone.
  let placeHand = null;
  const hullsList = root.querySelector('.sf-crd-hulls');
  if (hullsList && typeof doc.createElementNS === 'function') {
    const ns = 'http://www.w3.org/2000/svg';
    const hand = make('span', 'orr-prep-hand'); hand.setAttribute('aria-hidden', 'true');
    const handSvg = doc.createElementNS(ns, 'svg');
    for (const [attr, value] of Object.entries({ viewBox: '0 0 18 22', 'aria-hidden': 'true', focusable: 'false' })) {
      handSvg.setAttribute(attr, value);
    }
    const blade = doc.createElementNS(ns, 'path');
    blade.setAttribute('d', 'M1 11H9 M9 4.5 16 11 9 17.5');
    handSvg.appendChild(blade); hand.appendChild(handSvg);
    const rail = hullsList.parentElement;
    if (rail) rail.appendChild(hand);
    const handSpring = createSpring({
      value: 0, preset: 'swing',
      onUpdate: v => { hand.style.transform = `translateY(${Math.round(v * 10) / 10}px)`; },
    });
    placeHand = () => {
      if (step !== 1) return;
      const on = hullsList.querySelector('.orr-tile[aria-pressed="true"]');
      if (!on) return;
      // offsetTop is relative to the nearest positioned ancestor; keep the answer inside the rail.
      const top = on.offsetTop + on.offsetHeight / 2 - 11;
      handSpring.set(Math.max(0, top));
    };
    if (typeof ResizeObserver === 'function') {
      const handRo = new ResizeObserver(placeHand);
      handRo.observe(hullsList);
      roPool.push(handRo);
    }
  }
  show(0);
  return { update, attractHost: arenaHero ? attractHost : null, show,
    get previewVisible() { return step === 0 && read().ruleset === 'swarm'; },
    focus() { tabs[step].focus({ preventScroll: true }); },
    dispose() { onPreviewVisibility(false); jig?.dispose(); ring?.dispose(); for (const ro of roPool) ro.disconnect(); } };
}

// One produced hull stands on the cradle. The rack carries every choice, in roster order.
function createSwarmShipStage({ doc, spec } = {}) {
  if (!doc || typeof doc.createElement !== 'function' || !spec || !Array.isArray(spec.starters) || !spec.starters.length) return null;
  ensureShipSheetStyles(doc);
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const section = make('section', 'sf-play-ship');
  section.setAttribute('aria-label', 'Choose your ship');
  const yard = make('div', 'sf-play-ship__yard');
  // Keep the launch presenter's source and bounds on the selected poster.
  const hero = make('div', 'sf-play-ship__hero orr-yard__model');
  const poster = make('img');
  poster.alt = '';
  hero.appendChild(poster);
  yard.appendChild(hero);
  const demo = createDoorDemo(yard);
  const row = make('ul', 'sf-play-ship__names');
  row.setAttribute('aria-label', 'Ship');
  row.dataset.count = String(spec.starters.length);
  row.style.setProperty('--hull-columns', String(spec.starters.length > 5
    ? Math.ceil(spec.starters.length / 2) : spec.starters.length));
  const buttons = [];
  for (const starter of spec.starters) {
    const li = make('li');
    const b = make('button', 'k-word');
    b.dataset.action = `starter:${starter.starterId}`;
    b.dataset.starterId = starter.starterId;
    b.dataset.hull = starter.shipId;
    b.setAttribute('aria-pressed', 'false');
    const picture = make('img');
    picture.alt = '';
    setDoorThumbnail(picture, starter.art || hullPosterUrl(starter.shipId, 'hero'));
    b.append(picture, make('span', 'k-word__label', starter.name));
    b.addEventListener('click', () => {
      if (spec.chosen && spec.chosen() === starter.starterId) { spec.rechoose?.(starter.starterId); return; }
      if (spec.choose) spec.choose(starter.starterId);
      if (typeof spec.onChange === 'function') spec.onChange();
    });
    li.appendChild(b);
    row.appendChild(li);
    buttons.push(b);
  }

  const sheet = make('div', 'sf-play-ship__sheet');
  const sheetBody = make('div', 'sf-play-ship__sheet-body');
  const exotic = make('div', 'sf-play-ship__exotic');
  sheet.append(sheetBody, exotic);
  section.append(yard, row, sheet);
  let disposed = false;

  function paintExotic(goal) {
    exotic.textContent = '';
    if (!goal) { exotic.hidden = true; return; }
    exotic.hidden = false;
    const outline = make('img', 'sf-play-ship__outline');
    outline.alt = '';
    outline.src = hullPosterUrl(goal.hullId, 'hero');
    exotic.append(outline, make('p', 'sf-play-ship__exotic-name', goal.name),
      make('p', 'sf-play-ship__exotic-line', goal.earnText));
  }

  function update() {
    if (disposed) return;
    const chosenId = typeof spec.chosen === 'function' ? spec.chosen() : null;
    const chosen = spec.starters.find((starter) => starter.starterId === chosenId) || spec.starters[0];
    section.dataset.chosen = chosen.starterId;
    const gun = spec.gun?.();
    demo.select(chosen.shipId, gun);
    const src = gun ? swarmHullPoster(chosen.shipId, gun) : chosen.art || hullPosterUrl(chosen.shipId);
    if (src && poster.src !== src) poster.src = src;
    for (const b of buttons) {
      const selected = b.dataset.starterId === chosen.starterId;
      b.setAttribute('aria-pressed', String(selected));
      const thumbnail = b.firstElementChild;
      if (thumbnail && (selected || thumbnail.dataset.parked)) {
        setDoorThumbnail(thumbnail, selected ? src : thumbnail.dataset.parked);
        delete thumbnail.dataset.parked;
      }
    }
    const liveSheet = typeof spec.sheetFor === 'function' ? spec.sheetFor(chosen.starterId) : chosen.sheet;
    // TRAITS-UI-1 continue #2: the rack compares hulls, so every offered sheet is read at the
    // same gun and the six bars are drawn on one band spanning them. The sheets are the same
    // `shipStatSheet()` output the run flies; only the presentation scale moves.
    const comparison = spec.starters
      .map((starter) => (typeof spec.sheetFor === 'function' ? spec.sheetFor(starter.starterId) : starter.sheet))
      .filter(Boolean);
    const sheetHtml = liveSheet ? shipSheetHtml(liveSheet, {
      compact: true,
      comparison,
      verdict: chosen.summary || '',
    }) : '';
    sheetBody.innerHTML = sheetHtml;
  }

  row.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const count = spec.starters.length;
    if (count < 2) return;
    const here = Math.max(0, spec.starters.findIndex((starter) => starter.starterId === (typeof spec.chosen === 'function' ? spec.chosen() : null)));
    const next = spec.starters[(here + (event.key === 'ArrowRight' ? 1 : -1) + count) % count];
    if (!next) return;
    event.preventDefault(); event.stopPropagation();
    if (spec.choose) spec.choose(next.starterId);
    if (typeof spec.onChange === 'function') spec.onChange();
    const target = buttons.find((b) => b.dataset.starterId === next.starterId);
    if (target && typeof target.focus === 'function') target.focus();
  });

  paintExotic(spec.exotic);
  update();
  return {
    el: section,
    update,
    paintExotic,
    setActive: demo.setActive,
    releasePictures() {
      demo.releasePictures();
      // The cached door refreshes the profile and repaints this poster on entry.
      poster.removeAttribute('src');
      for (const button of buttons) {
        const img = button.firstElementChild;
        if (img?.src && !img.srcset) { // large one-gun photograph
          img.dataset.parked = img.src;
          img.removeAttribute('src');
        }
      }
    },
    freezeDemo: demo.freeze,
    chosenButton() { return buttons.find((b) => b.getAttribute('aria-pressed') === 'true') || buttons[0] || null; },
    dispose() {
      if (disposed) return;
      disposed = true;
      demo.dispose();
      section.remove();
    },
  };
}

/**
 * THE SWARM FRONT (04_SWARM.md §7): the screen a player meets. The painted bay, one big PLAY,
 * the ship rack with its six traits, and the remembered picks — the room, the difficulty and the
 * starting gun. Everything else the door can do (the other modes, the Daily, challenges, seeds,
 * records) stays whole behind one More, which hands over to the full setup this module already
 * composes.
 *
 * Each pick is a roving radio group: Left/Right (keyboard or pad) step it and wrap, the chevrons
 * step it for a mouse or a thumb, and only the chosen option is drawn. Up/Down walk between the
 * ship, the picks and PLAY. Enter is PLAY anywhere on the front (the screen's onKey owns it); Esc
 * leaves. The screen owns every value and the launch: this module draws and reports.
 *
 * A first visit starts with Launch focused. The secondary action opens the rack in place.
 */
export function createSwarmPlayFront({
  root, picks = [], pitch = '', onPlay = () => {}, onPractice = null, onMore = () => {}, onBack = () => {},
  resume = null, ship = null, first = () => false, onChooseShip = null, onMoreIntent = null, upgrades = null,
} = {}) {
  const doc = root?.ownerDocument;
  if (!doc?.createElementNS || !root.querySelector) return null;
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const chevron = (dir) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', dir < 0 ? 'M10 3 5 8l5 5' : 'M6 3l5 5-5 5');
    svg.appendChild(path);
    return svg;
  };
  const front = make('section', 'sf-play');
  front.setAttribute('aria-labelledby', 'sf-play-title');
  const panel = make('div', 'sf-play__panel');
  const kicker = make('p', 'sf-play__kicker', 'Madame Kiln presents');
  const title = make('h1', 'sf-play__title', 'Swarm'); title.id = 'sf-play-title';
  const lede = make('p', 'sf-play__pitch', pitch);
  const list = make('div', 'sf-play__picks');
  panel.append(kicker, title, lede, list);
  let shipStage = null;
  let active = false;
  let rig = null;
  let trigger = null;
  function closeRig(restore = true) {
    if (!rig) return;
    rig.dispose();
    rig = null;
    for (const child of front.children) child.inert = false;
    shipStage?.setActive(active && restore);
    // The gun may have changed while the Rig was open, so the button that opened it can be gone:
    // hand focus to the row's chosen option as it stands now.
    if (restore) trigger?.buttons.find(b => !b.hidden)?.focus?.({ preventScroll: true });
    trigger = null;
  }
  function showRig(row) {
    if (rig) return;
    const { spec } = row;
    const children = Array.from(front.children);
    rig = openSwarmRig({
      host: front, rig: spec.rig(), guns: spec.options(), value: spec.value(),
      choose: id => { const result = spec.choose(id); paint(); return result; },
      close: () => closeRig(),
    });
    if (!rig) return;
    for (const child of children) child.inert = true;
    shipStage?.setActive(false);
    trigger = row;
  }

  const rows = [];
  for (const spec of picks) {
    const group = make('div', `sf-play-pick${spec.sub ? ' sf-play-pick--sub' : ''}`);
    group.setAttribute('role', 'radiogroup');
    group.dataset.pick = spec.id;
    const label = make('span', 'sf-play-pick__label', spec.label);
    label.id = `sf-play-pick-${spec.id}`;
    group.setAttribute('aria-labelledby', label.id);
    const prev = make('button', 'sf-play-pick__step'); prev.tabIndex = -1; prev.appendChild(chevron(-1));
    prev.setAttribute('aria-label', `Previous ${spec.label.toLowerCase()}`);
    const next = make('button', 'sf-play-pick__step'); next.tabIndex = -1; next.appendChild(chevron(1));
    next.setAttribute('aria-label', `Next ${spec.label.toLowerCase()}`);
    const face = make('div', 'sf-play-pick__face');
    const thumb = make('img', 'sf-play-pick__thumb'); thumb.alt = ''; thumb.decoding = 'async'; thumb.hidden = true;
    const opts = make('div', 'sf-play-pick__opts');
    face.append(thumb, opts);
    const line = make('p', 'sf-play-pick__line', '');
    group.append(label, prev, face, next, line);
    list.appendChild(group);
    const row = { spec, group, opts, line, thumb, prev, next, buttons: [] };
    const step = (delta, focus) => {
      const options = spec.options();
      if (!options.length) return;
      const here = Math.max(0, options.findIndex((o) => o.value === spec.value()));
      const target = options[(here + delta + options.length) % options.length];
      if (!target || target.value === spec.value()) return;
      spec.choose(target.value);
      paint();
      if (focus) row.buttons.find((b) => b.dataset.value === String(target.value))?.focus({ preventScroll: true });
    };
    row.step = step;
    prev.addEventListener('click', () => step(-1, false));
    next.addEventListener('click', () => step(1, false));
    group.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault(); event.stopPropagation();
      step(event.key === 'ArrowRight' ? 1 : -1, true);
    });
    rows.push(row);
  }

  const go = make('button', 'sf-play__go');
  const playKey = make('span', 'sf-play__key', 'Enter');
  go.append(make('span', 'sf-play__go-word', 'Launch round 1'), playKey);
  go.setAttribute('aria-label', 'Launch round 1');
  go.addEventListener('click', () => onPlay());
  const alt = make('div', 'sf-play__alt');
  const more = make('button', 'sf-play__quiet sf-play__more');
  more.appendChild(make('span', 'sf-play__quiet-word', 'More'));
  more.setAttribute('aria-label', 'More: Foundry Block, Daily, challenges, seeds and records');
  if (onMoreIntent) {
    more.addEventListener('pointerenter', onMoreIntent);
    more.addEventListener('focus', onMoreIntent);
  }
  more.addEventListener('click', () => onMore());
  alt.appendChild(more);
  const afterFirstRun = [list, more];
  // One key holds the pilot's Scrap. It opens the five upgrades in place of the picks, so the ship
  // stays in view and Launch stays under them.
  let board = null;
  const upgradeKey = make('button', 'sf-play__quiet sf-play__upgrades');
  const upgradeWord = make('span', 'sf-play__quiet-word', 'Upgrades');
  const upgradeTotal = make('span', 'sf-play__scrap');
  upgradeKey.append(upgradeWord, upgradeTotal);
  upgradeKey.addEventListener('click', () => (board ? closeUpgrades() : openUpgrades()));
  if (upgrades) { alt.appendChild(upgradeKey); afterFirstRun.push(upgradeKey); }
  function paintUpgradeKey() {
    if (!upgrades) return;
    const total = upgrades.total().toLocaleString('en-US');
    upgradeWord.textContent = board ? 'Close upgrades' : 'Upgrades';
    upgradeTotal.textContent = board ? '' : total;
    upgradeKey.dataset.ready = String(!board && upgrades.ready());
    upgradeKey.setAttribute('aria-expanded', String(!!board));
    upgradeKey.setAttribute('aria-label', board ? 'Close upgrades' : `Upgrades. You have ${total} Scrap.`);
  }
  function openUpgrades() {
    if (board || firstDoor) return;
    board = upgrades.board(() => { paintUpgradeKey(); go.focus({ preventScroll: true }); });
    panel.insertBefore(board.el, list.nextSibling);
    list.hidden = true;
    paintUpgradeKey();
    board.lead?.focus({ preventScroll: true });
  }
  function closeUpgrades(restore = true) {
    if (!board) return false;
    board.dispose();
    panel.removeChild(board.el);
    board = null;
    list.hidden = firstDoor;
    paintUpgradeKey();
    if (restore) upgradeKey.focus({ preventScroll: true });
    return true;
  }
  if (onPractice) {
    const practice = make('button', 'sf-play__quiet sf-play__practice');
    practice.appendChild(make('span', 'sf-play__quiet-word', 'Practice'));
    practice.addEventListener('click', onPractice);
    alt.appendChild(practice);
    afterFirstRun.push(practice);
  }
  const chooseShip = make('button', 'sf-play__quiet sf-play__choose');
  chooseShip.appendChild(make('span', 'sf-play__quiet-word', 'Choose ship & gun'));
  chooseShip.addEventListener('click', () => {
    if (!firstDoor || !onChooseShip) return;
    onChooseShip();
    paint();
    shipStage?.chosenButton()?.focus();
  });
  alt.appendChild(chooseShip);
  const leave = make('button', 'sf-play__quiet sf-play__back');
  const backKey = make('span', 'sf-play__key sf-play__key--quiet', 'Esc');
  leave.append(make('span', 'sf-play__quiet-word', 'Back'), backKey);
  leave.addEventListener('click', () => onBack());
  alt.appendChild(leave);
  const resumeButton = make('button', 'sf-play__quiet sf-play__resume');
  const resumeLabel = make('span', 'sf-play__quiet-word');
  resumeButton.appendChild(resumeLabel);
  resumeButton.addEventListener('click', () => resume?.onClick());
  function paintResume(offer) {
    resume = offer;
    if (!offer) {
      const focused = doc.activeElement === resumeButton;
      if (resumeButton.parentNode) alt.removeChild(resumeButton);
      if (focused) go.focus({ preventScroll: true });
      return;
    }
    resumeLabel.textContent = offer.label;
    resumeButton.title = offer.title || '';
    if (!resumeButton.parentNode) alt.insertBefore(resumeButton, more.nextSibling);
  }
  paintResume(resume);
  panel.append(go, alt);
  // Only the key caps change when the player switches devices.
  function refreshControls() {
    const device = getPromptDevice(), pad = device === 'gamepad', touch = device === 'touch';
    playKey.textContent = pad ? gamepadGlyphForAction('accept') : touch ? '' : 'Enter';
    playKey.hidden = touch;
    backKey.textContent = pad ? gamepadGlyphForAction('cancel') : touch ? '' : 'Esc';
    backKey.hidden = touch;
  }
  refreshControls();
  const offControls = onPromptControlsChanged(refreshControls);
  front.appendChild(panel);
  root.appendChild(front);
  injectPitDoorLayouts(doc);
  front.dataset.stage = 'bay';
  const place = seatPlace(front, 'pit-bay');

  // Up/Down walk the front's stops: the chosen ship, each pick's chosen option, PLAY, then the
  // quiet keys. Only what is drawn is a stop.
  let firstDoor = false;
  const stops = () => [...(shipStage && !firstDoor ? [shipStage.chosenButton()] : []),
    ...(board ? board.buttons : firstDoor ? [] : rows.filter((r) => !r.group.hidden)
      .map((r) => r.buttons.find((b) => b.getAttribute('aria-checked') === 'true'))), go,
    ...[...alt.querySelectorAll('button')].filter((b) => !b.hidden)].filter(Boolean);
  front.addEventListener('keydown', (event) => {
    // Let each native button own its action. In particular Enter on a selector must
    // change that selection, not launch an unreviewed run.
    if (event.key === 'Enter') {
      if (event.repeat) event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const list = stops();
    const here = list.indexOf(doc.activeElement);
    if (here < 0) return;
    const target = list[Math.max(0, Math.min(list.length - 1, here + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (!target || target === doc.activeElement) return;
    event.preventDefault(); event.stopPropagation();
    target.focus();
  });

  function paint() {
    for (const row of rows) {
      const options = row.spec.options();
      const value = row.spec.value();
      const known = new Map(row.buttons.map((b) => [b.dataset.value, b]));
      const keep = [];
      for (const option of options) {
        let b = known.get(String(option.value));
        if (!b) {
          b = make('button', 'sf-play-pick__opt');
          b.setAttribute('role', 'radio');
          b.dataset.value = String(option.value);
          // The gun's arrows quick-fit an adjacent starter. Its face opens the physical Rig.
          b.addEventListener('click', () => row.spec.rig ? showRig(row) : row.step(1, true));
        }
        b.textContent = option.name;
        if (row.spec.rig) {
          row.group.querySelector('.sf-play-pick__label').textContent = 'Open Rig';
          b.dataset.openRig = 'swarm';
          b.setAttribute('aria-haspopup', 'dialog');
          b.setAttribute('aria-label', 'Open Rig · ' + option.name + ' · Pilot and gun');
        }
        const on = option.value === value;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        b.hidden = !on;
        if (option.line) b.setAttribute('aria-description', option.line); else b.removeAttribute('aria-description');
        keep.push(b);
      }
      // Re-seating a focused option would drop focus; only rebuild when the set really changed.
      const same = keep.length === row.opts.children.length && keep.every((b, i) => row.opts.children[i] === b);
      if (!same) row.opts.replaceChildren(...keep);
      row.buttons = keep;
      const chosen = options.find((o) => o.value === value) || options[0] || null;
      row.line.textContent = chosen?.line || '';
      if (chosen?.art) { row.thumb.src = chosen.art; row.thumb.hidden = false; } else { row.thumb.hidden = true; row.thumb.removeAttribute('src'); }
      // A pick with nothing to choose between is not drawn.
      row.group.hidden = options.length < 2;
    }
    if (shipStage) shipStage.update();
    paintFirst();
  }

  /** Keep the first launch simple while making the ship and gun available immediately. */
  function paintFirst() {
    firstDoor = !!first();
    front.dataset.first = String(firstDoor);
    chooseShip.hidden = !firstDoor || !shipStage || !onChooseShip;
    if (firstDoor) closeUpgrades(false);
    for (const node of afterFirstRun) { node.hidden = firstDoor || (node === list && !!board); node.inert = firstDoor; }
    paintUpgradeKey();
    // The open Rig holds everything behind it inert; a repaint under it must not let the ring go.
    if (shipStage) shipStage.el.inert = firstDoor || !!rig;
  }

  function mountShips(starters, exotic) {
    shipStage?.dispose();
    shipStage = createSwarmShipStage({
      doc,
      spec: {
        starters, exotic,
        chosen: ship.chosen,
        choose: ship.choose,
        rechoose: ship.rechoose,
        sheetFor: ship.sheetFor,
        gun: picks.find(pick => pick.id === 'gun')?.value,
        onChange: paint,
      },
    });
    if (shipStage) {
      front.insertBefore(shipStage.el, panel);
      shipStage.setActive(active && !rig);
    }
  }
  if (ship) mountShips(ship.starters || [], ship.exotic || null);
  paint();
  return {
    el: front,
    play: go,
    update: paint,
    refreshProfile({ resume, exotic, starters }) {
      paintResume(resume);
      if (ship && starters && (starters.length !== ship.starters.length
          || starters.some((row, i) => row.shipId !== ship.starters[i].shipId))) {
        ship.starters = starters;
        mountShips(starters, exotic);
        paint();
      } else shipStage?.paintExotic(exotic);
    },
    // Launch takes focus on arrival and when More returns, so the first Enter launches round 1;
    // Up reaches the ship and the picks, and each selector keeps its native Enter.
    focus(pick) {
      const target = firstDoor ? null : pick === 'ship' ? shipStage?.chosenButton()
        : pick && rows.find(r => r.spec.id === pick && !r.group.hidden)?.buttons.find(b => !b.hidden);
      (target || go).focus?.({ preventScroll: !target });
    },
    freezeDemo(seconds) { shipStage?.freezeDemo(seconds); },
    releasePictures() { shipStage?.releasePictures(); },
    setLaunching(value) { shipStage?.setActive(active && !rig && !value); },
    get rigOpen() { return !!rig; },
    closeRig,
    closeUpgrades,
    setActive(value) {
      active = !!value;
      // A closed door holds no picture: the bay goes once the door has faded, and is hung again on return.
      if (value) place?.show(); else { closeRig(false); closeUpgrades(false); place?.hide(); }
      shipStage?.setActive(active && !rig);
    },
    dispose() {
      closeRig(false);
      board?.dispose();
      offControls();
      place?.dispose();
      shipStage?.dispose?.();
      shipStage = null;
      front.remove();
    },
  };
}
