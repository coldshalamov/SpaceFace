/** Authored visual identity shared by live bodies and their draw packet recipes. */
export function spectrumBodyVisualData(sectorId, caseId, key, kind) {
  const isLandmark = kind === 'occluder' || kind === 'reflector';
  const placeId = kind === 'reflector' || kind === 'slab' ? 'place_aftermath_aft_armor_slab'
    : kind.startsWith('occluder') ? 'place_container_rack_abandoned' : 'place_lane_beacon';
  return {
    persistenceOwner: 'spectrum', spectrumKey: key, spectrumCaseId: caseId,
    sectorId, placeId, isLandmark, landmarkId: key, masslineTetherable: !isLandmark,
    combatProfileId: 'combat_profile_tether_anchor',
    scanLabel: kind.startsWith('occluder') ? 'Survey obstruction · move around the shadow'
      : kind === 'reflector' ? 'Charted reflector · folded return'
        : kind === 'slab' ? 'Towable screening slab · Massline changes its shadow'
          : `${kind === 'relay' ? 'Towable survey relay' : 'Unclassified survey return'} · pulse from separated bearings`,
  };
}

/** Visit body specs at either authored or sector-rebased scenario coordinates. */
export function forEachSpectrumBody(def, add) {
  for (const prop of def.props) add(`prop:${prop.id}`, prop.pos, prop.kind === 'slab' ? 30 : 8, null, prop.kind);
  for (const emitter of def.emitters) {
    if (emitter.propId) continue;
    let at = emitter.pos, vel = emitter.vel;
    if (emitter.motion === 'arc') {
      const a = emitter.phase || 0;
      at = { x: emitter.center.x + Math.cos(a) * emitter.orbit, z: emitter.center.z + Math.sin(a) * emitter.orbit };
      vel = { x: -Math.sin(a) * emitter.orbit * emitter.omega, z: Math.cos(a) * emitter.orbit * emitter.omega };
    }
    add(`emitter:${emitter.id}`, at, 8, vel, emitter.role === 'jammer' ? 'jammer' : 'beacon');
  }
  for (const occ of def.occluders) {
    if (occ.propId) continue;
    const at = occ.pos || { x: occ.center.x + Math.cos(occ.phase || 0) * occ.orbit,
      z: occ.center.z + Math.sin(occ.phase || 0) * occ.orbit };
    const a = occ.phase || 0;
    const vel = occ.motion === 'sweep' ? { x: -Math.sin(a) * occ.orbit * occ.omega, z: Math.cos(a) * occ.orbit * occ.omega } : null;
    add(`occluder:${occ.id}`, at, occ.r, vel, occ.motion === 'sweep' ? 'occluder-moving' : 'occluder');
  }
  for (const wall of def.reflectors) add(`reflector:${wall.id}`,
    { x: (wall.a.x + wall.b.x) / 2, z: (wall.a.z + wall.b.z) / 2 }, 24, null, 'reflector');
  if (def.bodyId === 'sled') add('body:sled', def.sled, 12, null, 'beacon');
}
