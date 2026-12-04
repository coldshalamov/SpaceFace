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

function noteTapDiagnostic(diagnostic, reason, detail = {}) {
  if (diagnostic && !diagnostic.reason) Object.assign(diagnostic, { reason }, detail);
}

const TAP_INPUT_FIELDS = ['context', 'program', 'geometry', 'index', 'attributes', 'morphs', 'material', 'instances'];
function preparedInputDivergence(before, after) {
  if (before === after) return null;
  const beforeParts = String(before || '').split(';');
  const afterParts = String(after || '').split(';');
  for (let i = 0; i < Math.max(beforeParts.length, afterParts.length); i++) {
    const previous = beforeParts[i] ?? '';
    const current = afterParts[i] ?? '';
    if (previous === current) continue;
    let at = 0;
    while (at < Math.min(previous.length, current.length) && previous[at] === current[at]) at++;
    return {
      field: TAP_INPUT_FIELDS[i] || `field-${i}`,
      character: at,
      before: previous.slice(Math.max(0, at - 48), at + 144),
      after: current.slice(Math.max(0, at - 48), at + 144),
      beforeLength: previous.length,
      afterLength: current.length,
    };
  }
  return { field: 'length', beforeLength: String(before || '').length, afterLength: String(after || '').length };
}

function collectLeaves(root, { renderer, record }, programs = null, diagnostic = null) {
  const leaves = [];
  let valid = true;
  root.traverseVisible((leaf) => {
    if (!valid) return;
    if (leaf.isLine || leaf.isPoints || leaf.isSprite || leaf.isInstancedMesh || leaf.isSkinnedMesh || leaf.isBatchedMesh) {
      noteTapDiagnostic(diagnostic, 'unsupported-leaf-type', { leaf: leaf.name || leaf.type });
      valid = false;
      return;
    }
    if (!leaf.isMesh) return;
    const { geometry, material } = leaf;
    // The decoded package, and its current boundary lease, own every reused buffer.
    if (!material || Array.isArray(material) || !geometryGpuResident(geometry)
        || detachedGeometryUploadPending(geometry, renderer) || materialTextureFault(material, renderer)
        || !record.primitives.some(primitive => primitive.geometry === geometry && primitive.material === material)) {
      noteTapDiagnostic(diagnostic, 'package-leaf-invalid', {
        leaf: leaf.name || leaf.type,
        material: !material ? 'missing' : Array.isArray(material) ? 'array' : 'direct',
        geometryGpuResident: geometryGpuResident(geometry),
        detachedUploadPending: detachedGeometryUploadPending(geometry, renderer),
        textureFault: materialTextureFault(material, renderer)?.reason ?? null,
        packagePrimitive: record.primitives.some(primitive => primitive.geometry === geometry && primitive.material === material),
      });
      valid = false;
      return;
    }
    const input = openingPreparedLeafKey(leaf);
    if (!input) {
      noteTapDiagnostic(diagnostic, 'missing-prepared-input', { leaf: leaf.name || leaf.type });
      valid = false;
      return;
    }
    const proof = programs?.leaves.get(leaf.uuid)?.get(null);
    if (programs && (proof?.geometry !== geometry || proof.material !== material
        || proof.input !== input || !programStillOwned(renderer, material, proof))) {
      noteTapDiagnostic(diagnostic, 'remembered-leaf-mismatch', {
        leaf: leaf.name || leaf.type,
        geometrySame: proof?.geometry === geometry,
        materialSame: proof?.material === material,
        inputSame: proof?.input === input,
        programOwned: !!proof && programStillOwned(renderer, material, proof),
        inputDivergence: proof ? preparedInputDivergence(proof.input, input) : null,
      });
      valid = false;
      return;
    }
    leaves.push({ leaf, uuid: leaf.uuid, geometry, material, input, program: proof?.program, handle: proof?.handle });
  });
  if (!valid || leaves.length === 0) {
    if (valid && leaves.length === 0) noteTapDiagnostic(diagnostic, 'no-valid-leaves');
    return null;
  }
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

export function foundryTapPreparationFor(root, owner, diagnostic = null) {
  const proof = proofsByRenderer.get(owner.renderer);
  if (!proof) {
    noteTapDiagnostic(diagnostic, 'no-remembered-proof');
    return null;
  }
  const scope = scopeFor(owner);
  if (!sameScope(proof.scope, scope)) {
    noteTapDiagnostic(diagnostic, 'scope-mismatch', {
      targetSame: proof.scope.target === scope?.target,
      glSame: proof.scope.gl === scope?.gl,
      sceneSame: proof.scope.scene === scope?.scene,
      recordSame: proof.scope.record === scope?.record,
      settingsSame: proof.scope.settings === scope?.settings,
    });
    return null;
  }
  const leaves = collectLeaves(root, owner, null, diagnostic);
  if (!leaves) return null;
  if (leaves.length !== proof.leaves.length) {
    noteTapDiagnostic(diagnostic, 'leaf-count-mismatch', { leaves: leaves.length, proofLeaves: proof.leaves.length });
    return null;
  }
  const programs = new Map();
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    const previous = proof.leaves[i];
    if (leaf.geometry !== previous.geometry || leaf.material !== previous.material || leaf.input !== previous.input
        || !programStillOwned(owner.renderer, leaf.material, previous)) {
      noteTapDiagnostic(diagnostic, 'proof-leaf-mismatch', {
        leaf: leaf.leaf?.name || leaf.leaf?.type || leaf.uuid,
        geometrySame: leaf.geometry === previous.geometry,
        materialSame: leaf.material === previous.material,
        inputSame: leaf.input === previous.input,
        programOwned: programStillOwned(owner.renderer, leaf.material, previous),
        inputDivergence: preparedInputDivergence(previous.input, leaf.input),
      });
      return null;
    }
    programs.set(leaf.uuid, new Map([[null, previous]]));
  }
  return { target: proof.target, scene: proof.scope.scene, leaves: programs };
}
