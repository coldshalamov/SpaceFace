// The cast notices what you did (plans/first-hour/briefs/dir.cast-sheets.md section 1).
//
// Six deeds are counted on the player's profile, so both doors share them. Each person in
// src/data/cast keeps a snapshot of those counts from the last time they spoke to this pilot and
// says one written line about the biggest thing that changed since. Bar people have their line
// waiting when the ship docks; radio people speak after the undock or a weir crossing.
// Kiln speaks at the first breath of a Foundry run, about what the pilot did in Adventure.
// The line is presentation: no rng, no gameplay state, and `castSeen` stays out of the replay hash.

import { hash32 } from '../core/rng.js';
import { CAST, CAST_BY_FENCE, CAST_DEED_KEYS, CAST_NOTICE_PRIORITY } from '../data/cast/index.js';
import { readKilnSeen, readPilotDeeds, recordPilotDeed, writeKilnSeen } from './survivalRecords.js';
import { kilnHostsArena, kilnSilentFor } from '../data/swarmJuice.js';

const DOUBLE_DEATH_S = 2;
const WEIR_FILED = new Set(['clean', 'waived', 'fined']);
const PEOPLE = Object.values(CAST);

const noneUsed = () => Object.fromEntries(CAST_DEED_KEYS.map((deed) => [deed, 0]));
const inAdventure = (state) => state.run?.kind !== 'survival';

/** The one line `person` has about `deeds` since `seen`, and the snapshot to keep afterwards. */
export function pickCastNotice(person, deeds, seen) {
  if (!seen) return { text: null, deed: null, nextSeen: { deeds: { ...deeds }, used: noneUsed() } };
  const deed = CAST_NOTICE_PRIORITY.find((key) => deeds[key] > (seen.deeds?.[key] || 0));
  if (!deed) return { text: null, deed: null, nextSeen: seen };
  const lines = person.notices[deed];
  const used = seen.used?.[deed] || 0;
  // The opener first; after that the rest in order from a per-person start, so nothing repeats
  // until every line has been heard.
  const rest = lines.length - 1;
  const index = used === 0 ? 0 : 1 + ((hash32(person.key, deed) + used - 1) % rest);
  return {
    text: lines[index],
    deed,
    nextSeen: { deeds: { ...deeds }, used: { ...noneUsed(), ...seen.used, [deed]: used + 1 } },
  };
}

/** What this bar contact is waiting to say about the pilot, or ''. The bar only reads it. */
export function castPendingLine(state, contact) {
  const person = CAST[contact?.canonicalKey] || CAST_BY_FENCE[contact?.fenceId];
  if (person?.route !== 'bar') return '';
  return state?.missions?.castSeen?.[person.key]?.pending || '';
}

