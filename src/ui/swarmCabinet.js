// Cabinet presentation consumes copied poses and record metadata. It never steps a live run.
import { ENEMY, FLAG_DEAD, H_BHIGH } from '../core/battle/battleLayout.js';
import { yearsWords } from '../data/swarmSentence.js';
import { cabinetBoardRows, loadCrucibleMeta, submitCabinetInitials, roundProgress,
  utcDateKeyNow, dailySeedForDateKey } from '../systems/survivalRecords.js';
import { survivalArenaById } from '../data/survivalArenas.js';
import { EQUIPMENT_FRAME, EQUIPMENT_GLYPHS, EQUIPMENT_LINE } from './orrery/equipmentGlyphs.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';

const quantize = (value, scale) => Math.round((Number(value) || 0) * scale) / scale || 0;
const pose = entity => ({ id: entity.id, x: quantize(entity.pos?.x, 10), z: quantize(entity.pos?.z, 10),
  yaw: quantize(entity.rot, 1000) });

export function cabinetDailySnapshot() {
  const dateKey = utcDateKeyNow();
  return { dateKey, seed: dailySeedForDateKey(dateKey) };
}

export function extractCabinetFrame(state, receipts = []) {
  const player = state.entities.get(state.playerId);
  const entities = [...state.entities.values()].filter(e => e.alive !== false && e.pos)
    .sort((a, b) => a.id - b.id);
  // The light swarm's rows, Brood included.
  const brood = [];
  const battle = state.battle, world = battle?.world;
  for (let slot = 0; slot < (world?.h[H_BHIGH] || 0) && brood.length < 128; slot += 1) {
    if (world.mark.CLASS[slot] !== ENEMY || (world.mark.FLAGS[slot] & FLAG_DEAD)) continue;
    brood.push({ id: slot, x: quantize(world.body.X[slot] + battle.originX, 10), z: quantize(world.body.Z[slot] + battle.originZ, 10),
      yaw: quantize(Math.atan2(world.body.HZ[slot], world.body.HX[slot]), 1000), family: world.mark.KIND[slot], phase: world.mark.PHASE[slot] });
  }
  return { tick: state.tick, player: pose(player || {}), round: state.run.wave, score: state.run.score || 0,
    ships: entities.filter(e => e.type === 'ship' && e.id !== state.playerId).slice(0, 16).map(pose),
    projectiles: entities.filter(e => e.type === 'projectile').slice(0, 32).map(pose),
    props: entities.filter(e => ['asteroid', 'wreck', 'debris'].includes(e.type)
      && Math.hypot(e.pos.x - (player?.pos.x || 0), e.pos.z - (player?.pos.z || 0)) <= 650)
      .slice(0, 16).map(pose), brood, receipts: receipts.slice() };
}

export function cabinetFramePairAt(tape, elapsedS) {
  const frames = tape?.frames || [];
  if (!frames.length) return { a: null, b: null, alpha: 0, frame: 0, time: 0 };
  const hz = tape?.sampleHz || 10;
  const raw = Math.max(0, Number(elapsedS) || 0) * hz;
  const frame = Math.min(frames.length - 1, Math.floor(raw));
  const next = Math.min(frames.length - 1, frame + 1);
  return { a: frames[frame], b: frames[next], alpha: next === frame ? 0 : Math.min(1, raw - frame), frame, time: frame / hz };
}

export function frameAtElapsed(tape, seconds) {
  const frames = tape?.frames;
  if (!frames?.length) return null;
  const index = Math.floor(Math.max(0, Number(seconds) || 0) * (tape.sampleHz || 10)) % frames.length;
  return frames[index];
}

