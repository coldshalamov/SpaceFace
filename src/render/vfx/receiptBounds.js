import { Box3 } from 'three';

// Three's Box3.expandByObject updates the current node before reading it,
// then recurses through this.expandByObject. Only ancestors are missing.
// A skinned mesh can read a bone farther down the tree or on a sibling,
// so resolve the complete rig before the first such read, once per receipt.
export class ReceiptBounds extends Box3 {
  setFromObject(root, precise = false) {
    root.parent?.updateWorldMatrix(true, false);
    this.pendingRig = root;
    try {
      return super.setFromObject(root, precise);
    } finally {
      this.pendingRig = null;
    }
  }

  expandByObject(node, precise = false) {
    if (node.isSkinnedMesh && this.pendingRig) {
      this.pendingRig.updateWorldMatrix(false, true);
      this.pendingRig = null;
    }
    return super.expandByObject(node, precise);
  }
}