export function createCastNotices() {
  return {
    name: 'castNotices',
    init(ctx) {
      this.destroy();
      this.state = ctx.state; this.bus = ctx.bus;
      this._stationId = null;
      this._lastDeathAt = -Infinity;
      const on = (event, fn) => this._unsubs.push(this.bus.on(event, (p) => fn(p || {})));

      on('relic:fitted', () => this._deed('relics'));
      on('heat:changed', (p) => { if (p.wantedCrossed === true && p.wanted === true) this._deed('wanted'); });
      on('claim:claimed', () => this._deed('claims'));
      on('ship:purchased', (p) => { if (p.price > 0) this._deed('hulls'); });
      on('swarm:bossDown', () => this._deed('pitBosses'));
      on('player:death', () => {
        const now = this.state.simTime || 0;
        // abs: a new campaign starts the clock again, behind the last death.
        if (!inAdventure(this.state) || Math.abs(now - this._lastDeathAt) < DOUBLE_DEATH_S) return;
        this._lastDeathAt = now;
        this._deed('deaths');
      });

      on('dock:docked', (p) => {
        this._stationId = p.stationId || null;
        for (const person of PEOPLE) {
          if (person.route === 'bar' && person.stationId === this._stationId) this._notice(person, { pending: true });
        }
        this.bus.emit('cast:barLines', { stationId: this._stationId });
      });
      on('dock:undocked', () => {
        const stationId = this._stationId || this.state.ui?.dockedStationId || null;
        for (const seen of Object.values(this.state.missions?.castSeen || {})) delete seen.pending;
        for (const person of PEOPLE) {
          if (person.route !== 'undock' || (person.stationId && person.stationId !== stationId)) continue;
          if (person.yieldsTo && this._queue.some((entry) => entry.key === person.yieldsTo)) continue;
          this._say(person);
        }
      });
      // Kiln: the first breath in her own room. Her record starts at nothing, so even a first
      // Swarm run notices an Adventure relic. Said through the one voice, not the radio feed.
      on('run:draftResolved', (p) => {
        const run = this.state.run;
        if (p.wave !== 1 || run?.ruleset !== 'swarm' || !kilnHostsArena(run.arenaId) || kilnSilentFor(this.state, 1)) return;
        const { text, nextSeen } = pickCastNotice(CAST.kiln, readPilotDeeds(), readKilnSeen());
        if (!text) return;
        writeKilnSeen({ deeds: nextSeen.deeds, used: nextSeen.used });
        this.bus.emit('voice:say', {
          channel: 'comms', id: 'cast:kiln', text, ttl: 5, speakerName: 'MADAME KILN',
        });
      });
      on('gateThree:logged', ({ row }) => {
        const route = row?.inspected === true ? 'weir-held' : WEIR_FILED.has(row?.outcome) ? 'weir-clean' : null;
        const person = route && PEOPLE.find((entry) => entry.route === route);
        if (person) this._say(person);
      });

      const forget = () => { this._queue.length = 0; this._stationId = null; };
      for (const event of ['game:newGame', 'save:loaded', 'run:started']) on(event, forget);
    },
    destroy() {
      for (const off of this._unsubs || []) off?.();
      this._unsubs = [];
      this._queue = [];
    },

    /** Count a deed. The campaign's snapshots are taken first, so its first deed is news. */
    _deed(deed) {
      this._seen();
      recordPilotDeed(deed);
    },

    /** This campaign's snapshots, or null outside one. The campaign's first cast event gives
     *  everybody the pilot's record so far, except the Pit: that was on every screen in the
     *  system, so a pilot who comes to Adventure from the Pit is met by people who watched. */
    _seen() {
      const missions = this.state.missions;
      if (!missions || typeof missions !== 'object' || !inAdventure(this.state)) return null;
      const all = missions.castSeen || (missions.castSeen = {});
      if (Object.keys(all).length === 0) {
        const deeds = { ...readPilotDeeds(), pitBosses: 0 };
        for (const person of PEOPLE) {
          if (person.route !== 'breath') all[person.key] = { deeds: { ...deeds }, used: noneUsed() };
        }
      }
      return all;
    },

    _notice(person, { pending = false } = {}) {
      const all = this._seen();
      if (!all) return null;
      const { text, nextSeen } = pickCastNotice(person, readPilotDeeds(), all[person.key]);
      // A line still waiting at a dock was cut off by a quit at the berth: it is still theirs to say.
      const { pending: unsaid, ...seen } = nextSeen;
      const line = text || unsaid;
      all[person.key] = pending && line ? { ...seen, pending: line } : seen;
      return text;
    },

    _say(person) {
      const text = this._notice(person);
      if (!text) return;
      this._queue.push({
        at: (this.state.simTime || 0) + person.delayS,
        key: person.key,
        popup: {
          id: `cast:${person.key}:${this.state.tick || 0}`,
          sender: person.sender, category: 'personal', text, ttl: 6, persist: false,
        },
      });
    },

    update(_dt, state) {
      if (this._queue.length === 0) return;
      const now = (state || this.state).simTime || 0;
      const due = this._queue.filter((entry) => entry.at <= now);
      if (due.length === 0) return;
      this._queue = this._queue.filter((entry) => entry.at > now);
      for (const entry of due) this.bus.emit('comms:popup', entry.popup);
    },
  };
}

export const castNotices = createCastNotices();
