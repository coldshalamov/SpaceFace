// Unlike the painted sky these installations occupy world space. A sector owns
// its own handle so an old decode can never mount on a second visit to Ceres.
import { dedupError } from '../core/warnDedup.js';
import { backdropSuppressed } from './backdropSuppression.js';
import { CUT_SECTOR, prepareCeresCut, openCeresCut, createCeresCut, placeCeresCut, disposeCeresCut } from './ceresCut.js';
import { disposeHarbourUnderlay, syncHarbourUnderlay, updateHarbourUnderlay } from './harbourUnderlay.js';

export function mountSectorUnderlay(scene, id, state, attachScenery, backgroundPaint) {
  const harbour = syncHarbourUnderlay(scene, id, { state, frameOrigin: state?.world?.frameOrigin });
  const mining = scene && id === CUT_SECTOR && state?.run?.kind !== 'survival';
  if (!harbour && !mining) return null;
  const layer = { harbour, cut: null, disposed: false };
  if (mining) {
    prepareCeresCut(id)?.then(bytes => {
      if (!bytes || layer.disposed) return;
      const geo = openCeresCut(bytes);
      const paint = backgroundPaint({ vertexColors: true });
      layer.cut = createCeresCut(geo, paint, state?.world?.frameOrigin);
      // The player can enter a hangar between request and arrival.
      syncUnderlayVisibility(layer, state, backdropSuppressed());
      attachScenery(scene, layer.cut.mesh);
    }).catch(error => dedupError('ceres-cut.mount', '[background] Invalid Ceres mine', error));
  }
  syncUnderlayVisibility(layer, state, backdropSuppressed());
  return layer;
}

export function syncUnderlayVisibility(layer, state, hidden) {
  if (!layer) return;
  const open = !hidden && state?.run?.kind !== 'survival';
  if (layer.harbour) layer.harbour.group.visible = open;
  if (layer.cut) layer.cut.mesh.visible = open;
}

export function updateSectorUnderlay(layer, time, origin, camera) {
  if (layer.harbour?.group.visible) updateHarbourUnderlay(layer.harbour, time, origin, camera);
  if (layer.cut?.mesh.visible) placeCeresCut(layer.cut, origin);
}

export function disposeSectorUnderlay(layer) {
  if (!layer || layer.disposed) return;
  layer.disposed = true;
  disposeHarbourUnderlay(layer.harbour);
  disposeCeresCut(layer.cut);
}
