// src/data/alienFauna.js — ecological fauna grammar (doc 02): per-species behavior tables.
// These are NOT combatants and never join the tactical AI stack — they read as animals.
// Rule (doc 02): at least half of all fauna sightings are non-hostile; a swarm tightening a
// ring around you is posture, not an attack.
//
// Species schema (AE-050 — data-only extension, all fields optional except the core grammar):
//   radius        collision-free semantic radius (entity.radius; collides:false regardless)
//   speed         cruise speed WU/s; fleeSpeed when threatened
//   turnRate      rad/s steering cap
//   alertR        stimulus radius — player closer than this gets noticed
//   threatenR     closer than this and the drive resolves to posture/flee
//   preferredR    stand-off distance for shadow/investigate orbits
//   relayAffinity 0..1 — how tightly the species follows a live relay's broadcast
//   coherenceLoss drive profile when the relay is severed: alert/turn/speed multipliers +
//                 latency — how long a stimulus must persist before the fauna reacts (s)
//   role          ecological role tag: drifter | grazer | hunter | carrier | relay |
//                 colony | scavenger | sessile  (doc 02 role grammar, scan taxonomy)
//   stimuli       AE-051 vocabulary — per-stimulus sensitivity weights and overrides:
//                 { heat, vibration, scan, mass, weapon, precursor_tone, spore_density }
//                 each 0..1 (0 = ignores the stimulus entirely)
//   anatomy       AE-058 scan anatomy — { hostTissue, fungalTissue, relayTissue, cystLoad }
//                 surfaced by the scanner once revelation >= 2
//   carrier       AE-054 cyst-carrier primitive — { juveniles, juvenileCount, bloom, toast }
//                 rupture on death seeds a bloom patch + juvenile fauna + a feed response
//   migrates      AE-055 — species follows the site's migrationRoute waypoint loop
//   capturable    AE-059 — Massline-compatible: a latch immobilizes it ('captured' drive)
//   sessile       never self-moves (anchor beasts hold their anchor and posture only)
//   dormant       stays still until a vibration stimulus wakes it (casket worms)
//   heatHunter    drives the Furnace Maw rule: shadows at range, charges a heat-saturated
//                 target (stimuli.heat scales how fast heat accumulates on it)
//   beamResist    0..1 beam-damage discount (glassback lineage — kinetic/impulse preferred)
//   aggregation   AE-053 LOD: { membersPerEntity, farMembers } — one entity carries a swarm;
//                 farMembers caps the visual dart count in the far band
//   commotion     impulse/rebound strength for physics species (bristle ram)
//   juveniles     spindle-mother style: ornamental juvenile count rendered alongside
//   preysOn       fh2-u-food-web — the species a hunter runs down (ids into this table).
//                 The hunt is between species only: it never names the player's hull, and
//                 only the hunter rows (role 'hunter') carry it.
//   kelp          fh2-u-drift-kelp — one cast slot is one strand: a fixed root body plus a
//                 chain of light link bodies (links, spacing, densities, the stem rope tune).

import { faunaFamilyId } from './discoveryPresentation.js';

export const FAUNA_DRIVES = Object.freeze([
  'idle', 'drift', 'forage', 'investigate', 'shadow', 'defend',
  'swarm', 'attach', 'feed', 'flee', 'return', 'migrate',
  // Phase 5+ additions:
  'dormant',   // casket worm — waits on vibration
  'charge',    // bristle ram / furnace maw — high-speed approach posture
  'trail',     // wake eel — follows a moving target's wake
  'anchored',  // anchor beast — sessile, posture only
  'captured',  // massline-latched (AE-059) — organism immobilized in the cradle
  // Phase 16 additions:
  'repair',    // suture mite — slow seam orbit knitting the colony's breaches
  // fh2-u-food-web:
  'hunt',      // a hunter closing on the prey body it picked — never the player
]);

// Stimulus vocabulary (AE-051). The drive engine resolves these against species.stimuli.
export const FAUNA_STIMULI = Object.freeze([
  'heat',           // sustained reactor/drive output nearby (furnace maw, lantern drift)
  'vibration',      // impulse shocks, mining beam noise (casket worm wake trigger)
  'scan',           // active scanner illumination (veil rays notice being observed)
  'mass',           // proximity of a large hull (generic proximity)
  'weapon',         // weapons discharge nearby (most fauna scatter)
  'precursor_tone', // suppression fields from machine pylons — overrides everything
  'spore_density',  // rupture blooms — nearby fauna switch to feed
]);

// Per-species grammar. Angles/ranges in WU; times in sim seconds.
function bolusFauna(id, name, radius, speed, role, note) {
  return Object.freeze({
    id,
    name,
    signature: 'fauna',
    role,
    radius,
    members: 1,
    speed,
    fleeSpeed: speed > 0 ? speed * 1.4 : 0,
    turnRate: 0.8,
    alertR: 240,
    threatenR: 40,
    preferredR: 80,
    relayAffinity: 0.1,
    sessile: speed === 0,
    capturable: true,
    physicsBody: true,
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.7, scan: 0.15, mass: 0.25, weapon: 0.35, precursor_tone: 0.05, spore_density: 0.45 }),
    anatomy: Object.freeze({ hostTissue: 'colonized carrier tissue', fungalTissue: 'ashfall choir filament', relayTissue: false, cystLoad: 'light' }),
    coherenceLoss: Object.freeze({ alertMult: 1, speedMult: 1, latency: 0.4 }),
    drives: Object.freeze({ idle: speed ? 'drift' : 'anchored', curious: 'drift', tense: 'flee', panic: 'flee' }),
    note,
  });
}

