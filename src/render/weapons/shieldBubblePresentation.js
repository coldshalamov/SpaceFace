/**
 * Per-entity shield bubble presentation (flash decay + shell clock + visibility).
 *
 * Quiet flight still paid setShieldShellClock + Math.pow flash decay every syncEntityViews
 * pass for every ship with a shieldBubble, even while the bubble was not presentable
 * (flash cold, no contact, no collapse). Production quiet-latches that path; wakes on
 * shield value change, shield contact, or collapse. Soft-GPU fps not claimed.
 *
 * Picture contract ON: latched bubbles are already hidden; shell clock only matters while
 * presentable. The latch is the shipped path.
 */

import { setShieldShellClock } from './shieldShell.js';
import { SWARM_RANK_MAX, SWARM_RANK_SHIELD_ID, swarmRunRank } from '../../data/swarmRanks.js';
import { sampleShieldLoad, hasShieldContact, shieldStrikeRecord, SHIELD_CONTACT_EPSILON, SHIELD_HIT_SLOTS } from './shieldContacts.js';
import {
  clearShieldScarSeats, createShieldScarSeats, decayShieldScarSeats,
  findShieldScarSeat, noteShieldScarStrike,
} from './scarSeats.js';

/** Match renderer.js shouldPresentShieldBubble epsilon. */
export const SHIELD_BUBBLE_PRESENTATION_EPSILON = 0.015;

export function shouldPresentShieldBubble(shield, flash, hasContact = false, collapseTime = 0) {
  // FX-38 keeps the shipped contract: a broken shield retains no bubble in either lane
  // (test/shield-bubble-quiet-latch.test.mjs pins it). Bulk depletion is still recorded
  // as uFlash > 1 rupture for the pooled lane's restore read; local tears present
  // through their contact seat while charge remains.
  return Number(shield) > 0 && Boolean(hasContact);
}

/**
 * Re-online read ("shield feedback on contact" — the contact nobody could see).
 *
 * A shell that BREAKS gets the tear and a hit gets the bite, but the moment a broken shield came
 * BACK was deliberately silent: you learned your shield was up again by taking the next hit on
 * the hull. The DOWN -> UP transition is not passive bookkeeping — it is the shell powering back
 * on — so it now runs ONE soft re-knit sweep through the existing shell lattice: `uFlash` set
 * below the 1.0 rupture band and below a hit's 0.8 punch, so the welded seams charge and the
 * shell is briefly presentable again before the quiet latch takes it back. Still silent:
 * gradual mid-regeneration charging (0.1 -> 0.2 with no transition through zero) never shows a
 * ghost sphere, and a shell built cold with its shield already up (first sync) never pulses.
 */
export const SHIELD_REKNIT_FLASH = 0.62;

/**
 * Shield scar seats ("directional pressure, not generic glow").
 *
 * The pooled shell already draws each contact at its struck point, but four round-robin slots
 * decay in lockstep, so a hull held under one-sided fire never accumulates pressure anywhere —
 * every ring is equally bright, equally brief. Presentation now seats strikes the way hull scars
 * seat (scarSeats.js): a rising contact on a side reinforces that side's seat, the seat reheats
 * and creeps along the fire path, and slots landing in a hot seat are snapped toward the seat
 * point and held brighter while the seat is hot. The seated values are written back into the live
 * contact record the pooled lane uploads (its meta owner rewrites the derived record next frame
 * and this pass re-seats, so sim truth is never touched) and mirrored into the fallback lane's
 * uHit uniforms. Heat is a steady brightness/position cue, not motion: under reduced motion the
 * seat simply cools slower, holding a legible static scar while the shell clock stays frozen.
 */
export const SHIELD_SCAR_BOOST = 0.9;
export const SHIELD_SCAR_SEAT_DECAY_PER_S = 1.4;
export const SHIELD_SCAR_SEAT_DECAY_REDUCED_MOTION_PER_S = 0.55;

function shieldShellRadius(shieldBubble, entity) {
  const s = shieldBubble && shieldBubble.scale && Number.isFinite(shieldBubble.scale.x) ? shieldBubble.scale.x : 0;
  if (s > 0) return s;
  const r = entity && Number.isFinite(entity.radius) ? entity.radius : 0;
  return r > 0 ? r : 12;
}

