// 8305 — COUNTERSIGN. A checkpoint gun astride the trade lane answers only to a keyed
// order, and the key is a loose body adrift beside its socket: a countersign core in a
// cargo pod. Safed, the gun flies its beat between the checkpoint pylons and never fires;
// the two crew cutters fly theirs astride it, guns cold. Latch the key on your line and
// carry it, and the gun reads your line as the countersign: it turns its weapons on the
// checkpoint crew that owns it, for exactly as long as the key rides your line. Cut the
// key loose — your cut, a parted line, a lost pod — and the gun safes itself and goes
// back to its beat. Nothing here is a menu:
//   * CARRY: line on the key body through the real tether. The flip is the encounter
//     reading that live line (the routed tether event, and the player's live tether
//     when the tether system is up): the gun's doctrine breaks to weapons-free on the
//     nearest crew hull, through the same retaliation authority a shot-down crew
//     would earn, the crew turn tail from their own gun, and the turned gun fires
//     REAL projectiles at them through the weapons owner's projectile spawn (the
//     swarm turret path: muzzle, lead solve, combat:fire — bodies in the way eat
//     the shot) for as long as the key rides the line and they stay in range.
//   * TURNED: paid only on bodies the GUN cleared — crew it killed (squadKill
//     attribution names the gun), while the key is still on your line. The pilot's own kills never count as the gun's work.
//   * CUT LOOSE: cut the key after the turn and the encounter resolves there —
//     the gun safes in the world (doctrine back to a hold-fire beat, the crew
//     resume theirs) and the cut receipt stands. A cut before any turn just
//     safes nothing and the key waits for the next line.
//   * LEAVE / DO NOTHING: the beat runs whether you act or not, and at the window's
//     end the checkpoint stands as it was. No pay, no penalty.
import { deepFreeze, defineEncounter } from './catalog.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from '../../ai/doctrine.js';
import { occupantGenerationOf } from '../../core/entity.js';
import { WEAPONS } from '../weapons.js';
import { solveLeadAngle } from '../../combat/leadAngle.js';

export const encounterOrder = 8305;

export const trigger = deepFreeze({
  id: 'the_countersign',
  tier: 'minor',
  deck: 'civilian',
  weight: 0.9,
  zoneTypes: ['trade_lane'],
  script: 'selfRegistered',
  pressureCost: 10,
  cooldownS: 2400,
  proximity: true,
  gates: { sectorIds: ['sector_helios_prime', 'sector_tethys_junction'] },
});

export const COUNTERSIGN = Object.freeze({
  windowS: 420,        // how long the checkpoint holds the scene before it settles as left
  beatHalfWu: 420,     // the gun's beat: pylons this far either side of the post, on the lane axis
  crewSideWu: 180,     // the crew beats run this far astride the lane, one hull a side
  crewBeatHalfWu: 300, // ...and this far along it
  keySocketSideWu: 150,
  keyGapWu: 70,        // the key rides this far off its socket when the scene opens
  fleeWu: 1300,        // a crew hull this far from the post has been driven off the checkpoint
  keyRadiusWu: 8,
  gunRangeWu: 700,     // the turned gun only prosecutes a crew hull inside this range
  gunVolleyS: 2.4,     // one volley per this many sim-seconds while flipped and in range
  gunWeaponId: 'wpn_autocannon_s', // the checkpoint battery the turned gun fires (swarm turret path)
  gunVolleyDamage: 99, // kinetic per round; a volley is a short burst of real projectiles
  gunBurstRounds: 6,
  salvageCr: 700,      // wired when the turned gun clears its own checkpoint
  repTurnedMts: -5,    // the desk learns whose line countersigned its gun onto its crew
  repCutMts: -2,       // a countersign that fired and was cut still happened
  repCrewDownMts: -3,  // the crew shot down without the gun ever turning
  repGunLostMts: -2,   // the checkpoint's gun wrecked under the registry's guns
});

const CREW_FACTION = 'faction_mts';

function entityById(state, id) {
  if (id == null || !state || !state.entities) return null;
  return state.entities.get(id) || null;
}

/**
 * A cast body by id, generation-checked: entity ids recycle (a dead crew hull's
 * id is reissued to the next spawn), so a bare id can name a stranger one tick
 * later. The generation stamped at spawn is the proof this id still names our
 * gun/crew/key; anything else reads as gone.
 */
function castById(state, id, generation) {
  const ent = entityById(state, id);
  if (!ent) return null;
  if (generation != null && occupantGenerationOf(ent) !== generation) return null;
  return ent;
}

function gunById(state, w) { return castById(state, w.gunId, w.gunGen); }
function crewById(state, w, id) { return castById(state, id, w.crewGen && w.crewGen[id]); }
function keyById(state, w) { return castById(state, w.keyId, w.keyGen); }

