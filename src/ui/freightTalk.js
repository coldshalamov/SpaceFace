// PLAY-FREIGHT-TALKS: the pilots stuck to the haul complain, one at a time, on a strip of tape beside
// the lump. Words and picks live in src/data/freightTalk.js. Page only: it hears the haul events the
// simulation already sends and sends nothing back.
//
// It is the lowest voice in the game. A saying never starts over another line (a warning, Kiln, the
// loudspeaker), a round card, a lesson or the pilot cards, and is cut at once if one arrives.
import { ensureStyle } from './kit/style.js';
import { visibleTeachingCardId, swarmRoundLessonState } from './swarmTeaching.js';
import { flightWarningByState } from './hudAvoidRects.js';
import { newPilotRunNumber } from './crucibleLaunch.js';
import { loadCrucibleMeta } from '../systems/survivalRecords.js';
import { fillFreightLine, freightNameFor, pickFreightSaying } from '../data/freightTalk.js';
import { foundryHallContains, foundryHallOnPartition, planFoundryHall } from '../data/foundryHall.js';
import { hash32 } from '../core/rng.js';
import { swarmLuckSeed } from '../core/runState.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';

export const FREIGHT_LINE_S = 1.6;
export const FREIGHT_GAP_S = 6;
export const FREIGHT_NEW_PILOT_QUIET_S = 60;
const LOOK_S = 0.25;
const HELD_S = 12;
const WAIT_S = 2;
/** The first words of a haul and the quiet between rounds are worth waiting for. */
const WAIT_BY_MOMENT = Object.freeze({ first: 6, ball: 6, breath: 8 });
/** Cut this soon, nobody read it: it is asked again instead of being spent. */
const UNREAD_S = 0.5;
const PLACE_GAP = 16;

const CSS = `
.sf-freight { position:absolute; left:0; top:0; white-space:nowrap; background:#D8D2BF; color:#14161A;
  padding:3px 12px; font-size:14px; line-height:1.35; transform:rotate(-1.5deg);
  clip-path:polygon(0 12%, 3% 0, 100% 4%, 97% 30%, 100% 55%, 96% 78%, 99% 100%, 4% 96%, 0 74%, 3% 48%); }
.sf-freight__name { font-family:var(--dp-face-stencil); margin-right:8px; text-transform:uppercase; }
.sf-freight__line { font-family:var(--dp-face-read); font-weight:700; }
html.sf-caption-size-small .sf-freight { font-size:13px; }
html.sf-caption-size-large .sf-freight { font-size:19px; }
`;

