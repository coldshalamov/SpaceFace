// The saved Morrowlight bodies can be read without installing the simulation or berth controls.

// This module owns only these finite bodies and their berth controls. Flight, Rapier,
// the combat attachment service, the cargo writer and the save envelope remain authoritative.
export const TENDER_BODY_ID = 'pro:salvageTender:morrowlight';

export const TENDER_PHYSICAL = Object.freeze({
  owner: 'salvageTender', sectorId: 'sector_helios_prime', radius: 24, mass: 90,
  hullMax: 160, initialHull: 68, disabledHull: 24, serviceRange: 110,
  towRange: 150, secureSpeed: 8, rescueDistance: 60, rescueRadius: 55,
  awayShelterRange: 900, rackRange: 95,
});

export const CRATES = Object.freeze([
  Object.freeze({ key: 'initial', name: 'Morrowlight emergency locker', offset: [170, 80], scrap: 6, electronics: 3, fuel: 2 }),
  Object.freeze({ key: 'outer', name: 'Broken shift repair crate', offset: [650, -230], scrap: 10, electronics: 5, fuel: 3 }),
  Object.freeze({ key: 'deep', name: 'Old survey expedition chest', offset: [-1000, 480], scrap: 14, electronics: 7, fuel: 3 }),
]);

export const COMMODITIES = ['cmdty_scrap_metal', 'cmdty_salvage_electronics', 'cmdty_fuel_cells'];

const validSector = v => typeof v === 'string' && /^sector_[a-z0-9_]+$/.test(v);

export const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export const point = (p, fallback = { x: 0, z: 0 }) => ({ x: clamp(finite(p?.x, fallback.x), -1e8, 1e8), z: clamp(finite(p?.z, fallback.z), -1e8, 1e8) });

export const pose = (e, fallback) => ({ ...point(e?.pos || e, fallback), vx: clamp(finite(e?.vel?.x, finite(e?.vx)), -1e5, 1e5),
  vz: clamp(finite(e?.vel?.z, finite(e?.vz)), -1e5, 1e5), rot: finite(e?.rot), spin: clamp(finite(e?.angVel, finite(e?.spin)), -100, 100) });

const crateId = key => `pro:salvageTender:crate:${key}`;

export const manifest = (id, quantities) => ({ manifestId: `${id}:manifest`, ownerId: TENDER_BODY_ID,
  ownerName: 'Morrowlight', totalQty: quantities.reduce((a, b) => a + b, 0),
  lines: COMMODITIES.map((commodityId, i) => ({ commodityId, qty: quantities[i] })).filter(l => l.qty > 0) });

export function freshTenderPhysical({ sectorId = TENDER_PHYSICAL.sectorId, anchor = { x: 1090, z: 120 } } = {}) {
  const origin = point(anchor);
  return {
    schema: 1, sectorId: validSector(sectorId) ? sectorId : TENDER_PHYSICAL.sectorId,
    mode: 'secured', disabled: false, anchor: origin, rescueOrigin: { ...origin },
    rescueBerth: { x: origin.x + 110, z: origin.z }, rackId: null,
    tender: { id: TENDER_BODY_ID, spawned: false, status: 'present', hull: TENDER_PHYSICAL.initialHull,
      pose: { ...origin, vx: 0, vz: 0, rot: 0, spin: 0 } },
    recovery: CRATES.map(c => ({ id: crateId(c.key), key: c.key, name: c.name,
      spawned: false, status: 'loose', hull: 80,
      pose: { x: origin.x + c.offset[0], z: origin.z + c.offset[1], vx: 0, vz: 0, rot: 0, spin: 0 },
      manifest: manifest(crateId(c.key), [c.scrap, c.electronics, c.fuel]), rackAttachmentId: null,
    })),
  };
}

/** Detached and bounded save record. Missing crates in an existing save stay lost, never refill. */
export function normalizeTenderPhysical(raw) {
  if (!raw || typeof raw !== 'object' || raw.schema !== 1) return freshTenderPhysical();
  const out = freshTenderPhysical({ sectorId: raw.sectorId, anchor: raw.rescueOrigin || raw.anchor });
  out.anchor = point(raw.anchor, out.anchor);
  out.rescueOrigin = point(raw.rescueOrigin, out.rescueOrigin);
  out.rescueBerth = point(raw.rescueBerth, out.rescueBerth);
  out.mode = raw.mode === 'released' ? 'released' : 'secured';
  out.disabled = raw.disabled === true;
  const t = raw.tender;
  const validTenderRecord = t?.id === TENDER_BODY_ID && typeof t.spawned === 'boolean';
  out.tender.spawned = !validTenderRecord || t.spawned === true;
  out.tender.status = !validTenderRecord || t.status === 'missing' ? 'missing' : 'present';
  out.tender.pose = pose(t?.pose, out.tender.pose);
  out.tender.hull = clamp(finite(t?.hull, TENDER_PHYSICAL.initialHull), 1, TENDER_PHYSICAL.hullMax);
  if (out.tender.hull <= TENDER_PHYSICAL.disabledHull) out.disabled = true;
  const entries = Array.isArray(raw.recovery) ? raw.recovery : [];
  for (const record of out.recovery) {
    const matches = entries.filter(c => c?.id === record.id && c?.key === record.key);
    if (matches.length !== 1) { record.status = 'lost'; record.manifest = manifest(record.id, [0, 0, 0]); continue; }
    const c = matches[0], source = CRATES.find(x => x.key === record.key);
    record.spawned = c.spawned === true;
    record.status = ['loose', 'racked', 'empty', 'lost'].includes(c.status) ? c.status : 'lost';
    record.pose = pose(c.pose, record.pose);
    record.hull = clamp(finite(c.hull, 80), 0, 80);
    const limits = [source.scrap, source.electronics, source.fuel];
    const lines = Array.isArray(c.manifest?.lines) ? c.manifest.lines : [];
    const quantities = COMMODITIES.map((id, i) => {
      const matching = lines.filter(l => l?.commodityId === id);
      return matching.length === 1 ? clamp(Math.floor(finite(matching[0].qty)), 0, limits[i]) : 0;
    });
    record.manifest = manifest(record.id, quantities);
    if (!record.manifest.totalQty && record.status !== 'lost') record.status = 'empty';
    record.rackAttachmentId = typeof c.rackAttachmentId === 'string' && c.rackAttachmentId.length < 96 ? c.rackAttachmentId : null;
  }
  const racked = out.recovery.filter(c => c.status === 'racked' && c.id === raw.rackId);
  out.rackId = racked.length === 1 ? racked[0].id : null;
  for (const c of out.recovery) if (c.status === 'racked' && c.id !== out.rackId) {
    c.status = 'loose'; c.rackAttachmentId = null;
  }
  return out;
}
