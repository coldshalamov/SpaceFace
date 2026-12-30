// A domain differ whose page-side mirror can be checked leaf by leaf. Each time the differ signs a
// leaf, the live value's signature is kept; mismatches() re-signs the mirror and compares. Leaves
// waiting for their cadence are compared with what was last signed, so honest lag is no mismatch.
import { DOMAIN_MIRROR_KEYS, isCanonicalObject } from '../../src/sim/runtime/simFacade.js';
import { canonicalSignature, createDomainDiffer, expandDepthFor } from '../../src/sim/runtime/simReadModel.js';

const ABSENT = canonicalSignature(undefined);

export function createMirrorCheckedDiffer(mirror, options = {}) {
  const signatures = new WeakMap(); // differ node -> signature of the live value it last signed
  const differ = createDomainDiffer({ ...options,
    onLeafSigned: (node, value) => signatures.set(node, canonicalSignature(value)) });

  // The mirror's leaves, by the same expansion rules the differ applies to live state.
  function mirrorLeaves() {
    const leaves = new Map();
    const visit = (value, path, segs) => {
      if (isCanonicalObject(value) && segs.length - 1 < expandDepthFor(segs)) {
        for (const key of Object.keys(value)) visit(value[key], `${path}.${key}`, segs.concat(key));
      } else leaves.set(path, canonicalSignature(value));
    };
    for (const key of DOMAIN_MIRROR_KEYS) if (mirror.has(key)) visit(mirror.get(key), key, [key]);
    return leaves;
  }

  return {
    ...differ,
    signatureOf: path => signatures.get(differ.paths.get(path)),
    mismatches() {
      const leaves = mirrorLeaves(), found = [];
      for (const node of differ.paths.values()) {
        if (!node.leaf || !signatures.has(node)) continue;
        if (!leaves.has(node.path)) found.push({ kind: 'missing', path: node.path });
        else if (leaves.get(node.path) !== signatures.get(node)) found.push({ kind: 'different', path: node.path });
        leaves.delete(node.path);
      }
      // A mirrored undefined is how the differ reports an absent root: nothing is left behind.
      for (const [path, signature] of leaves) if (signature !== ABSENT) found.push({ kind: 'extra', path });
      return found;
    },
  };
}
