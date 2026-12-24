// The owner and the presentation mirror share these calculations. Only the owner installs simulation commands.
import { COLS, ROWS } from './drillFieldModel.js';
import { cargoUnitVolume, slotFitFor, unitsPerSlotFor } from './cargoHold.js';
import { fillSlots } from '../data/cargoSlots.js';

export const TILE = 40;

const DRILL_DPS = 8;

export const GAS_TELL_RADIUS = 2;

export const DRILL_ENERGY_MAX = 100;

export const DRILL_ENERGY_RECOVERY = 28;

export const DRILL_ENERGY_RESUME = 24;

export const DRILL_HEAT_COOLING = 36;

/** Overheat clears at this head temperature. Shared by recovery and the commitment copy. */
export const DRILL_HEAT_RESUME = 10;

export const SCAN_RADIUS = 5;

export const SCAN_COOLDOWN_S = 6;

export const SCAN_ACTIVE_S = 0.9;

// Surgical drive cadence (PQ-130.02 — design law §4 + §11.7, playfield §5 item 9).
// The rig is a heavy machine you place, not a cursor you nudge, and the drill clock owns the whole
// cadence — browser key auto-repeat is never the movement clock:
//   • a press seats exactly ONE cell and stamps MOVE_HOLD_DELAY_S, so a hold shorter than the
//     delay can never produce a second cell (law §11.7);
//   • a hold that outlasts the delay cruises, still one cell per beat, at MOVE_CRUISE_INTERVAL_S —
//     inside the authored 0.22–0.28 s/cell band a person can steer down a tunnel;
//   • a press against rock lands a bore bite instead (BORE_BITE_S), never a silent no-op.
// The 0.06 s rocket this replaces is illegal by name in ASTEROID_WORKS_PLAYFIELD.md §3, and so is
// a merely slower rocket: the tap/hold split below is the law, not the number.
export const MOVE_HOLD_DELAY_S = 0.14;

export const MOVE_CRUISE_INTERVAL_S = 0.22;

export const MOVE_COOLDOWN_BASE = MOVE_CRUISE_INTERVAL_S;

export const MOVE_COOLDOWN_CARGO = 0.03;

// The run-up (overhaul 05 §3.2). The first cells of a drive keep the deliberate beat above: that is
// what makes a tap one cell and lets a pilot stop on the cell they meant. A straight run down a
// tunnel that is ALREADY OPEN then picks up speed, a little each cell, to twice the starting pace.
// Only open tunnel accelerates. Rock is still cut at the bit's rate, a turn starts the run again,
// and so does letting go — so the commute back through your own workings is quick and placing
// the rig next to a face is exactly as careful as before.
export const MOVE_SPRINT_INTERVAL_S = 0.12;

export const MOVE_RUNUP_STEP_S = 0.03;

// A tap against rock is a bite you can see: BORE_BITE_S of bore work delivered in one lump instead
// of a 1/60 s nibble. It is LOOKAHEAD, not a bonus — the bite pre-pays the next BORE_BITE_S of
// grind (d.boreDebt), so holding still cuts exactly one second of rock per second and a mashed key
// is strictly slower than an honest hold rather than faster. Without that, the bite would be free
// work stacked on top of continuous drilling and tapping would become the optimal way to mine.
// The bit then stays visibly seated in the bitten cell for BORE_BITE_HOLD_S, because presentation
// reads the crack stage off avatar.isDrilling / avatar.drillTarget and by then the key is already up.
export const BORE_BITE_S = 0.18;

export const BORE_BITE_HOLD_S = 0.45;

// Bore charges — controlled demolition as the rig's third verb (bore, build, blast). A charge is
// a paid, planted, FUSED cut: the board quotes the whole 3×3 verdict before the credit leaves the
// wallet, and the fuse buys exactly enough drill-clock time to step out of the pattern. It is
// deliberately cruder than the bore — it banks a fraction of each vein it eats (the rubble keeps
// the rest), cooks off every gas pocket in the pattern at once, and backblasts a rig still
// standing in the cut. What it buys is nine cells at once: hall-carving for machine rooms, and a
// priced answer to rock that is legal but slow.
export const CHARGE_FUSE_S = 1.4;