export const FAUNA_SPECIES = Object.freeze({
  shellback: Object.freeze({
    id: 'shellback', name: 'Shellback', signature: 'fauna', role: 'grazer',
    radius: 15, members: 1, speed: 8, fleeSpeed: 8, turnRate: 0.4,
    alertR: 0, threatenR: 0, preferredR: 90, relayAffinity: 0,
    physicsBody: true, shellback: true,
    stimuli: Object.freeze({ heat: 0, vibration: 0, scan: 0, mass: 0, weapon: 0, precursor_tone: 0, spore_density: 0 }),
    anatomy: Object.freeze({ hostTissue: 'armoured grazer', fungalTissue: 'shell seams', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 1, speedMult: 1, latency: 0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'drift', tense: 'drift', panic: 'drift' }),
    note: 'A slow grazer that curls into a dense rolling shell when struck.',
  }),
  // ── Phase 0–4 vertical-slice species ────────────────────────────────────────────────
  needle_swarm: Object.freeze({
    id: 'needle_swarm',
    name: 'Needle Swarm',
    signature: 'fauna',
    role: 'drifter',
    radius: 14,          // one entity represents a swarm cloud, not one needle
    members: 9,          // visual dart count in the swarm cluster
    aggregation: Object.freeze({ membersPerEntity: 9, farMembers: 3 }),
    speed: 55, fleeSpeed: 95,
    turnRate: 2.4,
    alertR: 420, threatenR: 150, preferredR: 220,
    relayAffinity: 0.9,
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.4, scan: 0.3, mass: 0.7, weapon: 0.9, precursor_tone: 1.0, spore_density: 0.8 }),
    anatomy: Object.freeze({ hostTissue: 'chitinous dart cluster', fungalTissue: 'filament keel', relayTissue: false, cystLoad: 'low' }),
    coherenceLoss: Object.freeze({ alertMult: 0.6, speedMult: 0.7, latency: 4.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'investigate', tense: 'defend', panic: 'flee' }),
    note: 'Colonial drifters that seed cysts; they tighten rings and match your heading, but never close in for a kill.',
  }),
  veil_ray: Object.freeze({
    id: 'veil_ray',
    name: 'Veil-Ray',
    signature: 'fauna',
    role: 'grazer',
    radius: 18,
    members: 1,
    speed: 34, fleeSpeed: 70,
    turnRate: 0.9,
    alertR: 520, threatenR: 90, preferredR: 160,
    relayAffinity: 0.55,
    stimuli: Object.freeze({ heat: 0.1, vibration: 0.3, scan: 0.9, mass: 0.6, weapon: 1.0, precursor_tone: 1.0, spore_density: 0.3 }),
    anatomy: Object.freeze({ hostTissue: 'electroreceptive membrane', fungalTissue: 'filament keel', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 0.7, speedMult: 0.8, latency: 2.5 }),
    drives: Object.freeze({ idle: 'forage', curious: 'shadow', tense: 'flee', panic: 'flee' }),
    note: 'Kite-like membrane grazers that ride filament charge; curious, keep their distance, and flinch under an active scan.',
  }),
  blind_shepherd: Object.freeze({
    id: 'blind_shepherd',
    name: 'Blind Shepherd',
    signature: 'relay',
    role: 'relay',
    radius: 26,
    members: 1,
    speed: 16, fleeSpeed: 26,
    turnRate: 0.35,
    alertR: 700, threatenR: 60, preferredR: 420,
    relayAffinity: 0.0, // it IS the relay
    relay: true,
    orbitR: 300,        // wide patrol ring around the site anchor
    stimuli: Object.freeze({ heat: 0.0, vibration: 0.2, scan: 0.2, mass: 0.4, weapon: 0.6, precursor_tone: 0.8, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'toroidal pressure hull tissue', fungalTissue: 'relay organ crown', relayTissue: true, cystLoad: 'moderate' }),
    coherenceLoss: Object.freeze({ alertMult: 1.0, speedMult: 1.0, latency: 0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'investigate', tense: 'defend', panic: 'flee' }),
    note: 'Slow, pale relay organism. Its broadcast orders the swarm; sever the hull node and coherence collapses.',
  }),
  hull_leech: Object.freeze({
    id: 'hull_leech',
    name: 'Hull Leech',
    signature: 'growth',
    role: 'drifter',
    radius: 8,
    members: 1,
    speed: 14, fleeSpeed: 20,
    turnRate: 0.5,
    alertR: 90, threatenR: 0, preferredR: 0,
    relayAffinity: 0.15,
    attachR: 70,        // closes onto a hull within this range
    capturable: true,   // small enough for a Massline cradle
    stimuli: Object.freeze({ heat: 0.9, vibration: 0.5, scan: 0.0, mass: 0.8, weapon: 0.3, precursor_tone: 0.6, spore_density: 0.2 }),
    anatomy: Object.freeze({ hostTissue: 'radial gripper disc', fungalTissue: 'attachment collar', relayTissue: false, cystLoad: 'trace' }),
    coherenceLoss: Object.freeze({ alertMult: 0.5, speedMult: 0.6, latency: 6.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'investigate', tense: 'attach', panic: 'attach' }),
    note: 'Sessile feeder that creeps toward hulls and latches onto surfaces.',
  }),

  // ── Phase 6 content wave A (AE-060..064) ────────────────────────────────────────────
  lantern_cyst: Object.freeze({
    id: 'lantern_cyst',
    name: 'Lantern Cyst',
    signature: 'growth',
    role: 'carrier',
    radius: 10,
    members: 1,
    speed: 9, fleeSpeed: 12,
    turnRate: 0.4,
    alertR: 160, threatenR: 0, preferredR: 0,
    relayAffinity: 0.3,
    capturable: true,
    // Rupture is the whole point: shooting it is easy and strategically wrong (doc 02 §4.2).
    carrier: Object.freeze({
      juveniles: 'needle_swarm',
      juvenileCount: 2,
      bloom: 0.06,       // site contamination bump on rupture
      toast: 'The cyst ruptures — particulate bloom and juvenile forms scatter.',
    }),
    stimuli: Object.freeze({ heat: 1.0, vibration: 0.3, scan: 0.0, mass: 0.5, weapon: 0.4, precursor_tone: 0.8, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'buoyant membrane sac', fungalTissue: 'luminous reproductive organ', relayTissue: false, cystLoad: 'high' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.9, latency: 5.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'drift', tense: 'drift', panic: 'drift' }),
    note: 'Buoyant reproductive sac that drifts toward heat. Destroying it seeds a local bloom; towing it relocates the problem.',
  }),
  casket_worm: Object.freeze({
    id: 'casket_worm',
    name: 'Casket Worm',
    signature: 'fauna',
    role: 'scavenger',
    radius: 12,
    members: 1,
    speed: 40, fleeSpeed: 60,
    turnRate: 1.8,
    alertR: 220, threatenR: 110, preferredR: 60,
    relayAffinity: 0.5,
    dormant: true,      // waits in the wreck cavity until vibration wakes it
    stimuli: Object.freeze({ heat: 0.2, vibration: 1.0, scan: 0.1, mass: 0.8, weapon: 0.9, precursor_tone: 1.0, spore_density: 0.4 }),
    anatomy: Object.freeze({ hostTissue: 'segmented cavity-dweller', fungalTissue: 'route-memory sheath', relayTissue: false, cystLoad: 'low' }),
    coherenceLoss: Object.freeze({ alertMult: 0.7, speedMult: 0.8, latency: 2.0 }),
    drives: Object.freeze({ idle: 'dormant', curious: 'investigate', tense: 'defend', panic: 'flee' }),
    note: 'Segmented wreck-dweller that sleeps until vibration wakes it. Mining and impulse shock bait it out.',
  }),
  bristle_ram: Object.freeze({
    id: 'bristle_ram',
    name: 'Bristle Ram',
    signature: 'fauna',
    role: 'hunter',
    radius: 16,
    members: 1,
    speed: 30, fleeSpeed: 46,
    turnRate: 1.1,
    alertR: 380, threatenR: 260, preferredR: 40,
    relayAffinity: 0.4,
    // Territorial collision is its only verb — it needs a real body for impact play.
    physicsBody: true,
    commotion: 1.6,     // impact push multiplier
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.7, scan: 0.2, mass: 1.0, weapon: 0.8, precursor_tone: 1.0, spore_density: 0.2 }),
    anatomy: Object.freeze({ hostTissue: 'calcified impact prow', fungalTissue: 'bristle sensor mat', relayTissue: false, cystLoad: 'low' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.9, latency: 1.5 }),
    drives: Object.freeze({ idle: 'drift', curious: 'investigate', tense: 'charge', panic: 'charge' }),
    // It bursts into a swarm and scatters it; the needles outrun it, so the lunge is the point.
    preysOn: Object.freeze(['needle_swarm']),
    note: 'Dense armored organism that solves threats by impact — Massline, impulse charges, terrain and momentum matter.',
  }),
  mourning_kite: Object.freeze({
    id: 'mourning_kite',
    name: 'Mourning Kite',
    signature: 'fauna',
    role: 'drifter',
    radius: 15,
    members: 1,
    speed: 22, fleeSpeed: 44,
    turnRate: 0.7,
    alertR: 480, threatenR: 0, preferredR: 240,
    relayAffinity: 0.85,
    migrates: true,     // walks the site's migrationRoute — a memory loop, not a mind
    stimuli: Object.freeze({ heat: 0.1, vibration: 0.2, scan: 0.5, mass: 0.3, weapon: 0.8, precursor_tone: 1.0, spore_density: 0.3 }),
    anatomy: Object.freeze({ hostTissue: 'membrane sail', fungalTissue: 'grief-loop node', relayTissue: false, cystLoad: 'trace' }),
    coherenceLoss: Object.freeze({ alertMult: 0.6, speedMult: 0.5, latency: 8.0 }),
    drives: Object.freeze({ idle: 'migrate', curious: 'shadow', tense: 'migrate', panic: 'flee' }),
    note: 'A solitary organism repeating a route inherited through a network stain. Following it leads somewhere old.',
  }),
  anchor_beast: Object.freeze({
    id: 'anchor_beast',
    name: 'Anchor Beast',
    signature: 'fauna',
    role: 'sessile',
    radius: 60,          // asteroid-scale body
    members: 1,
    speed: 0, fleeSpeed: 0,
    turnRate: 0.08,
    alertR: 900, threatenR: 300, preferredR: 0,
    relayAffinity: 0.6,
    sessile: true,
    stimuli: Object.freeze({ heat: 0.5, vibration: 0.9, scan: 0.2, mass: 0.8, weapon: 0.9, precursor_tone: 0.7, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'mineral-processing mantle', fungalTissue: 'anchor tendrils', relayTissue: true, cystLoad: 'moderate' }),
    coherenceLoss: Object.freeze({ alertMult: 0.9, speedMult: 1.0, latency: 3.0 }),
    drives: Object.freeze({ idle: 'anchored', curious: 'anchored', tense: 'defend', panic: 'anchored' }),
    note: 'Large sessile organism grown around a structural node. Can be mined around, studied, starved — or attacked, at a cost.',
  }),

  // ── Phase 8 content wave B (AE-080..084) ────────────────────────────────────────────
  furnace_maw: Object.freeze({
    id: 'furnace_maw',
    name: 'Furnace Maw',
    signature: 'fauna',
    role: 'hunter',
    radius: 22,
    members: 1,
    speed: 26, fleeSpeed: 40,
    turnRate: 0.8,
    alertR: 1100, threatenR: 140, preferredR: 700,
    relayAffinity: 0.3,
    heatHunter: true,   // shadows at range; charges once the target is heat-saturated
    stimuli: Object.freeze({ heat: 1.0, vibration: 0.4, scan: 0.3, mass: 0.6, weapon: 0.5, precursor_tone: 1.0, spore_density: 0.1 }),
    anatomy: Object.freeze({ hostTissue: 'heat-radiating plate stack', fungalTissue: 'feeding cavity tissue', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 0.7, speedMult: 0.8, latency: 4.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'shadow', tense: 'charge', panic: 'charge' }),
    // Slow armored grazers cannot outrun it: the one hunt on the field that ends in a kill.
    preysOn: Object.freeze(['glassback']),
    note: 'Heavy predator attracted to sustained reactor output. Cruise and overheat are ecological signals — thermal discipline is survival.',
  }),
  glassback: Object.freeze({
    id: 'glassback',
    name: 'Glassback',
    signature: 'fauna',
    role: 'grazer',
    radius: 20,
    members: 1,
    speed: 12, fleeSpeed: 20,
    turnRate: 0.5,
    alertR: 300, threatenR: 80, preferredR: 100,
    relayAffinity: 0.35,
    beamResist: 0.65,   // laser-heavy lineage — beams are inefficient; kinetic/impulse works
    physicsBody: true,
    commotion: 0.6,
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.6, scan: 0.3, mass: 0.7, weapon: 0.6, precursor_tone: 0.9, spore_density: 0.3 }),
    anatomy: Object.freeze({ hostTissue: 'silicate armor grazing shell', fungalTissue: 'seam veins', relayTissue: false, cystLoad: 'low' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.8, latency: 5.0 }),
    drives: Object.freeze({ idle: 'forage', curious: 'forage', tense: 'defend', panic: 'flee' }),
    note: 'Mineral-armored grazer scraping asteroid surfaces. Beams slide off it; mass does not.',
  }),
  wake_eel: Object.freeze({
    id: 'wake_eel',
    name: 'Wake Eel',
    signature: 'fauna',
    role: 'drifter',
    radius: 11,
    members: 1,
    speed: 60, fleeSpeed: 90,
    turnRate: 2.0,
    alertR: 600, threatenR: 40, preferredR: 120,
    relayAffinity: 0.5,
    trails: true,       // the trail drive: follows a moving hull's wake harmlessly
    stimuli: Object.freeze({ heat: 0.3, vibration: 0.2, scan: 0.4, mass: 0.9, weapon: 0.7, precursor_tone: 1.0, spore_density: 0.2 }),
    anatomy: Object.freeze({ hostTissue: 'streamlined wake-fin', fungalTissue: 'signal chain', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 0.7, speedMult: 0.9, latency: 3.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'trail', tense: 'trail', panic: 'flee' }),
    note: 'Long organism surfing ion and gravity wakes. Harmless alone — but its trail can lead predators toward traffic.',
  }),
  spindle_mother: Object.freeze({
    id: 'spindle_mother',
    name: 'Spindle Mother',
    signature: 'relay',
    role: 'carrier',
    radius: 34,
    members: 1,
    juveniles: 5,        // ornamental cloud of juveniles in the visual
    speed: 8, fleeSpeed: 14,
    turnRate: 0.3,
    alertR: 500, threatenR: 0, preferredR: 200,
    relayAffinity: 0.7,
    carrier: Object.freeze({
      juveniles: 'needle_swarm',
      juvenileCount: 3,
      bloom: 0.10,       // killing one is easy and contaminates a large area
      toast: 'The carrier breaks apart — a broad spore bloom stains the field.',
    }),
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.3, scan: 0.3, mass: 0.5, weapon: 0.7, precursor_tone: 1.0, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'reproductive spindle sac', fungalTissue: 'dense carrier tissue', relayTissue: true, cystLoad: 'very high' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.9, latency: 4.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'drift', tense: 'flee', panic: 'flee' }),
    note: 'Slow carrier surrounded by juveniles, choosing stable thermal pockets. Killing it changes the local encounter table.',
  }),
  // ── Phase 11 deep-region wave (AE-112) ────────────────────────────────────────────────
  void_carrier: Object.freeze({
    id: 'void_carrier',
    name: 'Void Carrier',
    signature: 'fauna',
    role: 'carrier',
    radius: 80,          // hull-scale body — the giant carrier of the deep regions
    members: 1,
    speed: 6, fleeSpeed: 10,
    turnRate: 0.12,
    alertR: 1400, threatenR: 0, preferredR: 600,
    relayAffinity: 0.4,
    migrates: true,
    carrier: Object.freeze({
      juveniles: 'veil_ray',
      juvenileCount: 3,
      bloom: 0.15,       // killing a giant carrier stains the whole seam
      toast: "The carrier's sac wall gives way — a bloom big enough to change the sector reading.",
    }),
    stimuli: Object.freeze({ heat: 0.3, vibration: 0.4, scan: 0.2, mass: 0.2, weapon: 0.6, precursor_tone: 1.0, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'vessel-scale buoyant hull-mass', fungalTissue: 'stratified reproductive layers', relayTissue: true, cystLoad: 'extreme' }),
    coherenceLoss: Object.freeze({ alertMult: 0.9, speedMult: 0.8, latency: 12.0 }),
    drives: Object.freeze({ idle: 'migrate', curious: 'migrate', tense: 'migrate', panic: 'drift' }),
    note: 'A hull-scale migratory carrier that does not notice you at all. Its route predates the charts.',
  }),
  archive_crab: Object.freeze({
    id: 'archive_crab',
    name: 'Archive Crab',
    signature: 'fauna',
    role: 'scavenger',
    radius: 9,
    members: 1,
    speed: 6, fleeSpeed: 10,
    turnRate: 0.4,
    alertR: 120, threatenR: 0, preferredR: 30,
    relayAffinity: 0.45,
    // Route/shape memory looks like intelligence: it forages debris into geometric piles.
    pilesDebris: true,
    stimuli: Object.freeze({ heat: 0.1, vibration: 0.5, scan: 0.2, mass: 0.4, weapon: 0.6, precursor_tone: 0.9, spore_density: 0.4 }),
    anatomy: Object.freeze({ hostTissue: 'radial collector limbs', fungalTissue: 'route-memory sheath', relayTissue: false, cystLoad: 'trace' }),
    coherenceLoss: Object.freeze({ alertMult: 0.7, speedMult: 0.7, latency: 6.0 }),
    drives: Object.freeze({ idle: 'forage', curious: 'forage', tense: 'flee', panic: 'flee' }),
    note: 'Slow radial scavenger arranging debris into repeated geometries. Its piles hold unusual salvage — shooting it erases the evidence.',
  }),
  // ── Phase 16 / AE-160..AE-165 — the remaining catalog species ──────────────────────────
  cold_bell: Object.freeze({
    id: 'cold_bell',
    name: 'Cold Bell',
    signature: 'fauna',
    role: 'colony',
    radius: 20,
    members: 1,
    speed: 4, fleeSpeed: 6,
    turnRate: 0.2,
    alertR: 900, threatenR: 0, preferredR: 600,
    relayAffinity: 0.4,
    // AE-160: rings electromagnetically on pressure/radiation change — a weather warning
    // organism. tickFauna reads the sector hazard field into stim.pressure; the toll is a
    // comms beat ahead of the front.
    weatherListener: true,
    tollPeriodS: 240,
    stimuli: Object.freeze({ heat: 0.0, vibration: 0.1, scan: 0.3, mass: 0.2, weapon: 0.4, precursor_tone: 0.6, spore_density: 0.2 }),
    anatomy: Object.freeze({ hostTissue: 'hollow resonant bell body', fungalTissue: 'piezo filament clapper', relayTissue: false, cystLoad: 'trace' }),
    coherenceLoss: Object.freeze({ alertMult: 1.0, speedMult: 0.5, latency: 4.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'drift', tense: 'drift', panic: 'drift' }),
    note: 'A hollow bell that tolls before a radiation front arrives. Miners learned to listen before they learned what it was.',
  }),
  suture_mite: Object.freeze({
    id: 'suture_mite',
    name: 'Suture Mite',
    signature: 'fauna',
    role: 'scavenger',
    radius: 4,
    members: 1,
    speed: 18, fleeSpeed: 30,
    turnRate: 1.4,
    alertR: 220, threatenR: 40, preferredR: 12,
    relayAffinity: 0.5,
    // AE-161: hull-repair organism — seeks the site anchor and knits tissue into it. Hostile
    // only when pulled off an active repair (defend drive).
    repairer: true,
    stimuli: Object.freeze({ heat: 0.2, vibration: 0.4, scan: 0.1, mass: 0.3, weapon: 0.9, precursor_tone: 0.3, spore_density: 0.5 }),
    anatomy: Object.freeze({ hostTissue: 'spinneret mandibles', fungalTissue: 'scar-tissue reservoir', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.8, latency: 1.5 }),
    drives: Object.freeze({ idle: 'repair', curious: 'repair', tense: 'defend', panic: 'flee' }),
    note: 'A knitter. It closes breaches in the colony it lives on; crews that tether one off a seam learn why it was there.',
  }),
  black_sail: Object.freeze({
    id: 'black_sail',
    name: 'Black Sail',
    signature: 'fauna',
    role: 'colony',
    radius: 34,
    members: 1,
    speed: 22, fleeSpeed: 55,
    turnRate: 0.5,
    alertR: 700, threatenR: 120, preferredR: 350,
    relayAffinity: 0.35,
    beamResist: 0.9,
    // AE-162: edge-on it reads as debris on every scanner tier; completing a close scan flips
    // it broadside and resolves the label.
    disguise: 'debris',
    stimuli: Object.freeze({ heat: 0.1, vibration: 0.2, scan: 1.0, mass: 0.3, weapon: 0.8, precursor_tone: 0.5, spore_density: 0.2 }),
    anatomy: Object.freeze({ hostTissue: 'photophore sail membrane', fungalTissue: 'edge stiffener cord', relayTissue: false, cystLoad: 'light' }),
    coherenceLoss: Object.freeze({ alertMult: 0.8, speedMult: 0.7, latency: 3.0 }),
    drives: Object.freeze({ idle: 'drift', curious: 'shadow', tense: 'flee', panic: 'flee' }),
    note: 'A sail of dark photophore thinner than the scan beam. You have flown through a flock of them and logged it as debris.',
  }),
  stone_lung: Object.freeze({
    id: 'stone_lung',
    name: 'Stone Lung',
    signature: 'fauna',
    role: 'sessile',
    radius: 46,
    members: 1,
    speed: 0, fleeSpeed: 0,
    turnRate: 0.05,
    alertR: 260, threatenR: 0, preferredR: 0,
    relayAffinity: 0.5,
    sessile: true,
    // AE-163: asteroid-buried filter organism venting on a period — the exhale feeds the
    // local contamination field.
    ventPeriodS: 26,
    stimuli: Object.freeze({ heat: 0.3, vibration: 0.8, scan: 0.1, mass: 0.2, weapon: 0.5, precursor_tone: 0.4, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'rock-lined mantle cavity', fungalTissue: 'spore bladder', relayTissue: false, cystLoad: 'heavy' }),
    coherenceLoss: Object.freeze({ alertMult: 1.0, speedMult: 1.0, latency: 0 }),
    drives: Object.freeze({ idle: 'anchored', curious: 'anchored', tense: 'defend', panic: 'anchored' }),
    note: 'An asteroid that breathes. Prospectors drill the inhale; the exhale is where the claims go bad.',
  }),
  pilgrim_spine: Object.freeze({
    id: 'pilgrim_spine',
    name: 'Pilgrim Spine',
    signature: 'fauna',
    role: 'migrant',
    radius: 16,
    members: 1,
    speed: 30, fleeSpeed: 42,
    turnRate: 0.6,
    alertR: 480, threatenR: 60, preferredR: 200,
    relayAffinity: 0.6,
    migrates: true,
    // AE-164: a line of linked organisms on an unexplained route — each segment follows the
    // one ahead (eco.chainTo), not the waypoint directly.
    chainFollow: true,
    stimuli: Object.freeze({ heat: 0.1, vibration: 0.2, scan: 0.4, mass: 0.3, weapon: 0.7, precursor_tone: 0.9, spore_density: 0.3 }),
    anatomy: Object.freeze({ hostTissue: 'vertebra link segments', fungalTissue: 'route-nerve cord', relayTissue: true, cystLoad: 'trace' }),
    coherenceLoss: Object.freeze({ alertMult: 0.9, speedMult: 0.9, latency: 2.0 }),
    drives: Object.freeze({ idle: 'migrate', curious: 'migrate', tense: 'migrate', panic: 'flee' }),
    note: 'A procession of linked segments walking a route older than the charts. Where it ends, nothing has reached yet.',
  }),

  // ── fh2-u-drift-kelp — a living thing the Line can use ────────────────────────────────
  drift_kelp: Object.freeze({
    id: 'drift_kelp',
    name: 'Drift Kelp',
    signature: 'growth',
    role: 'colony',
    radius: 7,          // one link of the strand
    members: 1,
    speed: 0, fleeSpeed: 0,
    turnRate: 0,
    alertR: 0, threatenR: 0, preferredR: 0,
    relayAffinity: 0,
    sessile: true,      // nothing in the strand self-moves: the stem and the physics own it
    // Not an organism for the cradle. The Line holds a link as a mass and never bags it.
    capturable: false,
    physicsBody: true,
    stimuli: Object.freeze({ heat: 0.0, vibration: 0.0, scan: 0.0, mass: 0.0, weapon: 0.0, precursor_tone: 0.0, spore_density: 0.0 }),
    anatomy: Object.freeze({ hostTissue: 'laminar frond links', fungalTissue: 'holdfast cord', relayTissue: false, cystLoad: 'none' }),
    coherenceLoss: Object.freeze({ alertMult: 1, speedMult: 1, latency: 0 }),
    drives: Object.freeze({ idle: 'anchored', curious: 'anchored', tense: 'anchored', panic: 'anchored' }),
    // One cast slot is one strand: a heavy rooted holdfast and a chain of light links, one
    // passive rope between neighbours (the physics owner's own attachment constraint).
    kelp: Object.freeze({
      links: 6,
      spacing: 22,
      standOff: 140,     // the root sits this far beyond its cast slot, clear of the site
      rootRadius: 16,
      rootHull: 240,
      linkHull: 40,
      // mass = density × radius³, and mass decides who moves. A link is ~10 — lighter than a
      // hull. The holdfast is ~3700, about 230 hulls (30x the link density, and a far larger
      // body): a fighter's swing turns about it, a small hull cannot budge it, and a heavy
      // hauler or a big shove moves it a little before its rooting pulls it home.
      rootDensity: 0.9,
      linkDensity: 0.03,
      // The rooting spring on the holdfast, per second² per WU off its anchor and per WU/s of
      // drift: omega 0.5 rad/s at zeta 0.7, so it settles home without ringing.
      rootAnchorK: 0.25,
      rootAnchorDamp: 0.7,
      // A severed strand's downstream chunk withers this long after the cut (sim seconds).
      witherAfterS: 1.5,
      stem: Object.freeze({ K: 900, zeta: 0.6 }),
      // A hull inside a link is dragged: this share of its velocity per second.
      tangleDamp: 0.9,
      tanglePad: 5,
    }),
    note: 'A strand of living kelp adrift on a dense holdfast. Calm until touched: the Line can hold any link and swing on it, and a hull that flies through is dragged.',
  }),
  bolus_knob: bolusFauna('bolus_knob', 'Cartilage Knob', 22, 0, 'sessile', 'A swing point on the wall road. It holds.'),
  bolus_tendon: bolusFauna('bolus_tendon', 'Tract Tendon', 24, 0, 'sessile', 'A taut line here stalls the swallow for one cycle.'),
  bolus_tooth: bolusFauna('bolus_tooth', 'False Tooth', 22, 0, 'sessile', 'Looks like a knob. Pulls while the line is taut.'),
  bolus_tendril: bolusFauna('bolus_tendril', 'Filament Curtain', 26, 0, 'sessile', 'A fleshy curtain. Legal Massline endpoint.'),
  bolus_lantern: bolusFauna('bolus_lantern', 'Gall Lantern', 14, 0, 'sessile', 'A wet light. It does not burn.'),
  bolus_fingerling: bolusFauna('bolus_fingerling', 'Fingerling', 8, 28, 'grazer', 'Nursery young. They bolt when you boost.'),
  bolus_louse: bolusFauna('bolus_louse', 'Coin-Louse', 8, 16, 'scavenger', 'Scurries in the dark. Freezes in the nose cone.'),
  bolus_drum: bolusFauna('bolus_drum', 'Blind Drum', 16, 28, 'hunter', 'Chases thrust, not light. Throwable.'),
  bolus_valve: bolusFauna('bolus_valve', 'Valve Lip', 24, 0, 'sessile', 'Hold the line and it keeps a stitch.'),
  bolus_suture: bolusFauna('bolus_suture', 'White Suture', 24, 0, 'sessile', 'A valve that already took the stitch.'),
  bolus_glove: bolusFauna('bolus_glove', 'Glove-Tick', 20, 8, 'carrier', 'Nudges the slow ship. Yanks the fast one.'),
  bolus_hauler: bolusFauna('bolus_hauler', 'Digesting Hauler', 48, 0, 'sessile', 'A hull the trench has not finished.'),
  bolus_rib: bolusFauna('bolus_rib', 'Loose Rib', 16, 0, 'scavenger', 'A bone you can throw.'),
  bolus_bezoar: bolusFauna('bolus_bezoar', 'Bezoar', 14, 0, 'scavenger', 'Grit the gut would not keep. Whip it once.'),
  bolus_mite: bolusFauna('bolus_mite', 'Line Mite', 6, 10, 'grazer', 'Slow contact fouls the hull. It does not cut the line.'),
  bolus_nerve: bolusFauna('bolus_nerve', 'Nerve Cord', 20, 0, 'sessile', 'Hold the line. There is no heart to kill.'),
  bolus_ring: bolusFauna('bolus_ring', 'Stitch-Ring', 26, 0, 'sessile', 'An honest anchor. It does not move.'),
  bolus_hairball: bolusFauna('bolus_hairball', 'Hairball', 36, 0, 'sessile', 'Fused scrap near the cough.'),
  bolus_baleen: bolusFauna('bolus_baleen', 'Baleen Toll', 28, 0, 'sessile', 'Go limp and it lets you. Boost and it shoves.'),
  bolus_floater: bolusFauna('bolus_floater', 'Gall Sac', 18, 6, 'drifter', 'A gross drift. It does not chase.'),
  bolus_blister: bolusFauna('bolus_blister', 'Gall Blister', 22, 0, 'sessile', 'A taut hold pays a dressing.'),
  bolus_cyst: bolusFauna('bolus_cyst', 'Milk Cyst', 14, 0, 'scavenger', 'One stone, then it is still on the line.'),
  bolus_polyp: bolusFauna('bolus_polyp', 'Polyp', 22, 0, 'sessile', 'A dressing with a little hull sheen attached.'),
  bolus_concretion: bolusFauna('bolus_concretion', 'Cough Concretion', 12, 0, 'scavenger', 'A pebble in the hairball lee.'),
  bolus_papilla: bolusFauna('bolus_papilla', 'Sour Papilla', 22, 0, 'sessile', 'Sours the false tooth. Does not disarm it.'),
  bolus_hush: bolusFauna('bolus_hush', 'Iris Pin', 22, 0, 'sessile', 'Pins the breath shut for twelve seconds.'),
  bolus_spur: bolusFauna('bolus_spur', 'Drum Spur', 22, 0, 'sessile', 'Nearby drums go deaf to thrust.'),
  bolus_frenum: bolusFauna('bolus_frenum', 'Mouth Frenum', 22, 0, 'sessile', 'The glove forgets how to yank.'),
  bolus_comb: bolusFauna('bolus_comb', 'Filter Comb', 22, 0, 'sessile', 'The trench stops biting for a few seconds.'),
  bolus_uvula: bolusFauna('bolus_uvula', 'Road Uvula', 22, 0, 'sessile', 'While the line is held, it walks you back to the wall.'),
  bolus_crook: bolusFauna('bolus_crook', 'Louse Crook', 22, 0, 'sessile', 'Lice nearby freeze while the line is held.'),
  bolus_pleat: bolusFauna('bolus_pleat', 'Tract Pleat', 22, 0, 'sessile', 'One cough up-tract, then it needs a rest.'),
  bolus_lip: bolusFauna('bolus_lip', 'Cough Lip', 26, 0, 'sessile', 'The last honest hold before Ashfall.'),
  bolus_scale: bolusFauna('bolus_scale', 'Hull Scale', 18, 0, 'sessile', 'A plate on the hauler. It names the wreck and nothing else.'),
  bolus_pearl: bolusFauna('bolus_pearl', 'Gall Pearl', 16, 0, 'sessile', 'Opens for a clean hull. Stays shut if you are filmed.'),
  bolus_mote: bolusFauna('bolus_mote', 'Lumen Mote', 5, 14, 'drifter', 'Flees the nose light. Mills in the trench.'),
});

