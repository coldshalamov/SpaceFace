// The one planner of Adventure's light packs: how many, which kinds, where from, in what rhythm, and when they
// give up. Rows come through helpers.pack.spawn like Swarm's. Nothing here is saved; battle.reset drops it all.
import * as L from '../core/battle/battleLayout.js';
import { LIGHT_PACK as P } from '../data/lightPacks.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { sectorSecurityOf } from '../data/encounters/planning.js';
import { XP } from '../world/adventureXp.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { isHostileToPlayer } from './scannerReadModel.js';

const NOT_YET = new Set(['offer', 'staging']);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const adventure = (state) => !state.run?.phase || state.run.phase === 'inactive' || state.run.kind !== 'survival';

export function createLightPacks(battle) {
  /** encounterId -> pack. */
  const packs = new Map();
  /** `slot:gen` of a row born to a pack -> its tag. */
  const tags = new Map();

  const state = () => battle.state;
  const player = () => state().entities?.get?.(state().playerId) || null;

  /** Fighters of an encounter that are on the pirate side and out to fight. */
  function raidersOf(live) {
    const out = [], pilot = player();
    for (const id of live.ids || []) {
      const e = state().entities.get(id);
      if (!e || e.alive === false || e.type !== 'ship' || e.team === pilot?.team || e.team === 0) continue;
      if (e.data?.ai?.passive === true || e.data?.ai?.lawful === true || e.data?.boss || !P.kinds[e.factionId]) continue;
      out.push(e);
    }
    return out;
  }

  /** The fight is on: past any demand or staging, and somebody is after the pilot's side. */
  function fighting(live, raiders) {
    if (NOT_YET.has(live.phase) || live.phase === 'done') return false;
    if (live.phase === 'conflict') return true;
    const pilot = player();
    return raiders.some((e) => {
      const target = state().entities.get(e.data?.combat?.targetId);
      return !!target && target.team === pilot?.team;
    });
  }

  /** Waves come in beside the encounter's ships, never to a pilot who is somewhere else in the sector. */
  function near(raiders) {
    const at = player().pos;
    return raiders.some((e) => Math.hypot(e.pos.x - at.x, e.pos.z - at.z) <= P.joinWu);
  }

  function plan(live, raiders) {
    let alive = 0;
    for (const pack of packs.values()) alive += pack.left + pack.alive;
    const security = clamp(sectorSecurityOf(state()), 0, 1);
    const danger = P.wildest + (P.calmest - P.wildest) * security;
    const size = clamp(Math.round(raiders.length * P.perShip * (P.tier[live.tier] || 1) * danger), P.min, P.max);
    const total = Math.min(size, P.maxAlive - alive);
    // Never the last few rows of the room: they would carry the whole pack's pay. Plan again when there is space.
    if (total < P.min) return;
    let xp = 0;
    for (const e of raiders) xp += clamp((Number(e.hullMax) || 150) * XP.killPerHull, XP.killMin, XP.killMax);
    const factionId = raiders[0].factionId;
    const pilot = player();
    const lead = raiders[0];
    const share = P.payGrowth * raiders.length / total;
    packs.set(live.id, {
      id: live.id, left: total, alive: 0, wave: 0, nextAt: state().simTime || 0, leaving: false,
      bearing: Math.atan2(lead.pos.z - pilot.pos.z, lead.pos.x - pilot.pos.x),
      // The law clears the killer of a fighter that was plainly after him (lawSecurity: clearlyHostile and not
      // lawful). A row standing for one costs no standing with its own faction either.
      tag: Object.freeze({ packId: live.id, factionId, share, xp: P.payGrowth * xp / total,
        cleared: raiders.every((e) => isHostileToPlayer(e, pilot.team, state())) }),
    });
  }

  function send(pack, pilot, live) {
    if (!pack.left || (state().simTime || 0) < pack.nextAt || state().mode !== 'flight' || !near(raidersOf(live))) return;
    const rng = mulberry32(hash32(state().meta?.seed || 1, pack.id, 'lightPack', pack.wave));
    const mix = P.kinds[pack.tag.factionId];
    const weight = mix.reduce((n, [, w]) => n + w, 0);
    const count = Math.min(P.waveSize, pack.left);
    // The first packs come from where the raiders are; later ones work round the pilot.
    const bearing = pack.bearing + (pack.wave % 3 - 1) * P.spreadRad * (pack.wave ? 1 : 0);
    for (let i = 0; i < count; i++) {
      let roll = rng() * weight, enemyId = mix[0][0];
      for (const [id, w] of mix) { roll -= w; if (roll <= 0) { enemyId = id; break; } }
      const angle = bearing + (rng() - 0.5) * P.spreadRad;
      const reach = P.spawnWu + rng() * P.depthWu;
      battle.pack.spawn({ enemyId, swarm: true, tag: pack.tag,
        x: pilot.pos.x + Math.cos(angle) * reach, z: pilot.pos.z + Math.sin(angle) * reach });
    }
    pack.left -= count;
    pack.wave++;
    pack.nextAt = (state().simTime || 0) + P.waveGapS;
  }

  /** Give up: no more waves, no more attacks, straight out until off screen. */
  function leave(table, slot, pilot) {
    const { body, mark } = table.world;
    const x = table.x(slot) - pilot.pos.x, z = table.z(slot) - pilot.pos.z;
    const d = Math.hypot(x, z);
    if (d > P.goneWu) { table.free(slot); return; }
    mark.FLAGS[slot] |= L.FLAG_NOSTEER;
    body.HX[slot] = d > 0 ? x / d : 1;
    body.HZ[slot] = d > 0 ? z / d : 0;
    body.VX[slot] = body.HX[slot] * P.leaveSpeed;
    body.VZ[slot] = body.HZ[slot] * P.leaveSpeed;
  }

  /** A ship of another side that takes part in a fight: a wingman, or one that has raiders on its mind. */
  function defends(e) {
    if (!e || e.type !== 'ship' || e.alive === false || e.id === state().playerId || e.team === 1) return false;
    if (!e.data?.weapons?.length || e.data.ai?.passive === true) return false;
    if (e.team === player()?.team) return true;
    return state().entities.get(e.data?.combat?.targetId)?.team === 1;
  }

  return {
    get active() { return packs.size > 0 || tags.size > 0; },

    reset() { packs.clear(); tags.clear(); },

    /** Called by the battle system once a step, before births. */
    update() {
      const s = state(), pilot = player();
      const on = bigSwarmOn(s.settings);
      if ((!on && !this.active) || !adventure(s) || !pilot?.pos) return;
      const lives = s.encounterDirector?.live || {};
      if (on && s.mode === 'flight' && pilot.alive !== false) {
        for (const id in lives) {
          const live = lives[id];
          if (packs.has(id) || live?.deck !== 'combat' || P.excluded.includes(live.shapeId) || /_intro$/.test(live.shapeId)) continue;
          const raiders = raidersOf(live);
          if (raiders.length >= P.minRaiders && near(raiders) && fighting(live, raiders)) plan(live, raiders);
        }
      }
      for (const pack of packs.values()) {
        const live = lives[pack.id];
        if (!pack.leaving && (!on || pilot.alive === false || !live || live.phase === 'done')) {
          pack.leaving = true;
          pack.left = 0;
          battle.dropQueued(pack.tag);
        }
        if (live) send(pack, pilot, live);
        // Over once nothing of it is left; a finished encounter gets no second pack.
        if (pack.leaving && !live && ![...tags.values()].some((tag) => tag.packId === pack.id)) packs.delete(pack.id);
      }
    },

    born(slot, gen, tag) { tags.set(`${slot}:${gen}`, tag); },
    tagAt(slot, gen) { return tags.get(`${slot}:${gen}`) || null; },
    died(slot, gen) {
      const key = `${slot}:${gen}`, tag = tags.get(key) || null;
      tags.delete(key);
      return tag;
    },

    /** After births and the outside list: count, send leavers out, and give some gunners another enemy. */
    steer(table, outside) {
      if (!this.active) return;
      const pilot = player();
      const { mark, body } = table.world;
      const kinds = battle.kinds().meta;
      for (const pack of packs.values()) pack.alive = 0;
      let foes = null;
      for (const [key, tag] of tags) {
        const [slot, gen] = key.split(':').map(Number);
        if (mark.GEN[slot] !== gen || !mark.CLASS[slot]) { tags.delete(key); continue; }
        const pack = packs.get(tag.packId);
        if (pack) pack.alive++;
        // Held by the Rope: its full body is playing it.
        if (mark.CLASS[slot] === L.HELD) continue;
        mark.OWNERID[slot] = 0;
        if (!pack || pack.leaving) { if (pilot?.pos) leave(table, slot, pilot); continue; }
        const pattern = kinds[mark.KIND[slot]].pattern;
        if (mark.SERIAL[slot] % P.preyEvery || (pattern !== 'GUN' && pattern !== 'SNIPE')) continue;
        foes ||= outside.map((e, i) => ({ e, i })).filter(({ e, i }) => i > 0 && defends(e));
        let best = P.preyWu * P.preyWu;
        const x = body.X[slot] + table.origin.x, z = body.Z[slot] + table.origin.z;
        for (const { e, i } of foes) {
          const d = (e.pos.x - x) ** 2 + (e.pos.z - z) ** 2;
          if (d < best) { best = d; mark.OWNERID[slot] = i + 1; }
        }
      }
    },

    /** Another side's ship may shoot rows while a pack is out. */
    takesShot(ownerId) {
      if (!tags.size) return false;
      const owner = state().entities.get(ownerId);
      return (owner?.type === 'ship' || owner?.type === 'drone') && owner.team !== 1;
    },

    /** The bearing an allied ship with nothing else to shoot should fire on, or null. */
    defendAim(e) {
      if (!tags.size || !defends(e)) return null;
      const t = battle._table;
      const i = t.nearest(e.pos.x, e.pos.z, P.defendWu);
      return i < 0 ? null : Math.atan2(t.z(i) - e.pos.z, t.x(i) - e.pos.x);
    },

    adventure: () => adventure(state()),
  };
}
