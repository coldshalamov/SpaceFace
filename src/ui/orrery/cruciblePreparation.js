// Crucible preparation is a presentation adapter, not another launch path. Existing controls are
// moved intact; their handlers, unlocks, share codes and seed validation remain the screen owner's.
import { COMBAT_LAB_STARTER_PACKAGES } from '../../data/combatLabSetups.js';
import { SHIPS } from '../../data/ships.js';
import { WEAPONS } from '../../data/weapons.js';
import { MODULES } from '../../data/modules.js';
import { catalogBlurbFor } from '../../data/swarmCatalog.js';
import { swarmStakeFor, swarmStakeYield } from '../../data/swarmStakes.js';
import { gamepadGlyphForAction, getPromptDevice, onPromptControlsChanged } from '../bindings.js';
import { SWARM_BOSS_EVERY, SWARM_REFIT_EVERY } from '../../data/swarmMode.js';
import { applyWeaponsColdLoadout } from '../../systems/survivalMutators.js';
import { buildSlotList } from '../../systems/ships.js';
import { hullPosterUrl } from '../hullPosters.js';
import { equipmentSvg } from './equipmentGlyphs.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { BUILD_SIGILS, STAKE_MARKS, sigilSvg } from './buildSigils.js';
import { createHullRing } from './hullRing.js';
import { rollTo } from './text.js';
import { createSpring, reducedMotion } from './motion.js';
import { createSlotJig } from './slotJig.js';
import { openSwarmRig } from '../screens/rig.js';
import { createYardCarousel } from './yardCarousel.js';
import { injectOrreryTurntableStyles } from './stopDial.js';
import { ensureShipSheetStyles, shipSheetHtml } from '../ship/shipSheet.js';
import { injectCruciblePreparation } from './cruciblePreparationLayouts.js';
import { requestUiFrame } from '../uiFrameClock.js';
import { mountPlace } from '../placeBackdrop.js';
import { injectPitDoorLayouts } from './pitDoorLayouts.js';

const defs = new Map([...WEAPONS, ...MODULES].map(d => [d.id, d]));
const modeName = rules => ({ swarm: 'Swarm', scored: 'Gauntlet', block: 'Foundry Block' })[rules] || 'Swarm';
const SLOT_SIZE_LABELS = { S: 'Small', M: 'Medium', L: 'Large' };

/** One hull of each starter, for the stat ring's fractions against the largest of them. */
const STARTER_HULLS = COMBAT_LAB_STARTER_PACKAGES
  .map(s => SHIPS.find(h => h.id === s.hullId)).filter(Boolean);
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

