// Pack-brain archetypes: the per-kind numbers that give each ship its fighting character
// under the context-steering brain (src/ai/core/brain.js). One row per enemy id. A kind with
// no row stays on the tactical stack.
//
// Row contract:
//   doctrineId      — the doctrine id the hull carries for fire authority and for the existing
//                     tell/phase listeners (HUD chips, lane VFX, barks). Never a new doctrine.
//   windupPhase/windupKind — the phase name and ai:telegraph kind of the ≥ 0.6 s tell
//   strikePhase     — the phase name published while the attack is live (fire window)
//   attack          — 'gun_pass' (run through the player's predicted position with guns hot),
//                     'ram_fuse' (close to a hold ring, light the fuse, commit straight in),
//                     'gun_hold' (hold a firing post and burst),
//                     'wake_pass' (sweep across a flank while laying a trail),
//                     'flyby' (cross the flared lane and extend past the target),
//                     'screen' (stand between the pilot and the ship it guards)
//   speed           — cruise WU/s (the character sheet's number; the archetype owns its pace)
//   strikeSpeedMult — committed-run speed as a fraction of cruise
//   ringWU          — the radius it presses at around the player before a strike
//   ingressWU       — the distance at which a strike may begin
//   windupTicks     — tell length (floored at PACK_TELL_FLOOR_TICKS)
//   strikeMinTicks/strikeMaxTicks — committed-run bounds
//   recoverTicks    — break-off after the run
//   cooldownTicks   — minimum gap between strikes for one hull
//   separationWU    — clearance kept from flight-mates (fodder bunches tight so it bowls)
//   dodgeTier       — thrown-body table (03_COMBAT.md §9): fodder never, light/medium/heavy
//   interest        — goal / flow (flight alignment) / cohesion / side (flank lobe width)
//   danger          — hazard (rock/hull) and body (incoming thrown body) strengths
//   anchorToFlight  — 'centroid' parks the hull inside its flight (the Zealot sits in the river)

export const PACK_TELL_FLOOR_TICKS = 36;

const row = (r) => Object.freeze({ ...r,
  interest: Object.freeze(r.interest), danger: Object.freeze(r.danger) });