export function createFreightTalk({ bus, state, helpers, registry }) {
  const used = new Set();
  const saidThisHaul = new Set();
  const screen = { x: 0, y: 0, onScreen: true };
  const world = { x: 0, y: 0, z: 0 };
  let aboard = [];
  let n = 0;
  let onRope = false;
  let coreId = null;
  let lumpRadius = 0;
  let boardedAt = 0;
  let lookAt = 0;
  let pending = null;
  let saying = null;
  let quietUntil = 0;
  let newPilotUntil = 0;
  let hall = null;
  let voiceId = null;
  let node = null;
  let nameNode = null;
  let lineNode = null;

  const now = () => Number(state.simTime) || 0;
  const inSwarm = () => state.run?.kind === 'survival' && isSwarmRuleset(state.run.ruleset);

  function hide() { if (node && !node.hidden) node.hidden = true; }

  /** The saying is over, however it ended; the quiet after it starts now. */
  function end() {
    if (!saying) return;
    saying = null;
    quietUntil = now() + FREIGHT_GAP_S;
    hide();
  }

  function cut() {
    if (!saying) return;
    if (now() - saying.startedAt < UNREAD_S) {
      used.delete(saying.id);
      pending = { moment: saying.moment, at: now() };
      saying = null;
      hide();
      return;
    }
    end();
  }

  function endHaul() {
    aboard = [];
    onRope = false;
    coreId = null;
    pending = null;
  }

  function ask(moment) {
    if (!aboard.length || !inSwarm()) return;
    if (moment !== 'joined') {
      if (saidThisHaul.has(moment)) return;
      saidThisHaul.add(moment);
    }
    pending = { moment, at: now() };
  }

  function speakerFor(moment, id) {
    if (moment === 'shaken') return aboard.shaken || null;
    if (moment === 'first' || moment === 'ball' || moment === 'joined' || moment === 'five') {
      return aboard[aboard.length - 1];
    }
    return aboard[hash32('freight-who', swarmLuckSeed(state.run), id) % aboard.length];
  }

  function start(moment) {
    const shaken = moment === 'shaken';
    const pick = pickFreightSaying({
      seed: swarmLuckSeed(state.run), moment, used, aboard: aboard.length + (shaken ? 1 : 0),
    });
    if (!pick) return;
    const who = speakerFor(moment, pick.id);
    if (!who) return;
    const other = shaken ? aboard[0] : aboard[(aboard.indexOf(who) + 1) % aboard.length];
    used.add(pick.id);
    saying = {
      id: pick.id, moment, startedAt: now(), index: -1,
      lines: pick.lines.map((text, i) => ({
        name: i ? other : who, text: fillFreightLine(text, i ? who : other),
      })),
    };
  }

  function make(layer) {
    const doc = layer.ownerDocument || globalThis.document;
    ensureStyle(doc, 'sf-freight-css', CSS);
    node = doc.createElement('div');
    node.className = 'sf-freight';
    node.setAttribute('aria-hidden', 'true');
    node.hidden = true;
    nameNode = doc.createElement('span');
    nameNode.className = 'sf-freight__name';
    lineNode = doc.createElement('span');
    lineNode.className = 'sf-freight__line';
    node.appendChild(nameNode);
    node.appendChild(lineNode);
  }

  /** Under the lump, else over it, else not at all. */
  function place(layer) {
    const pos = state.entities?.get?.(coreId)?.pos;
    const project = helpers?.worldToScreen;
    if (!pos || !project) return hide();
    world.x = pos.x; world.z = pos.z;
    const centre = helpers.worldToScreen(world, screen);
    if (!centre || centre.onScreen === false || !Number.isFinite(centre.x)) return hide();
    const cx = centre.x, cy = centre.y;
    world.x = pos.x + lumpRadius;
    const rim = helpers.worldToScreen(world, screen);
    const r = rim && Number.isFinite(rim.x) ? Math.hypot(rim.x - cx, rim.y - cy) : 0;
    node.hidden = false;
    const w = node.offsetWidth || 260, h = node.offsetHeight || 26;
    const view = layer.ownerDocument?.defaultView;
    const width = view?.innerWidth || Infinity, height = view?.innerHeight || Infinity;
    const blocks = registry?.get?.('ui')?.hud?.getFlightTextObstacles?.() || [];
    const fits = (top) => {
      const left = cx - w / 2;
      if (left < 12 || top < 12 || left + w > width - 12 || top + h > height - 12) return false;
      for (const b of blocks) {
        const right = b.right ?? b.left + b.width, bottom = b.bottom ?? b.top + b.height;
        if (left < right && left + w > b.left && top < bottom && top + h > b.top) return false;
      }
      return true;
    };
    let top = cy + r + PLACE_GAP;
    if (!fits(top)) top = cy - r - PLACE_GAP - h;
    if (!fits(top)) return hide();
    node.style.left = `${Math.round(cx - w / 2)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  /** Where the lump is, four times a second. */
  function look(t) {
    if (t < lookAt) return;
    lookAt = t + LOOK_S;
    if (t - boardedAt >= HELD_S) ask('held');
    const pos = state.entities?.get?.(coreId)?.pos;
    if (!pos) return;
    for (const e of state.entityList || []) {
      if (e?.data?.boss && e.alive !== false && e.pos
        && Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) <= 500) {
        ask(hall && state.run.wave === 5 ? 'maw' : 'boss');
        break;
      }
    }
    if (!hall) return;
    if (hall.presses.some((p) => Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) <= 260)) ask('press');
    if (!foundryHallContains(hall, pos.x, pos.z, lumpRadius, 110)
      || foundryHallOnPartition(hall, pos.x, pos.z, lumpRadius + 110)) ask('wall');
  }

  function reset() {
    endHaul();
    used.clear();
    saidThisHaul.clear();
    n = 0;
    saying = null;
    quietUntil = 0;
    hide();
  }

  const offs = [];
  const on = (event, fn) => { const off = bus?.on?.(event, (p) => fn(p || {})); if (off) offs.push(off); };
  on('run:started', () => {
    reset();
    let fresh = false;
    try { fresh = newPilotRunNumber(loadCrucibleMeta()) === 1; } catch { /* no profile: not new */ }
    newPilotUntil = fresh ? now() + FREIGHT_NEW_PILOT_QUIET_S : 0;
  });
  on('haul:grew', (p) => {
    n += 1;
    if (p.count === 1) { endHaul(); saidThisHaul.clear(); boardedAt = now(); }
    aboard.push(freightNameFor(swarmLuckSeed(state.run), n));
    onRope = true;
    coreId = p.coreId;
    lumpRadius = p.lumpRadius || 0;
    if (p.count === 1) {
      ask(state.entities?.get?.(p.coreId)?.data?.houseBall === true ? 'ball' : 'first');
    } else if (p.count <= 4) ask('joined');
    else ask('five');
  });
  on('haul:shed', (p) => {
    const left = aboard.splice(Math.max(0, aboard.length - p.count), p.count);
    if (p.lumpRadius) lumpRadius = p.lumpRadius;
    if (!aboard.length || !left.length) return;
    aboard.shaken = left[left.length - 1];
    ask('shaken');
  });
  on('haul:dropped', () => { endHaul(); end(); });
  on('haul:burst', (p) => { if (p.coreId === coreId) { endHaul(); end(); } });
  on('haul:launched', (p) => { coreId = p.coreId; onRope = false; ask('letGo'); });
  on('haul:caught', (p) => { coreId = p.coreId; onRope = true; });
  on('run:draftResolved', () => ask('breath'));
  on('survivalArena:hallBuilt', (p) => { hall = planFoundryHall({ at: p.at }); });
  on('survivalArena:hallReleased', () => { hall = null; });
  on('voice:surface', (p) => { voiceId = p.id; cut(); });
  on('voice:clear', (p) => { if (p.id === voiceId) voiceId = null; });

  return {
    update(at, busy, layer) {
      const t = now();
      if (!inSwarm() || !layer) return hide();
      if (onRope && aboard.length) look(t);
      if (saying && !aboard.length) end();
      const hushed = busy || voiceId != null || t < newPilotUntil
        || !!visibleTeachingCardId() || !!swarmRoundLessonState()?.visible
        || !!state.ui?.screenStack?.length || !!flightWarningByState.get(state)?.placement;
      if (hushed) cut();
      if (pending && t - pending.at > (WAIT_BY_MOMENT[pending.moment] || WAIT_S)) pending = null;
      if (!hushed && !saying && pending && t >= quietUntil) {
        const { moment } = pending;
        pending = null;
        start(moment);
      }
      if (!saying) return;
      const index = Math.floor((t - saying.startedAt) / FREIGHT_LINE_S + 1e-6);
      if (index >= saying.lines.length) return end();
      if (!node) make(layer);
      if (node.parentNode !== layer) layer.appendChild(node);
      const line = saying.lines[index];
      if (index !== saying.index) {
        saying.index = index;
        nameNode.textContent = line.name;
        lineNode.textContent = line.text;
        const pos = state.entities?.get?.(coreId)?.pos;
        bus?.emit?.('freight:said', {
          id: saying.id, name: line.name, text: line.text, x: pos?.x ?? 0, z: pos?.z ?? 0,
        });
      }
      place(layer);
    },
    reset,
    destroy() {
      for (const off of offs) off();
      offs.length = 0;
      reset();
      node?.remove?.();
      node = null;
    },
  };
}
