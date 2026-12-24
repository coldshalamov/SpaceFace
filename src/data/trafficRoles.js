// The render manifest and traffic planner share the same roster of possible hulls.
import { CERES_ACTIVITY_POCKETS, CERES_ACTIVITY_SERVICE_SLOTS } from './sectorActivityPockets.js';
import { FACTION_KITS } from './factions.js';

export const FLEET_BY_FACTION = new Map();
for (const kit of FACTION_KITS) {
  if (!Array.isArray(kit.shipRoles)) continue;
  const groups = kit.shipRoles.filter(entry => Array.isArray(entry.hullIds) && entry.hullIds.length);
  if (groups.length) FLEET_BY_FACTION.set(kit.id, groups);
}

// First matching group wins for both the spawn roll and its presentation reserves.
export function factionTrafficHulls(factionId, anchor) {
  const groups = FLEET_BY_FACTION.get(factionId);
  if (groups) {
    for (const group of groups) if (group.hullIds.includes(anchor)) return group.hullIds;
  }
  return null;
}

export const TRAFFIC_ROLES = {
  hauler:   { ship: 'ship_mule',     team: 2, speed: 26, archetype: 'fleeing_trader', weight: 30,
              label: 'Cargo Hauler', docks: true, trades: true },
  courier:  { ship: 'ship_kestrel',  team: 2, speed: 52, archetype: 'fleeing_trader', weight: 18,
              label: 'Courier', docks: true, trades: true },
  miner:    { ship: 'ship_pelican',  team: 2, speed: 30, archetype: 'fleeing_trader', weight: 16,
              label: 'Mining Barge', docks: true, trades: true, seeks: 'asteroid' },
  patrol:   { ship: 'ship_wasp',     team: 2, speed: 44, archetype: 'passive', weight: 14,
              label: 'System Patrol', docks: false, orbits: true },
  escort:   { ship: 'ship_wasp',     team: 2, speed: 40, archetype: 'passive', weight: 8,
              label: 'Convoy Escort', docks: false, escorts: true },
  smuggler: { ship: 'ship_drifter',  team: 2, speed: 46, archetype: 'fleeing_trader', weight: 6,
              label: 'Smuggler', docks: true, trades: true },
  pirate:   { ship: 'ship_hornet',   team: 2, speed: 50, archetype: 'fleeing_trader', weight: 5,
              label: 'Raider', docks: false, flees: true },
  rescue:   { ship: 'ship_drifter',  team: 2, speed: 48, archetype: 'passive', weight: 3,
              label: 'Rescue Craft', docks: true, trades: false },
  // A heavy neutral liner on a real station route. `speed` is descriptive only; the live motion
  // path is the V3 NPC boost intent in update(), which keeps momentum honest and tether-shareable.
  express:  { ship: 'ship_mule',     team: 2, speed: 247, archetype: 'fleeing_trader', weight: 3,
              label: 'Express Liner', docks: true, trades: true, express: true },
  // ── The working trades (design/fiction/THE_WORKING_TRADES.md) ─────────────────────────────────
  // Hulls chosen from the dossiers, not from what was convenient: the Ranger's long-endurance
  // utility spine is why a surveyor flies one and why "surveyors who cannot afford a Ranger fake
  // the trade on a Hitch and die of range"; the Pelican is a barge frame, which is what a salvor
  // needs to drag cut plate home; the Drifter's speed is why a tender gets off the berth fast when
  // somebody is venting.
  surveyor: { ship: 'ship_ranger',   team: 2, speed: 34, archetype: 'passive', weight: 9,
              label: 'Survey Rig', docks: true, trades: false },
  salvor:   { ship: 'ship_pelican',  team: 2, speed: 40, archetype: 'fleeing_trader', weight: 7,
              label: 'Salvage Cutter', docks: true, trades: false },
  tender:   { ship: 'ship_drifter',  team: 2, speed: 66, archetype: 'passive', weight: 6,
              label: 'Repair Tender', docks: true, trades: false },
  // PQ-045: the ore barge is its own presentation role, NOT a hauler reskin — `hauler` already
  // owns the accepted helios_span whole-ship, so a barge keyed as `hauler` would replace that
  // asset in every sector while silently wearing the "Cargo Hauler" label. `ore_carrier` has its
  // own TRAFFIC_ROLES entry and its own whole-ship binding (wholeships/ore_barge.glb), so ship,
  // team, speed, label and hull all resolve to the barge. The Ironback def was the unused
  // mining_barge hull class this trade always implied (ROLE_MATRIX row "ore carrier"). It docks
  // at stations like any bulk hull. PQ-048.01 closes its formerly inert seam by reusing the miner
  // work kernel: the Ironback cuts one ore-only lot, carries it under this stable role identity,
  // and settles it through freight/economy ownership.
  ore_carrier: { ship: 'ship_ironback', team: 2, speed: 22, archetype: 'fleeing_trader', weight: 4,
              label: 'Ore Barge', docks: true, trades: true, seeks: 'asteroid' },
  // PQ-136.02 — packaged work-fleet hulls on existing job kinds. Weights add variety
  // inside the current ambient cap; they do not raise MAX_PER_SECTOR.
  //
  // PQ-193.08: tanker and customs are Helios fixtures (mix weight zeroed below), not
  // ambient rolls. They do not remap hauler/Span, Atlas, Arclight, or hostile customs.
  prospector: { ship: 'ship_drifter',  team: 2, speed: 32, archetype: 'fleeing_trader', weight: 5,
              label: 'Prospector', docks: true, trades: false, seeks: 'asteroid' },
  sweeper:    { ship: 'ship_pelican',  team: 2, speed: 28, archetype: 'fleeing_trader', weight: 4,
              label: 'Scrap Sweeper', docks: true, trades: false },
  shuttle:    { ship: 'ship_mule',     team: 2, speed: 38, archetype: 'fleeing_trader', weight: 4,
              label: 'Apron Shuttle', docks: true, trades: true },
  // The tug carries a finite freight lot through the existing hauler graph. Its lower planning
  // speed keeps the working hull visibly distinct; the Hawser def is the yard-tug hull the
  // role already renders (wholeships/yard_tug.glb), so its sim mass and radius now match the body.
  tug:        { ship: 'ship_hawser',   team: 2, speed: 20, archetype: 'passive', weight: 4,
              label: 'Yard Tug', docks: true, trades: true },
  // PQ-193.07: rare Helios heavy. Own role and body — never remaps hauler/Span or Atlas.
  // Ambient mix weight is zeroed below so the seeded hauler draw stays Span.
  arclight:   { ship: 'ship_mule',     team: 2, speed: 22, archetype: 'fleeing_trader', weight: 2,
              label: 'Helios Arclight', docks: true, trades: true },
  // PQ-193.08: rare Helios extras. Own roles and bodies. Ambient mix is zeroed so
  // seeded haulers stay Span and goldens stay byte-identical.
  tanker:     { ship: 'ship_mule',     team: 2, speed: 24, archetype: 'fleeing_trader', weight: 2,
              label: 'Volatiles Tanker', docks: true, trades: true },
  customs:    { ship: 'ship_wasp',     team: 2, speed: 40, archetype: 'passive', weight: 2,
              label: 'Inspection Cutter', docks: true, trades: false },
  tourist:    { ship: 'ship_drifter',  team: 2, speed: 24, archetype: 'passive', weight: 4,
              label: 'Sightseer', docks: true, trades: false, loiters: true },
};

export const CERES_TENDER_SLOT_ID = 'ceres_refinery_tender';

export const CERES_ACTIVITY_CAST = Object.freeze([
  ...CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.actorSlots
    .filter((slot) => slot.id !== CERES_TENDER_SLOT_ID)
    .map((slot) => Object.freeze({ pocket, slot, service: false }))),
  ...CERES_ACTIVITY_SERVICE_SLOTS.map((slot) => Object.freeze({ pocket: null, slot, service: true })),
]);