export const PACK_ARCHETYPES = Object.freeze({
  // The two interceptors share a corridor and wing budget. Reavers press
  // together behind cover. Lighter Corsairs fan wider and evade sooner.
  reaver_pirate: row({
    doctrineId: 'interceptor_flyby', useDoctrine: true, adventure: true,
    attack: 'flyby', speed: 112, strikeSpeedMult: 1, ringWU: 150,
    separationWU: 74, dodgeTier: 'medium', flankCover: true,
    interest: { goal: 1.1, flow: 0.5, cohesion: 0.35, side: 0.14 },
    danger: { hazard: 1, body: 0.75 },
  }),
  corsair_raider: row({
    doctrineId: 'interceptor_flyby', useDoctrine: true, adventure: true,
    attack: 'flyby', speed: 147, strikeSpeedMult: 1, ringWU: 150,
    separationWU: 98, dodgeTier: 'light', flankCover: true,
    interest: { goal: 1.2, flow: 0.25, cohesion: 0.15, side: 0.28 },
    danger: { hazard: 1, body: 1 },
  }),
  wasp_swarmer: row({
    doctrineId: 'swarm_pack', adventure: true, windupPhase: 'engine_flare', windupKind: 'engine_flare', strikePhase: 'strike',
    attack: 'gun_pass', speed: 120, strikeSpeedMult: 1.2, ringWU: 210, ingressWU: 330,
    // Five abreast leaves a hull-sized lane between adjacent Wasps.
    combSpacing: 66, combWidth: 5, rankDelayTicks: 24,
    // Fodder chip fire: a short engine-flare muzzle cue, not a 0.6 s pause — a horde that stops
    // to announce every burst is not a horde. Dangerous attacks keep the 0.6 s floor.
    windupTicks: 15, strikeMinTicks: 30, strikeMaxTicks: 96, recoverTicks: 60, cooldownTicks: 150,
    separationWU: 60, dodgeTier: 'fodder', flankCover: true,
    interest: { goal: 1, flow: 0.55, cohesion: 0.45, side: 0.15 },
    danger: { hazard: 1, body: 0 },
  }),
  // The Jackal sweeps across one flank, then clears its own announced wake.
  mine_layer_jackal: row({
    doctrineId: 'mine_layer_wake', useDoctrine: true,
    attack: 'wake_pass', speed: 98, strikeSpeedMult: 1, ringWU: 205,
    separationWU: 95, dodgeTier: 'medium',
    interest: { goal: 1.15, flow: 0.16, cohesion: 0.1, side: 0.22 },
    danger: { hazard: 1, body: 0.9 },
  }),
  // The ranged doctrine owns the tell, the forecast bearing and the close-range interrupt.
  // Lancers slide across the rim between shots and plant for the announced shot.
  lancer_sniper: row({
    doctrineId: 'ranged_disengager', useDoctrine: true,
    attack: 'gun_hold', speed: 60, strikeSpeedMult: 1, ringWU: 280,
    separationWU: 90, dodgeTier: 'medium', flankCover: true,
    interest: { goal: 1.25, flow: 0.1, cohesion: 0.1, side: 0.12 },
    danger: { hazard: 1, body: 0.85 },
  }),
  // A wide orbit keeps the rack far enough away to see the pair coming.
  picket: row({
    doctrineId: 'ranged_disengager', useDoctrine: true,
    attack: 'gun_hold', speed: 55, strikeSpeedMult: 1, ringWU: 360,
    separationWU: 90, dodgeTier: 'light',
    interest: { goal: 1.25, flow: 0.1, cohesion: 0.1, side: 0.12 },
    danger: { hazard: 1, body: 0.85 },
  }),
  // The Ghost is the same gunner under the stalker's clock: after each shot it slides to the other flank.
  quiet_ghost: row({
    doctrineId: 'ranged_stalker', useDoctrine: true,
    attack: 'gun_hold', speed: 85, strikeSpeedMult: 1, ringWU: 280,
    separationWU: 90, dodgeTier: 'light',
    interest: { goal: 1.25, flow: 0.1, cohesion: 0.1, side: 0.12 },
    danger: { hazard: 1, body: 0.85 },
  }),
  // The existing brawler doctrine owns the warning, limited firing arc,
  // fixed charge point and breakaway. Only the hull's handling lives here.
  bruiser_brawler: row({
    doctrineId: 'brawler_commit', useDoctrine: true,
    attack: 'gun_pass', speed: 75, strikeSpeedMult: 1.4, ringWU: 190,
    separationWU: 82, dodgeTier: 'heavy',
    interest: { goal: 1.2, flow: 0.25, cohesion: 0.15, side: 0.12 },
    danger: { hazard: 1, body: 0 },
  }),
  detonator_dart: row({
    doctrineId: 'detonator_run', adventure: true, windupPhase: 'fuse_cue', windupKind: 'detonator_fuse', strikePhase: 'commit',
    attack: 'ram_fuse', speed: 170, strikeSpeedMult: 1.05, ringWU: 190, ingressWU: 240,
    windupTicks: 40, strikeMinTicks: 20, strikeMaxTicks: 90, recoverTicks: 75, cooldownTicks: 60,
    separationWU: 60, dodgeTier: 'fodder',
    interest: { goal: 1, flow: 0.2, cohesion: 0.15, side: 0.2 },
    danger: { hazard: 1, body: 0 },
  }),
  choir_zealot: row({
    doctrineId: 'escort_screen', windupPhase: 'screen_deploy', windupKind: 'engine_flare', strikePhase: 'screen_hold',
    attack: 'gun_hold', speed: 95, strikeSpeedMult: 0.45, ringWU: 250, ingressWU: 380,
    windupTicks: 36, strikeMinTicks: 90, strikeMaxTicks: 120, recoverTicks: 90, cooldownTicks: 150,
    separationWU: 70, dodgeTier: 'medium', anchorToFlight: 'centroid',
    interest: { goal: 0.7, flow: 0.4, cohesion: 1, side: 0.2 },
    danger: { hazard: 1, body: 0.9 },
  }),
  // The two guards stand between the pilot and their ward; the doctrine owns the tell and the shove.
  pd_screen_escort: row({
    doctrineId: 'escort_screen', useDoctrine: true,
    attack: 'screen', speed: 55, strikeSpeedMult: 0.45, ringWU: 120,
    separationWU: 70, dodgeTier: 'medium', anchorToFlight: 'ward',
    interest: { goal: 0.7, flow: 0.4, cohesion: 1, side: 0.2 },
    danger: { hazard: 1, body: 0.9 },
  }),
  warden_escort: row({
    doctrineId: 'escort_screen', useDoctrine: true,
    attack: 'screen', speed: 60, strikeSpeedMult: 0.45, ringWU: 120,
    separationWU: 80, dodgeTier: 'heavy', anchorToFlight: 'ward',
    interest: { goal: 0.9, flow: 0.2, cohesion: 0.4, side: 0.15 },
    danger: { hazard: 1, body: 0 },
  }),
  // It plants to spool its field (strikeSpeedMult 0): its own drift must never break the field, a shove must.
  field_anchor_controller: row({
    doctrineId: 'field_anchor_controller', useDoctrine: true,
    attack: 'gun_hold', speed: 65, strikeSpeedMult: 0, ringWU: 240,
    separationWU: 90, dodgeTier: 'heavy',
    interest: { goal: 1.2, flow: 0.1, cohesion: 0.1, side: 0.12 },
    danger: { hazard: 1, body: 0 },
  }),
  // Unarmed (attack 'tow'): it never dives. It stands behind its load; src/ai/kinds/tug.js works that.
  load_tug: row({
    doctrineId: 'escort_screen', windupPhase: 'screen_deploy', windupKind: 'engine_flare', strikePhase: 'screen_hold',
    attack: 'tow', tool: true, speed: 90, strikeSpeedMult: 1, ringWU: 170, ingressWU: 0,
    windupTicks: 36, strikeMinTicks: 30, strikeMaxTicks: 60, recoverTicks: 60, cooldownTicks: 120,
    separationWU: 90, dodgeTier: 'medium',
    interest: { goal: 1.1, flow: 0.2, cohesion: 0.1, side: 0.1 },
    danger: { hazard: 1, body: 0.9 },
  }),
  // Arena law hulls only (no adventure flag: Adventure keeps the tactical patrol stack).
  // The prow lamps go white for 48 ticks before the committed pass; get behind the plate.
  patrol_lawman: row({
    doctrineId: 'interceptor_flyby', windupPhase: 'prow_lamps', windupKind: 'prow_lamps', strikePhase: 'strike',
    attack: 'gun_pass', speed: 95, strikeSpeedMult: 1.3, ringWU: 200, ingressWU: 320,
    windupTicks: 48, strikeMinTicks: 45, strikeMaxTicks: 110, recoverTicks: 90, cooldownTicks: 170,
    separationWU: 80, dodgeTier: 'medium', flankCover: true,
    interest: { goal: 1.15, flow: 0.3, cohesion: 0.2, side: 0.15 },
    danger: { hazard: 1, body: 0.9 },
  }),
  // The nose dish glows for 60 ticks under the climbing whine before the cone opens;
  // the tell lives on the hull, never a ring. Leave the cone, or shove it round.
  customs_cutter: row({
    doctrineId: 'interceptor_flyby', windupPhase: 'dish_glow', windupKind: 'dish_glow', strikePhase: 'strike',
    attack: 'gun_hold', speed: 90, strikeSpeedMult: 0.5, ringWU: 250, ingressWU: 380,
    windupTicks: 60, strikeMinTicks: 90, strikeMaxTicks: 140, recoverTicks: 90, cooldownTicks: 200,
    separationWU: 85, dodgeTier: 'medium',
    interest: { goal: 0.9, flow: 0.25, cohesion: 0.15, side: 0.2 },
    danger: { hazard: 1, body: 0.8 },
  }),
});

