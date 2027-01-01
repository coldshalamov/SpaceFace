import * as THREE from 'three';
import { find, hourLean } from '../features/hour/lean.js';

function inscription(text, width) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const c = canvas.getContext('2d');
  c.fillStyle = '#392e26';
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = '#f4d7a9';
  c.font = 'bold 68px monospace';
  c.textAlign = 'center';
  c.fillText(text, 256, 70, 480);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 96 / 512));
  tag.material.map = map;
  tag.material.color.set(0xffffff);
  tag.rotation.x = -Math.PI / 2;
  return tag;
}

export function hourMarks(group) {
  const tags = new Map();
  const local = {};
  return {
    update(state, toLocal, t) {
      for (const tag of tags.values()) tag.visible = false;
      const h = state?.onboarding?.hour;
      if (!h) return null;
      function mark(role, text, width, lamp = false) {
        const body = find(state, role);
        if (!body || (lamp && !body.data.waiting)) return;
        if (!tags.has(role)) {
          tags.set(role, inscription(text, width));
          group.add(tags.get(role));
        }
        const tag = tags.get(role);
        toLocal(body.pos.x, body.pos.z, local);
        tag.position.set(local.x, body.radius, local.z + (lamp ? body.radius : 0));
        tag.visible = true;
      }
      mark('cab', 'M. VENN', 27);
      if (h.rack) {
        mark('plate0', 'The patch held.', 43);
        mark('plate1', 'We took two hits.', 43);
        mark('plate2', 'I jumped too late.', 43);
      }
      if (t % 1.5 < 0.65) mark('shuttle', '●     ●', 16, true);
      const target = hourLean(state);
      if (!target) return null;
      const lid = h.beat === 'meal' && find(state, 'casing');
      const k = lid ? 0.8 - Math.max(h.pulls / 3, h.eaten / 40) * 0.7 : 0;
      const from = lid ? lid.pos : target;
      toLocal(target.x + (from.x - target.x) * k, target.z + (from.z - target.z) * k, local);
      local.inside = !!lid;
      return local;
    },
    dispose() {
      for (const tag of tags.values()) {
        tag.geometry.dispose();
        tag.material.map.dispose();
        tag.material.dispose();
      }
    },
  };
}
