import * as THREE from 'three';
import { createLineWinchHead, DECK_DRUM_RADIUS, lineWinchPart, LINE_DECK, markLineDrum, PAD_BEARINGS, turnLineDrum } from './lineWinch.js';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { createAsyncAdmission } from './asyncAdmission.js';
import { readLineVisualProfile } from './lineVisualProfile.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { worldNowFor } from './worldFrame.js';

export const LINE_HARDWARE_PARTS = Object.freeze(['swivel','anchor']);
const DEFAULT_SEAT = [-.18,.14,1];

export function lineHardwarePart(record, name, materials, sharedMaterials = null) {
  const root = new THREE.Group(); root.name = name;
  for (const primitive of record?.primitives || []) {
    if (/^LOD[1-9]/i.test(primitive.name || '')) continue;
    const source = Array.isArray(primitive.material) ? primitive.material : [primitive.material];
    const owned = source.map(material => {
      let clone = sharedMaterials?.get(material);
      if (!clone) {
        clone = cloneMaterialPreservingShaderHooks(material);
        if (record.seated) {
          clone.name = clone.isMeshBasicMaterial ? 'Capstan eye' : 'Capstan steel';
          clone.userData.fixedWinchFinish = !clone.isMeshBasicMaterial;
        }
        materials.push(clone);
        sharedMaterials?.set(material, clone);
      }
      return clone;
    });
    const mesh = new THREE.Mesh(primitive.geometry, Array.isArray(primitive.material) ? owned : owned[0]);
    mesh.name = primitive.name || name;
    primitive.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = false; mesh.receiveShadow = true;
    root.add(mesh);
  }
  if (record.seated) return root;
  root.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(root), size = new THREE.Vector3(), center = new THREE.Vector3();
  bounds.getSize(size); bounds.getCenter(center);
  const span = Math.max(size.x, size.y, size.z) || 1;
  for (const mesh of root.children) mesh.position.sub(center);
  root.scale.setScalar(1 / span);
  return root;
}