export const CHARGE_REARM_S = 1.6;

export const CHARGE_COST_CR = 180;

export const CHARGE_YIELD_FRACTION = 0.6;

export const CHARGE_BACKBLAST_PCT = 10;

export const CHARGE_BLAST_RADIUS = 1;

export const CHARGE_SHAPE_LEN = 5;

export const CHARGE_SEISMIC_RADIUS = 2;

// One armed verb, four payloads. Cost is the credit price when the press has no stock on the
// rock; the preview reports which purse pays. `harms` marks a payload whose pattern can still
// bite the rig — venting and seismic shots are safe to stand next to.
export const CHARGE_PAYLOADS = {
  blast:   { label: 'Blast charge',   cost: CHARGE_COST_CR, harms: true,  fuse: CHARGE_FUSE_S },
  shape:   { label: 'Shaped charge',  cost: 120,            harms: true,  fuse: CHARGE_FUSE_S },
  vent:    { label: 'Venting charge', cost: 90,             harms: false, fuse: 0.9 },
  seismic: { label: 'Seismic charge', cost: 140,            harms: false, fuse: 1.1 },
};

export const CHARGE_PAYLOAD_ORDER = ['blast', 'shape', 'vent', 'seismic'];

export function veinUnits(tile) {
  return Math.max(0, Math.floor(Number(tile.yieldU) || 0));
}

export function offeredVeinUnits(units, budget) {
  return Math.min(units, Number.isFinite(budget) ? Math.max(0, Math.floor(budget)) : Infinity);
}

export function holdFit(state, ore) {
  // Slot law (CARGO-BUILD-1): the hold admits a vein only while its ore can claim stacks.
  return slotFitFor(state, ore);
}

/** Explicit material resistance. Higher values mine slower and consume more rig power. */
export function materialHardness(tile) {
  if (!tile || tile.type === 'empty') return 0;
  if (Number.isFinite(tile.hardness)) return Math.max(0.35, tile.hardness);
  if (tile.type === 'gas') return 0.5;
  if (tile.type === 'dirt') return 0.75;
  if (tile.type === 'vein') return 1.15;
  return 1.45;
}

/** Read-only extraction receipt used by the HUD and deterministic checks. */
export function extractionTelemetry(tile, baseDps = DRILL_DPS) {
  const hardness = materialHardness(tile);
  if (!tile || tile.type === 'empty' || hardness <= 0) {
    return { hardness: 0, progress: 1, effectiveDps: 0, remainingS: 0, energyPerS: 0, heatPerS: 0 };
  }
  const effectiveDps = Math.max(0, Number(baseDps) || 0) / hardness;
  const maxHp = Math.max(0.001, Number(tile.maxHp) || Number(tile.hp) || 1);
  const hp = Math.max(0, Number(tile.hp) || 0);
  const ice = tile.ore === 'cmdty_gem_diamond' || tile.ore === 'cmdty_ice_water';
  return {
    hardness,
    progress: Math.max(0, Math.min(1, 1 - hp / maxHp)),
    effectiveDps,
    remainingS: effectiveDps > 0 ? hp / effectiveDps : Infinity,
    energyPerS: 12 + hardness * 12,
    heatPerS: (17 + hardness * 7) * (ice ? 0.55 : 1),
  };
}

export function drillWorkWindow(d, telemetry) {
  return {
    energyS: telemetry.energyPerS > 0 ? Math.max(0, d.drillEnergy) / telemetry.energyPerS : Infinity,
    heatS: telemetry.heatPerS > 0 ? Math.max(0, 100 - d.drillTemp) / telemetry.heatPerS : Infinity,
  };
}