/** The fire phase each doctrine's authority row admits (engagementAuthority DOCTRINE_FIRE_PHASES). */
export const PACK_FIRE_PHASE_BY_DOCTRINE = Object.freeze({
  swarm_pack: 'strike',
  pack_pursuit: 'press',
  escort_screen: 'screen_hold',
  interceptor_flyby: 'strike',
  brawler_commit: 'commit',
});

// ---- the Swarm fights on the glass --------------------------------------------------------
// The fight camera shows about 166 WU to each side, 112 up and 86 down, so every distance a
// Swarm ship here keeps is a pair: to the side (world x) and above or below (world z). Fixed numbers;
// the simulation never reads the camera.
//   waitFirst/wait — where the front rank stands (rounds one and two: inside a crate's first swing)
//   dive           — how near a run may start      fire  — how near a gun may fire
//   leash          — past this for three seconds, the ship flies back in
// Sustained pursuit speed. A pack already running through a distant
// blast door uses this pace before the controller takes over.
export const HUNT_SPEED_MULT = 1.75;

const pair = (side, vert) => Object.freeze({ side, vert });
export const SWARM_FIGHT_PAIRS = Object.freeze({
  waitFirst: pair(95, 70), wait: pair(120, 70), dive: pair(160, 95), fire: pair(150, 80), leash: pair(180, 110),
});