export function faunaSpeciesById(id) {
  return FAUNA_SPECIES[id] || null;
}

/** True when `species` hunts the species `speciesId`. A hull is never on any list. */
export function faunaPreysOn(species, speciesId) {
  const list = species && species.preysOn;
  return !!(typeof speciesId === 'string' && speciesId && list && list.includes(speciesId));
}

/** True when the prey's flight outruns the hunter's chase: a hunt on it is a lunge that
 *  cannot land, so it must not hold a sector's one hunt against a hunter that can. */
export function faunaOutruns(prey, hunter) {
  return !!prey && !!hunter && (Number(prey.fleeSpeed) || 0) > (Number(hunter.fleeSpeed) || 0);
}

// Scan/Encyclopedia taxonomy unlock ids (doc 01 §research contact + doc 09 rewards).
export const FAUNA_TAXONOMY = Object.freeze(Object.fromEntries(
  Object.keys(FAUNA_SPECIES).map(id => [id, `tax_${faunaFamilyId(id)}`]),
));

// AE-053 — cosmetic microfauna aggregation: very small organisms exist only as dressing,
// never as entities. A bloom state emits these as cheap motes (they carry no drive state).
export const COSMETIC_MICROFAUNA = Object.freeze({
  id: 'spore_mote_swarm',
  placeId: 'alien_growth_spore_motes',
  note: 'Distant cyst-shed particulate and juvenile glitter — visual only, zero sim cost.',
});

