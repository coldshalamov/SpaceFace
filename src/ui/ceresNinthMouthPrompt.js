// Prompt Deck owns all input and accessible, mute-friendly text presentation.
// This adapter only reads offers and emits intents; the runtime owns rescue outcomes.
import { getPromptDeck } from './promptDeck.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { getPromptDevice, gamepadGlyphForAction } from './bindings.js';
const ID = 'ceres-ninth-mouth';
const SOURCE_STAGES = new Set(['acquire', 'approach', 'intercept']);
const NO_PANELS = [];
export function ninthMouthControlHint(state, guidance, device = getPromptDevice()) {
  if (!guidance || !['acquire','tow','brake','release','intercept'].includes(guidance.stage)) return '';
  const label = action => device === 'touch' ? '' : device === 'gamepad'
    ? gamepadGlyphForAction(action) : resolveActionLabel(state, action);
  const line=label('tether'), brake=label('brake');
  const tap=line ? `Tap ${line}: attach/release Rope` : 'Tap Rope to attach/release';
  return `${tap} · ${brake ? `${brake}: brake` : 'Use the brake control'}`;
}
export function createCeresNinthMouthPrompt({ state, bus, helpers, registry }) {
  const marks = createNinthMouthServiceMarks({ state, helpers, registry });
  let current = null, currentId = null, currentHint = '', consumedId = null, destroyed = false;
  const close = () => {
    consumedId = currentId ?? state.ceresNinthMouthOffer?.id ?? consumedId;
    current = null; currentId = null;
    marks.hide();
    getPromptDeck()?.resolveDecision(ID);
  };
  const off = ['save:restoring', 'sector:exit', 'dock:docked', 'game:new', 'game:newGame']
    .map(name => bus.on(name, close));
  return {
    frame() {
      if (destroyed) return;
      const offer = state.mode === 'flight' && !state.ui?.docked ? state.ceresNinthMouthOffer : null;
      if (!offer) { marks.hide(); if (current) close(); return; }
      const player = state.entities?.get(state.playerId);
      if (!player?.alive || !(player.hull > 0) || player.occupantGeneration !== offer.playerLife) {
        marks.hide();
        if (current) close();
        return;
      }
      marks.update(offer);
      const controlHint = ninthMouthControlHint(state,offer.guidance);
      if (offer.id === consumedId || current === offer && currentId === offer.id && currentHint === controlHint) return;
      const deck = getPromptDeck();
      if (!deck) return;
      current = offer; currentId = offer.id; currentHint = controlHint;
      const offerId = offer.id, playerLife = offer.playerLife;
      const spec = {
        id: ID, kind: 'contact', sender: 'DESSA KROLL · NINTH MOUTH',
        headline: offer.headline, detail: controlHint ? `${offer.detail} ${controlHint}.` : offer.detail,
        choices: offer.choices.map(choice => ({ ...choice, cancel: choice.id === 'close' })),
        onChoose(action) {
          if (destroyed || current !== offer || currentId !== offerId || offer.id !== offerId
            || state.ceresNinthMouthOffer !== offer
            || state.mode !== 'flight' || state.ui?.docked
            || state.entities?.get(state.playerId) !== player || !player.alive || !(player.hull > 0)
            || player.occupantGeneration !== playerLife || offer.playerLife !== playerLife
            || !offer.choices.some(choice => choice.id === action && !choice.disabled)) return false;
          consumedId = offerId;
          current = null; currentId = null;
          deck.resolveDecision(ID);
          bus.emit('ceresNinthMouth:action', { offerId, action, playerLife });
          return true;
        },
      };
      if (deck.hasDecision?.(ID)) deck.updateDecision(ID, spec);
      else deck.offerDecision(spec);
    },
    close,
    destroy() { if (destroyed) return; destroyed = true; off.forEach(fn => fn?.()); close(); marks.destroy(); },
  };
}