/** A single player-owned visual rig. Leases and pending admissions die with this owner. */
export function createLineHardware(state, options = {}) {
  const admission = createAsyncAdmission({ label: 'line-class-hardware', timeoutMs: 120000 });
  let seat, lens, head, pilot, deckDrum, idleGain = 1, pulseGain = 1;
  const hullDrums = [];   // { node, radius } of each drum the hull itself is modelled with, in hull space
  const materials = [], sharedMaterials = new Map(), scratch = {}, classColor = new THREE.Color();
  // G19-01: the class-up moment. The new colour reads in immediately; a 0.6 s bright pulse
  // marks the crossing itself on the winch and pads (the rope re-reads its width on its own frame).
  const white = new THREE.Color(0xffffff), pulseColor = new THREE.Color();
  let disposed = false, parent = null, attached = false, lastClass = 0, lastHeadKey = null, pulseStart = -1;
  const simNow = () => Number.isFinite(state && worldNowFor(state)) ? worldNowFor(state)
    : (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
  const root = new THREE.Group(); root.name = 'LineClassHardware'; root.visible = false;
  const headMount = new THREE.Group();
  root.add(headMount);
  const load = options.loadPart || lineWinchPart;
  const padMounts = load === lineWinchPart ? null : PAD_BEARINGS.map((bearing, i) => {
    const group = new THREE.Group();
    group.name = `LineAnchorPad_${i}`;
    group.rotation.y = bearing;
    root.add(group);
    return group;
  });
  const ready = (async () => {
    try {
      if (!padMounts) head = createLineWinchHead();
      const records = await admission.wait(head ? [head] : Promise.all(LINE_HARDWARE_PARTS.map(load)));
      admission.assertActive();
      if (!records[0] || (padMounts && !records[1])) return false;
      headMount.add(lineHardwarePart(records[0], 'LineWinchHead', materials, sharedMaterials));
      if (padMounts) {
        for (const mount of padMounts) mount.add(lineHardwarePart(records[1], mount.name + '_plate', materials, sharedMaterials));
      }
      lens = materials.find(m => m.isMeshBasicMaterial);
      deckDrum = headMount.getObjectByName('Line drum');
      if (deckDrum) markLineDrum(deckDrum, DECK_DRUM_RADIUS, 1, 'y');
      // The real renderer's residency and compile lanes own admission before this rig is revealed.
      // Without an owner gate, a deadline-expired residency pass keeps occupying the shared
      // serial queue and residency batch chain it was queued on, parking every later admission
      // behind work nobody is still waiting for. Let the deadline retire the pass at the next
      // submission boundary; in-flight units still settle through the queue first.
      if (typeof state?.render?.prepareAuthoredGpuResidency === 'function') {
        await admission.wait(state.render.prepareAuthoredGpuResidency(root, {
          isActive: () => !disposed && !admission.signal.aborted,
        }));
      }
      if (typeof state?.render?.compileObjectPipelines === 'function') {
        await admission.wait(state.render.compileObjectPipelines(root, { debugBy: 'line-class-hardware', signal: admission.signal }));
      }
      admission.assertActive(); attached = true; return true;
    } catch (error) {
      if (!disposed) console.warn('[lineHardware] authored hardware admission failed', error?.message || error);
      return false;
    } finally { admission.finish(); }
  })();
  return {
    root, ready,
    // The far end of the pilot's drawn line, in hull space and world units. The
    // swivel aims from its own seat. A remote bridle must never turn it.
    followLine(x, z, load) {
      if (!root.visible) return;
      const dx = x - root.position.x * parent.scale.x, dz = z;
      if (!(dx*dx+dz*dz > 1e-6)) return;
      root.rotation.y = -Math.atan2(dz,dx);
      if (lens) lens.color.copy(pulseColor).multiplyScalar(idleGain + pulseGain * (.86 + Math.min(1,load)*2.9));
    },
    /** World units of the pilot's Rope that have just run out, negative when wound in. */
    payLine(length) {
      if (!parent || !length) return;
      // The hull is drawn at its radius. Its live scale also carries flinches and arrivals.
      const wound = length / pilot.radius;
      if (deckDrum) turnLineDrum(deckDrum, wound / (DECK_DRUM_RADIUS * headMount.scale.x));
      for (const { node, radius } of hullDrums) turnLineDrum(node, wound / radius);
    },
    update(player) {
      if (disposed) return false;
      const shipRoot = player?.alive !== false && (player?.view?.root || player?.mesh);
      // ShipKit keeps the pose boundary unscaled; its canonical hull child owns radius,
      // banking and pitch. Mount in that normalized hull space with the authored fittings.
      const target = shipRoot && (shipRoot.userData?.hull || shipRoot);
      if (!target || !attached) { root.visible = false; return false; }
      if (parent !== target) {
        root.removeFromParent();
        hullDrums.length = 0;
        target.traverse(node => {
          if (!node.userData.lineDrum) return;
          let radius = node.userData.lineDrum.radius;
          for (let o = node; o !== target; o = o.parent) radius *= o.scale.x;
          hullDrums.push({ node, radius });
        });
        target.add(root); parent = target;
      }
      pilot = player;
      readLineVisualProfile(state, scratch);
      root.visible = true;
      const next = LINE_DECK[player?.data?.defId] || DEFAULT_SEAT;
      if (next !== seat || lastClass !== scratch.classIndex) {
        seat = next;
        root.position.set(seat[0],seat[1],0);
        // Keep a wide end-game drum clear of the engine bells on light hulls.
        const span = seat[2] * (.25 + (scratch.headScale - .25) * .42);
        headMount.scale.set(span,span*.86,span);
        if (padMounts) {
          for (let i = 0; i < padMounts.length; i++) {
            padMounts[i].visible = i < scratch.padCount;
            padMounts[i].scale.copy(headMount.scale);
          }
        } else if (lastClass !== scratch.classIndex) {
          head.eye.setDrawRange(0, head.pupilIndexCount + scratch.padCount * head.padIndexCount);
        }
      }
      if (!scratch.active) root.rotation.y = 0;
      const headKey = scratch.headId ? `${scratch.headId}:${scratch.headMark || ''}` : '';
      if (lastClass !== scratch.classIndex || lastHeadKey !== headKey) {
        // A real class crossing (never the first attach) arms the bright pulse.
        if (lastClass >= 1 && lastClass !== scratch.classIndex) pulseStart = simNow();
        root.userData.lineClass = scratch.label;
        headMount.userData.winch = scratch.hardware.winch;
        // Row 500 — the rim mark shows on the hull part: a fitted §7.1 head tints the
        // head hardware's rim emissive by its provenance mark, falling back to the
        // head's authored colour, then the class colour.
        classColor.set(scratch.markColor ?? scratch.headColor ?? scratch.color);
        lastClass = scratch.classIndex; lastHeadKey = headKey;
      }
      // Only private cloned materials change; cached hull/part materials retain their authored finish.
      const pulse = pulseStart >= 0 ? Math.max(0, 1 - (simNow() - pulseStart) / 0.6) : 0;
      pulseGain = resolveVfxAccessibilityProfile(state?.settings).flashOpacityScale;
      pulseColor.copy(classColor).lerp(white, pulse * pulseGain * .85);
      idleGain = .81 + pulse * pulseGain * 3.5;
      if (lens) lens.color.copy(pulseColor).multiplyScalar(idleGain);
      for (const material of materials) {
        if (!material.emissive || material.userData.fixedWinchFinish) continue;
        material.emissive.copy(pulseColor);
        material.emissiveIntensity = .12 + pulse * pulseGain * 2.4;
      }
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true; admission.abort('line hardware disposed'); admission.finish();
      root.removeFromParent(); root.clear();
      head?.eye.dispose();
      for (const material of materials) material.dispose(); materials.length = 0;
      sharedMaterials.clear();
    },
  };
}