/** Pure and shared by the preview and its tests; slot identity is the game's canonical identity. */
export function preparationLoadout(starterId, weeklyMutatorId = null) {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find(s => s.id === starterId);
  const hullId = starter?.hullId || (String(starterId).startsWith('hull:') ? starterId.slice(5) : null);
  const hull = SHIPS.find(s => s.id === hullId);
  if (!hull) return null;
  const entries = (starter?.loadout || []).map(s => ({ ...s }));
  const effective = weeklyMutatorId === 'weapons_cold' ? applyWeaponsColdLoadout(entries) : entries;
  const fit = new Map(effective.map(s => [s.slotIndex, s.defId]));
  return { hull, name: starter?.label || `${hull.name} · bare hull`, slots: buildSlotList(hull).map(slot => {
    const defId = fit.get(slot.index) || null;
    return { ...slot, defId, name: defs.get(defId)?.name || (defId ? defId : 'Empty') };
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
    { label: 'Match setup', line: 'Choose how to play, how hard it is, and where you fight.' },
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
  extras.appendChild(make('summary', '', 'Seed, hangar & records'));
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
  let bareDisclosure = null;
  if (bare) {
    bareDisclosure = make('details', 'orr-prep-disclosure orr-prep-bare');
    bareDisclosure.appendChild(make('summary', '', 'Start with an empty ship'));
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
  nextStep.append(make('span', 'orr-prep-step', '03'), ' ', nextStepLabel);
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
  const jig = createSlotJig({ host: jigHost });
  const views = make('div', 'orr-prep-views'); views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'Ship view');
  const viewButtons = ['Ship', 'Equipment slots'].map((label, i) => {
    const b = make('button', 'orr-prep-view', label); b.addEventListener('click', () => showView(i));
    views.appendChild(b); return b;
  });
  visual.append(img, fallback, jigHost, views);
  img.addEventListener('error', () => { visibility(img, false); visibility(fallback, true); });
  // The weigh-in instrument: the chosen hull's numbers read AT the render, each filled against the
  // largest starter, the rest of the roster as ghost ticks. Redrawn when the render's box lands.
  const ring = createHullRing({ host: visual, anchor: img });
  img.addEventListener('load', () => ring.layout());
  const manifest = make('div', 'orr-prep-manifest'); manifest.setAttribute('role', 'group');
  manifest.setAttribute('aria-label', 'Starting equipment. Select an item to see what it does and where it fits.');
  const fitNote = make('p', 'orr-prep-fitnote', ''); fitNote.setAttribute('role', 'status');
  shipHero.append(shipHead, visual, manifest, fitNote); root.insertBefore(shipHero, foot);
  const brief = make('div', 'orr-prep-brief');
  const purse = make('strong', 'orr-prep-purse', '');
  const purseN = make('span', 'orr-prep-purse-n', '');
  const purseUnit = make('span', 'orr-prep-purse-unit', '');
  purse.append(purseN, ' ', purseUnit);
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
    stage.scrollTop = 0;
    if (hint) hint.textContent = step === 0 ? 'Your ship comes next.' : 'This setup uses no Adventure credits.';
    update();
  }
  function update() {
    const state = read();
    if (bareDisclosure) visibility(bareDisclosure, !state.hullFirst);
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
    const currency = startsAtZero ? 'Scrap' : 'cr';
    for (const { node, credits } of stakeNumbers) {
      // A zero-Scrap opening has no purse to headline: the tile shows the line only when there is one.
      node.hidden = startsAtZero;
      node.textContent = startsAtZero ? '' : `${credits.toLocaleString('en-US')} cr`;
    }
    const loadout = preparationLoadout(state.starterId, state.weeklyMutatorId);
    if (!loadout) return;
    latest = loadout;
    // The run at a glance, always on screen: where, what, and what it costs. A pick that never
    // lands (a locked hull, a denied tile) reads here immediately — the summary is the receipt.
    const purseBits = startsAtZero ? ' · 0 Scrap to start'
      : isSwarm ? ` · ${purse.toLocaleString('en-US')} cr to spend` : '';
    summary.textContent = `${state.daily ? 'Daily · ' : ''}${modeName(state.ruleset)} · ${state.arenaLabel || 'Arena'} · ${loadout.hull.name}${purseBits}`;
    nextStepLabel.textContent = isSwarm ? 'Review equipment' : 'Launch';
    if (isSwarm) enter.textContent = 'Review equipment →';
    // The purse is a mechanical counter: it rolls to the new stake and settles. Non-swarm terms
    // have no number to roll, so they arrive as plain readings.
    const canRoll = typeof globalThis.document?.createElement === 'function';
    if (isSwarm) { purseUnit.textContent = currency; if (canRoll) rollTo(purseN, purse); else purseN.textContent = purse.toLocaleString('en-US'); }
    else {
      purseUnit.textContent = state.ruleset === 'scored' ? 'waves' : state.ruleset === 'block' ? 'waves' : 'champions';
      purseN.textContent = state.ruleset === 'scored' ? '30' : state.ruleset === 'block' ? '10' : '5';
    }
    cadence.textContent = isSwarm
      ? `${startsAtZero ? 'Starting Scrap' : 'Starting credits'}\nGuns on the floor · Boss every ${SWARM_BOSS_EVERY} rounds · Refit every ${SWARM_REFIT_EVERY} rounds`
      : 'Your starter kit is ready before launch.';
    const buildKey = `${state.starterId}:${state.weeklyMutatorId || ''}:${state.ruleset}:${state.hullFirst}`;
    if (lastBuild !== buildKey) {
      lastBuild = buildKey; lit = -1;
      name.textContent = loadout.hull.name;
      subtitle.textContent = state.hullFirst
        ? `${loadout.slots.length} equipment slots`
        : `${loadout.name} · ${loadout.slots.filter(s => s.defId).length} of ${loadout.slots.length} equipment slots filled`;
      const url = hullPosterUrl(loadout.hull.id);
      if (url) img.src = url; else img.removeAttribute('src');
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
          const description = catalogBlurbFor(defs.get(slot.defId));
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
    }
    if (placeHand) placeHand();
    if (step === 1 && view === 1) paintJig();
  }
  // Character-select faces: one authored sigil per build (seven of the ten starters share two
  // hulls, so a hull render cannot be their face) with the hull it rides as the sub-line.
  for (const b of root.querySelectorAll('.sf-crd-hull')) {
    const kit = preparationLoadout(b.dataset.starterId); const art = b.querySelector('.fh-tile-art');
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
  // The stake's mark: a service ladder of chevrons, lit when its run is the chosen contract.
  for (const b of root.querySelectorAll('.sf-crd-stake')) {
    const stake = swarmStakeFor(b.dataset.stakeId);
    const art = b.querySelector('.fh-tile-art');
    const markSvg = sigilSvg(STAKE_MARKS, b.dataset.stakeId, doc, 'orr-sigil orr-prep-stake-mark');
    if (art && markSvg) art.replaceChildren(markSvg);
    const waveSize = stake.pressure < 1 ? 'Fewer ships after round one' : stake.pressure > 1 ? 'More ships after round one' : 'The house mix';
    const number = make('span', 'orr-prep-stake-number');
    stakeNumbers.push({ node: number, credits: stake.purse });
    b.append(number,
      make('span', 'orr-prep-stake-pressure', waveSize),
      make('span', 'orr-prep-stake-yield', swarmStakeYield(b.dataset.stakeId)));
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
      const on = hullsList.querySelector('.orr-tile[aria-pressed="true"]');
      if (!on) return;
      // offsetTop is relative to the nearest positioned ancestor; keep the answer inside the rail.
      const top = on.offsetTop + on.offsetHeight / 2 - 11;
      handSpring.set(Math.max(0, top));
    };
    placeHand();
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
    dispose() { onPreviewVisibility(false); jig.dispose(); ring.dispose(); for (const ro of roPool) ro.disconnect(); } };
}

function escapeText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * TRAITS-UI-1 — the Swarm door's ship choice as the New Game yard ring.
 *
 * The same `createYardCarousel` Adventure's New Game mounts: three starter names on a lit floor,
 * their produced hero renders riding the ring, the chosen one at the front under the amber index.
 * A click on a name (or a Left/Right step) turns the ring and picks it; the screen owns the value.
 * Beside the ring, the six-stat sheet from `shipStats.js` says what the chosen hull is good at,
 * and the earned exotic (the Saucer) stands below as the locked goal it is.
 *
 * The sheet is the SAME block New Game and the dock mount (`shipSheetHtml`), so the role word,
 * build word and six numbers are one system on both doors. The caller decides the numbers: the
 * Swarm door passes each starter's own sheet, including its Swarm profile when the ship work has
 * added one. This module never re-derives a stat.
 *
 * `inline` is the phone composition: the stage sits in the panel's scroll column, under the title,
 * instead of floating over the key art. Same nodes, same controls.
 */
function createSwarmShipStage({ doc, spec, inline = false } = {}) {
  if (!doc || typeof doc.createElement !== 'function' || !spec || !Array.isArray(spec.starters) || !spec.starters.length) return null;
  ensureShipSheetStyles(doc);
  injectOrreryTurntableStyles(doc);
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const section = make('section', `sf-play-ship${inline ? ' is-inline' : ''}`);
  section.setAttribute('aria-label', 'Choose your ship');
  const head = make('div', 'sf-play-ship__head');
  head.append(make('p', 'sf-play-ship__kicker', 'Your ship'), make('p', 'sf-play-ship__hint', 'Spin the ring or pick a name.'));
  const yard = make('div', 'sf-play-ship__yard');
  const anchor = make('div', 'sf-play-ship__stage');
  const hero = make('div', 'sf-play-ship__hero');
  hero.setAttribute('aria-hidden', 'true');
  anchor.appendChild(hero);
  yard.appendChild(anchor);
  const row = make('ul', 'k-words k-words--row sf-play-ship__names');
  row.setAttribute('aria-label', 'Ship');
  const buttons = [];
  for (const starter of spec.starters) {
    const li = make('li');
    const b = make('button', 'k-word');
    b.dataset.action = `starter:${starter.starterId}`;
    b.dataset.starterId = starter.starterId;
    b.setAttribute('aria-pressed', 'false');
    b.append(make('span', 'k-word__label', starter.name), make('span', 'k-word-sub', starter.role || 'Ship'));
    b.addEventListener('click', () => {
      if (spec.chosen && spec.chosen() === starter.starterId) { spec.rechoose?.(starter.starterId); return; }
      if (spec.choose) spec.choose(starter.starterId);
      if (typeof spec.onChange === 'function') spec.onChange();
    });
    li.appendChild(b);
    row.appendChild(li);
    buttons.push(b);
  }
  yard.appendChild(row);
  const sheet = make('div', 'sf-play-ship__sheet');
  const sheetBody = make('div', 'sf-play-ship__sheet-body');
  const exotic = make('div', 'sf-play-ship__exotic');
  sheet.append(sheetBody, exotic);
  section.append(head, yard, sheet);

  const art = {};
  const mass = {};
  for (const starter of spec.starters) {
    if (starter.art) art[`starter:${starter.starterId}`] = starter.art;
    mass[`starter:${starter.starterId}`] = Number(starter.massT) > 0 ? Number(starter.massT) : 32;
  }
  const carousel = createYardCarousel({
    row,
    host: yard,
    anchor,
    hero: '.sf-play-ship__hero',
    art,
    artWidth: 132,
    mass,
    modelRing: true,
  });
  let disposed = false;

  function paintExotic(goal) {
    exotic.textContent = '';
    if (!goal) { exotic.hidden = true; return; }
    exotic.hidden = false;
    const kicker = make('p', 'sf-play-ship__exotic-head', goal.earned ? 'Earned exotic' : 'Locked exotic');
    const name = make('p', 'sf-play-ship__exotic-name', goal.name);
    const line = make('p', 'sf-play-ship__exotic-line',
      goal.earned ? `Earned. ${goal.name} joins the hull list behind More.` : goal.earnText);
    exotic.append(kicker, name, line);
    exotic.dataset.earned = goal.earned ? '1' : '0';
  }

  function update() {
    if (disposed) return;
    const chosenId = typeof spec.chosen === 'function' ? spec.chosen() : null;
    const chosen = spec.starters.find((starter) => starter.starterId === chosenId) || spec.starters[0];
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.starterId === chosen.starterId));
    section.dataset.chosen = chosen.starterId;
    carousel.update();
    const liveSheet = typeof spec.sheetFor === 'function' ? spec.sheetFor(chosen.starterId) : chosen.sheet;
    // TRAITS-UI-1 continue #2: the ring compares the trio, so every offered sheet is read at the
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
    sheetBody.innerHTML = `<p class="sf-play-ship__hull">${escapeText(chosen.name)}</p>`
      + (chosen.role ? `<p class="sf-play-ship__role">${escapeText(chosen.role)}</p>` : '')
      + (chosen.blurb ? `<p class="sf-play-ship__blurb">${escapeText(chosen.blurb)}</p>` : '')
      + sheetHtml;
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
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
  });

  paintExotic(spec.exotic);
  update();
  return {
    el: section,
    update,
    paintExotic,
    setActive(value) { carousel.setActive(value); },
    chosenButton() { return buttons.find((b) => b.getAttribute('aria-pressed') === 'true') || buttons[0] || null; },
    dispose() {
      if (disposed) return;
      disposed = true;
      carousel.dispose();
      section.remove();
    },
  };
}

