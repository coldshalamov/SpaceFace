import { Float32BufferAttribute, Vector3 } from 'three';
import { hash32 } from '../core/rng.js';

// Bake two quadrature shapes into the shared mesh once. Each animal then has
// its own phase and effort, with no vertex writes on the CPU during flight.
// All layers use the same field in model coordinates, including the eel's
// dorsal lights. For a shear x += f(z), the normal is (nx,ny,nz - f' * nx).
const waves = {
  wake_eel:      { along: 2, across: 0, start: 9, span: -29, sweep: 5.8, travel: 3.8 },
  void_carrier:  { along: 2, across: 0, start: -10, span: -21, sweep: 4.3, travel: 3.2 },
  black_sail:    { along: 0, across: 2, start: -14, span: 27, sweep: 5.5, travel: 1.8 },
};

function bindWave(mesh, field) {
  const g = mesh.geometry;
  if (!g.morphAttributes.position) {
    const { along, across, start, span, sweep, travel } = field;
    const { position, normal } = g.attributes;
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [];
    g.morphAttributes.normal = [];
    for (const offset of [0, Math.PI / 2]) {
      const xyz = new Float32Array(position.count * 3);
      const normals = new Float32Array(xyz.length);
      for (let i = 0; i < xyz.length; i += 3) {
        const raw = (position.array[i + along] - start) / span;
        const t = Math.min(1, Math.max(0, raw));
        const amount = t * t * (3 - 2 * t);
        const a = t * sweep + offset;
        xyz[i + across] = travel * amount * Math.cos(a);
        if (raw > 0 && raw < 1) {
          const slope = travel / span * (6 * t * (1 - t) * Math.cos(a) - amount * sweep * Math.sin(a));
          normals[i + along] = -slope * normal.array[i + across];
        }
      }
      g.morphAttributes.position.push(new Float32BufferAttribute(xyz, 3));
      g.morphAttributes.normal.push(new Float32BufferAttribute(normals, 3));
    }
    // The two signed targets can move opposite their stored direction.
    g.computeBoundingSphere();
    g.boundingSphere.radius += travel;
  }
  mesh.updateMorphTargets();
}

// Several organic parts were sculpted in body coordinates. Compensate
// rotation about the actual shoulder so a leg never orbits the carapace.
const sockets = {
  ac_leg: [5.8, -.6, 0], gb_leg: [6.2, -.5, 0], hl_arm: [4.2, -.45, 0],
  ab_spike: [11, 4, 0], mk_line: [0, 2, 1.8],
};
const rotated = new Vector3();
function swing(part, yaw, lift) {
  const { mesh, baseRot, pivot, seat } = part;
  mesh.rotation.set(baseRot.x, baseRot.y + yaw, baseRot.z + lift, 'YXZ');
  mesh.position.copy(seat).sub(rotated.copy(pivot).applyQuaternion(mesh.quaternion));
}