/** The fallback lane's uHit vector values, resolved once per bubble (no per-frame lookups). */
function shieldHitValues(uniforms, userData) {
  let values = userData._sfShieldHitValues;
  if (values === undefined) {
    values = [
      uniforms.uHit0 && uniforms.uHit0.value,
      uniforms.uHit1 && uniforms.uHit1.value,
      uniforms.uHit2 && uniforms.uHit2.value,
      uniforms.uHit3 && uniforms.uHit3.value,
    ];
    userData._sfShieldHitValues = values;
  }
  return values;
}

function zeroShieldHitUniforms(uniforms, userData) {
  const values = shieldHitValues(uniforms, userData);
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    const v = values[i];
    if (v && typeof v.set === 'function') v.set(0, 0, 0, 0);
  }
}

/**
 * Ingest this frame's live contacts into the bubble's shield-seat book and seat them: fresh
 * strikes reinforce/create seats, contacts inside a hot seat snap toward the seat point and hold
 * brighter. Runs only on the awake path (the quiet latch returns before it), reads the live
 * record without allocating, and allocates the book exactly once per bubble on its first hit.
 */
function syncOccupant(entity, data, uniforms) {
  const generation = entity.occupantGeneration;
  if (generation == null || generation === data._shieldGeneration) return;
  if (data._shieldGeneration != null) {
    if (data._sfShieldScarSeats) clearShieldScarSeats(data._sfShieldScarSeats);
    zeroShieldHitUniforms(uniforms, data);
    data._sfScarContact = data._sampleRecord = data._tear = null;
    data._prevShield = null;
    data._collapseTimer = 0;
    data._sfShieldQuietLatched = data._reknit = false;
    if (uniforms.uFlash) uniforms.uFlash.value = 0;
  }
  data._shieldGeneration = generation;
  shieldStrikeRecord(entity.id, generation);
}

// Refract the latest absorbed hit into thinner, slower fronts. The sparse flag
// (16) suppresses duplicate cracks. Only the display copy borrows empty slots,
// so even four simultaneous impacts keep their original seats and heat.
function seatShieldEchoes(record, data, values, rank) {
  const hit = record.latest;
  if (!hit?.live || !(hit.absorbed > 0) || hit.low || hit.broken || hit.sparse) return;
  const dirs = record.dirs;
  const src = record.meta.indexOf(hit) * 4;
  const x = dirs[src], y = dirs[src + 1], z = dirs[src + 2];
  const length = Math.hypot(x, y, z);
  const spread = length - (hit.overload ? 5 : 1);
  const blend = Math.min(1, (spread - 0.06) * 6, (1 - spread) * 5);
  if (!(blend > 0)) return;
  const w = dirs[src + 3];
  let remaining = w;
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    if (record.meta[i].live) continue;
    const inner = remaining < w;
    const echo = w * (inner ? 0.21 : 0.11 + rank * 0.07) * blend;
    if (echo <= SHIELD_CONTACT_EPSILON) break;
    if (!inner) {
      record.echoDirs = data._sfEchoDirs ||= new Float32Array(dirs.length);
      record.echoDirs.set(dirs);
    }
    const out = record.echoDirs, o = i * 4;
    const scale = (17 + spread * (inner ? 0.35 : 0.68)) / length;
    out[o] = x * scale; out[o + 1] = y * scale; out[o + 2] = z * scale;
    out[o + 3] = echo;
    values[i]?.set?.(out[o], out[o + 1], out[o + 2], echo);
    remaining -= echo;
    if (inner || rank < SWARM_RANK_MAX) break;
  }
  if (remaining < w) {
    record.echoDirs[src + 3] = remaining;
    values[src / 4]?.set?.(x, y, z, remaining);
  }
}

