// PLAY-FREIGHT-TALKS: the pilots stuck to the haul complain, one at a time, on a strip of tape beside
// the lump. Words and picks live in src/data/freightTalk.js. Page only: it hears the haul events the
// simulation already sends and sends nothing back.
//
// It is the lowest voice in the game. A saying never starts over another line (a warning, Kiln, the
// loudspeaker), a round card, a lesson or the pilot cards, and is cut at once if one arrives.
// What happens to them (a wall, a press, being let go) talks over their small talk, never the reverse.
import { ensureStyle } from './kit/style.js';
import { projectHullRim } from './flightViewProjection.js';
import { subjectHullScreenRect } from './masslineHud.js';
import { visibleTeachingCardId, swarmRoundLessonState } from './swarmTeaching.js';
import { flightWarningByState } from './hudAvoidRects.js';
import { swarmOpenerId } from './swarmGlass.js';
import { fillFreightLine, freightNameFor, pickFreightSaying } from '../data/freightTalk.js';
import { foundryHallContains, foundryHallOnPartition, planFoundryHall } from '../data/foundryHall.js';
import { hash32 } from '../core/rng.js';
import { swarmLuckSeed } from '../core/runState.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';

export const FREIGHT_LINE_S = 1.6;
export const FREIGHT_GAP_S = 4;
export const FREIGHT_NEW_PILOT_QUIET_S = 60;
const LOOK_S = 0.25;
const HELD_S = 12;
const WAIT_S = 2;
/** The first words of a haul and the quiet between rounds are worth waiting for. */
const WAIT_BY_MOMENT = Object.freeze({ first: 6, ball: 6, breath: 8 });
/** These are about this instant: no quiet to sit out, and one may cut a line that has been read. */
const NOW = new Set(['ball', 'wall', 'press', 'maw', 'boss', 'shaken', 'letGo']);
const READ_S = 1;
/** Cut this soon, nobody read it: it is asked again instead of being spent. */
const UNREAD_S = 0.5;
const PLACE_GAP = 16;