// Authored navigation locations reuse the ordinary HUD goal diamond. These are
// labels for service positions, never modeled sockets, collision or fake solids.
export function createNinthMouthServiceMarks({ state, helpers, registry }) {
  const rows = [], seen = [null, null, null, null];
  const world = { x: 0, y: 0, z: 0 }, screen = { x: 0, y: 0, onScreen: false };
  let destroyed = false, observer;
  function hide() {
    for (const row of rows) if (row.node.style.display !== 'none') row.node.style.display = 'none';
  }
  function mount() {
    if (rows.length || typeof document === 'undefined') return;
    const root = document.getElementById('hud');
    if (!root) return;
    // Cache actual label sizes including the pilot's type settings. Never
    // ask for layout while moving the four anchors on the flight frame.
    if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0];
        if (box?.inlineSize > 0) for (const row of rows) if (row.label === entry.target) {
          row.width = Math.ceil(box.inlineSize);
          row.height = Math.ceil(box.blockSize);
        }
      }
    });
    for (let i = 0; i < 4; i++) {
      const node = document.createElement('div');
      node.className = 'sf-objarrow sf-objarrow--onscreen sf-service-mark';
      node.style.display = 'none';
      node.style.pointerEvents = 'none';
      node.setAttribute('role', 'img');
      node.innerHTML = '<svg class="sf-objarrow__glyph" viewBox="0 0 24 24" aria-hidden="true">'
        + '<path class="sf-objarrow__mark" d="M12 3.4 20.6 12 12 20.6 3.4 12Z"/></svg>'
        + '<span class="sf-objarrow__label mono"></span>';
      root.appendChild(node);
      const label = node.querySelector('.sf-objarrow__label');
      rows.push({ node, label, visible: false, placed: false });
      observer?.observe(label);
    }
  }
  // The diamond stays on the world position. Move just the caption to
  // the free side of that position, then try a row above or below it.
  function place(row, width, height, panels, dpr, hover) {
    const w = row.width, h = row.height;
    // A few pixels of camera shake around centre shouldn't swap the
    // label from one side to the other.
    if (row.faceLeft == null || Math.abs(row.x - width / 2) > 32) row.faceLeft = row.x > width / 2;
    let best = Infinity;
    for (let step = 0; step < 7 && best > 0; step++) {
      const offset = Math.ceil(step / 2) * (step % 2 ? -1 : 1) * (h + 6);
      const top = Math.round(Math.min(height - h - 6, Math.max(6, row.y + offset - h / 2)) * dpr) / dpr;
      for (let side = 0; side < 2; side++) {
        const leftward = side === 0 ? row.faceLeft : !row.faceLeft;
        const left = leftward ? row.x - 14 - w : row.x + 14;
        if (left < 6 || left + w > width - 6) continue;
        let cost = 0;
        // The live F card has its own solver and moves between HUD layout
        // updates. Use its published seat rather than reading back the DOM.
        if (hover && left < hover.x + hover.w + 5 && left + w + 5 > hover.x
          && top < hover.y + hover.h + 5 && top + h + 5 > hover.y) cost += 12;
        for (const box of panels) if (left < box.right && left + w > box.left
          && top < box.bottom && top + h > box.top) cost += 12;
        for (const other of rows) {
          if (!other.visible || other === row) continue;
          if (other.placed && left < other.left + other.width + 4 && left + w + 4 > other.left
            && top < other.top + other.height + 4 && top + h + 4 > other.top) cost += 8;
          if (Math.abs(other.y - (top + h/2)) < h/2 + 10
            && left < other.x + 10 && left + w > other.x - 10) cost++;
        }
        if (cost < best) {
          row.left = left; row.top = top;
          best = cost;
          if (!cost) break;
        }
      }
    }
    if (best === Infinity) {
      row.left = Math.max(6, Math.min(width - w - 6, row.x - w/2));
      row.top = row.y > height / 2 ? row.y - h - 14 : row.y + 14;
    }
    row.placed = true;
    const style = row.label.style;
    if (style) {
      style.left = `${row.left - row.x + 8}px`;
      style.top = `${row.top - row.y + 8}px`;
    }
  }
  return {
    hide,
    update(offer) {
      if (destroyed || !helpers?.worldToScreen || state.mode !== 'flight' || state.ui?.docked
        || !Array.isArray(offer?.serviceMarks)) return hide();
      mount(); seen.fill(null);
      const width = globalThis.window?.innerWidth || 1920, height = globalThis.window?.innerHeight || 1080;
      const dpr = globalThis.window?.devicePixelRatio || 1;
      const guidance = offer.guidance;
      const active = SOURCE_STAGES.has(guidance?.stage) ? 'source' : guidance?.role;
      const ui = registry?.get?.('ui');
      const panels = ui?.hud?.getFlightTextObstacles?.() || NO_PANELS;
      const hover = ui?.worldObject?.hoverCardBounds?.();
      for (const row of rows) row.visible = row.placed = false;
      let count = 0;
      for (let i = 0; i < offer.serviceMarks.length && count < rows.length; i++) {
        const mark = offer.serviceMarks[i];
        if (!mark || typeof mark.id !== 'string' || seen.includes(mark.id)
          || typeof mark.label !== 'string' || !Number.isFinite(mark.pos?.x)
          || !Number.isFinite(mark.pos?.z) || !(mark.radius > 0) || !Number.isFinite(mark.radius)) continue;
        seen[count] = mark.id;
        const row = rows[count++];
        world.x = mark.pos.x; world.z = mark.pos.z;
        screen.onScreen = false;
        const projected = helpers.worldToScreen(world, screen);
        // Behind-camera and off-screen locations are not mislabeled as visible marks.
        if (!projected?.onScreen || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) continue;
        row.visible = true;
        row.x = Math.round(projected.x * dpr) / dpr;
        row.y = Math.round(projected.y * dpr) / dpr;
        row.active = active === mark.id;
        if (row.title !== mark.label || row.readout !== mark.readout || row.id !== mark.id
            || row.radius !== mark.radius || row.highlight !== row.active) {
          const newShape = row.title !== mark.label || !!row.readout !== !!mark.readout;
          row.title = mark.label; row.readout = mark.readout; row.radius = mark.radius;
          row.id = mark.id; row.highlight = row.active;
          const title = mark.id === 'board' || mark.id === 'berth' || mark.id === 'source' || mark.id === guidance?.role
            ? mark.label : `SERVICE MARK · ${mark.label}`;
          const label = title + (typeof mark.readout === 'string' ? `\n${mark.readout}` : '');
          if (newShape) {
            row.width = Math.min(width - 12, Math.max(title.length, mark.readout?.length || 0) * 9 + 24);
            row.height = mark.readout ? 48 : 28;
          }
          row.label.textContent = label;
          row.node.dataset.active = row.active ? 'true' : 'false';
          row.node.setAttribute('aria-label', `${row.active ? 'Active service mark' : 'Service mark'} · ${label}, ${Math.round(mark.radius)} units radius`);
        }
        row.node.style.transform = `translate3d(${row.x}px,${row.y}px,0)`;
        if (row.node.style.display === 'none') row.node.style.display = '';
      }
      for (const row of rows) {
        if (!row.visible) {
          if (row.node.style.display !== 'none') row.node.style.display = 'none';
        } else if (row.active) place(row, width, height, panels, dpr, hover);
      }
      for (const row of rows) if (row.visible && !row.active) place(row, width, height, panels, dpr, hover);
    },
    destroy() { if (destroyed) return; destroyed = true; observer?.disconnect(); for (const row of rows) row.node.remove(); rows.length = 0; },
  };
}