export function drawCabinetFrame(ctx, canvas, frame, { Path = globalThis.Path2D, colors = {} } = {}) {
  if (!frame) return;
  const ink = colors.ink || '#E8E2D4', danger = colors.danger || '#FF5038', ice = colors.ice || '#8FCBFF';
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(Math.min(w, h) / 1100, Math.min(w, h) / 1100);
  ctx.translate(-(frame.player?.x || 0), -(frame.player?.z || 0));
  const glyph = (point, kind, size, color) => {
    ctx.save(); ctx.translate(point.x, point.z); ctx.rotate(point.yaw + Math.PI / 2);
    ctx.strokeStyle = color; ctx.fillStyle = color;
    if (Path) {
      // a family mark is cut open on the hand's grid, every stroke the hairline (equipmentGlyphs.js)
      ctx.scale(size / EQUIPMENT_FRAME, size / EQUIPMENT_FRAME); ctx.translate(-EQUIPMENT_FRAME / 2, -EQUIPMENT_FRAME / 2); ctx.lineWidth = EQUIPMENT_LINE;
      for (const shape of EQUIPMENT_GLYPHS[kind]) {
        if (shape.tag === 'path') ctx.stroke(new Path(shape.d));
        else { ctx.beginPath(); ctx.arc(shape.cx, shape.cy, shape.r, 0, Math.PI * 2); ctx.stroke(); }
      }
    } else {
      ctx.beginPath(); ctx.moveTo(0, -size / 2); ctx.lineTo(size / 3, size / 2);
      ctx.lineTo(0, size / 3); ctx.lineTo(-size / 3, size / 2); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
  };
  for (const p of frame.props) glyph(p, 'cargo', 22, ink);
  for (const p of frame.ships) glyph(p, 'hull', 28, danger);
  for (const p of frame.brood) glyph(p, 'swarm', p.phase ? 20 : 16, danger);
  for (const p of frame.projectiles) {
    ctx.strokeStyle = ice; ctx.beginPath(); ctx.moveTo(p.x, p.z);
    ctx.lineTo(p.x - Math.cos(p.yaw) * 8, p.z - Math.sin(p.yaw) * 8); ctx.stroke();
  }
  glyph(frame.player, 'hull', 38, ink);
  ctx.restore();
}

/** Lifecycle is armed by the visible door, then waits eight input-free seconds. */
export function createCabinetAttract({ host, tape, doc = host?.ownerDocument,
  now = () => performance.now(), schedule = (fn, delay) => setTimeout(fn, delay), cancel = id => clearTimeout(id),
  requestFrame = fn => requestUiFrame(fn), cancelFrame = id => cancelUiFrame(id),
  reducedMotion = () => false } = {}) {
  let canvas, ctx;
  try { canvas = doc.createElement('canvas'); ctx = canvas.getContext('2d'); } catch { /* optional preview */ }
  if (!host || !ctx) return { start() {}, stop() {}, setVisible() {}, dispose() {} };
  canvas.width = 480; canvas.height = 270; canvas.className = 'orr-cabinet-canvas';
  const seed = tape?.seed ?? 'attract';
  canvas.setAttribute('aria-label', `Recorded Swarm fight, seed ${seed}`);
  const label = doc.createElement('p'); label.className = 'orr-label'; label.textContent = `Swarm · recorded fight · seed ${seed}`;
  host.appendChild(canvas); host.appendChild(label); host.hidden = true;
  const style = doc.defaultView?.getComputedStyle?.(host);
  const colors = Object.fromEntries([['ink', '--dp-ink'], ['danger', '--dp-danger'], ['ice', '--dp-ice']]
    .map(([key, token]) => [key, style?.getPropertyValue(token)?.trim() || undefined]));
  let armed = false, visible = true, disposed = false, idle = null, raf = null, startedAt = 0, pointer = null, lastDrawn = null;
  const clear = () => {
    if (idle !== null) cancel(idle);
    if (raf !== null) cancelFrame(raf);
    idle = raf = null; lastDrawn = null; host.hidden = true;
  };
  const draw = seconds => {
    const frame = frameAtElapsed(tape, seconds);
    if (!frame) return false;
    try {
      if (frame !== lastDrawn) drawCabinetFrame(ctx, canvas, frame, { colors });
      lastDrawn = frame;
    }
    catch { clear(); return false; }
    return true;
  };
  const animate = () => {
    raf = null;
    if (!armed || !visible || doc.hidden || disposed) return;
    if (reducedMotion()) { draw(((tape?.frames?.length || 0) / (tape?.sampleHz || 10)) / 2); return; }
    if (draw((now() - startedAt) / 1000)) raf = requestFrame(animate);
  };
  const resetIdle = () => {
    clear();
    if (!armed || !visible || doc.hidden || disposed) return;
    idle = schedule(() => {
      idle = null;
      if (!armed || !visible || doc.hidden || disposed) return;
      const midElapsed = ((tape?.frames?.length || 0) / (tape?.sampleHz || 10)) / 2;
      if (!frameAtElapsed(tape, reducedMotion() ? midElapsed : 0)) return;
      host.hidden = false; startedAt = now();
      if (reducedMotion()) { if (!draw(midElapsed)) host.hidden = true; }
      else animate();
    }, 8000);
  };
  const input = event => {
    if (event.type === 'pointermove') {
      const next = [event.clientX || 0, event.clientY || 0];
      if (pointer && Math.hypot(next[0] - pointer[0], next[1] - pointer[1]) < 4) return;
      pointer = next;
    }
    resetIdle();
  };
  const visibility = () => resetIdle();
  // Gamepad navigation surfaces as focusin + programmatic click, not key/pointer events.
  const events = ['keydown', 'pointerdown', 'pointermove', 'focusin', 'click'];
  const stop = () => {
    armed = false; clear(); pointer = null;
    for (const name of events) doc.removeEventListener(name, input, true);
    doc.removeEventListener('visibilitychange', visibility);
  };
  return {
    start() {
      if (armed || disposed) return;
      armed = true;
      for (const name of events) doc.addEventListener(name, input, { passive: true, capture: true });
      doc.addEventListener('visibilitychange', visibility); resetIdle();
    },
    stop,
    setVisible(value) { if (visible !== !!value) { visible = !!value; resetIdle(); } },
    dispose() { stop(); disposed = true; canvas.remove?.(); label.remove?.(); },
  };
}

const node = (doc, tag, cls, text) => {
  const n = doc.createElement(tag); n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function renderCabinetBoard(doc, profile, options = {}) {
  const band = node(doc, 'section', 'sf-crres__band sf-cabinet-board');
  if (options.compact) {
    // A pair of local scores shares the initials line. The door keeps the full board.
    band.setAttribute('aria-label', 'Local board');
    const best = cabinetBoardRows(profile, options).slice(0, 2);
    band.appendChild(node(doc, 'span', 'sf-cabinet-board__label', 'Local'));
    for (const row of best) {
      const name = row.initials || (row.id === options.current ? 'You' : 'Guest');
      const score = node(doc, 'span', 'sf-cabinet-board__score', name + ' ' + row.result.score);
      score.dataset.entryId = row.id;
      band.appendChild(score);
    }
    return band;
  }
  band.appendChild(node(doc, 'h2', 'k-caps', 'Local board'));
  const rows = cabinetBoardRows(profile, options);
  if (!rows.length) band.appendChild(node(doc, 'p', 'k-t-fine', 'Finish a Swarm run to start this local board.'));
  let group = null, list;
  for (const row of rows) {
    if (row.group !== group) {
      group = row.group;
      const res = row.result;
      band.appendChild(node(doc, 'p', 'k-t-fine', `${survivalArenaById(res.arenaId)?.label || 'Arena'}${res.dailyDateKey ? ` · Daily ${res.dailyDateKey}` : ''}`));
      list = node(doc, 'ul', 'k-rows'); band.appendChild(list);
    }
    const p = roundProgress(row.result);
    const li = node(doc, 'li', 'k-row', [
      row.rank == null ? 'Unranked' : '#' + row.rank, row.initials || 'Guest',
      p.highestRoundEntered != null && 'Round ' + p.highestRoundEntered, yearsWords(row.result.score),
    ].filter(Boolean).join(' · '));
    li.dataset.entryId = row.id; list.appendChild(li);
  }
  return band;
}

export function createCabinetEntryBand({ doc, result, onSaved = () => {} }) {
  const profile = loadCrucibleMeta();
  const entry = profile.cabinet.entries.find(row => row.id === result?.cabinetEntryId);
  if (!entry) return null;
  const band = node(doc, 'section', 'sf-crres__band sf-cabinet-entry');
  const label = node(doc, 'label', 'k-t-fine', 'Initials');
  const input = node(doc, 'input', 'k-input'); input.type = 'text'; input.maxLength = 3;
  input.setAttribute('maxlength', '3'); input.setAttribute('aria-label', 'Your initials');
  input.value = entry.initials || ''; input.autocomplete = 'off'; label.appendChild(input); band.appendChild(label);
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const cellsWrap = node(doc, 'div', 'sf-cabinet-entry__cells');
  cellsWrap.setAttribute('role', 'listbox'); cellsWrap.setAttribute('aria-label', 'Your initials');
  cellsWrap.dataset.padOwnsArrows = 'true';
  const cells = [];
  const normalizeChar = (value, fallback = 'A') => {
    const ch = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return letters.includes(ch[0] || '') ? ch[0] : fallback;
  };
  const syncCells = () => {
    const value = (input.value || '').toUpperCase().padEnd(3, 'A').slice(0, 3);
    cells.forEach((cell, index) => {
      cell.textContent = value[index];
      cell.setAttribute('aria-selected', doc.activeElement === cell ? 'true' : 'false');
    });
  };
  for (let index = 0; index < 3; index += 1) {
    const cell = node(doc, 'button', 'sf-cabinet-entry__cell', 'A');
    cell.type = 'button'; cell.dataset.cellIndex = String(index); cell.tabIndex = -1; cell.hidden = true;
    cell.setAttribute('role', 'option'); cell.setAttribute('aria-label', `Initial ${index + 1}`);
    cell.addEventListener('focus', syncCells);
    cells.push(cell); cellsWrap.appendChild(cell);
  }
  band.insertBefore(cellsWrap, label.nextSibling);
  syncCells();
  const padMode = () => doc.documentElement?.classList?.contains('sf-gamepad-focus') === true;
  const syncEntryMode = () => {
    const pad = padMode() && band.contains(doc.activeElement);
    band.classList.toggle('is-pad-entry', pad);
    input.hidden = pad;
    input.tabIndex = pad ? -1 : 0;
    cells.forEach((cell) => { cell.hidden = !pad; cell.tabIndex = pad ? 0 : -1; });
    if (pad && (doc.activeElement === input || !band.contains(doc.activeElement))) cells[0].focus();
  };
  band.addEventListener('focusin', syncEntryMode);
  band.addEventListener('focusout', () => setTimeout(syncEntryMode, 0));
  input.addEventListener('input', syncCells);
  const moveCellFocus = (from, delta) => cells[(from + delta + cells.length) % cells.length].focus();
  cellsWrap.addEventListener('keydown', (event) => {
    if (!band.classList.contains('is-pad-entry')) return;
    const cell = event.target.closest?.('.sf-cabinet-entry__cell');
    if (!cell) return;
    const index = cells.indexOf(cell);
    const value = (input.value || '').toUpperCase().padEnd(3, 'A').slice(0, 3);
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault(); event.stopPropagation();
      const offset = event.key === 'ArrowUp' ? 1 : -1;
      const at = letters.indexOf(normalizeChar(value[index]));
      const next = letters[(at + offset + letters.length) % letters.length];
      input.value = `${value.slice(0, index)}${next}${value.slice(index + 1)}`;
      syncCells();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const delta = event.key === 'ArrowLeft' ? -1 : 1;
      // The end cells hand the pad back to the plate (Right from the last cell reaches Save initials).
      if (index + delta < 0 || index + delta >= cells.length) return;
      event.preventDefault(); event.stopPropagation();
      moveCellFocus(index, delta);
    }
  });
  cellsWrap.addEventListener('click', (event) => {
    const cell = event.target.closest?.('.sf-cabinet-entry__cell');
    if (!cell) return;
    if (band.classList.contains('is-pad-entry') && event.detail === 0) {
      event.preventDefault(); event.stopPropagation(); save.click(); return;
    }
    cell.focus();
  });
  const actions = node(doc, 'div', 'k-words k-words--row');
  const save = node(doc, 'button', 'k-word', 'Save initials'); save.type = 'button';
  const skip = node(doc, 'button', 'k-word sf-cabinet-entry__skip', 'Skip'); skip.type = 'button';
  actions.appendChild(save); actions.appendChild(skip); band.appendChild(actions);
  const status = node(doc, 'p', 'k-t-fine'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  band.appendChild(status);
  const boardOptions = { recordRules: entry.result.recordRules, dailyDateKey: entry.result.dailyDateKey || null,
    compact: true, current: entry.id };
  let board = renderCabinetBoard(doc, profile, boardOptions);
  band.appendChild(board);
  save.addEventListener('click', () => {
    const saved = submitCabinetInitials(entry.id, input.value);
    status.textContent = saved.ok ? `Saved as ${saved.initials}.` : saved.reason;
    if (!saved.ok) return;
    input.value = saved.initials;
    const replacement = renderCabinetBoard(doc, saved.profile, boardOptions);
    band.removeChild(board); board = replacement; band.appendChild(board); onSaved(saved.initials);
  });
  skip.addEventListener('click', () => { status.textContent = 'Skipped.'; });
  // Enter in the field saves, the way a cabinet takes initials. The plate's Enter-for-Again key
  // handler skips text fields, so without this the press would do nothing.
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault(); e.stopPropagation(); save.click();
  });
  return band;
}
