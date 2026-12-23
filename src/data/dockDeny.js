// src/data/dockDeny.js — reasons a station cannot be docked, with faction-flavored text.
//
// "The story is in the paperwork." A refused dock is a tiny piece of worldbuilding: the
// reason line carries the VOICE of whoever runs the station. This is PURE DATA + a pure
// selector — no imports, no state, no DOM, no Math.random.
//
// dockDenyReason(station, factionMeta) returns { reason, text } when the station is NOT
// dockable, or null when it is. It degrades gracefully: absent fields default to dockable.
//
// Reason codes (the "core" set every faction covers):
//   abandoned          — nobody home; automated or dead
//   private            — occupied but not open to you
//   military_only      — restricted to a service/navy
//   under_construction — not finished / not commissioned
//   quarantine         — sealed for contamination / incident
//   hostile_rep        — they know you and they don't like you
//   wanted_fine        — a level>=2 warrant at a lawful berth the desk cannot settle at the door

export const DOCK_DENY_REASONS = [
  'abandoned', 'private', 'military_only', 'under_construction', 'quarantine', 'hostile_rep',
  'wanted_fine',
];

// Neutral / unknown-faction fallback text per reason.
const GENERIC_TEXT = {
  abandoned:          'Station’s dark. Berths sealed.',
  private:            'Private berth. You’re off the list.',
  military_only:      'Military berth. No clearance.',
  under_construction: 'Clamps aren’t wired yet.',
  quarantine:         'Quarantine. Nobody in or out.',
  hostile_rep:        'You’re barred from this dock.',
  wanted_fine:        'You’re wanted. Berth stays shut.',
};

// Faction-flavored text: FLAVOR[factionId][reason] = string.
// Voices mirror src/data/barks.js — bureaucratic / mercantile / tired / predatory / terse /
// zealot / plainspoken / alien-formal.
const FLAVOR = {
  faction_scn: { // Concord — procedural
    abandoned:          'We shut that station down.',
    private:            'Concord staff only. Back away.',
    military_only:      'Navy ships only. Keep moving.',
    under_construction: 'No docking till the inspectors sign off.',
    quarantine:         'Quarantine. Even my crew’s locked out.',
    hostile_rep:        'We know your ship. Turn around.',
    wanted_fine:        'We’ve got a warrant for you. Berth’s shut.',
  },
  faction_mts: { // Meridian — mercantile
    abandoned:          'Costs more to open than it earns. Closed.',
    private:            'Members only. You haven’t bought in.',
    military_only:      'Private berth. Already paid for.',
    under_construction: 'Still building. No berths for sale.',
    quarantine:         'Closed for quarantine. Losing money every hour.',
    hostile_rep:        'Your account’s frozen. No docking.',
  },
  faction_dmc: { // Drift — blue-collar / tired
    abandoned:          'Nobody works this rock anymore.',
    private:            'Company berth. I just mend the clamps.',
    military_only:      'Brass only. We just fix the airlocks.',
    under_construction: 'Half-built. Clamps aren’t even wired.',
    quarantine:         'Sealed after the last leak. Stay clear.',
    hostile_rep:        'Your name’s on the wall. Can’t let you in.',
  },
  faction_reach: { // Reach — predatory
    abandoned:          'Stripped to the bolts. Move on.',
    private:            'Our den. Keep flying.',
    military_only:      'This berth’s for the pack. Strays get shot.',
    under_construction: 'Still stripping it. Wait your turn.',
    quarantine:         'Something got loose. Even we won’t dock.',
    hostile_rep:        'We know that ship. Back off.',
  },
  faction_quiet: { // Quiet — terse
    abandoned:          'Empty. Leave.',
    private:            'Not for you.',
    military_only:      'Closed. Move.',
    under_construction: 'Not ready. Later.',
    quarantine:         'Sealed. Don’t.',
    hostile_rep:        'You. No.',
  },
  faction_choir: { // Choir — zealot / ritual
    abandoned:          'Last shift went home. Nobody took over.',
    private:            'Private hold. Leave it shut.',
    military_only:      'Only our guard docks here.',
    under_construction: 'Still welding the berth together.',
    quarantine:         'Quarantine. We can hear them through the doors.',
    hostile_rep:        'We know your voice. Stay outside.',
  },
  faction_free: { // Frontier — plainspoken
    abandoned:          'Been dark for years. Try the next stop.',
    private:            'Somebody lives here. They want their space.',
    military_only:      'Uniforms only. Their rule.',
    under_construction: 'Still building. No berths yet.',
    quarantine:         'Quarantine. They locked it from inside.',
    hostile_rep:        'Folks here remember you. Keep flying.',
  },
  faction_vael: { // Vael — alien contract-language / formal
    abandoned:          'Nobody left to take your ship.',
    private:            'Private hold. No room for you.',
    military_only:      'Our guard has the berth.',
    under_construction: 'No berths till they finish the work.',
    quarantine:         'Contamination. All doors sealed.',
    hostile_rep:        'You’ve lost your welcome here.',
  },
};

/** Resolve a faction id from either a factionMeta object or a raw id string. */
function resolveFactionId(factionMeta) {
  if (!factionMeta) return null;
  if (typeof factionMeta === 'string') return factionMeta;
  if (typeof factionMeta === 'object') return factionMeta.id || factionMeta.factionId || null;
  return null;
}

/** Pick the flavored text for a reason, falling back to generic if no faction match. */
function textFor(reason, factionId) {
  const table = factionId && FLAVOR[factionId];
  if (table && typeof table[reason] === 'string') return table[reason];
  if (typeof GENERIC_TEXT[reason] === 'string') return GENERIC_TEXT[reason];
  return 'DOCKING UNAVAILABLE.';
}