export function bindFaunaAnatomy(root, parts, species, entity) {
  const id = species.id;
  const phase = hash32(String(entity?.id ?? id)) * (Math.PI * 2 / 4294967296);
  const rate = Math.min(1.4, Math.max(.54, Math.sqrt(12 / (species.radius || 12)))) * (1 + .09 * Math.cos(phase));
  const weights = [];
  if (waves[id]) root.traverse(mesh => {
    if (!mesh.isMesh || (id === 'void_carrier' && mesh.name !== 'vc_streamers')) return;
    bindWave(mesh, waves[id]);
    weights.push(mesh.morphTargetInfluences);
  });
  const counts = new Map();
  for (const part of parts) {
    const { mesh, name } = part;
    part.ordinal = counts.get(name) || 0;
    counts.set(name, part.ordinal + 1);
    if (sockets[name]) {
      part.pivot = new Vector3(...sockets[name]).multiply(mesh.scale);
      part.seat = part.pivot.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
    }
    if (name === 'ns_dart') part.angle = Math.atan2(mesh.position.z / (3.8 + (part.ordinal + 1) % 3 * .85),
      mesh.position.x / (6.2 + part.ordinal % 3 * 1.35));
  }

  const wings = root.userData.rayWings;
  const pendulum = new Vector3();
  let last = 0, beat = phase;
  let previous;
  let defend = 0, flee = 0, feed = 0, alert = 0;
  return function pose(now, motion, still, held) {
    const dt = now - last;
    last = now;
    // A seek / cut or a direct still preview samples its destination. On
    // continuous frames preserve phase when the animal changes its effort.
    const cut = dt < 0 || dt > .5 || (dt === 0 && !held && motion !== previous);
    previous = motion;
    const blend = still || cut ? 1 : -Math.expm1(-dt * (motion === 'quiet' ? 7 : 16));
    defend += (Number(motion === 'defense') - defend) * blend;
    flee += (Number(motion === 'retreat') - flee) * blend;
    feed += (Number(motion === 'feeding') - feed) * blend;
    alert += (Number(motion === 'alarm') - alert) * blend;
    const effort = flee + .72 * defend + .36 * alert + .25 * feed;
    if (cut) beat = phase + now * rate * 2.45;
    else beat += dt * rate * (2.45 + 4.1 * effort);
    const move = still ? 0 : Math.min(1, Math.max(0, now * 3));
    const breath = Math.sin(now * rate * 1.52 + phase) * move;
    const stroke = Math.sin(beat) * move;
    const amount = move * (.52 + .48 * effort);
    for (const pair of weights) {
      pair[0] = amount ? Math.sin(beat) * amount : 0;
      pair[1] = amount ? Math.cos(beat) * amount : 0;
    }
    if (wings) {
      const flap = (.13 + effort * .18) * move * (Math.sin(beat) + .21 * Math.sin(beat * 2 - .6));
      wings[0].rotation.x = flap;
      wings[1].rotation.x = -flap;
    }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const { mesh, name, basePos, baseRot, baseScale, ordinal: n } = p;
      const pos = mesh.position, rot = mesh.rotation;
      if (id === 'casket_worm') {
        const segment = i === 6 ? -1 : i;
        const a = beat - segment * .74;
        const flex = (.52 + .82 * effort) * move;
        pos.x = basePos.x + flex * Math.sin(a);
        pos.y = basePos.y + .35 * flex * Math.cos(a);
        pos.z = basePos.z + .38 * flex * Math.sin(a - .9);
        rot.y = baseRot.y + .18 * flex * Math.cos(a);
      } else if (id === 'lantern_cyst' && i >= 2) {
        const curl = .14 * move * Math.sin(beat - i * 1.26);
        rot.x = baseRot.x - curl * basePos.z / 2.2;
        rot.z = baseRot.z + curl * basePos.x / 2.2;
      } else switch (name) {
        case 'ns_dart': {
          const a = p.angle + (still ? 0 : beat * .43 - phase * .43);
          const r = 1 - .23 * defend + .08 * breath;
          const rx = (6.2 + n % 3 * 1.35) * r, rz = (3.8 + (n + 1) % 3 * .85) * r;
          pos.set(rx * Math.cos(a), basePos.y + .7 * move * Math.sin(2 * a), rz * Math.sin(a));
          rot.y = Math.atan2(-rx * Math.sin(a), rz * Math.cos(a));
          break;
        }
        case 'br_quill':
          rot.x = baseRot.x - .35 * defend + .35 * flee - .13 * alert + .085 * move * Math.sin(beat - n * .31);
          rot.y = baseRot.y + (.03 + .12 * flee) * move * Math.sin(beat - n * .24);
          break;
        case 'ac_leg': case 'gb_leg': case 'hl_arm': case 'ab_spike': {
          const a = beat - (name === 'hl_arm' || name === 'ab_spike' ? n * 1.03 : n * Math.PI);
          swing(p, amount * .23 * Math.sin(a), .16 * defend - .18 * flee + amount * .31 * Math.max(0, Math.cos(a)));
          break;
        }
        case 'fm_jaw': {
          const bite = feed * (.5 + .5 * move * Math.sin(beat * 2 - n * .17));
          rot.set(.08 * breath - .25 * defend - .52 * bite + .12 * alert, baseRot.y, 0, 'YXZ');
          break;
        }
        case 'cb_clapper': rot.y = baseRot.y + .38 * stroke; break;
        case 'mk_line':
          swing(p, .19 * stroke, .13 * breath);
          pendulum.set(.7, -3.6, -6).applyQuaternion(mesh.quaternion).add(pos);
          break;
        case 'mk_cradle': case 'mk_knot': pos.copy(pendulum); break;
        case 'sm_juveniles': rot.y = baseRot.y + (still ? 0 : .32 * (beat - phase)); break;
        case 'sm_mandibles': mesh.scale.x = baseScale.x * (1 + .18 * alert + (.12 + .2 * feed) * stroke); break;
        case 'sm_spin': case 'ps_cord': rot.y = baseRot.y + .19 * stroke; break;
        case 'hl_maw': case 'sl_core': case 'bs_organ': case 'fm_throat':
          mesh.scale.y = baseScale.y * (1 + .13 * breath + .14 * feed * stroke);
          break;
      }
    }
    // A kelp link spans two physical endpoints. Even a small tilt or
    // change in scale on its parent would pull that cord off its anchor.
    if (root.userData.kelpLink) return 1;
    root.rotation.x = -.16 * defend + .08 * flee + .07 * alert - .08 * feed + .025 * breath;
    root.scale.set(1 - .06 * defend - .09 * flee + .013 * breath,
      1 + .05 * defend - .18 * flee + .036 * breath + .055 * feed * stroke,
      1 + .09 * defend + .04 * flee + .01 * breath);
    return 1 + .7 * defend - .4 * flee + .33 * alert + .2 * feed;
  };
}