function alive(ent) {
  return !!ent && ent.alive !== false;
}

function label(ent, text) {
  if (!alive(ent)) return;
  ent.data = ent.data || {};
  ent.data.scanLabel = text;
}

function dist(a, b) {
  return Math.hypot(((a && a.x) || 0) - ((b && b.x) || 0), ((a && a.z) || 0) - ((b && b.z) || 0));
}

function tick60(now) { return Math.round(now * 60); }

const WEAPON_BY_ID = new Map(WEAPONS.map((weapon) => [weapon.id, weapon]));

/**
 * Presentation cues in the shape the adapters honour. A bare `presentation:cue`
 * (id + position only) reaches neither lane: presentationAdapters' VFX lane
 * requires a vfx lane (:629) and its doctrine-audio lane requires a voice budget
 * (:973). The lanes/budgets below are the cueRecipes shapes for these ids —
 * combat.doctrine.break (vfx.direct_ai_telegraph, voices 1) and
 * combat.doctrine.action (vfx.direct_combat_fire) — with the action cue's voice
 * budget raised to 1 because this authored gunshot owns its sound (the recipe's
 * 0 is for orchestrator doctrine cycles whose combat:fire already speaks; our
 * volley speaks through the real combat:fire below AND this cue).
 */
function doctrineCue(d, { id, sourceEvent, sourceId, targetId, gun, tags }) {
  d.emit('presentation:cue', {
    id,
    sourceEvent,
    sourceId: sourceId != null ? sourceId : null,
    targetId,
    position: { x: gun.pos.x, z: gun.pos.z },
    magnitude: 1,
    material: 'doctrine',
    lanes: {
      camera: 'camera.none',
      vfx: id === 'combat.doctrine.action' ? 'vfx.direct_combat_fire' : 'vfx.direct_ai_telegraph',
      audio: 'audio.combat_doctrine',
      ui: 'ui.none',
      accessibility: 'accessibility.none',
    },
    budgets: { voices: 1 },
    tags: tags || ['combat', 'doctrine', 'countersign'],
  });
}

/** Gun-sourced damage attribution: live subscriptions beside the scene's state. */
const damageWatchByLive = new WeakMap();

function stopDamageWatch(live) {
  const watch = damageWatchByLive.get(live);
  if (!watch) return;
  damageWatchByLive.delete(live);
  for (const off of watch.offs) {
    try { off(); } catch (_err) { /* already released */ }
  }
}

function startDamageWatch(d, live, state, w) {
  if (!d.bus || typeof d.bus.on !== 'function') return;
  const offs = [];
  offs.push(d.bus.on('combat:damage', (p) => {
    if (!p || w.settled || live.phase === 'done') return;
    if (p.attackerId !== w.gunId || !w.crewIds.includes(p.targetId)) return;
    if (!(Number(p.applied) > 0)) return;
    w.gunHitCrew[p.targetId] = true;
    w.gunDamaged = true;
  }));
  offs.push(d.bus.on('encounter:resolved', (p) => {
    if (p && p.encounterId === live.id) stopDamageWatch(live);
  }));
  damageWatchByLive.set(live, { offs });
}

/** A hull whose story is settled keeps living in the world past the resolve sweep. */
function releaseShip(live, id) {
  const i = live.ids.indexOf(id);
  if (i >= 0) live.ids.splice(i, 1);
  if (live.roles && live.roles[id] !== undefined) delete live.roles[id];
}

/** A prop the encounter no longer owns: it stays in the sector instead of riding resolve's despawn stamp. */
function releaseProp(live, id) {
  if (id == null || !Array.isArray(live.propIds)) return;
  const i = live.propIds.indexOf(id);
  if (i >= 0) live.propIds.splice(i, 1);
}

function flyPassive(ent) {
  const ai = ent && ent.data && ent.data.ai;
  if (ai) ai.allowPassiveManeuver = true;
}