/** 1 is on the pair's line, less is inside. */
export function pairReach(dx, dz, p) { return Math.hypot(dx / p.side, dz / p.vert); }

/** How far the pair's line is along a unit direction. */
export function pairRadius(ux, uz, p) { return 1 / Math.hypot(ux / p.side, uz / p.vert); }

export function waitPairFor(round) {
  return round === 1 || round === 2 ? SWARM_FIGHT_PAIRS.waitFirst : SWARM_FIGHT_PAIRS.wait;
}

const onTheGlass = (kind, extra) => row({ ...PACK_ARCHETYPES[kind], pairs: SWARM_FIGHT_PAIRS,
  ringWU: 120, huntPadWU: 10, separationWU: 24, ...extra });
/** The same ships in a Swarm round, where the fight is one screen wide. Adventure keeps the rows above. */
export const SWARM_PACK_ARCHETYPES = Object.freeze({
  // Tight enough that one swing ploughs a lane through the pack.
  wasp_swarmer: onTheGlass('wasp_swarmer', { combSpacing: 30, separationWU: 12, rankStep: 1.25 }),
  // It stands almost still while its fuse burns.
  detonator_dart: onTheGlass('detonator_dart', { windupSpeedMult: 0.15 }),
  choir_zealot: onTheGlass('choir_zealot'),
  load_tug: onTheGlass('load_tug'),
  // A ram stops dead and rocks back on its heels while the blade heats.
  bruiser_brawler: onTheGlass('bruiser_brawler', { windupSpeedMult: -0.35, separationWU: 50 }),
  // Gunners post at the rim of the picture; a Jackal sweeps across it and drops its mines where they show.
  lancer_sniper: onTheGlass('lancer_sniper', { separationWU: 50 }),
  picket: onTheGlass('picket', { separationWU: 50 }),
  quiet_ghost: onTheGlass('quiet_ghost', { separationWU: 50 }),
  mine_layer_jackal: onTheGlass('mine_layer_jackal', { separationWU: 50 }),
  // The guards meet the pilot in front of their ward; the Anchor spools at the rim, where it can be shoved.
  pd_screen_escort: onTheGlass('pd_screen_escort', { speed: 80, separationWU: 45 }),
  warden_escort: onTheGlass('warden_escort', { speed: 80, separationWU: 50 }),
  field_anchor_controller: onTheGlass('field_anchor_controller', { speed: 60, separationWU: 50 }),
  // The raiders and the law hang in the picture long enough to be read.
  reaver_pirate: onTheGlass('reaver_pirate', { windupSpeedMult: 0.35, separationWU: 40 }),
  corsair_raider: onTheGlass('corsair_raider', { windupSpeedMult: 0.45, separationWU: 50 }),
  patrol_lawman: onTheGlass('patrol_lawman', { windupSpeedMult: 0.25, separationWU: 45 }),
  customs_cutter: onTheGlass('customs_cutter', { separationWU: 45 }),
});

export function packArchetypeFor(enemyId, swarm = false) {
  if (typeof enemyId !== 'string') return null;
  return (swarm && SWARM_PACK_ARCHETYPES[enemyId]) || PACK_ARCHETYPES[enemyId] || null;
}

// The round planner can give one hull a different job. Keep its stamped
// combat doctrine and the encounter's attack clock, even for a lone survivor.
const capital = row({ ...PACK_ARCHETYPES.lancer_sniper, capital: true,
  doctrineId: 'capital_broadside', dodgeTier: 'heavy', ringWU: 330, separationWU: 125 });
const wing = row({ ...PACK_ARCHETYPES.corsair_raider, attack: 'gun_pass',
  doctrineId: 'brawler_commit', flankCover: false, separationWU: 50 });
const breaker = row({ ...PACK_ARCHETYPES.corsair_raider, attack: 'gun_pass',
  doctrineId: 'shield_breaker' });

export function swarmCommandRole(data, kind) {
  if (!data.boss && data.runRole !== 'elite') return null;
  if (data.nemesis || data.swarmChoirSinger) return null;
  const doctrine = data.ai.combatDoctrineId;
  if (data.missionTag === 'capital_boss') return capital;
  if (data.missionTag || (data.swarmBossWing && data.swarmBossWing !== 'corsair_wing')) return null;
  if (kind === 'corsair_raider') {
    if (data.swarmBossWing === 'corsair_wing' && doctrine === 'brawler_commit') return wing;
    if (doctrine === 'shield_breaker') return breaker;
  }
  const role = packArchetypeFor(kind, data.swarmFeel === true);
  return role && role.doctrineId === doctrine ? role : null;
}