/** Species ids that rupture into bloom + juveniles (AE-054 carrier primitive). */
export function carrierSpecies(speciesId) {
  const sp = faunaSpeciesById(speciesId);
  return sp && sp.carrier ? sp : null;
}

// A grazer that actually watches the scanner (veil rays) bolts when a pulse lights it.
// Hunters, sleepers, and sessile bodies do not use this rule.
export function faunaScanFlinch(species, distance) {
  if (!species || species.role !== 'grazer' || species.sessile || species.dormant) return false;
  const scan = Number(species.stimuli && species.stimuli.scan) || 0;
  const alert = Number(species.alertR) || 0;
  return scan >= 0.85 && Number.isFinite(distance) && distance <= alert;
}

// Drifters that treat gunfire as a threat break their ring. Other roles keep their own verb.
export function faunaWeaponScatter(species, distance) {
  if (!species || species.role !== 'drifter' || species.sessile || species.dormant) return false;
  const weapon = Number(species.stimuli && species.stimuli.weapon) || 0;
  const alert = Number(species.alertR) || 0;
  return weapon >= 0.85 && Number.isFinite(distance) && distance <= alert;
}

// An archive crab that has been foraging in view finishes one readable pile.
export function faunaDebrisPile(species, eco, playerDistance) {
  if (!species || species.pilesDebris !== true || !eco || eco.driveState !== 'forage') return null;
  const watch = (Number(species.alertR) || 0) * 3;
  if (!(watch > 0) || !Number.isFinite(playerDistance) || playerDistance > watch) return null;
  if ((Number(eco.driveT) || 0) < 8) return null;
  return Object.freeze({
    commodityId: 'cmdty_host_archive_sample',
    qty: 1,
    label: 'Arranged debris — host archive',
  });
}

