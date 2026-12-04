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

function programStillOwned(renderer, material, { program, handle }) {
  const props = renderer.properties?.get(material);
  if (!handle || program?.program !== handle || props?.__version !== material.version
      || !renderer.info?.programs?.includes(program) || renderer.__sfExactProgramInvalid?.(program)
      || program.isReady?.() !== true) return false;
  // Three can switch currentProgram between passes while still retaining this exact binding.
  for (const key of program.cacheKeys || [program.cacheKey]) {
    if (props.programs?.get(key) === program) return true;
  }
  return false;
}

function collectLeaves(root, { renderer, record }, programs = null) {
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
    const input = openingPreparedLeafKey(leaf);
    if (!input) { valid = false; return; }
    const proof = programs?.leaves.get(leaf.uuid)?.get(null);
    if (programs && (proof?.geometry !== geometry || proof.material !== material
        || proof.input !== input || !programStillOwned(renderer, material, proof))) {
      valid = false;
      return;
    }
    leaves.push({ leaf, uuid: leaf.uuid, geometry, material, input, program: proof?.program, handle: proof?.handle });
  });
  if (!valid || leaves.length === 0) return null;
  if (!programs) return leaves;
  // Certify each draw before settling shared CPU mirrors. A geometry can belong to multiple leaves.
  for (const { geometry } of leaves) detachPackageGeometry(geometry, renderer);
  return leaves.map(({ leaf, ...entry }) => ({ ...entry, input: openingPreparedLeafKey(leaf) }));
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

export async function proveFoundryTapReuse(root, { isActive, touch, prepare, observe, requiredPrograms, onReused }) {
  if (!isActive()) return false;
  const draw = async (required) => {
    const receipt = await touch(required);
    observe(receipt);
    return isActive() && foundryTapDrawComplete(root, receipt)
      && (!required || receipt.reusedExactPrograms === true);
  };
  if (await draw(requiredPrograms)) {
    onReused?.();
    return true;
  }
  if (!isActive()) return false;
  await prepare();
  return isActive() && await draw();
}

export function rememberFoundryTapPreparation(root, owner, receipt) {
  if (!foundryTapDrawComplete(root, receipt)) return false;
  const scope = scopeFor(owner);
  const programs = receipt.exactPrograms;
  if (!scope || programs?.scene !== scope.scene) return false;
  const leaves = collectLeaves(root, owner, programs);
  if (!leaves) return false;
  const { renderer, record } = owner;
  clearFoundryTapPreparation(renderer);
  const resources = new Set(leaves.flatMap(({ geometry, material }) => [geometry, material]));
  const proof = { scope, target: programs.target, leaves, resources, retire: null, offStale: null };
  proof.retire = () => {
    if (proofsByRenderer.get(renderer) === proof) clearFoundryTapPreparation(renderer);
  };
  proof.offStale = record.renderPackage.onStale(proof.retire);
  proofsByRenderer.set(renderer, proof);
  for (const resource of resources) resource.addEventListener('dispose', proof.retire);
  return true;
}

export function foundryTapPreparationFor(root, owner) {
  const proof = proofsByRenderer.get(owner.renderer);
  if (!proof || !sameScope(proof.scope, scopeFor(owner))) return null;
  const leaves = collectLeaves(root, owner);
  if (leaves?.length !== proof.leaves.length) return null;
  const programs = new Map();
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    const previous = proof.leaves[i];
    if (leaf.geometry !== previous.geometry || leaf.material !== previous.material || leaf.input !== previous.input
        || !programStillOwned(owner.renderer, leaf.material, previous)) return null;
    programs.set(leaf.uuid, new Map([[null, previous]]));
  }
  return { target: proof.target, scene: proof.scope.scene, leaves: programs };
}
