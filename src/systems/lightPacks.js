// The one planner of Adventure's light packs: how many, which kinds, where from, in what rhythm, and when they
// give up. Rows come through helpers.pack.spawn like Swarm's. What is still in the fight is saved by the battle
// system (the lightPacks section); battle.reset drops the rest.
import * as L from '../core/battle/battleLayout.js';
import { LIGHT_PACK as P } from '../data/lightPacks.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { sectorSecurityOf } from '../data/encounters/planning.js';
import { XP } from '../world/adventureXp.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { isHostileToPlayer } from './scannerReadModel.js';

const NOT_YET = new Set(['offer', 'staging']);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Saved numbers: kinematics to 1/100, hull and shield to 1/10. share/xp stay exact (they are the pay). */
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
// A body still alive never saves as 0: the reader takes that for a damaged pack and drops all of it.
const savedHull = (v) => Math.max(0.1, r1(v));
const plain = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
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
      id: live.id, led: true, left: total, next: 0, alive: 0, wave: 0, nextAt: state().simTime || 0, leaving: false,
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
      battle.pack.spawn({ enemyId, swarm: true, tag: rowTag(pack),
        x: pilot.pos.x + Math.cos(angle) * reach, z: pilot.pos.z + Math.sin(angle) * reach });
    }
    pack.left -= count;
    pack.wave++;
    pack.nextAt = (state().simTime || 0) + P.waveGapS;
  }

  /**
   * What one row of the pack is worth, and who it is: its pack and its number in it. Coins, XP and standing are
   * settled from that, so a row pays the same whatever slot it sits in and however often the raid was reloaded.
   */
  function rowTag(pack, n = pack.next++) {
    const root = pack.id.replace(/^saved:/, '');
    return Object.freeze({ ...pack.tag, n, identity: `light:${root}#${n}`,
      turn: (hash32('lightRow', root) / 2 ** 32 + n * 0.6180339887498949) % 1 });
  }

  /** Where one of the pack's rows stands now: the table, or its held body's own place. */
  function rowPos(slot, gen) {
    const t = battle._table;
    if (!t) return null;
    const cls = t.world.mark.CLASS[slot];
    if (cls === L.HELD) { const f = battle.bodies?.bodyFacts?.(slot, gen); return f ? { x: f.x, z: f.z } : null; }
    return cls === L.ENEMY && !t.dead(slot) ? { x: t.x(slot), z: t.z(slot) } : null;
  }

  /** A restored pack has no encounter to judge nearness by: its waves come in beside its own living rows. */
  function sendSaved(pack, pilot) {
    if (!pack.left || (state().simTime || 0) < pack.nextAt || state().mode !== 'flight') return;
    const mix = P.kinds[pack.tag.factionId];
    if (!mix) { pack.left = 0; return; }
    let ax = pilot.pos.x, az = pilot.pos.z;
    for (const [key, tag] of tags) {
      if (tag.packId !== pack.id) continue;
      const [slot, gen] = key.split(':').map(Number);
      const at = rowPos(slot, gen);
      if (at) { ax = at.x; az = at.z; break; }
    }
    const rng = mulberry32(hash32(state().meta?.seed || 1, pack.id, 'lightPack', pack.wave));
    const weight = mix.reduce((n, [, w]) => n + w, 0);
    const count = Math.min(P.waveSize, pack.left);
    const bearing = Math.atan2(az - pilot.pos.z, ax - pilot.pos.x) + (pack.wave % 3 - 1) * P.spreadRad * (pack.wave ? 1 : 0);
    for (let i = 0; i < count; i++) {
      let roll = rng() * weight, enemyId = mix[0][0];
      for (const [id, w] of mix) { roll -= w; if (roll <= 0) { enemyId = id; break; } }
      const angle = bearing + (rng() - 0.5) * P.spreadRad;
      const reach = P.spawnWu + rng() * P.depthWu;
      battle.pack.spawn({ enemyId, swarm: true, tag: rowTag(pack),
        x: ax + Math.cos(angle) * reach, z: az + Math.sin(angle) * reach });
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
        // A restored pack (led false) has no encounter: a missing live record is not a reason to leave.
        // Setting off and a dead pilot treat it like any other pack.
        if (!pack.leaving && (!on || pilot.alive === false || (pack.led && (!live || live.phase === 'done')))) {
          pack.leaving = true;
          pack.left = 0;
          battle.dropQueued(pack.tag);
        }
        if (!pack.leaving) { if (pack.led) { if (live) send(pack, pilot, live); } else sendSaved(pack, pilot); }
        // Over once nothing of it is left; a finished encounter gets no second pack.
        if (pack.leaving && !live && ![...tags.values()].some((tag) => tag.packId === pack.id)) packs.delete(pack.id);
        else if (!pack.led && !pack.left && ![...tags.values()].some((tag) => tag.packId === pack.id)
          && !(battle._queue || []).some((q) => q.tag?.packId === pack.id)) packs.delete(pack.id);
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

    /**
     * The save section, or undefined when nothing is left to save (so the key stays out of the file).
     * A held row is written from its body and comes back free; the live hold is only read, never touched.
     * Dead-marked rows, leaving packs and other classes (wreck pieces, mines) are not written.
     */
    serialize() {
      const t = battle._table, kinds = battle.kinds();
      const byPack = new Map();
      const add = (packId, row) => {
        let list = byPack.get(packId);
        if (!list) byPack.set(packId, list = []);
        list.push(row);
      };
      if (t) {
        const { body, mark } = t.world;
        for (const [key, tag] of tags) {
          const pack = packs.get(tag.packId);
          if (!pack || pack.leaving) continue;
          const [slot, gen] = key.split(':').map(Number);
          if (mark.GEN[slot] !== gen || (mark.FLAGS[slot] & L.FLAG_DEAD)) continue;
          const cls = mark.CLASS[slot];
          if (cls !== L.ENEMY && cls !== L.HELD) continue;
          const kind = mark.KIND[slot];
          if (kind >= kinds.broodFirst) continue;
          const enemyId = kinds.meta[kind]?.id;
          if (!enemyId) continue;
          const f = cls === L.HELD ? battle.bodies?.bodyFacts?.(slot, gen)
            : { x: t.x(slot), z: t.z(slot), vx: body.VX[slot], vz: body.VZ[slot], hx: body.HX[slot], hz: body.HZ[slot],
              hull: body.HULL[slot], shield: body.SHIELD[slot], burn: body.BURN[slot] };
          if (!f || !(f.hull > 0)) continue;
          add(pack.id, [enemyId, r2(f.x), r2(f.z), r2(f.vx), r2(f.vz), r2(f.hx), r2(f.hz),
            savedHull(f.hull), r1(f.shield), r2(f.burn), r2(body.CREDIT[slot]), tag.n]);
        }
      }
      for (const q of battle._queue || []) {
        if (!q.tag) continue;
        const pack = packs.get(q.tag.packId);
        if (!pack || pack.leaving || q.kind >= kinds.broodFirst) continue;
        const enemyId = kinds.meta[q.kind]?.id;
        if (!enemyId) continue;
        const hull = Number.isFinite(q.hull) ? q.hull : kinds.rows[q.kind]?.HULL;
        if (!(hull > 0)) continue;
        add(pack.id, [enemyId, r2(q.x), r2(q.z), r2(q.vx || 0), r2(q.vz || 0), r2(q.hx || 0), r2(q.hz || 0),
          savedHull(hull), r1(Number.isFinite(q.shield) ? q.shield : (kinds.rows[q.kind]?.SHIELD || 0)),
          r2(q.burn || 0), r2(q.credit || 0), q.tag.n]);
      }
      const now = state().simTime || 0, out = [];
      for (const pack of packs.values()) {
        if (pack.leaving) continue;
        const rows = byPack.get(pack.id) || [];
        if (!rows.length && !pack.left) continue;
        out.push({ id: pack.id, factionId: pack.tag.factionId, share: pack.tag.share, xp: pack.tag.xp,
          cleared: pack.tag.cleared, left: pack.left, next: pack.next, wave: pack.wave,
          wait: r2(Math.max(0, pack.nextAt - now)), rows });
      }
      return out.length ? { v: 1, packs: out } : undefined;
    },

    /** Strict validation: a bad pack is dropped whole, the rest still loads. null = nothing usable. */
    restoreData(value) {
      if (!plain(value) || value.v !== 1 || !Array.isArray(value.packs)) return null;
      const kinds = battle.kinds();
      const out = [], seen = new Set();
      let total = 0;
      for (const raw of value.packs) {
        if (!plain(raw)) continue;
        const { id, factionId, share, xp, cleared, left, next, wave, wait, rows } = raw;
        if (typeof id !== 'string' || !id || seen.has(id)) continue;
        if (typeof factionId !== 'string' || !P.kinds[factionId]) continue;
        if (!Number.isFinite(share) || share < 0 || !Number.isFinite(xp) || xp < 0) continue;
        if (typeof cleared !== 'boolean') continue;
        if (!Number.isInteger(left) || left < 0 || !Number.isInteger(next) || next < 0 || !Number.isInteger(wave) || wave < 0) continue;
        if (!Number.isFinite(wait) || wait < 0 || !Array.isArray(rows)) continue;
        const numbers = new Set();
        let bad = false;
        for (const row of rows) {
          if (!Array.isArray(row) || row.length !== 12 || typeof row[0] !== 'string') { bad = true; break; }
          const idx = kinds.indexOf(row[0], true);
          if (!idx || idx >= kinds.broodFirst || kinds.meta[idx]?.id !== row[0]) { bad = true; break; }
          for (let i = 1; i < 12; i++) if (!Number.isFinite(row[i])) { bad = true; break; }
          // The birth caps hull at the kind's own. Two rows with one number would be the same enemy twice.
          if (bad || !(row[7] > 0) || !Number.isInteger(row[11]) || row[11] < 0 || row[11] >= next || numbers.has(row[11])) { bad = true; break; }
          numbers.add(row[11]);
        }
        if (bad || total + rows.length > P.maxAlive) continue;
        seen.add(id);
        total += rows.length;
        out.push({ id, factionId, share, xp, cleared, left, next, wave, wait, rows: rows.map((row) => [...row]) });
      }
      return out.length ? out : null;
    },

    /** Place validated packs after a load: free again, led by no encounter, rows born like any other birth. */
    install(saved) {
      const now = state().simTime || 0;
      for (const raw of saved) {
        const id = raw.id.startsWith('saved:') ? raw.id : `saved:${raw.id}`;
        if (packs.has(id)) continue;
        const tag = Object.freeze({ packId: id, factionId: raw.factionId, share: raw.share, xp: raw.xp, cleared: raw.cleared });
        const pack = { id, led: false, left: raw.left, next: raw.next, alive: 0, wave: raw.wave,
          nextAt: now + raw.wait, leaving: false, bearing: 0, tag };
        packs.set(id, pack);
        for (const row of raw.rows) {
          battle.pack.spawn({ enemyId: row[0], x: row[1], z: row[2], vx: row[3], vz: row[4], hx: row[5], hz: row[6],
            hull: row[7], shield: row[8], burn: row[9], credit: row[10], swarm: true, tag: rowTag(pack, row[11]) });
        }
      }
    },
  };
}