export const drillReadMethods = {
  // The pattern the charge would touch, clipped to the field, every cell carrying its verdict —
  // the permanent consequence previewed at decision time (design law), not a surprise on the far
  // side of the fuse. `ok`/`reason` is also the plant gate, so the quote can never lie.
  chargePreview() {
    const d = this.state.drill;
    if (!d || !d.active) return { ok: false, reason: 'inactive', anchor: null, cells: [] };
    const anchor = this.chargeAnchor();
    const payload = CHARGE_PAYLOADS[d.chargePayload] ? d.chargePayload : 'blast';
    const def = CHARGE_PAYLOADS[payload];
    const tier = this.getDrillTier();
    const credits = Number(this.state.player && this.state.player.credits) || 0;
    const stock = this.chargeStockCount();
    const cost = stock > 0 ? 0 : def.cost;
    const cells = [];
    const yields = {};
    const spill = {};
    let willBreak = 0, gasCount = 0, ventCount = 0, softenCount = 0, tierBlocked = 0, structureBlocked = 0;
    // A blast debits the rock budget per vein it eats, so the quote must drain the same shadow:
    // pricing every vein off the full pool over-promises what the detonation can pay.
    let quoteBudget = Number.isFinite(d.rockBudget) ? d.rockBudget : Number.POSITIVE_INFINITY;
    // …and the hold drains the same way in the same order: settleBlastYield banks only what
    // addCargo takes, so the quote walks the bag cell for cell and splits banked ore from ore
    // the blast loses to a full hold. The shadow is addCargo's own slot fill — the same
    // fillSlots pass on a cloned slot list — so partial-stack headroom and per-commodity
    // stack sizes quote exactly what the real blast banks (Codex round-4 keeps its promise).
    const quoteHold = this.state.player && this.state.player.cargo;
    const quoteUncapped = !quoteHold;
    const quoteSlots = quoteUncapped || !Array.isArray(quoteHold.slots)
      ? null : quoteHold.slots.map((s) => ({ ...s }));
    const quoteCap = quoteUncapped ? Number.POSITIVE_INFINITY : (Number(quoteHold.capVolume) || 0);
    let quoteUsed = quoteUncapped ? 0 : (Number(quoteHold.usedVolume) || 0);
    for (const { col, row } of this._chargePattern(anchor, payload)) {
      const tile = d.field[col] && d.field[col][row];
      // Machine housing is stamped on HOLLOW cells — check the stamp first, or the empty
      // test below swallows every machine in the cut.
      if (tile && tile.structure) {
        structureBlocked++;
        cells.push({ col, row, type: tile.type, verdict: 'structure' });
        continue;
      }
      if (!tile || tile.type === 'empty') {
        cells.push({ col, row, type: 'empty', verdict: 'void' });
        continue;
      }
      if (payload === 'vent') {
        // Venting charge: pockets open into seams, every other cell is simply passed over.
        if (tile.type === 'gas') {
          ventCount++;
          gasCount++;
          cells.push({ col, row, type: 'gas', verdict: 'vent' });
        } else {
          cells.push({ col, row, type: tile.type, verdict: 'spare', ore: tile.ore || null });
        }
        continue;
      }
      if (payload === 'seismic') {
        softenCount++;
        cells.push({ col, row, type: tile.type, verdict: 'soften', ore: tile.ore || null, fault: !!tile.fault, rich: !!tile.rich });
        continue;
      }
      if ((tile.tierReq || 1) > tier) {
        tierBlocked++;
        cells.push({ col, row, type: tile.type, verdict: 'tier', ore: tile.ore || null, tierReq: tile.tierReq });
        continue;
      }
      const verdict = tile.type === 'gas' ? 'gas' : 'break';
      if (verdict === 'gas') gasCount++;
      willBreak++;
      cells.push({ col, row, type: tile.type, verdict, ore: tile.ore || null, fault: !!tile.fault, rich: !!tile.rich });
      if (tile.type === 'vein' && tile.ore) {
        const take = this._blastYieldQuote(d, tile.yieldU, quoteBudget);
        if (take > 0) {
          let banked;
          if (quoteUncapped) banked = take;
          else if (quoteSlots) {
            banked = fillSlots(quoteSlots, quoteHold.slotCount || 0, tile.ore, take,
              unitsPerSlotFor(this.state, tile.ore));
          } else {
            // A hold record without slots (pre-pack restore): the old volume shadow.
            const volPerU = this._blastQuoteVolPerUnit(tile.ore);
            banked = volPerU === 0 ? take
              : (!Number.isFinite(quoteCap - quoteUsed) ? 0
                : Math.max(0, Math.min(take, Math.floor((quoteCap - quoteUsed) / volPerU))));
            if (Number.isFinite(quoteCap)) quoteUsed += banked * volPerU;
          }
          if (banked > 0) yields[tile.ore] = (yields[tile.ore] || 0) + banked;
          const lost = take - banked;
          if (lost > 0) spill[tile.ore] = (spill[tile.ore] || 0) + lost;
        }
        // settleBlastYield debits the whole avail, not merely the banked fraction — mirror that.
        const avail = Math.min(Math.max(0, Math.floor(Number(tile.yieldU) || 0)), Math.floor(quoteBudget));
        if (Number.isFinite(quoteBudget)) quoteBudget = Math.max(0, quoteBudget - avail);
      }
    }
    const inBounds = !!(anchor && anchor.col >= 0 && anchor.col < COLS && anchor.row >= 0 && anchor.row < ROWS);
    let reason = null;
    if (!inBounds) reason = 'range';
    else if (d.charge) reason = 'armed';
    else if (d.chargeCooldown > 0) reason = 'cooldown';
    else if (payload === 'vent' ? ventCount === 0 : payload === 'seismic' ? softenCount === 0 : willBreak === 0) {
      // 'empty' is only honest when the cut really is hollow — name the real blocker instead:
      // solids a vent cannot sip ('nogas'), or breakable rock the head cannot crack ('tier').
      if (payload === 'vent') reason = cells.some((c) => c.verdict === 'spare') ? 'nogas' : 'empty';
      else if (payload !== 'seismic' && tierBlocked > 0) reason = 'tier';
      else reason = 'empty';
    }
    else if (stock === 0 && credits < cost) reason = 'credits';
    // Danger = the rig's square inside or beside the kill pattern. Vent/seismic never hurt.
    const selfDanger = def.harms && cells.some((c) => Math.abs(c.col - d.avatar.col) <= 1
      && Math.abs(c.row - d.avatar.row) <= 1);
    return {
      ok: reason === null,
      reason,
      anchor,
      payload,
      payloadLabel: def.label,
      cost,
      fromStock: stock > 0,
      stock,
      cells,
      breakCount: willBreak,
      gasCount,
      ventCount,
      softenCount,
      tierBlocked,
      // Housing inside the cut survives the blast — the bracket names it, the charge still seats.
      structureSurvives: structureBlocked,
      yields,
      spill,
      selfDanger,
    };
  },
  getDrillTier() {
    const player = this.state.entities.get(this.state.playerId);
    const beam = player ? (player.data?.miningBeam || this.state.player.miningBeam) : null;
    if (!beam) return 1;
    if (beam.tierId === 'beam_industrial') return 4;
    if (beam.tierId === 'beam_mk3') return 3;
    if (beam.tierId === 'beam_mk2') return 2;
    return 1; // beam_mk1
  },
  getDrillDPS() {
    const player = this.state.entities.get(this.state.playerId);
    const beam = player ? (player.data?.miningBeam || this.state.player.miningBeam) : null;
    // Scale minigame dps with player's beam dps
    return beam ? (beam.dps || 18) : 18;
  },
  getTargetTelemetry(col, row) {
    const d = this.state.drill;
    if (!d || col < 0 || col >= COLS || row < 0 || row >= ROWS) return null;
    const tile = d.field[col][row];
    const telemetry = extractionTelemetry(tile, this.getDrillDPS());
    const { energyS, heatS } = drillWorkWindow(d, telemetry);
    const stop = d.overheated || (heatS <= energyS && heatS < telemetry.remainingS) ? 'heat'
      : d.energyDepleted || energyS < telemetry.remainingS ? 'energy' : null;
    let cut = null;
    if (tile?.type === 'vein' && tile.ore) {
      const units = veinUnits(tile);
      const offer = offeredVeinUnits(units, d.rockBudget);
      const bank = Math.min(offer, holdFit(this.state, tile.ore));
      const kept = bank < offer ? units - bank : 0;
      cut = { bank, kept, spent: units - bank - kept };
    }
    return { tile, ...telemetry, stop, cut };
  },
  // Is a tile's hazard "revealed" (its tell visible) given the current cleared tiles? Gas tiles
  // show a faint discoloration when within GAS_TELL_RADIUS of a cleared tile, so an alert player
  // sees the danger before drilling into it. This is the legibility law (V2 §3) in miniature.
  isHazardRevealed(col, row) {
    const d = this.state.drill;
    if (!d) return false;
    for (let dc = -GAS_TELL_RADIUS; dc <= GAS_TELL_RADIUS; dc++) {
      for (let dr = -GAS_TELL_RADIUS; dr <= GAS_TELL_RADIUS; dr++) {
        const c = col + dc, r = row + dr;
        if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
        if (d.field[c][r].type === 'empty') return true;
      }
    }
    return false;
  },
  // THE PRESENTATION VISIBILITY GATE — AND IT IS OPEN (design law §2.3, PQ-130.04).
  //
  // "No fog of war. Every cell's material is visible from the first frame. The strategy lives in
  // tunnel geometry, not information hiding. Deep exotics are visible even when your drill can't
  // reach them yet — visible aspiration is the upgrade advertisement."
  //
  // This query has exactly one job: telling presentation whether it may name a cell. Every caller
  // is a drawer or a readout (the works renderer, the cursor readout the screen shell feeds the
  // inspector, and the legacy 2D painter's context line), so opening it here removes fog everywhere
  // at once and cannot touch a sim value: no yield, hardness, tier gate, hazard, rock budget or
  // save field reads it, and none of them ever did.
  //
  // What stays untouched above: pulseScan() still sweeps SCAN_RADIUS and still writes
  // `tile.surveyed`. The pulse is now a cosmetic assay ping (law §2.3 permits exactly that) and its
  // marks remain the session record the drive checks assert against — it simply no longer decides
  // what a person is allowed to see.
  isTileSurveyed(col, row) {
    const d = this.state.drill;
    if (!d || col < 0 || col >= COLS || row < 0 || row >= ROWS) return false;
    return true;
  },
  // ---------- bore charges: the demolition verb ----------
  //
  // Where the charge would sit: the pointer's pick when it names a face the boom can reach,
  // otherwise the cell the auger already faces. Either way the rig's own square is inside the
  // quoted cut — stand in it when the fuse ends and the blast takes the rig too.
  chargeAnchor() {
    const d = this.state.drill;
    if (!d || !d.avatar) return null;
    const aim = d.chargeAim;
    if (aim && Number.isFinite(aim.col) && Number.isFinite(aim.row)
        && Math.abs(aim.col - d.avatar.col) <= 1 && Math.abs(aim.row - d.avatar.row) <= 1
        && (aim.col !== d.avatar.col || aim.row !== d.avatar.row)) {
      return { col: aim.col, row: aim.row };
    }
    const dv = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[d.avatar.faceDir || 'down'] || [0, 1];
    return { col: d.avatar.col + dv[0], row: d.avatar.row + dv[1] };
  },
  // Stock lives on the asteroid — charges a press fabricates stay on this rock between visits.
  chargeStockCount() {
    const d = this.state.drill;
    const ent = d && this.state.entities && this.state.entities.get && this.state.entities.get(d.asteroidId);
    const entStock = ent && ent.data ? Number(ent.data.chargeStock) : NaN;
    if (Number.isFinite(entStock)) return Math.max(0, Math.floor(entStock));
    return d ? Math.max(0, Math.floor(Number(d.chargeStock) || 0)) : 0;
  },
  // The cells a payload touches. `shape` runs away from the rig along the anchor direction —
  // plant on a face, bore a corridor. Everything else centers on the anchor.
  _chargePattern(anchor, payload) {
    if (!anchor) return [];
    const d = this.state.drill;
    const cells = [];
    const push = (col, row) => {
      if (col >= 0 && col < COLS && row >= 0 && row < ROWS) cells.push({ col, row });
    };
    if (payload === 'shape') {
      const av = (d && d.avatar) || { col: anchor.col, row: anchor.row };
      let dx = Math.sign(anchor.col - av.col);
      let dy = Math.sign(anchor.row - av.row);
      if (dx !== 0 && dy !== 0) { if (Math.abs(anchor.col - av.col) >= Math.abs(anchor.row - av.row)) dy = 0; else dx = 0; }
      if (dx === 0 && dy === 0) dy = 1;
      for (let i = 0; i < CHARGE_SHAPE_LEN; i++) push(anchor.col + dx * i, anchor.row + dy * i);
      return cells;
    }
    const radius = payload === 'seismic' ? CHARGE_SEISMIC_RADIUS : CHARGE_BLAST_RADIUS;
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) push(anchor.col + dc, anchor.row + dr);
    }
    return cells;
  },
  // What a blasted vein would bank against `budget` — the quote the board shows before the
  // credit moves. Callers pass the session budget, or a shadow of it already drained by the
  // veins the same cut would eat first.
  _blastYieldQuote(d, yieldU, budget = Number.isFinite(d.rockBudget) ? d.rockBudget : Infinity) {
    const avail = offeredVeinUnits(Math.max(0, Math.floor(Number(yieldU) || 0)), budget);
    return avail > 0 ? Math.max(1, Math.floor(avail * CHARGE_YIELD_FRACTION)) : 0;
  },
  // The addCargo volume floor for one ore line — resolved through cargo's own commodity
  // resolution (cargoUnitVolume shares defOf + volumePerUnit with addCargo), so fractional
  // volumes quote exactly what the hold accepts.
  _blastQuoteVolPerUnit(commodityId) {
    return cargoUnitVolume(this.state, commodityId);
  },
};

