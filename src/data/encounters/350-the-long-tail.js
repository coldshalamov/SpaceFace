// 350 — THE LONG TAIL (CR-CHAIN braid: a volatile pod as a moving mine).
// A breached fuel-cell courier is already running from raiders down the lane, and its hold is
// shedding volatile pods astern — a drifting trail of live explosives strung through the pursuit
// corridor. Nothing about the mine is scripted: any hull that clips a pod at closing speed cooks
// it off (lootShards volatile-slam path → radial impulse), so the raiders are threading a moving
// minefield to reach the courier, and the player's verbs all braid on the same physical objects —
// shoot a pod beside a pursuer, latch one and sling it, shove a raider into the line, clothesline
// a chase pair across the tail, or just scoop the freight while everyone else burns.
import { deepFreeze, defineEncounter } from './catalog.js';
import { releaseSquadToWorld } from './squad.js';

export const encounterOrder = 350;
export const trigger = deepFreeze({
  id: 'volatile_tail',
  tier: 'minor',
  deck: 'combat',
  weight: 1.1,
  zoneTypes: ['trade_lane', 'refinery_approach', 'outlaw_zone'],
  // Self-registered runtime (below) wins fire/tick dispatch by shapeId; 'whisper' stays on the
  // schedule item so legacy planner tooling has a known label to inspect.
  script: 'selfRegistered',
  fallbackScript: 'whisper',
  pressureCost: 38,
  cooldownS: 660,
  proximity: true,
  // The tail only reads if the player can see it — slide the formation inside the usual reach.
  fireWithinWu: 340,
  gates: {
    maxSecurity: 0.75,
    minSectorTier: 1,
    storyBeatMin: 1,
  },
});

// Tail geometry: pods drift along the courier's flee line at a fraction of its speed, so the
// trail stretches behind it and lies across the raiders' pursuit corridor.
// Two volleys of spilled cells, then one loose cell just ahead of the lead
// attacker. The break between volleys is wide enough to cross at speed.
// All five drift together so the gap remains open as the courier pulls away.
const TRAIL_SEEDS = [[46, -35], [80, -40], [166, 40], [202, 33], [236, -12]];
const TRAIL_SHED_MAX = 9;          // live shed budget while the courier runs
const TRAIL_SHED_PERIOD_S = 3.6;
const TRAIL_POD_VEL_FRac = 0.45;   // shed pods keep this fraction of the courier's velocity
const COURIER_FLEE_SPEED = 56;     // WU/s initial flee velocity stamped on the courier
const ESCAPE_RANGE_WU = 1500;      // courier this far from the player is judged escaped
const RAID_DEADLINE_S = 95;

function fleeDirection(haulerPos, raiderPos, rng) {
  let dx = haulerPos.x - raiderPos.x;
  let dz = haulerPos.z - raiderPos.z;
  const len = Math.hypot(dx, dz);
  if (len > 1e-3) return { x: dx / len, z: dz / len };
  // Degenerate overlap: pick a fixed-seed lane direction so the tail still lays straight.
  const a = rng() * Math.PI * 2;
  return { x: Math.cos(a), z: Math.sin(a) };
}