export function syncShieldScarSeats(entity, shieldBubble, dt, motionReduce, playerRun = null) {
  const uniforms = shieldBubble.material && shieldBubble.material.uniforms;
  if (!entity || entity.id == null || !uniforms) return;
  const userData = shieldBubble.userData || (shieldBubble.userData = {});
  syncOccupant(entity, userData, uniforms);
  const record = shieldStrikeRecord(entity.id, entity.occupantGeneration);
  const live = record?.dirs;
  if (!live || !(entity.shield > 0 || uniforms.uFlash?.value > 1)) {
    if (userData._sfShieldScarSeats) clearShieldScarSeats(userData._sfShieldScarSeats);
    userData._sfScarContact = null;
    zeroShieldHitUniforms(uniforms, userData);
    return;
  }
  const same = userData._sfScarContact === record;
  if (same && userData._sfScarRevision === record.revision) return;
  const previous = same ? userData._sfScarCursor : 0;
  userData._sfScarContact = record;
  userData._sfScarRevision = record.revision;
  userData._sfScarCursor = record.serial;
  record.seated = true;
  record.echoDirs = null;
  if (playerRun?.kind === 'survival' && record.serial !== previous) {
    record.shieldRank = Math.min(SWARM_RANK_MAX, swarmRunRank(playerRun, SWARM_RANK_SHIELD_ID));
  }
  const hitValues = shieldHitValues(uniforms, userData);
  let book = userData._sfShieldScarSeats;
  if (!book) {
    book = createShieldScarSeats();
    userData._sfShieldScarSeats = book;
  }
  decayShieldScarSeats(book, dt, motionReduce === true
    ? SHIELD_SCAR_SEAT_DECAY_REDUCED_MOTION_PER_S
    : SHIELD_SCAR_SEAT_DECAY_PER_S);
  const radius = shieldShellRadius(shieldBubble, entity);
  const boundKey = shieldBubble.uuid || 'shieldBubble';
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    const slot = record.meta[i];
    if (slot.recovering) slot.sampleAge = slot.age;
    const o = i * 4;
    const w = live[o + 3];
    if (!(w > SHIELD_CONTACT_EPSILON)) {
      const stale = hitValues[i];
      if (stale && typeof stale.set === 'function') stale.set(0, 0, 0, 0);
      continue;
    }
    const len = Math.hypot(live[o], live[o + 1], live[o + 2]);
    if (!(len > 1e-4)) continue;
    const dx = live[o] / len; const dy = live[o + 1] / len; const dz = live[o + 2] / len;
    const fresh = slot.serial > previous;
    const px = dx * radius; const py = dy * radius; const pz = dz * radius;
    if (fresh) noteShieldScarStrike(book, entity.id, boundKey, px, py, pz, radius);
    let seatedW = w;
    let sx = dx; let sy = dy; let sz = dz;
    const seatIndex = findShieldScarSeat(book, entity.id, boundKey, px, py, pz);
    if (seatIndex >= 0) {
      const seat = book[seatIndex];
      const heat = seat.heat;
      if (heat > 0 && !slot.broken && !slot.low) {
        seatedW = Math.min(1, w * (1 + SHIELD_SCAR_BOOST * heat));
        live[o + 3] = seatedW;
        const seatLen = Math.hypot(seat.localX, seat.localY, seat.localZ);
        if (seatLen > 1e-4) {
          const pull = 0.45 * heat;
          let bx = dx + (seat.localX / seatLen) * pull;
          let by = dy + (seat.localY / seatLen) * pull;
          let bz = dz + (seat.localZ / seatLen) * pull;
          const blen = Math.hypot(bx, by, bz) || 1;
          bx = bx / blen; by = by / blen; bz = bz / blen;
          sx = bx; sy = by; sz = bz;
          live[o] = sx * len; live[o + 1] = sy * len; live[o + 2] = sz * len;
        }
      }
    }
    const v = hitValues[i];
    if (v && typeof v.set === 'function') v.set(sx * len, sy * len, sz * len, seatedW);
  }
  if (record.shieldRank && playerRun?.kind === 'survival' && !motionReduce && entity.shield > 0) {
    seatShieldEchoes(record, userData, hitValues, record.shieldRank);
  }
}

/** Pure transition decision: the flash a DOWN -> UP shield transition earns, else 0. */
export function shieldReknitFlashForTransition(previousShield, shield) {
  // An unknown previous sample (null/undefined/non-number) is not "was down" — it is "no
  // history", so it cannot claim a re-online and fails closed to 0.
  const prev = typeof previousShield === 'number' ? previousShield : NaN;
  const next = typeof shield === 'number' ? shield : NaN;
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return 0;
  return prev <= 0 && next > 0 ? SHIELD_REKNIT_FLASH : 0;
}

/**
 * Update one entity's fallback shieldBubble mesh presentation.
 * Returns true when the quiet latch skipped the heavy path this call.
 */
