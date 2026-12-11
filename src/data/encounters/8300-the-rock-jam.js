// 8300 — THE ROCK JAM. Early at the Belt: a Reach picket of four hulls sits behind a jam of
// loose rock on the mining lane. The jam is the ammunition — plough it through them with the
// Plow, latch and throw it with the Massline, shove it with your hull, or just shoot the picket
// down. Deliberately completable with guns alone: no power is required, so no build is locked
// out of the owner's favourite image delivered small and early.
import { deepFreeze, defineEncounter } from './catalog.js';

export const encounterOrder = 8300;
export const trigger = deepFreeze({
  id: 'the_rock_jam',
  tier: 'minor',
  deck: 'combat',
  weight: 1,
  zoneTypes: ['mining_belt'],
  script: 'selfRegistered',
  pressureCost: 20,
  cooldownS: 1200,
  proximity: true,
  gates: { sectorIds: ['sector_ceres_belt'] },
});

export const ROCK_JAM = Object.freeze({
  rocks: 22,              // twenty-odd: a wall you can scoop whole with the Plow (capacity 25)
  picketShips: 4,
  rockRadius: [10, 13],   // WU; mass follows the field law (mass ≈ r³/4) so the Plow takes them
  rockHull: 600,
  rowOffsets: [-32, 0, 32], // jam depth along the lane, WU — kept clear of the widest diameter
  rowCounts: [8, 7, 7],     // sums to `rocks`
  acrossStepWu: 36,         // rock spacing across the lane — a jam wall, not a scattered field
  picketBehindWu: 320,      // the picket holds this far past the jam, on the far side from you
  picketSpreadWu: [-120, -40, 40, 120],
  windowS: 600,
  pay: 400,
});

// Same contract as the sweep/wedge set: resolving must not stamp the cast it releases.
function releaseCast(live) {
  if (!live) return;
  if (Array.isArray(live.ids)) live.ids.length = 0;
  if (live.roles && typeof live.roles === 'object') {
    for (const id of Object.keys(live.roles)) delete live.roles[id];
  }
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const rng = d.stream(live, 'rock_jam_layout');
    // The jam stands between the player and the picket: u points from the player through the
    // jam, p runs across it. A random bearing only if there is no player to orient on.
    const player = d.player();
    let u;
    if (player && player.pos && Number.isFinite(player.pos.x)) {
      const dx = center.x - player.pos.x, dz = center.z - player.pos.z;
      const len = Math.hypot(dx, dz);
      u = len > 1 ? { x: dx / len, z: dz / len } : { x: 1, z: 0 };
    } else {
      const a = rng() * Math.PI * 2;
      u = { x: Math.cos(a), z: Math.sin(a) };
    }
    const p = { x: -u.z, z: u.x };
    const at = (along, across) => ({
      x: center.x + u.x * along + p.x * across,
      z: center.z + u.z * along + p.z * across,
    });

    // The jam: twenty-two loose rocks in three staggered rows. Real asteroid bodies — dynamic,
    // tetherable, collidable — so the Plow scoops them, the Massline throws them, and a hull
    // shoving the pile feeds the picket the same mass the player does.
    const rockIds = [];
    let rockIndex = 0;
    for (let row = 0; row < ROCK_JAM.rowOffsets.length; row++) {
      const count = ROCK_JAM.rowCounts[row];
      for (let i = 0; i < count; i++) {
        const across = (i - (count - 1) / 2) * ROCK_JAM.acrossStepWu + (rng() - 0.5) * 8;
        const along = ROCK_JAM.rowOffsets[row] + (rng() - 0.5) * 6;
        const radius = ROCK_JAM.rockRadius[0] + rng() * (ROCK_JAM.rockRadius[1] - ROCK_JAM.rockRadius[0]);
        const mass = Math.round((radius ** 3) / 4);
        const rock = d.spawnProp(live, {
          type: 'asteroid',
          pos: at(along, across),
          radius,
          mass,
          scanLabel: 'ROCK JAM — loose mass',
          storyPropKind: 'rock_jam',
        });
        if (!rock) continue;
        rock.hull = ROCK_JAM.rockHull;
        rock.hullMax = ROCK_JAM.rockHull;
        rock.mass = mass;
        rock.physicsBody = { shape: 'ball', mass, dynamic: true };
        rock.data = rock.data || {};
        rock.data.typeId = 'ast_common_rock';
        rock.data.isChunk = true;
        rock.data.masslineTetherable = true;
        rock.data.rockJam = true;
        rockIds.push(rock.id);
        rockIndex++;
      }
    }

    // The picket: four light Reach hulls holding behind the jam, across the lane from it.
    const specs = ROCK_JAM.picketSpreadWu.map((across) => ({
      archetype: 'wasp_swarmer', level: 1, role: 'picket', factionId: 'faction_reach',
      context: 'encounter', pos: at(ROCK_JAM.picketBehindWu, across),
      scanLabel: 'BELT PICKET — HOLDING BEHIND THE JAM',
    }));
    d.spawnShips(live, specs);
    const picket = d.entsOf(live, 'picket');

    if (rockIds.length < ROCK_JAM.rocks - 2 || picket.length < ROCK_JAM.picketShips) {
      return d.abort(live, 'no_bodies');
    }

    live.data.rockJam = {
      center: { x: center.x, z: center.z }, u, p, rockIds,
      picketIds: picket.map((s) => s.id),
      settled: false,
    };
    live.deadlineAt = d.now() + ROCK_JAM.windowS;
    live.phase = 'conflict';
    d.say(live, 'alert',
      'BELT PICKET: four Reach hulls are sitting behind a jam of loose rock on the lane. Plough the jam through them, throw it, or shoot them — the rocks are ammunition either way.',
      null, { primary: true, literal: true });
  },

  tick(d, live, state, now) {
    const jam = live.data && live.data.rockJam;
    if (!jam || jam.settled || live.phase === 'done') return;
    // Done when the picket is dead — by guns, by thrown rock, or by the whole jam ploughed
    // through them. The cause is the player's choice; the jam only makes it obvious.
    if (d.aliveCount(live, 'picket') === 0) {
      jam.settled = true;
      d.grant(ROCK_JAM.pay, 'the_rock_jam:cleared');
      return d.resolve(live, 'cleared', { speak: true });
    }
    if (now >= live.deadlineAt) {
      jam.settled = true;
      releaseCast(live);
      return d.resolve(live, 'picket_holds', { speak: true });
    }
  },
});

export default defineEncounter(trigger, {
  shape: { situation: 'ambush', place: trigger.zoneTypes, twist: 'none', actor: 'faction_reach' },
  factionId: 'faction_reach',
  context: 'encounter',
  motive: 'cargo_raid',
  title: 'THE ROCK JAM',
  primaryLine: 'BELT PICKET: four Reach hulls are sitting behind a jam of loose rock on the lane. Plough the jam through them, throw it, or shoot them — the rocks are ammunition either way.',
  telegraph: 'A picket behind a wall of loose rock. The jam is the ammunition.',
  squad: {
    archetypes: ['wasp_swarmer'],
    size: [4, 4],
    doctrine: 'scavenger',
    formation: 'line',
  },
  bark: null,
  deadlineS: ROCK_JAM.windowS,
  verbs: ['plow', 'latch', 'throw', 'shove', 'shoot'],
  receipts: {
    cleared: 'PICKET DOWN — the jam is yours. The Belt pays for a lane it can fly again.',
    picket_holds: 'The picket still holds behind its rock. The lane stays theirs for now.',
    escaped: 'You left the picket sitting behind its jam.',
  },
});
