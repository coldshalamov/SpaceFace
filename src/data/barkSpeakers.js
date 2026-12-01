// CX-061 — the cast's voices.
//
// Every radio line has an owner. A faction hull speaks in its faction's register; a desk speaks
// in its own. This table is the one place that names them, so a new line resolves to a speaker
// (name, faction, register) instead of inventing a microphone.
//
// `register` is the voice-register id the line belongs to — the same ids the audio layer already
// resolves (`FACTION_VOICE_REGISTERS`, `CONTACT_VOICE_REGISTERS`, `trafficRoleHail`). `voice` is
// the register note for authors: it is not player-facing text, so it stays dry per CX-056 and
// never needs a copy pass.
//
// The names are the game's existing names: faction short names from `FACTION_META` and the desk
// names the lines already speak ("Dock control", "Yardmaster", "Gate control"). No new speaker
// is invented here.

const factionSpeaker = (id, name, voice) => Object.freeze({
  id,
  name,
  factionId: id,
  register: id,
  faction: true,
  deedAware: true,
  voice,
});

const deskSpeaker = (id, name, register, voice) => Object.freeze({
  id,
  name,
  factionId: null,
  register,
  faction: false,
  deedAware: false,
  voice,
});

export const BARK_SPEAKERS = Object.freeze({
  // ── The fourteen faction registers (src/data/barks.js header owns the house voices) ─────
  faction_scn: factionSpeaker('faction_scn', 'Concord',
    'Procedural and bloodless. Cites the regulation, the reference code and the file.'),
  faction_mts: factionSpeaker('faction_mts', 'Meridian',
    'Smooth and mercantile. Every sentence prices something, including the sentence.'),
  faction_dmc: factionSpeaker('faction_dmc', 'Drift',
    'Blue-collar and tired. Shift-work fatalism, and a bill for the damage.'),
  faction_reach: factionSpeaker('faction_reach', 'Reach',
    'Predatory, under-armed, all bravado. Talks bigger than its guns.'),
  faction_quiet: factionSpeaker('faction_quiet', 'Quiet',
    'Terse. The fewest words that carry the fact.'),
  faction_choir: factionSpeaker('faction_choir', 'Choir',
    'Ritual cadence. The Pattern, the interval, the ascent.'),
  faction_free: factionSpeaker('faction_free', 'Frontier',
    'Plainspoken and independent. Live and let live, until you do not.'),
  faction_vael: factionSpeaker('faction_vael', 'Vael',
    'Far-rim contract language. Formal, clause-numbered, binding.'),
  faction_archive: factionSpeaker('faction_archive', 'Archive',
    'Monastic librarian. Index, shelf, marginalia. Terrifying calm.'),
  faction_fulfillment: factionSpeaker('faction_fulfillment', 'Fulfillment',
    'Administrative automaton. Queue and routing updates, no affect.'),
  faction_pitborn: factionSpeaker('faction_pitborn', 'Pitborn',
    'Yard scrapper. Kin-talk, scrap prices, no love for Concord.'),
  faction_understory: factionSpeaker('faction_understory', 'Understory',
    'Saprophyte keeper. Decay as harvest, spoken with eerie gentleness.'),
  faction_verge_layers: factionSpeaker('faction_verge_layers', 'Verge-Layers',
    'Precursor gate-auditor. Interrogative, patient, ancient.'),
  faction_helix: factionSpeaker('faction_helix', 'Helix',
    'Tariff clerk. The invoice and the fine are the same hand.'),

  // ── The desks and working registers ──────────────────────────────────────────────────
  dock_control: deskSpeaker('dock_control', 'Dock control', 'dock_control',
    'Clearances, hazards and the ring. The berth talks while it works.'),
  yardmaster: deskSpeaker('yardmaster', 'Yardmaster', 'yardmaster',
    'The yard talks while it works: scrap prices, crews, and no patience.'),
  gate_control: deskSpeaker('gate_control', 'Gate control', 'gate_control',
    'The booth that reads the manifest and files the exception.'),
  control: deskSpeaker('control', 'Control', 'control',
    'The channel itself, when no hull is close enough to own the line.'),
  cargo_recovery: deskSpeaker('cargo_recovery', 'Cargo recovery', 'cargo_recovery',
    'A claim notice with a name on it. Restitution, bounty or thanks.'),
  hauler: deskSpeaker('hauler', 'Hauler', 'hauler',
    'A working hold. Cargo first, conversation second.'),
  miner: deskSpeaker('miner', 'Miner', 'miner',
    'A working face. Seams, cuts and the next rock.'),
  working: deskSpeaker('working', 'Working crew', 'working',
    'A crew on the clock, watching the lane and the yield.'),
  'spill-notice': deskSpeaker('spill-notice', 'Nearby crew', 'spill-notice',
    'The hull closest enough to see the spill, saying what it saw.'),
  'lane-horn': deskSpeaker('lane-horn', 'Buzzed crew', 'lane-horn',
    'A civilian with a horn, and a grievance about your spacing.'),
  tourist: deskSpeaker('tourist', 'Tourist liner', 'tourist',
    'Passengers on a tour, sounding like passengers.'),
  grandee: deskSpeaker('grandee', 'The Grandee', 'grandee',
    'A famous hull that knows it is famous, and expects the lane to know too.'),
  courier: deskSpeaker('courier', 'Courier', 'courier',
    'Fast freight. The schedule is the personality.'),
  customs: deskSpeaker('customs', 'Customs cutter', 'customs',
    'The manifest check with guns. Polite until it is not.'),
  salvor: deskSpeaker('salvor', 'Salvor', 'salvor',
    'Wreck work. Everything out here is a price and a claim.'),
  surveyor: deskSpeaker('surveyor', 'Surveyor', 'surveyor',
    'Readings first, conversation second. The rock is the subject.'),
  tender: deskSpeaker('tender', 'Tender', 'tender',
    'Fuel, parts and the berth bill. A service voice.'),
  tug: deskSpeaker('tug', 'Tug', 'tug',
    'Heavy work, short sentences, right of way.'),
  rescue: deskSpeaker('rescue', 'Rescue crew', 'rescue',
    'A rescue line: where you are, what is broken, what to do next.'),
  'pilot-cautious': deskSpeaker('pilot-cautious', 'Cautious pilot', 'pilot-cautious',
    'Brakes early, keeps spacing, cites the paperwork.'),
  'pilot-cocky': deskSpeaker('pilot-cocky', 'Cocky pilot', 'pilot-cocky',
    'Lane record, full burn, wants you to notice.'),
  'pilot-panicky': deskSpeaker('pilot-panicky', 'Panicky pilot', 'pilot-panicky',
    'Too close, too fast, and certain everything out here is aimed at them.'),
  'pilot-veteran': deskSpeaker('pilot-veteran', 'Veteran pilot', 'pilot-veteran',
    'Twelve thousand runs, no claims, and no interest in your flying.'),
});

/**
 * Resolve the owner of a line. A desk register wins over the hull's faction (dock control is
 * the berth, not the Concord); otherwise the faction speaks for the hull. Null when neither is
 * known — the caller names nobody rather than inventing a speaker.
 */
export function barkSpeakerFor({ factionId, register } = {}) {
  if (register && Object.hasOwn(BARK_SPEAKERS, register)) return BARK_SPEAKERS[register];
  if (factionId && Object.hasOwn(BARK_SPEAKERS, factionId)) return BARK_SPEAKERS[factionId];
  return null;
}

/** The speaker's name for a receipt or a debug ledger; null when the line has no known owner. */
export function barkSpeakerNameFor(entry = {}) {
  const speaker = barkSpeakerFor(entry);
  return speaker ? speaker.name : null;
}

export default BARK_SPEAKERS;
