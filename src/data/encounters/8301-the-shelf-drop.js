// 8301 — THE SHELF DROP. A marked rich face in the Belt: a metallic shelf overhangs the seam
// you are cutting. Hold YOUR beam on the face and the shelf reads the strain: ore YOUR held
// beam cuts inside one short window cracks it — a real fracture-anticipation cue bursts at the
// face with its positioned crack sound, and only then does the one-second drop clock start.
// Then the shelf lets go: one payable boulder tumbles out toward where you were beaming from,
// among rubble that is just loose mass. Latch the boulder on the Massline for the pay, or dive
// clear and watch it tumble past. No new damage system: the boulder and the rubble only ever
// hurt through ordinary collision, and the face only ever gives way in response to ore the
// player's own sustained beam removed — automation cuts and scattered snips never count.
import { deepFreeze, defineEncounter } from './catalog.js';
import { isAlive } from '../../core/entityIndexRead.js';

export const encounterOrder = 8301;
export const trigger = deepFreeze({
  id: 'the_shelf_drop',
  tier: 'minor',
  deck: 'civilian',
  weight: 0.9,
  zoneTypes: ['mining_belt'],
  script: 'selfRegistered',
  pressureCost: 8,
  cooldownS: 2400,
  proximity: true,
  gates: { sectorIds: ['sector_ceres_belt'] },
});

export const SHELF_DROP = Object.freeze({
  faceRadiusWu: 26,       // the marked face: one big metallic shelf, bigger than a field rock
  faceOreHP: 720,         // top of the ast_metallic band — a rich face is worth cutting deep
  faceYieldU: 36,
  crackCut: 180,          // ore-HP the PLAYER's held beam cuts inside crackWindowS before it cracks
  crackWindowS: 20,       // trailing sustained-beam window; older cuts expire, never accumulate
  crackTelegraphS: 1.0,   // the crack cue fires, then a full second passes before anything falls
  boulderRadiusWu: 12,
  boulderPayCr: 550,      // latched on the line
  boulderSpeedWuS: 85,    // tumbling out toward the beam position — dive clear or stay for it
  rubbleCount: 6,
  rubbleRadiusWu: [4, 7],
  catchWindowS: 90,       // after the drop: latch it inside this or it tumbles past unpaid
  totalWindowS: 600,      // cutting-side patience before the face is left standing
});

function entityById(state, id) {
  if (id == null || !state || !state.entities) return null;
  return state.entities.get(id) || null;
}

/** A body the encounter no longer owns: it stays in the sector instead of riding resolve's despawn stamp. */
function releaseProp(live, id) {
  if (Array.isArray(live.propIds)) {
    const i = live.propIds.indexOf(id);
    if (i >= 0) live.propIds.splice(i, 1);
  }
}

/**
 * Ore left in the face. Ore-HP is the ledger every extraction writes (player beam, drones and
 * guns alike), so the crack never reads it raw: tick() only banks the ore-HP delta observed
 * while the PLAYER's held beam is locked on this face (state.player.miningTargetId, the field
 * mining's own _setLockTargetId writes while beaming, with fireGroup 2 held). Hull-only damage
 * from guns does not move ore-HP at all and never counts toward the drop.
 */
function faceWorkLeft(face) {
  const ore = Number(face && face.data && face.data.oreHP);
  if (Number.isFinite(ore)) return ore;
  const hull = Number(face && face.hull);
  return Number.isFinite(hull) ? hull : SHELF_DROP.faceOreHP;
}

function makeRock(d, live, spec) {
  const rock = d.spawnProp(live, spec);
  if (!rock) return null;
  const radius = spec.radius;
  const mass = Math.round((radius ** 3) / 4);
  rock.hull = spec.hull;
  rock.hullMax = spec.hull;
  rock.mass = mass;
  rock.physicsBody = { shape: 'ball', mass, dynamic: true };
  rock.data = rock.data || {};
  Object.assign(rock.data, spec.data || {});
  if (spec.vel) rock.vel = { x: spec.vel.x, z: spec.vel.z };
  return rock;
}

