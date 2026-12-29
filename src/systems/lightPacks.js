// The one planner of Adventure's light packs: how many, which kinds, where from, in what rhythm, and when they
// give up. Rows come through helpers.pack.spawn like Swarm's. What is still in the fight is saved by the battle
// system (the lightPacks section); battle.reset drops the rest.
import * as L from '../core/battle/battleLayout.js';
import { CREDIT_S } from '../core/battle/lightTable.js';
import { LIGHT_PACK as P } from '../data/lightPacks.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { sectorSecurityOf } from '../data/encounters/planning.js';
import { XP } from '../world/adventureXp.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { isHostileToPlayer } from './scannerReadModel.js';

const NOT_YET = new Set(['offer', 'staging']);
// Sample a quarter second of real travel. Under one fifth of commanded
// speed, reverse for 0.2 s, then sidestep for 0.4 s before heading out.
const CHECK_S = 0.25, STALLED_WU = P.leaveSpeed * CHECK_S / 5;
const REVERSE_S = 0.2, ESCAPE_S = 0.6;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Saved numbers: kinematics to 1/100, hull and shield to 1/10. share/xp stay exact (they are the pay). */
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
// A body still alive never saves as 0: the reader takes that for a damaged pack and drops all of it.
const savedHull = (v) => Math.max(0.1, r1(v));
const plain = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const savedId = (id) => id.startsWith('saved:') ? id : `saved:${id}`;
const encounterId = id => id.replace(/^saved:/, '');
// Allow even a roomful of sponsors paying into the smallest pack. A corrupt
// share would otherwise make the faction ledger loop once per whole kill.
const maxSavedShare = P.payGrowth * P.maxAlive / P.min;
/** A pack's kind mix: an own array of P.kinds only, never an inherited name like "constructor". */
const mixOf = (factionId) => Object.hasOwn(P.kinds, factionId) && Array.isArray(P.kinds[factionId]) ? P.kinds[factionId] : null;
const adventure = (state) => !state.run?.phase || state.run.phase === 'inactive' || state.run.kind !== 'survival';