export function faunaPileFact(species, eco) {
  if (!species || species.pilesDebris !== true || !eco || !eco.pile || eco.pileCollapsed) return null;
  return 'DEBRIS PILE · HOST ARCHIVE';
}

// A trailing wake eel leads a cold heat-hunter. A hot hunter keeps the heat rule.
export function faunaWakeLeadsHunter(hunter, eel, eelDrive, heatSaturated) {
  if (!hunter || hunter.heatHunter !== true || heatSaturated === true) return false;
  if (!eel || eel.trails !== true || eelDrive !== 'trail') return false;
  return true;
}

// Pulling a suture mite off an active repair makes it defend the seam it was knitting.
export function faunaRepairYank(species, eco) {
  if (!species || species.repairer !== true || !eco || eco.yankedFromRepair !== true) return null;
  return 'defend';
}

export function faunaVentFeeds(species) {
  return !!(species && Number(species.ventPeriodS) > 0);
}

// Glass-backed bodies in a scanner-fog orchard stay "scattered glass" until you close in.
export function faunaOrchardFogName(species, site, playerDistance) {
  if (!species || !site || site.orchardScannerFog !== true) return null;
  if (!((Number(species.beamResist) || 0) >= 0.5)) return null;
  const close = site.arrivalBands && Number(site.arrivalBands.close);
  if (!(close > 0)) return null;
  if (Number.isFinite(playerDistance) && playerDistance <= close) return null;
  return 'SCATTERED GLASS';
}

export function faunaBellInReach(species, playerDistance) {
  if (!species || species.weatherListener !== true) return false;
  const alert = Number(species.alertR) || 0;
  return alert > 0 && Number.isFinite(playerDistance) && playerDistance <= alert;
}

export function faunaTollFact(species, eco) {
  if (!species || species.weatherListener !== true || !eco || eco.tolling !== true) return null;
  return 'TOLLS AHEAD OF THE FRONT';
}