/**
 * THE SWARM FRONT (04_SWARM.md §7): the screen a player meets. The Foundry's key art, one big PLAY,
 * the ship ring with its six traits, and the remembered picks — the room, the difficulty and the
 * starting gun. Everything else the door can do (the other modes, the Daily, challenges, seeds,
 * records) stays whole behind one More, which hands over to the full setup this module already
 * composes.
 *
 * Each pick is a roving radio group: Left/Right (keyboard or pad) step it and wrap, the chevrons
 * step it for a mouse or a thumb, and only the chosen option is drawn. Up/Down walk between the
 * ship, the picks and PLAY. Enter is PLAY anywhere on the front (the screen's onKey owns it); Esc
 * leaves. The screen owns every value and the launch: this module draws and reports.
 */
export function createSwarmPlayFront({
  root, picks = [], pitch = '', onPlay = () => {}, onMore = () => {}, onBack = () => {},
  resume = null, art = () => null, roomName = () => '', ship = null, powers = () => [],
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
  const artBox = make('div', 'sf-play__art'); artBox.setAttribute('aria-hidden', 'true');
  const layers = [make('img', 'sf-play__img'), make('img', 'sf-play__img')];
  for (const img of layers) { img.alt = ''; img.decoding = 'async'; artBox.appendChild(img); }
  const shade = make('div', 'sf-play__shade'); shade.setAttribute('aria-hidden', 'true');
  const room = make('p', 'sf-play__room', ''); room.setAttribute('aria-hidden', 'true');
  const panel = make('div', 'sf-play__panel');
  const kicker = make('p', 'sf-play__kicker', 'Madame Kiln presents');
  const title = make('h1', 'sf-play__title', 'Swarm'); title.id = 'sf-play-title';
  const lede = make('p', 'sf-play__pitch', pitch);
  const list = make('div', 'sf-play__picks');
  panel.append(kicker, title, lede, list);
  let shipStage = null;
  let rig = null;
  let trigger = null;
  function closeRig(restore = true) {
    if (!rig) return;
    rig.dispose();
    rig = null;
    for (const child of front.children) child.inert = false;
    shipStage?.setActive?.(restore);
    if (restore) trigger?.focus?.({ preventScroll: true });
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
    shipStage?.setActive?.(false);
    trigger = row.buttons.find(b => !b.hidden);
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
  go.addEventListener('click', () => {
    front.classList.add('is-launching');
    // A refused launch leaves the door standing; the run's own loading curtain covers a real one.
    setTimeout(() => front.classList.remove('is-launching'), 900);
    onPlay();
  });
  const alt = make('div', 'sf-play__alt');
  const more = make('button', 'sf-play__quiet sf-play__more');
  more.append(make('span', 'sf-play__quiet-word', 'More'), make('span', 'sf-play__quiet-sub', 'Daily, seeds, records'));
  more.setAttribute('aria-label', 'More: Foundry Block, Daily, challenges, seeds and records');
  more.addEventListener('click', () => onMore());
  alt.appendChild(more);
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
    if (!resumeButton.parentNode) alt.insertBefore(resumeButton, leave);
  }
  paintResume(resume);
  panel.append(go, alt);
  // Only the caps and copy change when the player switches devices. Keep the
  // button (and its focus) in place while the pilot reads the longer version.
  const powersPlate = make('aside', 'sf-play__powers');
  powersPlate.setAttribute('aria-label', 'Your powers');
  powersPlate.append(make('h2', 'sf-play__powers-title', 'Your powers'));
  const powersList = make('ul', 'sf-play__powers-list');
  powersPlate.appendChild(powersList);
  const caps = new Map();
  let explain = null, grab, release, details;
  const entries = typeof powers === 'function' ? powers() : powers;
  for (const entry of Array.isArray(entries) ? entries : []) {
    const lead = entry.id === 'telekinesis';
    const li = make('li', 'sf-play__power' + (lead ? ' sf-play__power--lead' : ''));
    li.dataset.power = entry.id;
    const key = make('kbd', 'sf-play__power-key', entry.key);
    caps.set(entry.id, key);
    if (lead) {
      explain = make('button', 'sf-play__explain');
      explain.setAttribute('aria-expanded', 'false');
      grab = make('span', 'sf-play__grab');
      release = make('span', 'sf-play__release');
      details = make('span', 'sf-play__details');
      details.hidden = true;
      explain.append(key, make('strong', 'sf-play__power-name', entry.name), grab, release, details);
      explain.addEventListener('click', () => {
        details.hidden = !details.hidden;
        explain.setAttribute('aria-expanded', String(!details.hidden));
      });
      li.appendChild(explain);
    } else {
      li.append(key, make('strong', 'sf-play__power-name', entry.name), make('span', 'sf-play__power-line', entry.line));
    }
    powersList.appendChild(li);
  }
  powersPlate.hidden = !caps.size;
  function refreshControls() {
    const device = getPromptDevice(), pad = device === 'gamepad', touch = device === 'touch';
    playKey.textContent = pad ? gamepadGlyphForAction('accept') : touch ? 'Tap' : 'Enter';
    backKey.textContent = pad ? gamepadGlyphForAction('cancel') : touch ? '' : 'Esc';
    backKey.hidden = touch;
    for (const entry of typeof powers === 'function' ? powers() : entries || []) {
      const cap = caps.get(entry.id);
      if (!cap) continue;
      const lead = entry.id === 'telekinesis';
      const action = entry.id === 'line' ? 'tether' : entry.id === 'plow' ? 'rig' : entry.id;
      cap.textContent = pad ? gamepadGlyphForAction(action) || '—' : touch ? (lead ? '2 fingers' : 'Tap') : entry.key;
      if (!lead) continue;
      grab.textContent = pad ? 'Grab at the reticle.' : touch ? 'Drag a box on the gun side.' : 'Drag a box around targets.';
      release.textContent = pad ? 'Aim and release ' + gamepadGlyphForAction('fire') + ' to throw.'
        : touch ? 'Drag Fire and lift to throw.' : 'Left-drag and release to throw.';
      details.textContent = touch || pad
        ? 'Time slows while you aim. Boxed kill plates orbit as shields until you throw. Use Telekinesis again to cancel.'
        : entry.line;
    }
  }
  refreshControls();
  const offControls = onPromptControlsChanged(refreshControls);
  front.append(artBox, shade, room, powersPlate, panel);
  // The narrow and short layouts scroll the picks. Keep the throw with them.
  const compact = doc.defaultView?.matchMedia?.('(max-width:640px), (orientation:landscape) and (max-height:600px)');
  const seatPowers = () => {
    if (compact?.matches) panel.insertBefore(powersPlate, go);
    else if (powersPlate.parentNode !== front) front.insertBefore(powersPlate, panel);
  };
  seatPowers();
  compact?.addEventListener?.('change', seatPowers);
  root.appendChild(front);
  // The desktop door stands in the launch bay (pitDoorLayouts.js). A phone keeps its picture band and column.
  injectPitDoorLayouts(doc);
  front.dataset.stage = 'bay';
  const place = mountPlace(front, 'pit-bay');
  let leaving = 0;

  // Up/Down walk the front's stops: the chosen ship, each pick's chosen option, PLAY, then the
  // quiet keys.
  const stops = () => [...(shipStage ? [shipStage.chosenButton()].filter(Boolean) : []),
    ...rows.map((r) => r.buttons.find((b) => b.getAttribute('aria-checked') === 'true')), go,
    ...alt.querySelectorAll('button'), explain].filter(Boolean);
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
    target.focus({ preventScroll: true });
  });

  let front0 = 0; let shownArt = null;
  function paintArt() {
    const src = art();
    if (!src || src === shownArt) return;
    shownArt = src;
    const nextImg = layers[1 - front0];
    nextImg.src = src;
    nextImg.classList.add('is-on');
    layers[front0].classList.remove('is-on');
    front0 = 1 - front0;
  }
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
      const single = options.length < 2;
      row.prev.hidden = single; row.next.hidden = single;
      row.group.classList.toggle('is-single', single);
    }
    if (shipStage) shipStage.update();
    room.textContent = roomName();
    paintArt();
  }

  if (ship) {
    const view = doc.defaultView || null;
    const mobileFlag = !!(doc.documentElement && doc.documentElement.dataset
      && doc.documentElement.dataset.sfMobile === '1');
    const narrow = typeof view?.matchMedia === 'function' && view.matchMedia('(max-width: 640px)').matches;
    const inline = mobileFlag || narrow || (Number(root.clientWidth) > 0 && Number(root.clientWidth) < 641);
    shipStage = createSwarmShipStage({
      doc,
      inline,
      spec: {
        starters: ship.starters || [],
        exotic: ship.exotic || null,
        chosen: ship.chosen,
        choose: ship.choose,
        rechoose: ship.rechoose,
        sheetFor: ship.sheetFor,
        onChange: paint,
      },
    });
    if (shipStage) {
      if (inline) panel.insertBefore(shipStage.el, list);
      else front.insertBefore(shipStage.el, panel);
    }
  }
  paint();
  return {
    el: front,
    play: go,
    update: paint,
    refreshProfile({ resume, exotic }) {
      paintResume(resume);
      shipStage?.paintExotic(exotic);
    },
    // Launch takes focus on arrival and when More returns, so the first Enter launches round 1;
    // Up reaches the ship and the picks, and each selector keeps its native Enter.
    focus(pick) {
      const target = pick === 'ship' ? shipStage?.chosenButton()
        : pick && rows.find(r => r.spec.id === pick)?.buttons.find(b => !b.hidden);
      (target || go).focus?.({ preventScroll: !target });
    },
    get rigOpen() { return !!rig; },
    closeRig,
    setActive(value) {
      // A closed door holds no picture: the bay goes once the door has faded, and is hung again on return.
      clearTimeout(leaving);
      if (value) place?.set('pit-bay', { arrive: true });
      else { closeRig(false); if (reducedMotion()) place?.set(null); else leaving = setTimeout(() => place?.set(null), 320); }
      shipStage?.setActive?.(value);
    },
    dispose() {
      closeRig(false);
      offControls();
      compact?.removeEventListener?.('change', seatPowers);
      clearTimeout(leaving);
      place?.dispose();
      shipStage?.dispose?.();
      shipStage = null;
      front.remove();
    },
  };
}
