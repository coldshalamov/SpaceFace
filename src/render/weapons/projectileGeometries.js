import * as THREE from 'three';

/**
 * Folded lancet: three curved fins taper to a point and twist around the flight axis.
 * The silhouette is geometry, so a projectile remains a sharp energy object at oblique views.
 *
 * @param {number} planes Number of radial intersecting planes (default 3 = 60-degree star cross-section)
 * @returns {THREE.BufferGeometry}
 */
export function createSpindleGeometry(planes = 3) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const topology = [];

  for (let p = 0; p < planes; p++) {
    const base = positions.length / 3;
    // Enough cross-section for each dialect to curl its lip in the vertex stage. This
    // remains one immutable shared mesh; a dense firefight uploads instances, not vertices.
    const acrossCount = 5;
    const stations = Array.from({ length: 9 }, (_, s) => {
      const t = s / 8;
      return [t, Math.sin(Math.PI * t) * (0.24 + 0.28 * t)];
    });
    for (let s = 0; s < stations.length; s++) {
      const [t, width] = stations[s];
      const angle = p * Math.PI / planes + (t - 0.5) * 0.7;
      const cy = Math.cos(angle), cz = Math.sin(angle);
      for (let k = 0; k < acrossCount; k++) {
        const side = k / (acrossCount - 1) * 2 - 1;
        const fold = (1 - side * side) * width * 0.24;
        positions.push(t - 0.5, side * width * cy - fold * cz, side * width * cz + fold * cy);
        uvs.push(t, k / (acrossCount - 1));
        topology.push(0, p);
      }
      if (s < stations.length - 1) for (let k = 0; k < acrossCount - 1; k++) {
        const a = base + s * acrossCount + k;
        indices.push(a, a + 1, a + acrossCount, a + 1, a + acrossCount + 1, a + acrossCount);
      }
    }
  }

  // Preserve the starter/ballistic vertices above byte-for-byte. Special energy
  // has independent, immutable parametric patches: deep curved channels and shells,
  // not the original intersecting fins enlarged by a different variant multiplier.
  // Only the matching topology is projected by the shader; instance packing and
  // sorting remain shared. No geometry is allocated or rebuilt while firing.
  const finIndexCount = indices.length;
  const volumeStations=17,volumeAcross=9;
  for(let patch=0;patch<3;patch++){
    const base=positions.length/3;
    for(let j=0;j<volumeStations;j++)for(let k=0;k<volumeAcross;k++){
      const t=j/(volumeStations-1),v=k/(volumeAcross-1);
      positions.push(t-.5,0,0);uvs.push(t,v);topology.push(1,patch);
      if(j<volumeStations-1&&k<volumeAcross-1){
        const a=base+j*volumeAcross+k;
        indices.push(a,a+1,a+volumeAcross,a+1,a+volumeAcross+1,a+volumeAcross);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.name = 'FoldedEnergyLancet';
  geo.userData.finIndexCount = finIndexCount;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aBoltTopology', new THREE.Float32BufferAttribute(topology, 2));
  geo.setIndex(indices);
  return geo;
}