// Civilian routes and station patrols steer through the same local clearance check.

export const TRAFFIC_COURSE = Object.freeze({
  clearanceWu: 12, sightWu: 100, sightSeconds: 1.4, bypassStrafe: 0.8, bypassThrottle: 0.4,
  orbitWu: 180, orbitRate: 0.25, orbitClearanceWu: 32,
});

export const IDENTITY_WING_ROLE = Object.freeze({
  swarm_pack: 'flank',
  ranged_disengager: 'kite',
  mine_layer_wake: 'area_denial',
  shield_breaker: 'shield_breaker',
  escort_screen: 'screen',
  field_anchor_controller: 'screen',
});

export const MANEUVER_SPEED_CAPS = Object.freeze({
  // Row 491 (build_map §33.2): everyday enemies must cruise ≥70% of the player's average
  // (~124 WU/s for a baseline Hitch, measured 2026-10-21 at ~50 vs the player's ~117). Light
  // hulls (motion scale 1.0) reach interceptSpeed × temperament (0.88+0.24·verve ≈ 0.97–1.12),
  // so 100 keeps the everyday pass at ~97–112 — a pass is possible while the player's own
  // cruise (124) and boost ceiling (172) still outrun it. Heavier hulls scale down through
  // deriveEnemyMotionScale (drifter/bastion ≈ 0.57 → ~57): proportionally lower, still closing.
  interceptSpeed: 100,
  approachSpeed: 84,
  orbitSpeed: 92,
  retreatSpeed: 120,
  escapeSpeed: 140,
});

export const RACING_PERSONALITIES = Object.freeze([
  Object.freeze({ id: 'mira', name: 'Mira Vale', hullId: 'ship_kestrel', style: 'Clean lines', pace: 0.94, corner: 0.82, lane: -1 }),
  Object.freeze({ id: 'rook', name: 'Rook Six', hullId: 'ship_wasp', style: 'Late apexes', pace: 1, corner: 1, lane: 1 }),
  Object.freeze({ id: 'sable', name: 'Sable Reed', hullId: 'ship_drifter', style: 'Patient overtakes', pace: 0.9, corner: 0.74, lane: -1 }),
]);
export const RACING_DIFFICULTIES = Object.freeze({ rookie: 0.68, club: 0.86, expert: 1 });

export const POD_HUNT = Object.freeze({
  hullFractionMax: 0.5,     // hull fraction at/below which a pirate prefers the easy ransom
  seekRadiusWu: 900,        // pod must sit this close to the hunter to be worth the detour
  errandDeadlineS: 45,      // hard cap on the errand — then the pirate resumes its posture
  cooldownS: 60,            // refractory after a lapsed / interrupted errand (no instant re-peel)
  leaveS: 20,               // after a capture the pirate runs for the lane this long
  leaveRadiusWu: 1500,      // flee anchor distance from where the capture happened
  scanEveryTicks: 15,       // catch-up scan cadence (0.25 s @ 60 Hz); the eject event is immediate
  refreshEveryTicks: 10,    // re-assert doctrine + live pod anchor (the pod drifts)
  contactPadWu: 6,          // contact range = hunter radius + pod radius - 4 + this (ambient recovery)
  maxErrands: 3,            // concurrent errands in the sector — bounded
  hitEpsilon: 0.01,         // any real hull loss during the errand ends it (self-defence)
});

export const LOOT_SWEEP = Object.freeze({
  seekRadiusWu: 1400,     // a survivor will run this far for a pod — the spilled field, not the lane
  scanS: 14,              // hang-and-scan window when the spill is empty at flip time
  errandDeadlineS: 45,    // hard cap on the whole sweep — then the hull resumes its posture
  leaveS: 18,             // after a take the hull runs for the lane this long
  leaveRadiusWu: 1500,    // flee anchor distance from where the take happened
  contactPadWu: 6,        // contact range = hull radius + pod radius - 4 + this
  maxErrands: 6,          // concurrent sweeps in the sector — bounded
  hitEpsilon: 0.01,       // any real hull loss during the sweep ends it (self-defence)
});

export const EGRESS = Object.freeze({ distanceWu: 960, fadeS: 12, scanTicks: 15 });
export const LEVEL_TRANSIT = Object.freeze({ cruiseWuS: 110, stopWu: 8, reverseFraction: 0.6, brakeRatio: 1.5 });