function settle(d, live, state, w, outcome) {
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  if (outcome === 'latched') {
    d.grant(SHELF_DROP.boulderPayCr, 'the_shelf_drop:latched');
    const boulder = entityById(state, w.boulderId);
    if (isAlive(boulder)) {
      boulder.data = boulder.data || {};
      boulder.data.scanLabel = 'PAYABLE BOULDER — LATCHED, PAY WIRED';
      releaseProp(live, w.boulderId);
    }
  }
  return d.resolve(live, outcome, { speak: true });
}

function dropShelf(d, live, state, w, now) {
  const rng = d.stream(live, 'shelf_drop_tumble');
  const player = d.player();
  // The shelf lets go toward where the beam was coming from: the hazard and the prize share
  // the player's own cut line, so staying put is the dangerous choice and diving is the read.
  let dir = { x: w.u.x, z: w.u.z };
  if (player && player.pos && Number.isFinite(player.pos.x)) {
    const dx = player.pos.x - w.center.x, dz = player.pos.z - w.center.z;
    const len = Math.hypot(dx, dz);
    if (len > 1) dir = { x: dx / len, z: dz / len };
  }
  const perp = { x: -dir.z, z: dir.x };
  const at = (along, across) => ({
    x: w.center.x + dir.x * along + perp.x * across,
    z: w.center.z + dir.z * along + perp.z * across,
  });

  const boulder = makeRock(d, live, {
    type: 'asteroid',
    pos: at(SHELF_DROP.faceRadiusWu + SHELF_DROP.boulderRadiusWu + 4, (rng() - 0.5) * 10),
    radius: SHELF_DROP.boulderRadiusWu,
    hull: 420,
    vel: {
      x: dir.x * SHELF_DROP.boulderSpeedWuS + perp.x * (rng() - 0.5) * 30,
      z: dir.z * SHELF_DROP.boulderSpeedWuS + perp.z * (rng() - 0.5) * 30,
    },
    scanLabel: 'PAYABLE BOULDER — LATCH IT FOR THE PAY',
    storyPropKind: 'shelf_boulder',
    data: {
      typeId: 'ast_metallic',
      isChunk: true,
      masslineTetherable: true,
      shelfBoulder: true,
      oreHP: 420,
      oreHPMax: 420,
    },
  });
  if (!boulder) return false;

  const rubbleIds = [];
  for (let i = 0; i < SHELF_DROP.rubbleCount; i++) {
    const radius = SHELF_DROP.rubbleRadiusWu[0]
      + rng() * (SHELF_DROP.rubbleRadiusWu[1] - SHELF_DROP.rubbleRadiusWu[0]);
    const speed = 35 + rng() * 75;
    const spread = (rng() - 0.5) * 60;
    const rubble = makeRock(d, live, {
      type: 'asteroid',
      pos: at(SHELF_DROP.faceRadiusWu + radius + 2 + rng() * 18, spread),
      radius,
      hull: 120,
      vel: {
        x: dir.x * speed + perp.x * (rng() - 0.5) * 40,
        z: dir.z * speed + perp.z * (rng() - 0.5) * 40,
      },
      scanLabel: 'SHELF RUBBLE — LOOSE MASS',
      storyPropKind: 'shelf_rubble',
      data: {
        typeId: 'ast_common_rock',
        isChunk: true,
        masslineTetherable: true,
        shelfRubble: true,
      },
    });
    if (rubble) rubbleIds.push(rubble.id);
  }

  // The face itself stays in the Belt as an ordinary worked rock; only the shelf left it.
  const face = entityById(state, w.faceId);
  if (isAlive(face)) {
    face.data = face.data || {};
    face.data.scanLabel = 'WORKED FACE — THE SHELF IS DOWN';
    face.data.shelfDropped = true;
    delete face.data.shelfCracking;
    releaseProp(live, w.faceId);
  }

  w.boulderId = boulder.id;
  w.rubbleIds = rubbleIds;
  w.droppedAt = now;
  w.phase = 'dropped';
  live.phase = 'dropped';
  live.deadlineAt = now + SHELF_DROP.catchWindowS;
  d.say(live, 'alert',
    `SHELF DOWN — one payable boulder tumbling clear of the rubble. Latch it on the line for ${SHELF_DROP.boulderPayCr} cr.`,
    null, { literal: true });
  return true;
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const player = d.player();
    let u;
    if (player && player.pos && Number.isFinite(player.pos.x)) {
      const dx = center.x - player.pos.x, dz = center.z - player.pos.z;
      const len = Math.hypot(dx, dz);
      u = len > 1 ? { x: dx / len, z: dz / len } : { x: 1, z: 0 };
    } else {
      u = { x: 1, z: 0 };
    }
    const p = { x: -u.z, z: u.x };

    const face = makeRock(d, live, {
      type: 'asteroid',
      pos: { x: center.x, z: center.z },
      radius: SHELF_DROP.faceRadiusWu,
      hull: SHELF_DROP.faceOreHP,
      scanLabel: 'MARKED FACE — RICH SEAM UNDER A LOOSE SHELF',
      storyPropKind: 'shelf_drop_face',
      data: {
        typeId: 'ast_metallic',
        masslineTetherable: true,
        shelfFace: true,
        oreHP: SHELF_DROP.faceOreHP,
        oreHPMax: SHELF_DROP.faceOreHP,
        yieldU: SHELF_DROP.faceYieldU,
        pctEjected: 0,
        _oreCarry: 0,
      },
    });
    if (!face) return d.abort(live, 'no_bodies');

    const now = d.now();
    live.data.shelfDrop = {
      faceId: face.id,
      center: { x: center.x, z: center.z },
      u, p,
      phase: 'cutting',
      cut: 0,
      lastOreHP: SHELF_DROP.faceOreHP,
      windowCuts: [],
      crackAt: null,
      dropAt: null,
      boulderId: null,
      rubbleIds: [],
      latched: false,
      settled: false,
      firedAt: now,
    };
    live.deadlineAt = now + SHELF_DROP.totalWindowS;
    live.phase = 'cutting';
    live.approach = { signal: 'marked_face_with_loose_shelf', contacts: 1, t: now };
    d.say(live, 'alert',
      `MARKED FACE: a rich seam under a loose shelf. Beam the face and mind the crack — when the shelf lets go there is one second to dive clear, then latch the boulder that comes down for ${SHELF_DROP.boulderPayCr} cr.`,
      null, { primary: true, literal: true });
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.shelfDrop;
    if (!w || w.settled || live.phase === 'done' || name !== 'tetherAttached') return;
    if (!payload || payload.targetId !== w.boulderId || w.phase !== 'dropped') return;
    const player = d.player();
    if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
    w.latched = true;
    settle(d, live, state, w, 'latched');
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.shelfDrop;
    if (!w || w.settled || live.phase === 'done') return;

    if (w.phase === 'dropped') {
      const boulder = entityById(state, w.boulderId);
      if (!isAlive(boulder)) return settle(d, live, state, w, 'boulder_lost');
      // The live-route read beside the event: a line already on the boulder pays the same way.
      const tether = state.player && state.player.tether;
      if (tether && tether.active && tether.targetId === w.boulderId) {
        w.latched = true;
        return settle(d, live, state, w, 'latched');
      }
      if (now >= live.deadlineAt) return settle(d, live, state, w, 'tumbled_past');
      return;
    }

    const face = entityById(state, w.faceId);
    if (isAlive(face)) {
      // Bank only the cut the player's own held beam made since the last tick: the ore-HP delta
      // lands in the window only while mining's beam lock (state.player.miningTargetId, written
      // by its _setLockTargetId) sits on this face with fireGroup 2 held. Automation extraction
      // moves the same ore-HP pool, but with no player beam on the face its cuts are observed
      // and discarded — and cuts older than the window expire instead of accumulating.
      const oreNow = faceWorkLeft(face);
      const delta = Math.max(0, (Number.isFinite(w.lastOreHP) ? w.lastOreHP : oreNow) - oreNow);
      w.lastOreHP = oreNow;
      if (w.phase === 'cutting') {
        const playerBeamingFace = !!(
          state.player && state.player.miningTargetId === w.faceId
          && state.input && state.input.fireGroup === 2
        );
        if (playerBeamingFace && delta > 0) {
          (w.windowCuts || (w.windowCuts = [])).push({ t: now, cut: delta });
        }
        const cutoff = now - SHELF_DROP.crackWindowS;
        w.windowCuts = (w.windowCuts || []).filter((b) => b.t >= cutoff);
        w.cut = w.windowCuts.reduce((sum, b) => sum + b.cut, 0);
      }
    } else if (w.phase === 'cutting') {
      // The face broke up before the shelf ever cracked: nothing payable comes down.
      return settle(d, live, state, w, 'face_gone');
    }

    if (w.phase === 'cutting' && w.cut >= SHELF_DROP.crackCut) {
      // The crack cue fires FIRST, in the world at the face, through the existing fracture
      // owner: `mining.fracture.anticipation` on presentation:cue is the same cue the
      // presentation orchestrator raises as a rock nears fracture — its composed world cue
      // bursts a stress sheet on the face and presentationAdapters maps it to the positioned
      // sfx_mining_fracture_warning crack voice at this position. No voice-queue line gates
      // the warning, and the drop clock below starts only after this emit has fired.
      const pos = (isAlive(face) && face.pos) || w.center;
      const player = d.player();
      d.emit('presentation:cue', {
        id: 'mining.fracture.anticipation',
        sourceEvent: 'shelf_drop:crack',
        sourceId: player ? player.id : null,
        targetId: w.faceId,
        position: { x: pos.x, z: pos.z },
        magnitude: 1,
      });
      w.phase = 'cracking';
      w.crackAt = now;
      w.dropAt = now + SHELF_DROP.crackTelegraphS;
      live.phase = 'cracking';
      if (isAlive(face)) {
        face.data = face.data || {};
        face.data.scanLabel = 'MARKED FACE — CRACKING, THE SHELF IS LETTING GO';
        face.data.shelfCracking = true;
      }
      return;
    }

    if (w.phase === 'cracking' && now >= w.dropAt) {
      if (!dropShelf(d, live, state, w, now)) {
        return settle(d, live, state, w, 'boulder_lost');
      }
      return;
    }

    if (now >= live.deadlineAt) return settle(d, live, state, w, 'left_standing');
  },
});

export default defineEncounter(trigger, {
  shape: { situation: 'salvage', place: trigger.zoneTypes, twist: 'none', actor: 'none' },
  title: 'THE SHELF DROP',
  primaryLine: 'MARKED FACE: a rich seam under a loose shelf. Beam the face and mind the crack — when the shelf lets go there is one second to dive clear, then latch the boulder that comes down for the pay.',
  telegraph: 'A marked face with a loose shelf over the seam. The crack gives you one second.',
  bark: null,
  deadlineS: SHELF_DROP.totalWindowS,
  verbs: ['beam', 'latch', 'tow'],
  receipts: {
    latched: `LATCHED — the payable boulder is on your line and the pay is wired. ${SHELF_DROP.boulderPayCr} cr for the shelf's prize.`,
    tumbled_past: 'TUMBLED PAST — the boulder rolled clear of the rubble and you let it go. The face keeps the rest of its seam.',
    left_standing: 'LEFT STANDING — the marked face keeps its shelf. Nobody beamed it deep enough to drop.',
    face_gone: 'FACE GONE — the marked rock broke up before its shelf ever let go. No boulder, no pay.',
    boulder_lost: 'BOULDER LOST — the payable rock broke up in the tumble. The shelf keeps its prize.',
  },
});
