// Fitted, measured collision for the fifteen qualified canonical full-hulk releases.
// Pure cached models/specs only. aftermathWrecks remains the sole body-binding writer.
import { modelTruthRow, modelTruthProxyManifest, isModelTruthCensusLoaded } from './modelTruth.js';
import { packagedSkinFit } from './packagedSkinFit.js';
import { occupationalHulkQualification } from './occupationalWreckHulkFit.js';
import releases from './wholeShipReleases.json' with { type: 'json' };
import { canonicalWholeHulkDefId, wholeHulkVisualForEntity, hasWholeHulkGeometry,
  WRECK_HULK_COLLISION_PROFILE, MULE_SITE_COLLISION_PROFILE } from './wholeShipVisualIdentity.js';

// The census row is measured from the released file itself, so a republished hull keeps its fitted wreck.
const QUALIFIED_HULLS = new Set([
  'traffic:hauler', 'ship_atlas', 'ship_bastion', 'ship_colossus', 'ship_drifter',
  'ship_hawser', 'ship_hornet', 'ship_ironback', 'ship_kestrel', 'ship_leviathan',
  'ship_mule', 'ship_pelican', 'ship_ranger', 'ship_saucer', 'ship_warden',
  'ship_wasp',
]);
const MODELS = new Map(); // bounded by the fifteen qualified files

function freezeModel(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeModel(child);
    Object.freeze(value);
  }
  return value;
}

export function wreckHulkCollisionModel(entity) {
  if (!hasWholeHulkGeometry(entity) || !isModelTruthCensusLoaded()) return null;
  const selected = wholeHulkVisualForEntity(entity), file = selected?.file;
  const defId = canonicalWholeHulkDefId(file);
  if (!QUALIFIED_HULLS.has(defId)) return null;
  const row = modelTruthRow(defId);
  if (!row || row.url !== `assets/ships/release/parts/${file}`) return null;
  const occupational = defId === 'traffic:hauler'
    ? occupationalHulkQualification(file, releases[file], row) : null;
  if (defId === 'traffic:hauler' && !occupational) return null;
  const cached = MODELS.get(file);
  if (cached?.row === row) return cached.model;
  const measured = modelTruthProxyManifest(occupational?.proxyEntity || { type: 'ship', data: { defId } });
  const fit = measured && packagedSkinFit(row, measured);
  if (!fit) return null;
  const model = freezeModel({ file, defId, profile: WRECK_HULK_COLLISION_PROFILE,
    outline: fit.outline, centroid: fit.centroid,
    inertiaPerMassRadiusSquared: fit.inertiaPerMassRadiusSquared,
    manifest: { ...measured, id: `${WRECK_HULK_COLLISION_PROFILE}:${defId}`,
      referenceRadius: 'radius', primitives: fit.primitives, ...fit.geometry } });
  MODELS.set(file, { row, model });
  return model;
}

function ownedManifest(id) {
  return typeof id === 'string' && (id === MULE_SITE_COLLISION_PROFILE
    || [...QUALIFIED_HULLS].some(def => id === `${WRECK_HULK_COLLISION_PROFILE}:${def}`));
}

/** Return an owner-applicable body spec, never mutate the entity/marker here.
 * Intentional custom geometry and geometry opt-outs remain authoritative. */
export function wreckHulkBodyUpgrade(entity) {
  if (entity?.alive === false || entity?.collides === false || entity?.physicsBody === false) return null;
  const model = wreckHulkCollisionModel(entity), body = entity.physicsBody || {};
  if (!model || body.useMeasuredSkin === false || entity.data?.collisionProxy
    || body.shape && body.shape !== 'capsule' && body.shape !== 'compound'
    || body.shape === 'compound' && !ownedManifest(body.collisionProxyManifest?.id)
    || body.collisionProxyManifest && !ownedManifest(body.collisionProxyManifest.id)) return null;
  const radius = Number(entity.radius), mass = Number(body.mass ?? entity.mass);
  if (!(radius > 0) || !(mass > 0) || !Number.isFinite(radius) || !Number.isFinite(mass)
    || body.radius != null && body.radius !== radius) return null;
  const com = body.centerOfMass || {}, x = (Number(com.x) || 0) / radius, z = (Number(com.z) || 0) / radius;
  const moment = model.inertiaPerMassRadiusSquared - 2 * (x * model.centroid.x + z * model.centroid.z) + x*x + z*z;
  const inertiaY = mass * radius * radius * moment;
  if (!(inertiaY > 0) || !Number.isFinite(inertiaY)) return null;
  const unchanged = body.shape === 'compound' && body.mass === mass && body.inertiaY === inertiaY
    && body.collisionProxyManifest?.id === model.manifest.id
    && (body.collisionProxyManifest === model.manifest
      || JSON.stringify(body.collisionProxyManifest) === JSON.stringify(model.manifest));
  return { model, changed: !unchanged, physicsBody: unchanged ? body : {
    ...body, shape: 'compound', mass, inertiaY, radius,
    collisionProxyManifest: model.manifest,
    revision: Math.max(0, Math.trunc(Number(body.revision) || 0)) + 1,
  } };
}