// When the pilot arrives down the pursuit line, open the nearer shoulder
// towards them. Keep the tender in sight and leave the crossing clear
// instead of materialising a gun or a live fuel cell inside their hull.
function clearApproach(tender, pilot, dir) {
  if (!pilot) return dir;
  const dx = tender.x - pilot.x, dz = tender.z - pilot.z;
  const range = Math.hypot(dx, dz);
  const shoulder = 160;
  if (range < 100) {
    tender.x = pilot.x - dir.z * shoulder;
    tender.z = pilot.z + dir.x * shoulder;
    return dir;
  }
  const across = dx * dir.z - dz * dir.x;
  if (dx * dir.x + dz * dir.z <= 0 || Math.abs(across) >= shoulder) return dir;
  const turn = Math.asin(Math.min(1, shoulder / range));
  const angle = Math.atan2(dz, dx) + (across < 0 ? -turn : turn);
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

function raiderCentroid(ships) {
  let x = 0, z = 0, n = 0;
  for (const sh of ships) {
    if (!sh || !sh.pos || sh.role !== 'raider') continue;
    x += sh.pos.x; z += sh.pos.z; n++;
  }
  return n > 0 ? { x: x / n, z: z / n } : null;
}

// Release the cast to world ownership without despawn stamps — the raid resolving must not
// delete the fleeing courier or the raiders mid-fight; they keep being world entities.

// The authored hold is finite. Traffic's damage spill keeps the legacy flat hold
// and standard manifest in sync; use the smaller available count if either changed.
const FUEL = 'cmdty_fuel_cells';
function fuelAvailable(courier) {
  const data = courier && courier.data;
  const held = data && data.cargo && data.cargo[FUEL];
  if (!Number.isSafeInteger(Math.floor(held)) || held < 0) return 0;
  const manifest = data.cargoManifest;
  if (manifest == null) return Math.floor(held); // older in-flight encounter saves
  if (!Array.isArray(manifest.lines)) return 0;
  let manifested = 0, total = 0;
  for (const line of manifest.lines) {
    if (!line || typeof line.commodityId !== 'string'
      || !/^[a-z][a-z0-9_.-]*$/.test(line.commodityId)
      || !Number.isSafeInteger(line.qty) || line.qty <= 0) return 0;
    total += line.qty;
    if (!Number.isSafeInteger(total)) return 0;
    if (line.commodityId === FUEL) manifested += line.qty;
  }
  if (total !== manifest.totalQty) return 0;
  return Math.min(Math.floor(held), manifested);
}

function shedFromHold(d, live, courier, spec) {
  const amount = Math.min(spec.amount, fuelAvailable(courier));
  if (!(amount > 0)) return false;
  const pod = d.spawnCargoPod(live, { ...spec, amount });
  if (!pod || pod.id == null || pod.alive === false) return false;
  const data = courier.data;
  data.cargo[FUEL] -= amount;
  // No second custody ledger: update the existing ordinary death/spill manifest.
  // Preserve identity and unrelated lines, including any other commodity's metadata.
  const manifest = data.cargoManifest;
  if (manifest && Array.isArray(manifest.lines)) {
    let left = amount;
    const lines = manifest.lines.map((line) => {
      if (!line || line.commodityId !== FUEL || !(left > 0)) return line;
      const debit = Math.min(left, line.qty);
      left -= debit;
      return { ...line, qty: line.qty - debit };
    }).filter((line) => line && line.qty > 0);
    data.cargoManifest = { ...manifest, lines,
      totalQty: lines.reduce((sum, line) => sum + line.qty, 0) };
  }
  return true;
}

function shedOnePod(d, live, state, courier, rng) {
  const pos = courier && courier.pos;
  if (!pos) return;
  const vel = courier.vel || { x: 0, z: 0 };
  const speed = Math.hypot(vel.x, vel.z);
  // A new drop must clear the tender's own hull before the player can grab it.
  const back = Math.max(32, 2 * (courier.radius || 0) + 6);
  const lat = (live.data.tail.remaining % 2 ? 18 : -18) + (rng() - 0.5) * 12;
  const ux = speed > 1e-3 ? vel.x / speed : 0;
  const uz = speed > 1e-3 ? vel.z / speed : 0;
  return shedFromHold(d, live, courier, {
    pos: {
      x: pos.x - ux * back - uz * lat,
      z: pos.z - uz * back + ux * lat,
    },
    vel: { x: vel.x * TRAIL_POD_VEL_FRac, z: vel.z * TRAIL_POD_VEL_FRac },
    commodityId: 'cmdty_fuel_cells',
    amount: rng() < 0.3 ? 2 : 1,
    ownerId: courier.id != null ? courier.id : null,
    ownerName: 'fuel tender',
    factionId: 'faction_mts',
  });
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    live.deadlineAt = d.now() + (live.shape.deadlineS || RAID_DEADLINE_S);
    const ships = live.plan.ships;
    const haulerSpec = ships.find((sh) => sh && sh.role === 'hauler');
    const centroid = raiderCentroid(ships);
    if (!haulerSpec || !centroid) return d.abort(live, 'no_cast');

    // Re-place the plan's positions into the tail layout before materialization: the courier
    // keeps its anchor, the raiders fan out astern of it along its flee vector, so the pursuit
    // corridor and the pod trail land on the same line.
    const rng = d.stream(live, 'tail_layout');
    const bearing = fleeDirection(haulerSpec.pos, centroid, rng);
    const dir = clearApproach(haulerSpec.pos, d.player?.()?.pos, bearing);
    let ri = 0;
    for (const sh of ships) {
      if (!sh || !sh.pos || sh.role !== 'raider') continue;
      // Split the trailing guns across the chase. Only the leader opens
      // within the rear cell's 80 WU blast, and well outside contact.
      const back = 294 + ri * 39;
      const lat = (ri % 2 ? 1 : -1) * (40 + ri * 14) + (rng() - 0.5) * 12;
      sh.pos.x = haulerSpec.pos.x - dir.x * back - dir.z * lat;
      sh.pos.z = haulerSpec.pos.z - dir.z * back + dir.x * lat;
      ri++;
    }
    live.data.tailDir = dir;

    const ids = d.spawnShips(live, ships);
    if (!ids.length || d.aliveCount(live, 'hauler') < 1 || d.aliveCount(live, 'raider') < 1) {
      return d.abort(live, 'no_budget');
    }

    const courier = d.entsOf(live, 'hauler')[0];
    // The courier is mid-run when the player arrives: already at flee speed, hull mauled, hold
    // breached — and shedding. The spilled cargo field stays authored so a courier kill still
    // physically sheds the unshed remainder through the ordinary violence-spill path.
    const holdQty = 10 + Math.round(d.stream(live, 'hold')() * 6);
    const cdata = courier.data || (courier.data = {});
    const cai = cdata.ai || (cdata.ai = {});
    cai.forceFlee = true;
    cai.moraleImmune = true; // the script owns its exit — it does not rout twice off one scare
    courier.vel = { x: dir.x * COURIER_FLEE_SPEED, z: dir.z * COURIER_FLEE_SPEED };
    courier.hull = Math.max(1, Math.round((courier.hullMax || courier.hull || 60) * 0.55));
    cdata.jobKind = 'hauler';
    cdata.cargo = { cmdty_fuel_cells: holdQty };
    cdata.cargoManifest = {
      manifestId: `${live.id}:fuel_hold`,
      freighterKey: `${live.id}:fuel_tender`,
      role: 'hauler',
      lines: [{ commodityId: FUEL, qty: holdQty }],
      totalQty: holdQty,
    };
    cdata.scanLabel = 'FUEL TENDER — HOLD BREACHED';

    for (const raider of d.entsOf(live, 'raider')) {
      const rdata = raider.data || (raider.data = {});
      if (rdata.ai) rdata.ai.targetId = courier.id;
      (rdata.combat || (rdata.combat = {})).targetId = courier.id;
      if (rdata.ai) rdata.ai.pursueTargetId = courier.id;
    }

    // The seeded tail: pods already shed astern, drifting down the flee line slower than the
    // courier — the moving mine the raiders are about to thread.
    const podRng = d.stream(live, 'tail_pods');
    for (const [back, shoulder] of TRAIL_SEEDS) {
      const lat = shoulder + (podRng() - 0.5) * 12;
      shedFromHold(d, live, courier, {
        pos: {
          x: courier.pos.x - dir.x * back - dir.z * lat,
          z: courier.pos.z - dir.z * back + dir.x * lat,
        },
        vel: {
          x: dir.x * COURIER_FLEE_SPEED * TRAIL_POD_VEL_FRac,
          z: dir.z * COURIER_FLEE_SPEED * TRAIL_POD_VEL_FRac,
        },
        commodityId: 'cmdty_fuel_cells',
        amount: podRng() < 0.3 ? 2 : 1,
        ownerId: courier.id,
        ownerName: 'fuel tender',
        factionId: 'faction_mts',
      });
    }
    live.data.tail = { remaining: TRAIL_SHED_MAX, nextShedAt: d.now() + 2.0 };

    live.phase = 'conflict';
    d.say(live, 'alert',
      'DISTRESS RELAY: Fuel tender shedding volatiles under pursuit — its whole tail is live.',
      null, { primary: true, literal: true });
    d.emit('comms:log', {
      from: 'MTS FUEL TENDER',
      text: 'Hold\'s breached — I\'m shedding the cells! Anything that touches that tail cooks. Stay off my line!',
      kind: 'encounter',
    });
  },

  tick(d, live, state, now) {
    if (live.phase === 'done') return;
    const found = d.entsOf(live, 'hauler')[0] || null;
    const courier = found && !(found.hull <= 0) && !found.data?.manifestPayloadDropped
      ? found : null;
    const raidersAlive = d.aliveCount(live, 'raider') > 0;
    const tail = live.data.tail;

    // Live shed: while the courier runs with hold left, it keeps dropping volatile pods astern.
    // It sheds only while actually moving — a stopped tender has no tail to lay.
    if (courier && tail && tail.remaining > 0 && now >= tail.nextShedAt) {
      const vel = courier.vel || { x: 0, z: 0 };
      if (Math.hypot(vel.x, vel.z) > 6) {
        if (shedOnePod(d, live, state, courier, d.stream(live, `tail_shed_${tail.remaining}`))) {
          tail.remaining--;
        }
      }
      tail.nextShedAt = now + TRAIL_SHED_PERIOD_S;
    }

    if (courier && tail && fuelAvailable(courier) === 0) {
      tail.remaining = 0;
      if (!tail.dryNoted && courier.data.cargo?.[FUEL] === 0
        && (courier.data.cargoManifest == null
          || (courier.data.cargoManifest.totalQty === 0
            && courier.data.cargoManifest.lines?.length === 0))) {
        tail.dryNoted = true;
        courier.data.scanLabel = 'FUEL TENDER — HOLD EMPTY';
        d.emit('comms:log', {
          from: 'MTS FUEL TENDER',
          text: 'Last cell is out. The tail is still live — keep off the drifting pods!',
          kind: 'encounter',
        });
      }
    }

    if (!courier) {
      // The tender is down; the spilled tail stays physical. The raiders keep being pirates —
      // release the cast rather than fading hulls out from under whatever happens next.
      releaseSquadToWorld(live);
      return d.resolve(live, 'courier_down', { speak: true });
    }

    if (!raidersAlive) {
      d.grant(220, 'convoy:guard');
      d.rep('faction_mts', 4, 'tail_defended');
      d.emit('comms:log', {
        from: 'MTS FUEL TENDER',
        text: 'Tail\'s clear. Salvage what\'s still drifting if you want it — I am not going back for it.',
        kind: 'encounter',
      });
      releaseSquadToWorld(live); // the courier keeps flying; the pods stay physical
      return d.resolve(live, 'defended', { speak: true });
    }

    // The courier outran the pursuit: far enough from the player that the raid is over.
    const player = d.player();
    if (player && player.pos && courier.pos) {
      const dx = courier.pos.x - player.pos.x;
      const dz = courier.pos.z - player.pos.z;
      if (dx * dx + dz * dz > ESCAPE_RANGE_WU * ESCAPE_RANGE_WU) {
        releaseSquadToWorld(live);
        return d.resolve(live, 'courier_escaped', { speak: true });
      }
    }

    if (now >= live.deadlineAt) {
      releaseSquadToWorld(live);
      return d.resolve(live, 'raid_over', { speak: false });
    }
  },
});