export function createLightPacks(battle) {
  /** encounterId -> pack. */
  const packs = new Map();
  /** slot -> its born row's tag record, the tag plus the generation it was born in. */
  const tags = new Map();
  // A held or reused slot must never inherit another lifetime's escape turn.
  // Leaving packs do not enter saves. Track progress only while leaving.
  const departures = new WeakMap();
  // Reuse only the numeric slots. The outside list and each ship's allegiance can change every step.
  const defenderSlots = [];

  const lowerClaim = (packId) => { const pack = packs.get(packId); if (pack) pack.claim--; }; // a row gone for good
  const state = () => battle.state;
  const player = () => state().entities?.get?.(state().playerId) || null;

  /** Fighters of an encounter that are on the pirate side and out to fight. */
  function raidersOf(live) {
    const out = [], pilot = player();
    for (const id of live.ids || []) {
      const e = state().entities.get(id);
      if (!e || e.alive === false || e.type !== 'ship' || e.team === pilot?.team || e.team === 0) continue;
      if (e.data?.ai?.passive === true || e.data?.ai?.lawful === true || e.data?.boss || !mixOf(e.factionId)) continue;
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
    // Every pack's claim (to come + asked-not-born + alive + held), so the room is right before births.
    let claimed = 0; for (const pack of packs.values()) claimed += pack.claim;
    const security = clamp(sectorSecurityOf(state()), 0, 1);
    const danger = P.wildest + (P.calmest - P.wildest) * security;
    const size = clamp(Math.round(raiders.length * P.perShip * (P.tier[live.tier] || 1) * danger), P.min, P.max);
    const total = Math.min(size, P.maxAlive - claimed);
    // Never the last few rows of the room: they would carry the whole pack's pay. Plan again when there is space.
    if (total < P.min) return;
    let xp = 0;
    for (const e of raiders) xp += clamp((Number(e.hullMax) || 150) * XP.killPerHull, XP.killMin, XP.killMax);
    const factionId = raiders[0].factionId;
    const pilot = player();
    const share = P.payGrowth * raiders.length / total;
    packs.set(live.id, {
      id: live.id, encounterId: live.id, owner: live, left: total, claim: total, pending: [], next: 0, wave: 0, nextAt: state().simTime || 0, leaving: false,
      bearing: null,
      // The law clears the killer of a fighter that was plainly after him (lawSecurity: clearlyHostile and not
      // lawful). A row standing for one costs no standing with its own faction either.
      tag: Object.freeze({ packId: live.id, factionId, share, xp: P.payGrowth * xp / total,
        cleared: raiders.every((e) => isHostileToPlayer(e, pilot.team, state())) }),
    });
  }

  /** One wave beside (ox, oz) round `base`: led packs from the pilot, restored packs beside their own rows. */
  function wave(pack, ox, oz, base) {
    const mix = mixOf(pack.tag.factionId);
    if (!mix) { pack.claim -= pack.left; pack.left = 0; return; }
    const rng = mulberry32(hash32(state().meta?.seed || 1, encounterId(pack.id), 'lightPack', pack.wave));
    const weight = mix.reduce((n, [, w]) => n + w, 0);
    const count = Math.min(P.waveSize, pack.left);
    const bearing = base + (pack.wave % 3 - 1) * P.spreadRad * (pack.wave ? 1 : 0);
    for (let i = 0; i < count; i++) {
      let roll = rng() * weight, enemyId = mix[0][0];
      for (const [id, w] of mix) { roll -= w; if (roll <= 0) { enemyId = id; break; } }
      const angle = bearing + (rng() - 0.5) * P.spreadRad;
      const reach = P.spawnWu + rng() * P.depthWu;
      const tag = rowTag(pack);
      // Queued: still to come becomes asked-for-not-born, the claim unmoved. Refused here: lowered once.
      if (battle.pack.spawn({ enemyId, swarm: true, tag,
        x: ox + Math.cos(angle) * reach, z: oz + Math.sin(angle) * reach }) === false) pack.claim--;
      else pack.pending.push(tag);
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
    const root = encounterId(pack.id);
    return Object.freeze({ ...pack.tag, n, identity: `light:${root}#${n}`,
      turn: (hash32('lightRow', root) / 2 ** 32 + n * 0.6180339887498949) % 1 });
  }

  /** When no encounter returned, waves come in beside the pack's own living rows. */
  function anchorOf(pack, pilot) {
    const t = battle._table;
    if (!t) return pilot.pos;
    for (const [slot, rec] of tags) {
      if (rec.packId !== pack.id || t.world.mark.GEN[slot] !== rec.gen) continue;
      const cls = t.world.mark.CLASS[slot];
      if (cls === L.HELD) { const f = battle.bodies?.bodyFacts?.(slot, rec.gen); if (f) return f; }
      else if (cls === L.ENEMY && !t.dead(slot)) return { x: t.x(slot), z: t.z(slot) };
    }
    return pilot.pos;
  }

  /** Fly out until off screen. A pilot wedged between two hulls must back out before turning. */
  function leave(table, slot, pilot, tag) {
    const { body, mark } = table.world;
    const wx = table.x(slot), wz = table.z(slot);
    const x = wx - pilot.pos.x, z = wz - pilot.pos.z;
    const d = Math.hypot(x, z);
    if (d > P.goneWu) { table.free(slot); return true; }
    mark.FLAGS[slot] |= L.FLAG_NOSTEER;
    const now = state().simTime;
    const hx = d > 0 ? x / d : 1, hz = d > 0 ? z / d : 0;
    let route = departures.get(tag);
    if (!route) {
      route = { x: wx, z: wz, check: now + CHECK_S, turn: -Infinity, side: tag.n % 2 ? 1 : -1 };
      departures.set(tag, route);
    } else if (now >= route.check) {
      // Use actual movement. The solver can leave the commanded speed intact
      // even when the next contact pushes the row back to the same place.
      if (Math.hypot(wx - route.x, wz - route.z) < STALLED_WU) {
        route.turn = now;
        route.hx = hx;
        route.hz = hz;
        route.side *= -1;
      }
      route.x = wx;
      route.z = wz;
      route.check = Math.max(now, route.turn + ESCAPE_S) + CHECK_S;
    }
    const elapsed = now - route.turn;
    if (elapsed < REVERSE_S) {
      body.HX[slot] = -route.hx;
      body.HZ[slot] = -route.hz;
    } else if (elapsed < ESCAPE_S) {
      body.HX[slot] = -route.hz * route.side;
      body.HZ[slot] = route.hx * route.side;
    } else {
      body.HX[slot] = hx;
      body.HZ[slot] = hz;
    }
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
          if (live?.deck !== 'combat' || packs.has(id) || packs.has(savedId(id))
            || P.excluded.includes(live.shapeId) || /_intro$/.test(live.shapeId)) continue;
          const raiders = raidersOf(live);
          if (raiders.length >= P.minRaiders && near(raiders) && fighting(live, raiders)) plan(live, raiders);
        }
      }
      for (const pack of packs.values()) {
        const live = lives[pack.encounterId];
        // Resolve once after all save:loaded listeners (including the director)
        // have run. A later encounter cannot adopt a leaderless pack by id.
        if (pack.owner === undefined) {
          pack.owner = live?.restoredFromSave === true && live.id === pack.encounterId
            && live.deck === 'combat' && live.sectorId === s.world?.currentSectorId
            && live.factionId === pack.tag.factionId ? live : null;
        }
        if (!pack.leaving && (!on || pilot.alive === false || (pack.owner && (live !== pack.owner || live.phase === 'done')))) {
          pack.leaving = true;
          pack.claim -= pack.left + pack.pending.length; pack.left = 0; pack.pending.length = 0;
          battle.dropQueued(pack.tag);
        }
        if (!pack.leaving && pack.left && s.mode === 'flight' && (s.simTime || 0) >= pack.nextAt) {
          if (pack.owner) {
            const ships = raidersOf(live);
            if (near(ships)) {
              pack.bearing ??= Math.atan2(ships[0].pos.z - pilot.pos.z, ships[0].pos.x - pilot.pos.x);
              wave(pack, pilot.pos.x, pilot.pos.z, pack.bearing);
            }
          } else {
            const at = anchorOf(pack, pilot);
            wave(pack, at.x, at.z, Math.atan2(at.z - pilot.pos.z, at.x - pilot.pos.x));
          }
        }
        // Over once its claim reaches nothing; a finished encounter gets no second pack.
        if (pack.claim === 0 && !live) packs.delete(pack.id);
      }
    },

    born(slot, gen, tag) {
      // A slot reused before steer swept its last life: that row is gone, its pack's claim drops here.
      const old = tags.get(slot);
      if (old && old.gen !== gen) lowerClaim(old.packId);
      tags.set(slot, Object.freeze({ ...tag, gen }));
      const pack = packs.get(tag.packId);
      if (pack) { const i = pack.pending.indexOf(tag); if (i >= 0) pack.pending.splice(i, 1); }
    },
    tagAt(slot, gen) { const rec = tags.get(slot); return rec && rec.gen === gen ? rec : null; },
    died(slot, gen) {
      const rec = tags.get(slot);
      if (!rec || rec.gen !== gen) return null;
      tags.delete(slot);
      lowerClaim(rec.packId);
      return rec;
    },

    /** After births and the outside list: drop gone rows, send leavers out, give some gunners another enemy. */
    steer(table, outside) {
      if (!this.active) return;
      const pilot = player();
      const { mark, body } = table.world;
      const kinds = battle.kinds().meta;
      // Births refused by a full table are never told: pending tags neither born nor queued drop here, once.
      let queued = null;
      for (const pack of packs.values()) {
        if (!pack.pending.length) continue;
        queued ||= new Set((battle._queue || []).filter((q) => q.tag).map((q) => q.tag));
        for (let i = pack.pending.length - 1; i >= 0; i--)
          if (!queued.has(pack.pending[i])) { pack.pending.splice(i, 1); pack.claim--; }
      }
      let defenders = -1;
      for (const [slot, rec] of tags) {
        if (mark.GEN[slot] !== rec.gen || !mark.CLASS[slot]) { tags.delete(slot); lowerClaim(rec.packId); continue; }
        const pack = packs.get(rec.packId);
        // Held rows belong to the Rope. Dead rows still owe a native death
        // event when the previous step ran out of room to report it.
        if (mark.CLASS[slot] === L.HELD || (mark.FLAGS[slot] & L.FLAG_DEAD)) { departures.delete(rec); continue; }
        mark.OWNERID[slot] = 0;
        if (!pack || pack.leaving) {
          if (pilot?.pos && leave(table, slot, pilot, rec)) { tags.delete(slot); lowerClaim(rec.packId); }
          continue;
        }
        const pattern = kinds[mark.KIND[slot]].pattern;
        if (mark.SERIAL[slot] % P.preyEvery || (pattern !== 'GUN' && pattern !== 'SNIPE')) continue;
        if (defenders < 0) {
          defenders = 0;
          for (let i = 1; i < outside.length; i++) if (defends(outside[i])) defenderSlots[defenders++] = i;
        }
        let best = P.preyWu * P.preyWu;
        const x = body.X[slot] + table.origin.x, z = body.Z[slot] + table.origin.z;
        for (let j = 0; j < defenders; j++) {
          const i = defenderSlots[j], e = outside[i];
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
      if (!packs.size) return undefined;
      const t = battle._table, kinds = battle.kinds();
      const byPack = new Map();
      const add = (packId, row) => {
        let list = byPack.get(packId);
        if (!list) byPack.set(packId, list = []);
        list.push(row);
      };
      if (t) {
        const { body, mark } = t.world;
        for (const [slot, tag] of tags) {
          const pack = packs.get(tag.packId);
          if (!pack || pack.leaving) continue;
          if (mark.GEN[slot] !== tag.gen || (mark.FLAGS[slot] & L.FLAG_DEAD)) continue;
          const cls = mark.CLASS[slot];
          if (cls !== L.ENEMY && cls !== L.HELD) continue;
          const kind = mark.KIND[slot];
          if (kind >= kinds.broodFirst) continue;
          const enemyId = kinds.meta[kind]?.id;
          if (!enemyId) continue;
          const f = cls === L.HELD ? battle.bodies?.bodyFacts?.(slot, tag.gen)
            : { x: t.x(slot), z: t.z(slot), vx: body.VX[slot], vz: body.VZ[slot], hx: body.HX[slot], hz: body.HZ[slot],
              hull: body.HULL[slot], shield: body.SHIELD[slot], burn: body.BURN[slot] };
          if (!f || !(f.hull > 0)) continue;
          add(pack.id, [enemyId, r2(f.x), r2(f.z), r2(f.vx), r2(f.vz), r2(f.hx), r2(f.hz),
            savedHull(f.hull), r1(f.shield), r2(f.burn), r2(f.credit ?? body.CREDIT[slot]), tag.n]);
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
        if (typeof id !== 'string' || !id || seen.has(savedId(id))) continue;
        if (typeof factionId !== 'string' || !mixOf(factionId)) continue;
        if (!Number.isFinite(share) || share < 0 || share > maxSavedShare) continue;
        if (!Number.isFinite(xp) || xp < 0 || xp > maxSavedShare * XP.killMax) continue;
        if (typeof cleared !== 'boolean') continue;
        if (!Number.isInteger(left) || left < 0 || !Number.isInteger(next) || next < 0 || !Number.isInteger(wave) || wave < 0) continue;
        if (!Number.isFinite(wait) || wait < 0 || !Array.isArray(rows)) continue;
        // next counts births (including casualties), left counts future births.
        // Only living and future rows consume the shared room budget.
        if (next + left > P.max || wave > P.max || rows.length > next) continue;
        const reserved = rows.length + left;
        if (!reserved || total + reserved > P.maxAlive) continue;
        const numbers = new Set();
        let bad = false;
        for (const row of rows) {
          if (!Array.isArray(row) || row.length !== 12 || typeof row[0] !== 'string') { bad = true; break; }
          const idx = kinds.indexOf(row[0], true);
          if (!idx || idx >= kinds.broodFirst || kinds.meta[idx]?.id !== row[0]) { bad = true; break; }
          for (let i = 1; i < 12; i++) {
            if (!Number.isFinite(row[i]) || !Number.isFinite(Math.fround(row[i]))) { bad = true; break; }
          }
          // Beyond the native window a large float can keep credit forever and spread it on impact.
          if (row[10] < 0 || row[10] > CREDIT_S) { bad = true; break; }
          // The birth caps hull at the kind's own. Two rows with one number would be the same enemy twice.
          if (bad || !(row[7] > 0) || !Number.isInteger(row[11]) || row[11] < 0 || row[11] >= next || numbers.has(row[11])) { bad = true; break; }
          numbers.add(row[11]);
        }
        if (bad) continue;
        seen.add(savedId(id));
        total += reserved;
        out.push({ id, factionId, share, xp, cleared, left, next, wave, wait, rows: rows.map((row) => [...row]) });
      }
      return out.length ? out : null;
    },

    /** Place validated packs after a load. Resolve their encounter on the first update. */
    install(saved) {
      const now = state().simTime || 0;
      for (const raw of saved) {
        const id = savedId(raw.id);
        if (packs.has(id)) continue;
        const tag = Object.freeze({ packId: id, factionId: raw.factionId, share: raw.share, xp: raw.xp, cleared: raw.cleared });
        const pack = { id, encounterId: encounterId(id), owner: undefined, left: raw.left, claim: raw.left + raw.rows.length, pending: [],
          next: raw.next, wave: raw.wave, nextAt: now + raw.wait, leaving: false, bearing: null, tag };
        packs.set(id, pack);
        for (const row of raw.rows) {
          const tag = rowTag(pack, row[11]);
          if (battle.pack.spawn({ enemyId: row[0], x: row[1], z: row[2], vx: row[3], vz: row[4], hx: row[5], hz: row[6],
            hull: row[7], shield: row[8], burn: row[9], credit: row[10], swarm: true, tag }) === false) pack.claim--;
          else pack.pending.push(tag);
        }
      }
    },
  };
}