/** A beat leg: fly the lane segment and hold fire — the checkpoint's ordinary work. */
function transitBeat(ent, live, now, anchor, reason) {
  setEntityDoctrine(ent, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason,
      anchor: { x: anchor.x, z: anchor.z },
      leashRadius: 5200,
      preferredRange: 60,
      startedTick: tick60(now),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
  flyPassive(ent);
}

/** The countersigned gun: weapons-free on a named crew hull through the sanctioned
 * explicit-target relation (engagementAuthority: retaliationTargetId outranks the
 * crew's team-2 neutrality), so the shots that land are real combat, not set dressing. */
function turnGunOn(d, live, state, w, target, now) {
  const gun = gunById(state, w);
  if (!alive(gun) || !alive(target)) return false;
  setEntityDoctrine(gun, {
    activity: {
      kind: ActivityKind.ATTACK_RUN,
      reason: 'the_countersign:gun_turned',
      anchor: { x: gun.pos.x, z: gun.pos.z },
      leashRadius: 4000,
      preferredRange: 220,
      startedTick: tick60(now),
      targetId: target.id,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
  });
  const ai = gun.data && gun.data.ai;
  if (ai) {
    ai.passive = false;
    ai.retaliationTargetId = target.id;
    ai.lawful = true;
  }
  label(gun, 'CHECKPOINT GUN — COUNTERSIGNED, FIRING ON ITS CREW');
  doctrineCue(d, {
    id: 'combat.doctrine.break',
    sourceEvent: 'countersign:gun_turned',
    sourceId: (d.player() || {}).id != null ? d.player().id : null,
    targetId: gun.id,
    gun,
    tags: ['combat', 'doctrine', 'break', 'countersign', 'turned'],
  });
  // The crew's answer to their own gun turning is to run from it: a real fleeing
  // transit away from the gun, held until the gun safes or the scene settles.
  for (const id of w.crewIds) {
    const crew = crewById(state, w, id);
    if (!alive(crew)) continue;
    let dx = crew.pos.x - gun.pos.x;
    let dz = crew.pos.z - gun.pos.z;
    const len = Math.hypot(dx, dz);
    if (!(len > 1)) { dx = Math.cos(now + crew.id); dz = Math.sin(now + crew.id); }
    else { dx /= len; dz /= len; }
    transitBeat(crew, live, now, {
      x: crew.pos.x + dx * 2800,
      z: crew.pos.z + dz * 2800,
    }, 'the_countersign:crew_fleeing_the_gun');
    label(crew, 'CHECKPOINT CREW — RUNNING FROM THEIR OWN GUN');
  }
  w.flipped = true;
  w.flippedEver = true;
  w.gunTargetId = target.id;
  w.flipCount += 1;
  // Attribution resets per turn: only damage this turn's gun lands counts toward
  // the pay (combat:damage with the gun as attacker, recorded by the watch in
  // fire()), and only kills the gun itself lands (squadKill killerId).
  w.gunHitCrew = {};
  w.gunDamaged = false;
  live.phase = 'turned';
  d.say(live, 'bark',
    'The gun reads your line as the countersign — it has turned on its own crew. Keep the key on your line.',
    null, { literal: true });
  return true;
}

/** The key leaves the line: the gun safes itself in the world and resumes its beat. */
function safeGun(d, live, state, w, now, reason) {
  const gun = gunById(state, w);
  if (!alive(gun)) return;
  const ai = gun.data && gun.data.ai;
  if (ai) {
    ai.passive = true;
    delete ai.retaliationTargetId;
  }
  setEntityDoctrine(gun, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason: 'the_countersign:gun_safed',
      anchor: { ...w.beatEnds[w.gunEnd] },
      leashRadius: 5200,
      preferredRange: 60,
      startedTick: tick60(now),
      encounterId: live.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
  flyPassive(gun);
  label(gun, 'CHECKPOINT GUN — SAFED, KEY OFF THE LINE');
  doctrineCue(d, {
    id: 'combat.doctrine.break',
    sourceEvent: `countersign:gun_safed:${reason}`,
    sourceId: (d.player() || {}).id != null ? d.player().id : null,
    targetId: gun.id,
    gun,
    tags: ['combat', 'doctrine', 'break', 'countersign', 'safed'],
  });
  // Crew still on the field resume their beats; a hull already driven clear keeps
  // running (it left the checkpoint — that fact survives the safing).
  for (const id of w.crewIds) {
    const crew = crewById(state, w, id);
    if (!alive(crew)) continue;
    label(crew, dist(crew.pos, w.post) >= COUNTERSIGN.fleeWu
      ? 'CHECKPOINT CREW — DRIVEN OFF, STILL RUNNING'
      : 'CHECKPOINT CREW — BACK ON THE BEAT');
    if (dist(crew.pos, w.post) < COUNTERSIGN.fleeWu) {
      const end = (w.crewEnds[id] || [0, 1])[w.crewEnd[id] || 0];
      transitBeat(crew, live, now, w.postSideEnds(crew, end), 'the_countersign:crew_beat_resumed');
    }
  }
  w.flipped = false;
  w.gunTargetId = null;
  live.phase = 'checkpoint';
  d.say(live, 'bark',
    'Key off your line — the gun safes itself and goes back to its beat.',
    null, { literal: true });
}

/** Released hulls keep real finishing jobs on every outcome. */
function finishCast(d, live, state, w, mode) {
  const now = d.now();
  const gun = gunById(state, w);
  const crews = w.crewIds.map((id) => crewById(state, w, id)).filter(Boolean);
  if (mode === 'turned') {
    if (w.flipped && alive(gun)) {
      const ai = gun.data && gun.data.ai;
      if (ai) { ai.passive = true; delete ai.retaliationTargetId; }
      label(gun, 'CHECKPOINT GUN — CREW DOWN, HOLDING THE POST SAFED');
      transitBeat(gun, live, now, w.beatEnds[w.gunEnd], 'the_countersign:gun_holding_post');
    }
    for (const crew of crews) {
      if (!alive(crew)) continue;
      label(crew, 'CHECKPOINT CREW — DRIVEN OFF THE POST');
      // Survivors keep their fleeing transit out of the checkpoint.
    }
  } else if (mode === 'gun_lost') {
    for (const crew of crews) {
      if (!alive(crew)) continue;
      label(crew, 'CHECKPOINT CREW — GUN WRECKED, RESUMING THE BEAT');
      transitBeat(crew, live, now, w.postSideEnds(crew, w.crewEnd[crew.id] || 0), 'the_countersign:crew_beat_resumed');
    }
  } else { // left / key_lost / crew_down / cut_loose — whoever is left goes back to ordinary work
    if (alive(gun)) {
      const ai = gun.data && gun.data.ai;
      if (ai) { ai.passive = true; delete ai.retaliationTargetId; }
      label(gun, mode === 'crew_down'
        ? 'CHECKPOINT GUN — CREW DOWN, HOLDING THE POST SAFED'
        : 'CHECKPOINT GUN — SAFED ON ITS BEAT');
      transitBeat(gun, live, now, w.beatEnds[w.gunEnd], 'the_countersign:gun_beat');
    }
    for (const crew of crews) {
      if (!alive(crew)) continue;
      const drivenOff = dist(crew.pos, w.post) >= COUNTERSIGN.fleeWu;
      label(crew, drivenOff ? 'CHECKPOINT CREW — DRIVEN OFF, STILL RUNNING' : 'CHECKPOINT CREW — BACK ON THE BEAT');
      if (!drivenOff) {
        const ends = w.crewEnds[crew.id] || [0, 1];
        transitBeat(crew, live, now, w.postSideEnds(crew, ends[w.crewEnd[crew.id] || 0]), 'the_countersign:crew_beat');
      }
    }
  }
  w.flipped = false;
  w.gunTargetId = null;
  for (const id of w.crewIds) releaseShip(live, id);
  releaseShip(live, w.gunId);
  releaseProp(live, w.socketId);
  for (const id of w.pylonIds) releaseProp(live, id);
}

/** One volley from the turned gun: REAL projectiles through the weapons owner's
 * spawn path — the same seam the swarm turrets and fortify guns fire through
 * (registry 'weapons' → _spawnProjectile with a synthetic mount, lead-solved
 * angle, then the combat:fire receipt a player shot emits). The rounds are
 * physical bodies owned by the gun: they fly from its muzzle, eat whatever
 * crosses the line, and land through the ordinary projectile hit path with
 * the gun as attacker — so a crew hull behind another hull is sheltered, and
 * factions keeps the kills off the pilot's record. Gated by range and a
 * sim-time volley clock. No weapons owner, no shot: never a damage packet
 * dressed as fire. */
function fireVolley(d, live, state, w, gun, target, now) {
  const weaponOwner = d.registry && typeof d.registry.get === 'function'
    ? d.registry.get('weapons') : null;
  const def = WEAPON_BY_ID.get(COUNTERSIGN.gunWeaponId);
  if (!weaponOwner || typeof weaponOwner._spawnProjectile !== 'function' || !def) return false;
  const mount = {
    defId: COUNTERSIGN.gunWeaponId, slotIndex: 0,
    dmg: COUNTERSIGN.gunVolleyDamage, damageType: def.damageType,
    projSpeed: def.projSpeed, range: COUNTERSIGN.gunRangeWu,
  };
  const angle = solveLeadAngle(gun, target, mount.projSpeed);
  const rounds = Math.max(1, COUNTERSIGN.gunBurstRounds | 0);
  for (let i = 0; i < rounds; i++) {
    const spread = (i - (rounds - 1) / 2) * 0.018;
    weaponOwner._spawnProjectile(gun, mount, def, angle + spread, target, false, state, {});
  }
  d.emit('combat:fire', {
    ownerId: gun.id, weaponId: COUNTERSIGN.gunWeaponId, hardpointIdx: 0,
    origin: { x: gun.pos.x, z: gun.pos.z }, dir: angle,
  });
  w.volleyCount += 1;
  w.nextVolleyAt = now + COUNTERSIGN.gunVolleyS;
  doctrineCue(d, {
    id: 'combat.doctrine.action',
    sourceEvent: 'countersign:gun_volley',
    sourceId: gun.id,
    targetId: target.id,
    gun,
    tags: ['combat', 'doctrine', 'action', 'countersign', 'volley'],
  });
  return true;
}

/** Re-point the turned gun at the nearest living crew hull (its first target died). */
function retargetGun(d, live, state, w, gun, target, now) {
  setEntityDoctrine(gun, {
    activity: {
      kind: ActivityKind.ATTACK_RUN,
      reason: 'the_countersign:gun_turned',
      anchor: { x: gun.pos.x, z: gun.pos.z },
      leashRadius: 4000,
      preferredRange: 220,
      startedTick: tick60(now),
      targetId: target.id,
      encounterId: live.id,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
  });
  const ai = gun.data && gun.data.ai;
  if (ai) ai.retaliationTargetId = target.id;
  w.gunTargetId = target.id;
}

function settle(d, live, state, outcome) {
  const w = live.data && live.data.countersign;
  if (!w || w.settled || live.phase === 'done') return;
  w.settled = true;
  stopDamageWatch(live);
  const key = keyById(state, w);
  if (outcome === 'turned') {
    d.grant(COUNTERSIGN.salvageCr, 'the_countersign:checkpoint_cleared');
    d.rep(CREW_FACTION, COUNTERSIGN.repTurnedMts, 'the_countersign_turned');
    if (alive(key)) label(key, 'COUNTERSIGN KEY — THE GUN ANSWERED IT');
    finishCast(d, live, state, w, 'turned');
  } else if (outcome === 'crew_down') {
    d.rep(CREW_FACTION, COUNTERSIGN.repCrewDownMts, 'the_countersign_crew_down');
    finishCast(d, live, state, w, 'crew_down');
  } else if (outcome === 'gun_lost') {
    d.rep(CREW_FACTION, COUNTERSIGN.repGunLostMts, 'the_countersign_gun_lost');
    finishCast(d, live, state, w, 'gun_lost');
  } else if (outcome === 'cut_loose') {
    // The key came off the line after the gun had turned: the turn happened and
    // the crew saw it. No salvage — the checkpoint was never cleared.
    d.rep(CREW_FACTION, COUNTERSIGN.repCutMts, 'the_countersign_cut_loose');
    finishCast(d, live, state, w, 'cut_loose');
  } else if (outcome === 'key_lost') {
    if (w.flippedEver) d.rep(CREW_FACTION, COUNTERSIGN.repCutMts, 'the_countersign_key_lost');
    finishCast(d, live, state, w, 'key_lost');
  } else { // left — the checkpoint stands; a countersign that fired and was cut is still remembered
    if (w.flippedEver) d.rep(CREW_FACTION, COUNTERSIGN.repCutMts, 'the_countersign_left');
    finishCast(d, live, state, w, 'left');
  }
  return d.resolve(live, outcome, { speak: true });
}

/** Is the key riding the pilot's line right now? The live tether when the tether
 * system is up owns that read; the routed tether events own it otherwise (the same
 * event-plus-live-read pairing the freight disaster uses). */
function keyCarried(state, w) {
  const tether = state && state.player && state.player.tether;
  if (tether && tether.targetId !== undefined) {
    return !!tether.active && tether.targetId === w.keyId;
  }
  return !!w.keyCarried;
}

export const runtime = Object.freeze({
  fire(d, live, state) {
    const center = (live.plan && live.plan.zoneCenter) || live.anchor;
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) {
      return d.abort(live, 'no_zone_anchor');
    }
    const now = d.now();

    // The lane axis is the bearing the pilot approached on, as the toll run frames it.
    const player = d.player();
    let ux = center.x - (player && player.pos ? player.pos.x : center.x - 1);
    let uz = center.z - (player && player.pos ? player.pos.z : center.z);
    let ul = Math.hypot(ux, uz);
    if (!(ul > 1)) { ux = 1; uz = 0; ul = 1; }
    const u = { x: ux / ul, z: uz / ul };
    const n = { x: -u.z, z: u.x };
    const at = (along, side) => ({
      x: center.x + u.x * along + n.x * side,
      z: center.z + u.z * along + n.z * side,
    });

    live.data.countersign = {
      post: { x: center.x, z: center.z },
      u, n,
      gunId: null,
      crewIds: [],
      keyId: null,
      socketId: null,
      pylonIds: [],
      beatEnds: [at(-COUNTERSIGN.beatHalfWu, 0), at(COUNTERSIGN.beatHalfWu, 0)],
      gunEnd: 1,
      crewEnds: {},
      crewEnd: {},
      postSideEnds: null, // filled in below, once crewEnds exists
      flipped: false,
      flippedEver: false,
      gunTargetId: null,
      flipCount: 0,
      keyCarried: false,
      gunDamaged: false,
      gunHitCrew: {},   // crewId -> true once this turn's gun really hits it (combat:damage)
      crewKiller: {},   // crewId -> killerId from squadKill (the gun's kills pay; nobody else's)
      volleyCount: 0,
      nextVolleyAt: null,
      firedAt: now,
      settled: false,
    };
    const w = live.data.countersign;
    // Crew beat ends are stored per hull once the crew spawn; this resolver reads
    // a hull's own stored ends (offsets are fixed by the side it beats on).
    w.postSideEnds = (crew, endIndex) => {
      const ends = (crew && w.crewEnds[crew.id]) || [at(-COUNTERSIGN.crewBeatHalfWu, COUNTERSIGN.crewSideWu), at(COUNTERSIGN.crewBeatHalfWu, COUNTERSIGN.crewSideWu)];
      return ends[endIndex] || ends[0];
    };

    // The checkpoint pylons: wreck bodies marking the ends of the gun's beat.
    for (const end of w.beatEnds) {
      const pylon = d.spawnProp(live, {
        type: 'wreck',
        pos: { x: end.x, z: end.z },
        radius: 16, mass: 1e6, tetherable: false,
        scanLabel: 'CHECKPOINT PYLON — END OF THE GUN BEAT',
        storyPropKind: 'countersign_pylon',
      });
      if (!pylon) return d.abort(live, 'no_post');
      pylon.data = pylon.data || {};
      pylon.data.masslineTetherable = false; // the Line must never take the furniture instead of the key
      pylon.physicsBody = { shape: 'ball', mass: 1e6, dynamic: false, revision: 1 };
      if (pylon.id != null) w.pylonIds.push(pylon.id);
    }

    // The key socket: the wreck cradle the countersign key rides in, beside the post.
    const socketPos = at(0, COUNTERSIGN.keySocketSideWu);
    const socket = d.spawnProp(live, {
      type: 'wreck',
      pos: socketPos,
      radius: 11, mass: 1e6, tetherable: false,
      scanLabel: 'KEY SOCKET — THE COUNTERSIGN KEY RIDES HERE',
      storyPropKind: 'countersign_socket',
    });
    if (!socket) return d.abort(live, 'no_post');
    socket.data = socket.data || {};
    socket.data.masslineTetherable = false; // nearest-mode latch must find the key, never its cradle
    socket.physicsBody = { shape: 'ball', mass: 1e6, dynamic: false, revision: 1 };
    w.socketId = socket.id;

    // The key itself: a real cargo-pod body the Massline can take, riding just off
    // its socket — latch it and the gun reads your line as the countersign.
    const key = d.spawnCargoPod(live, {
      commodityId: 'cmdty_salvage_electronics',
      amount: 1,
      pos: at(COUNTERSIGN.keyGapWu, COUNTERSIGN.keySocketSideWu + COUNTERSIGN.keyGapWu),
      vel: { x: 0, z: 0 },
      radius: COUNTERSIGN.keyRadiusWu,
    });
    if (!key || key.id == null) return d.abort(live, 'no_key');
    w.keyId = key.id;
    w.keyGen = occupantGenerationOf(key);
    key.data = key.data || {};
    key.data.scanLabel = 'COUNTERSIGN KEY — LATCH IT AND THE GUN ANSWERS YOUR LINE';
    key.data.masslineTetherable = true;

    // The gun: a customs cutter holding the checkpoint post, safed without the key,
    // flying its beat between the pylons. Lawful by station: it does not treat the
    // registry as prey (engagementAuthority's lawful line) — it waits for the key.
    const gunIds = d.spawnShips(live, [{
      archetype: 'customs_cutter', level: 3, role: 'gun', factionId: CREW_FACTION, team: 1,
      context: 'encounter', passive: true,
      pos: { ...w.beatEnds[0] }, hullFrac: 0.95,
      scanLabel: 'CHECKPOINT GUN — SAFED, AWAITING A KEYED ORDER',
    }]);
    const gun = gunIds.length ? entityById(state, gunIds[0]) : null;
    if (!gun) return d.abort(live, 'no_cast');
    w.gunId = gun.id;
    w.gunGen = occupantGenerationOf(gun);
    if (gun.data && gun.data.ai) gun.data.ai.lawful = true;
    transitBeat(gun, live, now, w.beatEnds[1], 'the_countersign:gun_beat');

    // The crew: two cutters on beats astride the lane, one a side, guns cold.
    const crewSpecs = [-1, 1].map((side, i) => ({
      archetype: 'customs_cutter', level: 2, role: 'crew', factionId: CREW_FACTION, team: 2,
      context: 'civilian', passive: true,
      pos: at(side * COUNTERSIGN.crewBeatHalfWu * 0.6, side * COUNTERSIGN.crewSideWu),
      hullFrac: 0.7,
      scanLabel: 'CHECKPOINT CREW — ON THE BEAT, GUNS COLD',
    }));
    d.spawnShips(live, crewSpecs);
    const crews = d.entsOf(live, 'crew');
    if (crews.length < 2) return d.abort(live, 'no_cast');
    w.crewGen = {};
    for (const crew of crews) {
      w.crewIds.push(crew.id);
      w.crewGen[crew.id] = occupantGenerationOf(crew);
      const side = dist(crew.pos, at(0, COUNTERSIGN.crewSideWu)) < dist(crew.pos, at(0, -COUNTERSIGN.crewSideWu)) ? 1 : -1;
      w.crewEnds[crew.id] = [
        at(-COUNTERSIGN.crewBeatHalfWu, side * COUNTERSIGN.crewSideWu),
        at(COUNTERSIGN.crewBeatHalfWu, side * COUNTERSIGN.crewSideWu),
      ];
      // Start each hull flying toward the far end of its own beat.
      const toward = dist(crew.pos, w.crewEnds[crew.id][0]) < dist(crew.pos, w.crewEnds[crew.id][1]) ? 1 : 0;
      w.crewEnd[crew.id] = toward;
      transitBeat(crew, live, now, w.crewEnds[crew.id][toward], 'the_countersign:crew_beat');
    }

    live.deadlineAt = now + COUNTERSIGN.windowS;
    live.phase = 'checkpoint';
    live.approach = { signal: 'checkpoint_gun_and_key', contacts: 1 + crews.length, t: now };
    d.say(live, 'alert',
      'COUNTERSIGN: a checkpoint gun on its beat between the pylons, two crew cutters astride the lane, and a countersign key riding loose beside its socket. The gun is safed and answers only to a keyed order. Latch the key and carry it on your line, and the same gun turns on its own crew. Cut the key loose and it safes itself again.',
      null, { primary: true, literal: true });
    startDamageWatch(d, live, state, w);
  },

  /** Hard sector departure (the director's depart seam, as weirAmbush's): the
   * checkpoint stands as the pilot leaves it — the authored 'left' receipt,
   * with the cut penalty only if the gun had already turned. */
  depart(d, live, state) {
    const w = live.data && live.data.countersign;
    if (!w || w.settled || live.phase === 'done') return;
    return settle(d, live, state, 'left');
  },

  event(d, live, state, name, payload) {
    const w = live.data && live.data.countersign;
    if (!w || w.settled || live.phase === 'done') return;
    // Kill attribution arrives on the squad ledger: only the gun's own kills
    // can clear a crew hull for the turned pay (tick checks crewKiller).
    if (name === 'squadKill' && payload && payload.role === 'crew'
      && w.crewIds.includes(payload.id)) {
      w.crewKiller[payload.id] = payload.killerId != null ? payload.killerId : null;
      return;
    }
    const player = d.player();
    if (name === 'tetherAttached') {
      if (!payload || payload.targetId !== w.keyId) return;
      if (!player || (payload.actorId !== player.id && payload.byPlayer !== true)) return;
      w.keyCarried = true;
      return;
    }
    if (name === 'tetherBroken') {
      if (!payload || payload.targetId !== w.keyId) return;
      if (player && payload.actorId != null && payload.actorId !== player.id && payload.byPlayer !== true) return;
      w.keyCarried = false;
    }
  },

  tick(d, live, state, now) {
    const w = live.data && live.data.countersign;
    if (!w || w.settled || live.phase === 'done') return;

    const gun = gunById(state, w);
    if (!alive(gun)) return settle(d, live, state, 'gun_lost');

    // The key body: gone while not carried ends the window of control for good.
    const key = keyById(state, w);
    const carried = keyCarried(state, w) && alive(key);
    if (!alive(key) && !carried) {
      if (w.flipped) safeGun(d, live, state, w, now, 'key_lost');
      return settle(d, live, state, 'key_lost');
    }

    // The flip, read off the live line every tick: carrying turns the gun, cutting
    // (or losing the line any other way) safes it. Both are world events at the gun.
    if (carried && !w.flipped) {
      let target = null;
      let bestD = Infinity;
      for (const id of w.crewIds) {
        const crew = crewById(state, w, id);
        if (!alive(crew)) continue;
        const dd = dist(gun.pos, crew.pos);
        if (dd < bestD) { bestD = dd; target = crew; }
      }
      if (target) turnGunOn(d, live, state, w, target, now);
    } else if (!carried && w.flipped) {
      // The turn happened and the key came off the line: the gun safes itself
      // in the world and the encounter resolves on its authored cut receipt —
      // it never idles to the deadline reported as merely left.
      safeGun(d, live, state, w, now, 'key_cut');
      return settle(d, live, state, 'cut_loose');
    }
    if (w.settled) return;

    // The turned gun works its target: volleys through the kernel while a crew hull
    // is in range, re-pointing at the nearest living crew hull when one dies.
    if (w.flipped && alive(gun)) {
      let target = crewById(state, w, w.gunTargetId);
      if (!alive(target)) {
        let bestD = Infinity;
        for (const id of w.crewIds) {
          const crew = crewById(state, w, id);
          if (!alive(crew)) continue;
          const dd = dist(gun.pos, crew.pos);
          if (dd < bestD) { bestD = dd; target = crew; }
        }
        if (target) retargetGun(d, live, state, w, gun, target, now);
      }
      if (alive(target) && dist(gun.pos, target.pos) <= COUNTERSIGN.gunRangeWu
        && (w.nextVolleyAt == null || now >= w.nextVolleyAt)) {
        fireVolley(d, live, state, w, gun, target, now);
        if (w.settled || live.phase === 'done') return;
      }
    }

    const crews = w.crewIds.map((id) => crewById(state, w, id));

    // TURNED only on crew killed by the gun while the key rides the line.
    // Only actual kills attributed to this gun qualify, including after the
    // killed hull has been removed or its entity id recycled.
    if (w.flipped && w.crewIds.length > 0
      && w.crewIds.every((id) => w.crewKiller[id] === w.gunId)) {
      return settle(d, live, state, 'turned');
    }
    // The crew all dead without the gun clearing them — shot down by the pilot
    // (key or no key), or a mix the gun only partly had a hand in: its own
    // outcome, no salvage wired.
    if (crews.length > 0 && crews.every((c) => !alive(c))) {
      return settle(d, live, state, 'crew_down');
    }

    // Beats: everybody on an ordinary job flies it. The gun beats between its
    // pylons while safed; each crew hull beats its own segment while it is not
    // running from the gun. Families re-issue only at a leg's end.
    if (!w.flipped && alive(gun)) {
      const end = w.beatEnds[w.gunEnd];
      if (dist(gun.pos, end) < 70) {
        w.gunEnd = 1 - w.gunEnd;
        transitBeat(gun, live, now, w.beatEnds[w.gunEnd], 'the_countersign:gun_beat');
      }
    }
    for (const crew of crews) {
      if (!alive(crew) || w.flipped) continue;
      if (dist(crew.pos, w.post) >= COUNTERSIGN.fleeWu) continue; // driven off: keeps running
      const idx = w.crewEnd[crew.id] || 0;
      const end = (w.crewEnds[crew.id] || [])[idx];
      if (end && dist(crew.pos, end) < 70) {
        const next = 1 - idx;
        w.crewEnd[crew.id] = next;
        transitBeat(crew, live, now, w.crewEnds[crew.id][next], 'the_countersign:crew_beat');
      }
    }

    if (now >= live.deadlineAt) return settle(d, live, state, 'left');
  },
});

export default defineEncounter(trigger, {
  shape: {
    situation: 'patrol',
    place: trigger.zoneTypes,
    twist: 'none',
    actor: 'customs_cutter',
  },
  factionId: CREW_FACTION,
  context: 'civilian',
  title: 'COUNTERSIGN',
  primaryLine: 'COUNTERSIGN: a checkpoint gun on its beat between the pylons, two crew cutters astride the lane, and a countersign key riding loose beside its socket. The gun is safed and answers only to a keyed order. Latch the key and carry it on your line, and the same gun turns on its own crew. Cut the key loose and it safes itself again.',
  telegraph: 'A safed checkpoint gun, its crew on beat beside it, and the key that turns it riding loose on the line side.',
  verbs: ['latch', 'tow'],
  deadlineS: COUNTERSIGN.windowS,
  receipts: {
    turned: 'TURNED — the key rode your line, the checkpoint gun fired on its own crew, and the post is clear. Salvage for the wrecked checkpoint is wired; the desk knows whose line countersigned it.',
    cut_loose: 'CUT LOOSE — the key came off your line and the gun safed itself. The crew saw the countersign once; they will remember it.',
    crew_down: 'CREW DOWN — the checkpoint crew was shot down with the gun never turned. The post stands empty around its safed gun.',
    gun_lost: 'GUN LOST — the checkpoint gun was wrecked under the registry. Its crew resume the beat around the wreck.',
    key_lost: 'KEY LOST — the countersign key is slag or gone, and the gun will answer nobody. The checkpoint keeps its post.',
    left: 'LEFT STANDING — the checkpoint gun keeps its beat and its crew keep theirs. The key waits by its socket for the next line that takes it.',
  },
});