export function updateEntityShieldBubblePresentation(entity, shieldBubble, now, simTime, motionReduce = false, frameDt = null, playerRun = null) {
  if (!entity || !shieldBubble || !shieldBubble.material || !shieldBubble.material.uniforms) {
    return false;
  }
  const userData = shieldBubble.userData || (shieldBubble.userData = {});

  syncOccupant(entity, userData, shieldBubble.material.uniforms);
  if (userData._sfShieldQuietLatched) {
    if (
      entity.shield === userData._prevShield
      && (userData._collapseTimer || 0) <= 0
      && !hasShieldContact(entity.id)
    ) {
      return true;
    }
    userData._sfShieldQuietLatched = false;
  }

  const uniforms = shieldBubble.material.uniforms;
  const previousShield = userData._prevShield != null ? userData._prevShield : entity.shield;
  const previousFlashTime = userData._prevFlashT != null ? userData._prevFlashT : now;
  // The caller may hand the time-effects-scaled frame delta (renderer.js presFrameDt): under a hard
  // freeze it is 0, which holds uFlash still instead of decaying on the wall clock.
  const dt = frameDt != null
    ? Math.min(0.1, Math.max(0, frameDt))
    : Math.min(0.1, Math.max(0.001, now - previousFlashTime));
  userData._prevFlashT = now;

  setShieldShellClock(shieldBubble.material, simTime, motionReduce === true);

  const up = entity.shield > 0;
  let flash = 0;

  if (userData._collapseTimer == null) userData._collapseTimer = 0;

  const fresh = sampleShieldLoad(entity, userData, previousShield);
  if (up) {
    const reknit = shieldReknitFlashForTransition(previousShield, entity.shield);
    if (reknit > 0 && uniforms.uFlash.value < reknit) {
      uniforms.uFlash.value = reknit;
      userData._reknit = true;
    } else if (reknit > 0) {
      // FX-38: a stale collapse flash (2.4) is not a hotter in-flight read once the
      // shield is back up; the one restore accent takes the channel on the transition.
      uniforms.uFlash.value = reknit;
      userData._reknit = true;
    }
    if (fresh && userData._reknit) {
      uniforms.uFlash.value = 0;
      userData._reknit = false;
    }
    // Mid-regeneration charging stays silent: the bubble belongs to impact/collapse/re-online
    // response, not passive shield bookkeeping, so a healthy regenerating ship shows no ghost sphere.
    uniforms.uFlash.value *= Math.pow(0.05, dt);
    flash = uniforms.uFlash.value;
    userData._collapseTimer = 0;
  } else {
    if (previousShield > 0) {
      userData._reknit = false;
      userData._collapseTimer = 0.32;
      uniforms.uFlash.value = 2.4;
    }
    if (userData._collapseTimer > 0) {
      userData._collapseTimer -= dt;
      uniforms.uFlash.value *= Math.pow(0.1, dt);
      flash = uniforms.uFlash.value;
    } else uniforms.uFlash.value = 0;
  }
  userData._prevShield = entity.shield;

  // Seat this frame's contacts before visibility/latch reads: the pooled lane uploads the live
  // record after this pass, so the cluster it draws is the seated one.
  syncShieldScarSeats(entity, shieldBubble, dt, motionReduce === true, playerRun);

  const visible = shouldPresentShieldBubble(
    entity.shield,
    flash,
    hasShieldContact(entity.id),
    userData._collapseTimer,
  );
  if (shieldBubble.visible !== visible) shieldBubble.visible = visible;

  if (
    !visible
    && flash <= SHIELD_BUBBLE_PRESENTATION_EPSILON
    && (userData._collapseTimer || 0) <= 0
    && !hasShieldContact(entity.id)
  ) {
    userData._sfShieldQuietLatched = true;
    // Cold and quiet: retire the seats so the next engagement clusters from scratch, and keep the
    // unchanged-frame latch path free of seat work entirely.
    if (userData._sfShieldScarSeats) clearShieldScarSeats(userData._sfShieldScarSeats);
    userData._sfScarContact = null;
  }

  return false;
}

/** Swarm-only shell. A full-radius disk covers the ship on every contact. */
export function swarmCombatShieldRadius(entityRadius) {
  const r = Number(entityRadius);
  const body = Number.isFinite(r) && r > 0 ? r : 2;
  return Math.max(1.5, body * 0.42);
}
