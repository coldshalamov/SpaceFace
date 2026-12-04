// The two Foundry Taps have the same static package. Their previous draw may
// cover detached preparation, but each new boundary still owes its own draw.
import { openingPreparedLeafKey } from './runtime/openingAdmissionPlanning.js';
import { authoredBoundaryPreparationSignature } from './runtime/sectorBoundaryLifecycle.js';
import { currentResidencyContextGeneration, geometryGpuResident } from './residencyManager.js';
import { detachPackageGeometry, detachedGeometryUploadPending } from './packageCpuDetach.js';
import { materialTextureFault } from './textureReadiness.js';

const proofsByRenderer = new WeakMap();

function scopeFor({ renderer, scene, state, record }) {
  const target = state?.render?.openingResourceContext?.();
  const gl = renderer.getContext?.();
  const pkg = record?.renderPackage;
  if (!target || !gl || !scene || gl.isContextLost?.() || pkg?.released || pkg?.evicted
      || typeof pkg?.onStale !== 'function' || !Array.isArray(record.primitives)) return null;
  const context = currentResidencyContextGeneration();
  return { target, gl, scene, record, settings: authoredBoundaryPreparationSignature(renderer, state, context) };
}

function sameScope(a, b) {
  return !!a && !!b && a.target === b.target && a.gl === b.gl && a.scene === b.scene
    && a.record === b.record && a.settings === b.settings;
}

function collectLeaves(root, { renderer, record }, settleCpuMirrors = false) {
  const leaves = [];
  let valid = true;
  root.traverseVisible((leaf) => {
    if (!valid) return;
    if (leaf.isLine || leaf.isPoints || leaf.isSprite || leaf.isInstancedMesh || leaf.isSkinnedMesh || leaf.isBatchedMesh) {
      valid = false;
      return;
    }
    if (!leaf.isMesh) return;
    const { geometry, material } = leaf;
    // The decoded package, and its current boundary lease, own every reused buffer.
    if (!material || Array.isArray(material) || !geometryGpuResident(geometry)
        || detachedGeometryUploadPending(geometry, renderer) || materialTextureFault(material, renderer)
        || !record.primitives.some(primitive => primitive.geometry === geometry && primitive.material === material)) {
      valid = false;
      return;
    }
    const props = renderer.properties?.get(material);
    const program = props?.currentProgram;
    if (props?.__version !== material.version || !program?.program
        || !renderer.info?.programs?.includes(program) || program.isReady?.() === false) {
      valid = false;
      return;
    }
    // A complete native draw proves this renderer's VBOs. Settle any eligible package
    // CPU mirror release before snapshotting its strict backing-array identities.
    if (settleCpuMirrors) detachPackageGeometry(geometry, renderer);
    const input = openingPreparedLeafKey(leaf);
    if (!input) { valid = false; return; }
    leaves.push({ geometry, material, input, program });
  });
  return valid && leaves.length ? leaves : null;
}

export function clearFoundryTapPreparation(renderer) {
  const proof = proofsByRenderer.get(renderer);
  if (!proof) return;
  proofsByRenderer.delete(renderer);
  proof.offStale();
  for (const resource of proof.resources) resource.removeEventListener('dispose', proof.retire);
}

export function foundryTapDrawComplete(root, receipt) {
  if (!receipt || receipt.ok === false || receipt.skipped || receipt.incomplete || receipt.contextLost
      || !receipt.nativeDrawObserved) return false;
  const ids = new Set(receipt.drawnLeafIds);
  let count = 0;
  let complete = true;
  root.traverseVisible((leaf) => {
    if (!leaf.isMesh) return;
    count++;
    if (!ids.has(leaf.uuid)) complete = false;
  });
  return count > 0 && complete;
}

export async function proveFoundryTapReuse(root, { isActive, touch, prepare, observe }) {
  if (!isActive()) return false;
  const draw = async () => {
    const receipt = await touch();
    observe(receipt);
    return isActive() && foundryTapDrawComplete(root, receipt);
  };
  if (await draw()) return true;
  if (!isActive()) return false;
  await prepare();
  return isActive() && await draw();
}

export function rememberFoundryTapPreparation(root, owner, receipt) {
  if (!foundryTapDrawComplete(root, receipt)) return false;
  const scope = scopeFor(owner);
  const leaves = scope && collectLeaves(root, owner, true);
  if (!leaves) return false;
  const { renderer, record } = owner;
  clearFoundryTapPreparation(renderer);
  const resources = new Set(leaves.flatMap(({ geometry, material }) => [geometry, material]));
  const proof = { scope, leaves, resources, retire: null, offStale: null };
  proof.retire = () => {
    if (proofsByRenderer.get(renderer) === proof) clearFoundryTapPreparation(renderer);
  };
  proof.offStale = record.renderPackage.onStale(proof.retire);
  proofsByRenderer.set(renderer, proof);
  for (const resource of resources) resource.addEventListener('dispose', proof.retire);
  return true;
}

export function hasFoundryTapPreparation(root, owner) {
  const proof = proofsByRenderer.get(owner.renderer);
  if (!proof || !sameScope(proof.scope, scopeFor(owner))) return false;
  const leaves = collectLeaves(root, owner);
  return leaves?.length === proof.leaves.length && leaves.every((leaf, i) => {
    const previous = proof.leaves[i];
    return leaf.geometry === previous.geometry && leaf.material === previous.material
      && leaf.input === previous.input && leaf.program === previous.program;
  });
}
