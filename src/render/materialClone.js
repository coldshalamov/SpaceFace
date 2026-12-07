// Material.copy() copies userData but not instance-assigned onBeforeCompile /
// customProgramCacheKey, so an authored shader patch would be dropped while its
// userData receipt survived — leaving a flag that lies and a cache key that no
// longer matches the source it was compiled from.
// Exported for the regression test that pins the clone contract.
import { canonicalizeInstalledSurfaceProgramKey } from './illustratedSurface.js';
import { cloneMaterialPreservingUserData } from './userDataClone.js';

// The one clone path for presentation graphs. userDataClone.js owns the userData projection that
// keeps a parked canvas texture from running a PNG encode inside Three's JSON deep-copy.
export {
  cloneMaterialPreservingUserData,
  cloneObjectPreservingUserData,
  clonePlainUserData,
  projectUserDataForClone,
  restoreProjectedUserData,
} from './userDataClone.js';

export function cloneMaterialPreservingShaderHooks(base) {
  const clone = cloneMaterialPreservingUserData(base);
  if (Object.hasOwn(base, 'onBeforeCompile')) clone.onBeforeCompile = base.onBeforeCompile;
  // The rim uniform is installed by the compile hook and filled per object at draw time.
  if (base.userData?.powerPlowRimInstalled && Object.hasOwn(base, 'onBeforeRender')) {
    clone.onBeforeRender = base.onBeforeRender;
  }
  if (Object.hasOwn(base, 'customProgramCacheKey')) clone.customProgramCacheKey = base.customProgramCacheKey;
  // A cloned shader material is already a finished live material even if the owner canonicalizes
  // its whole subtree later. Settle the stable family key here so late weapon/place batches do not
  // carry Three's raw onBeforeCompile source spelling for a program the warm compiled under the
  // canonical spelling.
  canonicalizeInstalledSurfaceProgramKey(clone);
  clone.needsUpdate = true;
  return clone;
}