/**
 * Determine whether a station can be docked, and if not, WHY (with faction flavor).
 *
 * Reads defensively. A station is considered NON-dockable when any of these hold
 * (checked in priority order): explicit station.dockDeny code, station.abandoned,
 * station.underConstruction, station.quarantine, station.private / !station.public,
 * station.militaryOnly, or hostile rep (station.hostile === true, or a numeric
 * rep <= station.minRep — or, if factionMeta carries { rep }, rep below station.minRep).
 *
 * @param {object} station     station-like object (may be sparse). Missing/typical → dockable (null).
 * @param {object|string} [factionMeta]  faction meta (FACTION_META entry) or a faction id, for voice.
 * @returns {{reason:string, text:string}|null}  null means dockable.
 */
export function dockDenyReason(station, factionMeta) {
  if (!station || typeof station !== 'object') return null; // nothing to deny
  const factionId = resolveFactionId(factionMeta) || station.factionId || null;

  const deny = (reason) => ({ reason, text: textFor(reason, factionId) });

  // 1. Explicit override wins.
  if (typeof station.dockDeny === 'string' && DOCK_DENY_REASONS.includes(station.dockDeny)) {
    return deny(station.dockDeny);
  }

  // 2. Structural states, priority order.
  if (station.abandoned === true) return deny('abandoned');
  if (station.underConstruction === true || station.commissioned === false) return deny('under_construction');
  if (station.quarantine === true || station.quarantined === true) return deny('quarantine');

  // 3. Hostility. Explicit flag, or numeric rep below the station's resolved minimum —
  // the same floor the entity stamp and every picker apply (explicit minRep wins,
  // repGated means positive standing), so a repGated record without a stamped minRep
  // is read honestly rather than admitted.
  if (station.hostile === true) return deny('hostile_rep');
  {
    let rep = null;
    if (factionMeta && typeof factionMeta === 'object' && Number.isFinite(factionMeta.rep)) rep = factionMeta.rep;
    else if (Number.isFinite(station.playerRep)) rep = station.playerRep;
    const floor = stationMinRepFor(station);
    if (rep != null && Number.isFinite(floor) && rep < floor) {
      // The Den's first-visit refusal names its existing positive-standing gate.
      // Explicit hostility and structural denials above keep their own voice.
      if ((station.stationId || station.id) === 'station_proteus'
        && factionId === 'faction_quiet' && floor === 1) {
        return { reason: 'hostile_rep',
          text: 'You. No. Nobody here vouches for you yet. (Berth needs positive Quiet standing.)' };
      }
      return deny('hostile_rep');
    }
  }

  // 3b. OUTLAW-HOUR wanted at the dock. The live resolver (core/dockAccess) stamps the
  // pilot's warrant onto factionMeta: wantedLevel (0..5), fineDueCr, playerCredits,
  // lawfulBerth, hostsFence. At a lawful berth with heat level >= 2 the desk takes the fine
  // at the door — docking proceeds and the law desk's fine flow charges it — or, when the
  // pilot cannot cover the assessed fine (or the warrant is nets/impound-hot, past the
  // desk's authority to settle), the berth refuses and says why. A berth that hosts a fence
  // is ALWAYS open to a hot pilot; her jobs cooling the record is heat's business, not the
  // gate's. Absent stamps (every other caller) read as no warrant: dockable, as before.
  {
    const meta = factionMeta && typeof factionMeta === 'object' ? factionMeta : null;
    const wantedLevel = meta && Number.isFinite(Number(meta.wantedLevel)) ? Math.floor(Number(meta.wantedLevel)) : 0;
    if (meta && meta.lawfulBerth === true && meta.hostsFence !== true && wantedLevel >= 2) {
      if (wantedLevel >= 3) {
        return { reason: 'wanted_fine',
          text: `${textFor('wanted_fine', factionId)} Can’t pay this one off here.` };
      }
      const fine = Number(meta.fineDueCr);
      const credits = Number(meta.playerCredits);
      if (Number.isFinite(fine) && fine > 0 && Number.isFinite(credits) && credits < fine) {
        return { reason: 'wanted_fine',
          text: `${textFor('wanted_fine', factionId)} You owe ${Math.round(fine)} cr. You’ve got ${Math.max(0, Math.round(credits))} cr.` };
      }
    }
  }

  // 4. Access restrictions.
  if (station.militaryOnly === true) return deny('military_only');
  if (station.private === true || station.public === false) return deny('private');

  // Default: dockable.
  return null;
}

/**
 * The standing floor a raw station RECORD imposes — the same contract the live entity
 * carries in `data.minRep`. An explicit `minRep` wins (a berth that vets below zero,
 * e.g. the Mercenary Outpost's -30); otherwise `repGated` means positive standing (1);
 * otherwise there is no floor (-Infinity — every pilot docks). Any picker that names a
 * dock before the entity exists (contract destinations, filing desks, rescue handoffs)
 * filters with this instead of reading the flag pair by hand.
 *
 * @param {object} st  station record from SECTORS (may be sparse)
 * @returns {number}   minimum faction standing that still docks; -Infinity when ungated
 */
export function stationMinRepFor(st) {
  return Number.isFinite(st && st.minRep) ? st.minRep : (st && st.repGated ? 1 : -Infinity);
}

export default { DOCK_DENY_REASONS, dockDenyReason, stationMinRepFor };