export function drillReadView(state) {
  return Object.assign(Object.create(drillReadMethods), { state });
}

export const DRILL_CONST = {
  COLS,
  ROWS,
  TILE,
  MOVE_HOLD_DELAY_S,
  MOVE_CRUISE_INTERVAL_S,
  MOVE_COOLDOWN_BASE,
  MOVE_COOLDOWN_CARGO,
  MOVE_SPRINT_INTERVAL_S,
  MOVE_RUNUP_STEP_S,
  BORE_BITE_S,
  BORE_BITE_HOLD_S,
  SCAN_RADIUS,
  SCAN_COOLDOWN_S,
  SCAN_ACTIVE_S,
  DRILL_ENERGY_MAX,
  DRILL_ENERGY_RECOVERY,
  DRILL_ENERGY_RESUME,
  DRILL_HEAT_COOLING,
  DRILL_HEAT_RESUME,
  GAS_TELL_RADIUS,
  CHARGE_FUSE_S,
  CHARGE_REARM_S,
  CHARGE_COST_CR,
  CHARGE_YIELD_FRACTION,
  CHARGE_BACKBLAST_PCT,
  CHARGE_BLAST_RADIUS,
  CHARGE_SHAPE_LEN,
  CHARGE_SEISMIC_RADIUS,
  CHARGE_PAYLOADS,
  CHARGE_PAYLOAD_ORDER,
};