export default defineEncounter(trigger, {
  // Jettisoned cargo pods resolve places/place_cargo_pod_standard.glb at spawn — declare it so the
  // pending-item decode runway warms the pod body before telegraph resolves (the menu
  // crucible cohort only covers sessions that ran it).
  warmAssets: ['places/place_cargo_pod_standard.glb'],
  shape: {
    situation: 'convoy',
    place: trigger.zoneTypes,
    twist: 'none',
    actor: 'mule_trader',
  },
  motive: 'cargo_raid',
  engagementTrigger: 'authorized_hostile_spawn',
  factionId: 'faction_reach',
  context: 'encounter',
  title: 'THE LONG TAIL',
  primaryLine: 'DISTRESS RELAY: Fuel tender shedding volatiles under pursuit — its whole tail is live.',
  squad: {
    archetypes: ['reaver_pirate', 'wasp_swarmer'],
    size: [2, 3],
    doctrine: 'thief',
    formation: 'loose',
  },
  civilian: {
    archetypes: ['mule_trader'],
    size: [1, 1],
    factionId: 'faction_mts',
    context: 'civilian',
    team: 2,
    passive: true,
  },
  bark: null,
  telegraph: 'Volatile freight shedding across the lane — the trail is live.',
  deadlineS: RAID_DEADLINE_S,
  aftermath: {
    flee: 'The tender breaks away downlane. Its shed cells stay on the lane.',
    kill: 'The tail keeps drifting — volatile pods, ownerless, still hot.',
  },
  receipts: {
    defended: 'TAIL DEFENDED — the tender lives. Its spilled cells still drift on the lane.',
    courier_down: 'TENDER DOWN — the raiders took it. The tail is still out there, still live.',
    courier_escaped: 'TENDER AWAY — it cleared the pursuit. The shed cells remain on the lane.',
    raid_over: 'The pursuit burned out. Pods from the tail are still drifting the lane.',
  },
});