const CSS = `
.sf-freight { position:absolute; left:0; top:0; white-space:nowrap; background:#D8D2BF; color:#14161A;
  padding:3px 13px; font-size:17px; line-height:1.35; transform:rotate(-1.5deg);
  clip-path:polygon(0 12%, 3% 0, 100% 4%, 97% 30%, 100% 55%, 96% 78%, 99% 100%, 4% 96%, 0 74%, 3% 48%); }
.sf-freight__name { font-family:var(--dp-face-stencil); margin-right:8px; text-transform:uppercase; }
.sf-freight__line { font-family:var(--dp-face-read); font-weight:700; }
html.sf-caption-size-small .sf-freight { font-size:14px; }
html.sf-caption-size-large .sf-freight { font-size:22px; }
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
  const lastPos = { x: 0, y: 0, z: 0 };
  let lookAt = 0;
  let pending = null;
  let saying = null;
  let quietUntil = 0;
  let startedAt = -Infinity;
  let width = 0;
  let height = 0;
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
      pending ??= { ...saying.asked, at: now() };
    }
    end();
  }

  /** The names go; a last word (let go, knocked off) is still owed and still said. */
  function endHaul() {
    aboard = [];
    onRope = false;
    if (pending && pending.moment !== 'letGo' && pending.moment !== 'shaken') pending = null;
  }

  /** Who speaks is settled now, while they are still aboard; `gone` is the one just knocked off. */
  function ask(moment, gone = null) {
    if (!inSwarm() || !(gone || aboard.length)) return;
    if (moment === 'joined') {
      if (pending) return;
    } else {
      if (saidThisHaul.has(moment)) return;
      saidThisHaul.add(moment);
    }
    const newest = moment === 'first' || moment === 'ball' || moment === 'joined' || moment === 'five';
    const i = newest ? aboard.length - 1
      : hash32('freight-who', swarmLuckSeed(state.run), moment, n) % Math.max(1, aboard.length);
    pending = {
      moment, at: now(), who: gone || aboard[i],
      other: gone ? aboard[0] : aboard.length > 1 ? aboard[(i + 1) % aboard.length] : null,
    };
  }

  function start(asked) {
    const { moment, who, other } = asked;
    const pick = pickFreightSaying({ seed: swarmLuckSeed(state.run), moment, used, aboard: other ? 2 : 1 });
    if (!pick) return;
    used.add(pick.id);
    saying = {
      id: pick.id, asked, startedAt: now(), index: -1,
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

  /** Under the lump, else over it, else not at all: never over the haul's own word or the pilot's ship. A lump that is gone is where it last was. */
  function place(layer, word) {
    if (!helpers?.worldToScreen) return hide();
    const pos = state.entities?.get?.(coreId)?.pos || lastPos;
    lastPos.x = pos.x; lastPos.y = pos.y || 0; lastPos.z = pos.z;
    const centre = helpers.worldToScreen(lastPos, screen);
    if (!centre || centre.onScreen === false || centre.behind || !Number.isFinite(centre.x) || !Number.isFinite(centre.y)) return hide();
    const cx = centre.x, cy = centre.y;
    const rim = projectHullRim(state.render?.camera, helpers.worldToScreen, null, lastPos, lumpRadius, world, screen);
    const r = rim && Number.isFinite(rim.x) && Number.isFinite(rim.y) ? Math.hypot(rim.x - cx, rim.y - cy) : 0;
    node.hidden = false;
    // Measured once a line: its words do not change while it is up.
    if (!width) { width = node.offsetWidth || 260; height = node.offsetHeight || 26; }
    const view = layer.ownerDocument?.defaultView;
    const left = Math.max(12, Math.min((view?.innerWidth || Infinity) - width - 12, cx - width / 2));
    const hits = (top, x, y, w, h) => left < x + w && left + width > x && top < y + h && top + height > y;
    const blocks = registry?.get?.('ui')?.hud?.getFlightTextObstacles?.() || [];
    const tell = flightWarningByState.get(state)?.placement;
    const hull = subjectHullScreenRect(state.entities?.get?.(state.playerId), helpers.worldToScreen);
    const fits = (top) => top >= 12 && top + height <= (view?.innerHeight || Infinity) - 12
      && !(tell && hits(top, tell.x - tell.width / 2, tell.y - tell.height / 2, tell.width, tell.height))
      && !(hull && hits(top, hull.x, hull.y, hull.w, hull.h))
      && !(word && hits(top, word.x - word.width / 2, word.y, word.width, word.height))
      && !blocks.some((b) => hits(top, b.left, b.top, b.width, b.height));
    let top = cy + r + PLACE_GAP;
    if (!fits(top)) top = cy - r - PLACE_GAP - height;
    if (!fits(top)) return hide();
    node.style.left = `${Math.round(left)}px`;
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
    pending = null;
    used.clear();
    saidThisHaul.clear();
    n = 0;
    saying = null;
    quietUntil = 0;
    lookAt = 0;
    voiceId = null;
    hide();
  }

  const offs = [];
  const on = (event, fn) => { const off = bus?.on?.(event, (p) => fn(p || {})); if (off) offs.push(off); };
  on('run:started', () => {
    reset();
    startedAt = now();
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
    if (left.length) ask('shaken', left[left.length - 1]);
  });
  for (const end of ['haul:dropped', 'haul:burst']) on(end, (p) => { if (p.coreId === coreId) endHaul(); });
  // What carried them broke, and the Rope kept hold of its wreck.
  on('tether:rebound', (p) => {
    if (onRope && p.ownerId === state.playerId && p.previousTargetId === coreId) coreId = p.targetId;
  });
  on('haul:launched', (p) => { coreId = p.coreId; onRope = false; ask('letGo'); });
  on('haul:caught', (p) => { coreId = p.coreId; onRope = true; });
  on('run:draftResolved', () => ask('breath'));
  on('survivalArena:hallBuilt', (p) => { hall = planFoundryHall({ at: p.at }); });
  on('survivalArena:hallReleased', () => { hall = null; });
  // A kill receipt or a level-up is not somebody talking.
  on('voice:surface', (p) => {
    if (p.channel !== 'info' && !swarmOpenerId(p.id)) { voiceId = p.id; cut(); }
  });
  on('voice:clear', (p) => { if (p.id === voiceId) voiceId = null; });

  return {
    /** `word`: the haul's stencil while it is up, { x: its middle, y: its top, width, height }. */
    update(busy, layer, word = null) {
      const t = now();
      if (!inSwarm() || !layer) return hide();
      if (onRope && aboard.length) look(t);
      const hushed = busy || voiceId != null
        || (state.run.telemetry?.newPilot === 1 && t < startedAt + FREIGHT_NEW_PILOT_QUIET_S)
        || !!visibleTeachingCardId() || !!swarmRoundLessonState()?.visible
        || !!state.ui?.screenStack?.length;
      if (hushed) cut();
      if (pending && t - pending.at > (WAIT_BY_MOMENT[pending.moment] || WAIT_S)) pending = null;
      if (!hushed && pending && (NOW.has(pending.moment)
        ? !saying || t - saying.startedAt >= READ_S : !saying && t >= quietUntil)) {
        const asked = pending;
        pending = null;
        start(asked);
      }
      if (!saying) return;
      const index = Math.floor((t - saying.startedAt) / FREIGHT_LINE_S + 1e-6);
      if (index >= saying.lines.length) return end();
      if (!node) make(layer);
      if (node.parentNode !== layer) layer.appendChild(node);
      const line = saying.lines[index];
      if (index !== saying.index) {
        saying.index = index;
        width = 0;
        nameNode.textContent = line.name;
        lineNode.textContent = line.text;
      }
      place(layer, word);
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
