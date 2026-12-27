import { Group, Mesh } from 'three';
import { hash32, mulberry32 } from '../../core/rng.js';
import { gunLensMaterial, gunSteelMaterial } from '../fittedGuns.js';
import { Surface } from '../machinedSurface.js';
import { worldNowFor } from '../worldFrame.js';

// Closed shards share one rigid batch. A strip of sheared metal turns
// edge-on as the pilot passes. Real lamp and shadow response on every
// cold face. Only hot cinders carry light of their own.
function shard(out, x, y, z, bearing, length, radius, tint, gain) {
  const dx = Math.cos(bearing), dz = Math.sin(bearing);
  const tip = [x-length*dx, y, z-length*dz];
  const top = [x+.4*length*dx, y+.75*radius, z+.4*length*dz];
  const torn = [x+.56*length*dx-radius*dz, y-.48*radius, z+.56*length*dz+radius*dx];
  const end = [x+length*dx+.6*radius*dz, y-.6*radius, z+length*dz-.6*radius*dx];
  out.face([tip,torn,top], tint, gain, [.06,.54,1]);
  out.face([tip,top,end], tint, gain, [.09,1,.83]);
  out.face([tip,end,torn], tint, gain, [.05,.63,.27]);
  out.face([top,torn,end], tint, gain, [1,.48,.79]);
}

function build(kind) {
  const surface = new Surface();
  const random = mulberry32(hash32('suspended-metal', kind));
  const hot = kind === 'burn';
  const count = hot ? 320 : 192;
  for (let i=0; i<count; ++i) {
    const t = random(), a = random()*Math.PI*2;
    if (kind === 'wreck') {
      // Confine the swarf to the open passage between the two galleries.
      const r = .066 + .12*t*t;
      shard(surface, (random()-.5)*486, (random()-.5)*52-6, (random()-.5)*104, a,
        r*1.24, r, i%5 ? 0xa0b1b3 : 0xb48257, .38+.42*random());
    } else {
      // Ashfall curls the embers around the travelling front. Sedna's
      // quiet survey field holds long silver splinters in aligned shoals.
      const angle = (i%11)*2.39996 + t*(hot ? .58 : .105) + .034*random();
      const r = .12 + .84*t;
      const size = hot ? .24 + .56*random() : .32 + .78*random();
      shard(surface, Math.cos(angle)*r, (random()-.5)*.086, Math.sin(angle)*r,
        hot ? angle+1.08 : .37+.14*t, size*(hot ? 3.1 : 1.9)/900, size/900,
        hot ? (i%4 ? 0xff6521 : 0xffc16c) : 0x98b6d2, hot ? 1.18 : .59);
    }
  }
  const mesh = new Mesh(surface.geometry(!hot), hot ? gunLensMaterial : gunSteelMaterial);
  mesh.name = 'SF_Fragments_' + kind;
  mesh.receiveShadow = !hot;
  mesh.visible = false;
  return mesh;
}

// Pull the location from the presented wreck, or from the same live
// zone as the hazard strip. Keep no entity references across a rebase.
export class SuspendedFragments {
  root = new Group();
  mesh = null;
  kind = null;
  local = { x:0, z:0 };

  update(state, content, camera, membrane, enabled, reduced) {
    if (this.mesh) this.mesh.visible = false;
    if (!enabled || !camera?.isPerspectiveCamera) return;
    const wreck = content.wreck?.volume;
    const sector = state.world?.currentSectorId;
    let kind, zone;
    if (wreck && content.media.includes(wreck)) kind = 'wreck';
    else if (sector === 'sector_ashfall_reach' || sector === 'sector_sedna_dark') {
      const hot = sector === 'sector_ashfall_reach';
      const hazards = state.world.activeSector?.hazards;
      if (!hazards?.length || !membrane?.toLocal) return;
      for (const hazard of hazards) {
        if (hot ? hazard?.id === 'hazard_ashfall_burn' : hazard?.type === 'radiation') {
          zone = hazard;
          break;
        }
      }
      if (!(zone?.radius > 0 && zone.intensity > 0 && zone.center)) return;
      membrane.toLocal(zone.center, this.local);
      const dx = this.local.x-camera.position.x, dz = this.local.z-camera.position.z;
      if (dx*dx+dz*dz > (zone.radius+850)**2) return;
      kind = hot ? 'burn' : 'survey';
    } else return;
    if (kind !== this.kind) {
      this.clear();
      this.kind = kind;
      this.mesh = build(kind);
      this.root.add(this.mesh);
    }
    const mesh = this.mesh, time = reduced ? 0 : worldNowFor(state) || 0;
    mesh.visible = true;
    if (kind === 'wreck') {
      mesh.position.copy(wreck.center);
      mesh.position.y += 1.35*Math.sin(.47*time);
      mesh.rotation.y = .028*Math.sin(.26*time);
    } else {
      mesh.position.set(this.local.x, 0, this.local.z);
      mesh.scale.setScalar(zone.radius);
      mesh.rotation.y = kind === 'burn' ? -.037*time : .008*Math.sin(.19*time);
      // The vent and the boss aftermath both leave a thin residue.
      const gain = Math.min(1, zone.intensity*(zone.intensityScale || 1)*1.25);
      const count = mesh.geometry.index.count / 12;
      mesh.geometry.setDrawRange(0, 12 * Math.round(count*(.12 + .88*gain)));
    }
  }

  clear(disposeGpu = true) {
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    if (disposeGpu) this.mesh.geometry.dispose();
    this.mesh = this.kind = null;
  }
}
