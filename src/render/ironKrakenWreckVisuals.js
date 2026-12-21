// The aftermath owner already persists the victim's hulkVisual identity. Keep that identity on
// the successor body without building another living rig, attack controller or hidden interior.
import * as THREE from 'three';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { getIronKrakenVisualResources, getIronKrakenDistantArmResources } from './ironKrakenVisuals.js';
import { IRON_KRAKEN_MANTLE_HINGE } from './ironKrakenHullGeometry.js';
import { IRON_KRAKEN_ARM_MOTION, ironKrakenArmRadius, sampleIronKrakenArm } from './ironKrakenMotion.js';
import { createLocalFinish, finishRecipeFor, releaseLocalFinish } from './materials/registry.js';

export const IRON_KRAKEN_WRECK_LINKS = 88; // four 18-link curled arms, four four-link broken roots
const TAU = Math.PI * 2;

export function ironKrakenWreckProfileFor(entity) {
  if (!entity || entity.type !== 'wreck') return null;
  const data = entity.data;
  if (!data?.hulkVisual || data.fracturePiece
    || data.collisionTearOff || data.arenaShardOf || data.fractureVisual?.partId) return null;
  return ironKrakenProfileFor(data.hulkVisual.lootTableId || data.hulkVisual.enemyTypeId);
}

// Damage-specific tints and roughness stay local to one wreck and release on
// retirement. Each variant keeps its living recipe's class, clearcoat and
// shader identity, so ivory/machinery/safety/titanium share the intact body's
// surface descriptors and carrier programs instead of minting wreck variants.
const WRECK_DAMAGE = Object.freeze({
  shell: Object.freeze({ recipe: 'ivory_enamel', tint: .58, roughness: .88, metalness: .24, clearcoatRoughness: .90 }),
  dark: Object.freeze({ recipe: 'carbon_machinery', tint: .90, roughness: .88, metalness: .24 }),
  red: Object.freeze({ recipe: 'safety_vermilion', tint: .45, roughness: .88, metalness: .24 }),
  metal: Object.freeze({ recipe: 'machined_titanium', tint: .67, roughness: .73, metalness: .58 }),
});

// Five surviving petals hang at mismatched sprung/buckled hinge angles: prow jammed nearly
// shut, forward pair sprung ajar clear of the optical barrels, aft crooked, rear-starboard blown wide.
const WRECK_PETAL_HINGE = Object.freeze({ 0: -.12, 1: -.28, 3: -.84, 4: -.34, 7: -.20 });

// Deterministic per-arm gravity-free collapse (zero RNG, zero entity-id dependence). Root link 0
// stays locked in its socket; proximal links 1..3 keep exact livePitch lengths and socket anatomy
// while sagging asymmetrically. Surviving distal tails break the 90-degree cross into a slack
// fan: long starboard sweep (0), tight high hook (2), billowing port drape (4), deep plummet (6).
const WRECK_ARM_COLLAPSE = Object.freeze([
  Object.freeze({ proxYaw: [0, .09, .22, .38], proxPitch: [0, -.06, .20, .58],
    tailYawEnd: 1.35, tailYawSway: .18, tailPitchDrop: -1.65, tailPitchPower: 1.55, tailTwist: .45 }),
  Object.freeze({ proxYaw: [0, .06, .14, .22], proxPitch: [0, -.14, -.28, -.34] }),
  Object.freeze({ proxYaw: [0, -.06, -.14, -.22], proxPitch: [0, -.18, -.22, -.26],
    tailYawEnd: -.45, tailYawSway: -.10, tailPitchDrop: -4.85, tailPitchPower: 1.15, tailTwist: -.35 }),
  Object.freeze({ proxYaw: [0, .05, .13, .20], proxPitch: [0, -.10, -.18, -.28] }),
  Object.freeze({ proxYaw: [0, .08, .18, .30], proxPitch: [0, -.26, -.58, -.54],
    tailYawEnd: .72, tailYawSway: -.20, tailPitchDrop: -2.05, tailPitchPower: 1.15, tailTwist: .50 }),
  Object.freeze({ proxYaw: [0, -.07, -.15, -.24], proxPitch: [0, -.20, -.36, -.44] }),
  Object.freeze({ proxYaw: [0, -.05, -.13, -.24], proxPitch: [0, -.34, -.52, -.38],
    tailYawEnd: -.58, tailYawSway: .14, tailPitchDrop: -2.45, tailPitchPower: .90, tailTwist: -.40 }),
  Object.freeze({ proxYaw: [0, -.06, -.13, -.21], proxPitch: [0, .08, .22, .34] }),
]);

function palette() {
  const materials = {};
  for (const [name, damage] of Object.entries(WRECK_DAMAGE)) {
    const recipe = finishRecipeFor(damage.recipe);
    const overrides = {
      color: new THREE.Color(recipe.properties.color).multiplyScalar(damage.tint),
      roughness: damage.roughness, metalness: damage.metalness,
      emissive: 0x000000, emissiveIntensity: 0,
    };
    if (damage.clearcoatRoughness != null) overrides.clearcoatRoughness = damage.clearcoatRoughness;
    materials[name] = createLocalFinish(damage.recipe, overrides);
  }
  return materials;
}

/** Static recognizable corpse; world position, bank and inherited tumble stay renderer-owned. */
export function createIronKrakenWreckVisual(entity) {
  const profile = ironKrakenWreckProfileFor(entity);
  if (!profile) throw new Error('Iron Kraken wreck requires an intact hulkVisual identity');
  const { geometries:g } = getIronKrakenVisualResources(), m = palette();
  // Persistent corpses share the living asset's reduced-detail arm buffers. Every structural
  // link, cup and hydraulic rod remains; subpixel stripes/fasteners need no instance allocation.
  const armGeometry = getIronKrakenDistantArmResources();
  const root = new THREE.Group(), body = new THREE.Group(), batches = [];
  root.name = `IronKrakenWreck_${profile.variant}`;
  body.name = 'dead_pressure_body'; body.scale.setScalar(profile.coreRadius);
  body.rotation.set(.20, .12, -.28); root.add(body);
  const mesh = (geometry, material, name) => {
    const part = new THREE.Mesh(geometry, material); part.name = name;
    part.castShadow = part.receiveShadow = true; body.add(part); return part;
  };
  const instances = (geometry, material, count, name) => {
    const part = new THREE.InstancedMesh(geometry, material, count); part.name = name;
    part.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    part.castShadow = part.receiveShadow = true; body.add(part); batches.push(part); return part;
  };
  mesh(g.hull, m.shell, 'scorched_pressure_hull');
  mesh(g.hullDark, m.dark, 'dead_collar_and_arm_sockets');
  mesh(g.hullMetal, m.metal, 'damaged_root_actuator_clamps');
  mesh(g.hullRed, m.red, 'burnt_root_warning_seals');
  mesh(g.wreckEyeDark, m.dark, 'dead_optical_barrels');
  mesh(g.wreckEyeMetal, m.dark, 'dead_optical_iris_mechanisms');
  mesh(g.wreckEyeOrange, m.red, 'burnt_optic_rims');
  mesh(g.lens, m.dark, 'unlit_camera_lenses');
  const shell = instances(g.shell,m.shell,5,'torn_mantle_petals');
  const shellDetail = instances(g.shellDetail,m.dark,5,'torn_mantle_inner_edges');
  const shellAccent = instances(g.shellAccent,m.red,5,'burnt_mantle_markings');
  const shellMetal = instances(g.shellMetal,m.metal,5,'broken_viewport_jambs_and_actuators');
  const shellBlank = instances(g.shellBlank,m.shell,2,'scorched_solid_service_panels');
  const armor = instances(armGeometry.armor,m.shell,IRON_KRAKEN_WRECK_LINKS,'broken_arm_armor');
  const joints = instances(armGeometry.joint,m.dark,IRON_KRAKEN_WRECK_LINKS,'broken_arm_joints');
  const hardware = instances(armGeometry.hardware,m.dark,IRON_KRAKEN_WRECK_LINKS,'broken_arm_service_panels');
  const jointMetal = instances(armGeometry.jointMetal,m.metal,IRON_KRAKEN_WRECK_LINKS,'exposed_dead_piston_rods');
  const jointRed = instances(armGeometry.jointRed,m.red,IRON_KRAKEN_WRECK_LINKS,'burnt_gimbal_axis_caps');
  const suckers = instances(armGeometry.sucker,m.red,IRON_KRAKEN_WRECK_LINKS,'dead_suction_rims');
  const cups = instances(armGeometry.suckerCore,m.dark,IRON_KRAKEN_WRECK_LINKS,'dead_suction_cups');
  const jaws = instances(g.beak,m.dark,2,'slack_siphon_jaws');
  const jawMarks = instances(g.beakRed,m.red,2,'burnt_siphon_safety_marks');
  const jawMetal = instances(g.beakMetal,m.metal,2,'split_siphon_seals');
  const armorMeshes = [armor,hardware];
  const jointMeshes = [joints,jointMetal,jointRed];
  const cupMeshes = [suckers,cups];
  const matrix = new THREE.Matrix4(), basis = new THREE.Matrix4();
  const q = new THREE.Quaternion(), yaw = new THREE.Quaternion(), hinge = new THREE.Quaternion();
  const jawOpen = new THREE.Quaternion();
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1,0,0), yAxis = new THREE.Vector3(0,1,0), zAxis = new THREE.Vector3(0,0,1);
  const cupFlip = new THREE.Quaternion().setFromAxisAngle(yAxis,Math.PI);
  const write = (part,index,x,y,z,sx,sy,sz) => {
    matrix.compose(position.set(x,y,z),q,scale.set(sx,sy,sz)); part.setMatrixAt(index,matrix);
  };
  // Both detachable side plates are gone. Unevenly sprung/buckled surviving petals and a third
  // missing panel open the extinguished cavity. Inspection panes and the crown have blown out:
  // retain their mechanical jambs, but allocate neither transparent glass nor a buried engine.
  for (const [index, petal] of [0,1,3,4,7].entries()) {
    const a = petal * TAU / 8;
    q.copy(yaw.setFromAxisAngle(yAxis,-a)).multiply(hinge.setFromAxisAngle(zAxis,WRECK_PETAL_HINGE[petal]));
    for (const part of [shell,shellDetail,shellAccent,shellMetal]) write(part,index,
      Math.cos(a)*IRON_KRAKEN_MANTLE_HINGE.radius,IRON_KRAKEN_MANTLE_HINGE.height,
      Math.sin(a)*IRON_KRAKEN_MANTLE_HINGE.radius,1,1,1);
    if(petal===0||petal===4) write(shellBlank,petal===0?0:1,
      Math.cos(a)*IRON_KRAKEN_MANTLE_HINGE.radius,IRON_KRAKEN_MANTLE_HINGE.height,
      Math.sin(a)*IRON_KRAKEN_MANTLE_HINGE.radius,1,1,1);
  }
  // Sample live link lengths and shoulder directions before collapsing the wreck.
  // Four arms keep 18 links with a shortened tail, four break off after the fourth link.
  // Apply slack at the shoulders and rebuild each tail curl, transporting the frame along
  // the chain so the sleeves, rods and cups remain seated.
  const liveLinks = IRON_KRAKEN_ARM_MOTION.links;
  const proximalLinks = IRON_KRAKEN_ARM_MOTION.proximalLinks;
  const points = new Float64Array((liveLinks+1)*3), frames = new Float64Array(liveLinks*9);
  const segLengths = new Float64Array(18);
  const baseYaw = new Float64Array(proximalLinks), basePitch = new Float64Array(proximalLinks);
  const deadPose = {time:0,reducedMotion:true};
  let index = 0;
  for (let arm=0;arm<8;arm++) {
    const survives = arm%2===0, links = survives?18:4, sampledLinks = survives?18:liveLinks;
    const cfg = WRECK_ARM_COLLAPSE[arm];
    sampleIronKrakenArm(arm,deadPose,points,0,frames,0,sampledLinks);
    if(survives) {
      const shorten=(sampledLinks-proximalLinks)/(liveLinks-proximalLinks),elbow=proximalLinks*3;
      const ex=points[elbow],ey=points[elbow+1],ez=points[elbow+2];
      for(let point=elbow+3;point<=(sampledLinks*3);point+=3) {
        points[point]=ex+(points[point]-ex)*shorten;
        points[point+1]=ey+(points[point+1]-ey)*shorten;
        points[point+2]=ez+(points[point+2]-ez)*shorten;
      }
    }
    for (let link=0;link<links;link++) {
      const point=link*3, dx=points[point+3]-points[point], dy=points[point+4]-points[point+1], dz=points[point+5]-points[point+2];
      const segLen=Math.hypot(dx,dy,dz);
      segLengths[link]=segLen;
      if(link<proximalLinks) {
        baseYaw[link]=Math.atan2(dz,dx);
        basePitch[link]=Math.asin(Math.max(-1,Math.min(1,dy/segLen)));
      }
    }
    const tailCount = links - proximalLinks;
    let px=points[0], py=points[1], pz=points[2];
    let elbowYaw=0, elbowPitch=0, prevTwist=0;
    let prevTx=0, prevTy=0, prevTz=0, prevLen=0;
    let bx=frames[0], by=frames[1], bz=frames[2];
    for (let link=0;link<links;link++,index++) {
      let linkYaw, linkPitch, twist=0;
      if(link<proximalLinks) {
        linkYaw=baseYaw[link]+cfg.proxYaw[link];
        linkPitch=basePitch[link]+cfg.proxPitch[link];
        if(link===proximalLinks-1){elbowYaw=linkYaw;elbowPitch=linkPitch;}
      } else {
        const t=(link-(proximalLinks-1))/tailCount;
        linkYaw=elbowYaw+cfg.tailYawEnd*t+cfg.tailYawSway*Math.sin(t*Math.PI*1.5);
        linkPitch=elbowPitch+cfg.tailPitchDrop*Math.pow(t,cfg.tailPitchPower);
        twist=cfg.tailTwist*t*t;
      }
      const length=segLengths[link];
      const cp=Math.cos(linkPitch), sp=Math.sin(linkPitch);
      const tx=Math.cos(linkYaw)*cp, ty=sp, tz=Math.sin(linkYaw)*cp;
      const x=px, y=py, z=pz;
      const nx=x+tx*length, ny=y+ty*length, nz=z+tz*length;
      const proj=bx*tx+by*ty+bz*tz;
      bx-=tx*proj; by-=ty*proj; bz-=tz*proj;
      const invB=1/Math.hypot(bx,by,bz);
      bx*=invB; by*=invB; bz*=invB;
      let nmx=by*tz-bz*ty, nmy=bz*tx-bx*tz, nmz=bx*ty-by*tx;
      const dTwist=twist-prevTwist;
      prevTwist=twist;
      if(dTwist!==0) {
        const ct=Math.cos(dTwist), st=Math.sin(dTwist);
        const rbx=bx*ct+nmx*st, rby=by*ct+nmy*st, rbz=bz*ct+nmz*st;
        bx=rbx; by=rby; bz=rbz;
        nmx=by*tz-bz*ty; nmy=bz*tx-bx*tz; nmz=bx*ty-by*tx;
      }
      binormal.set(bx,by,bz); tangent.set(tx,ty,tz); normal.set(nmx,nmy,nmz);
      q.setFromRotationMatrix(basis.makeBasis(binormal,tangent,normal));
      const radius = ironKrakenArmRadius(link,sampledLinks);
      const cx = (x+nx)*.5, cy = (y+ny)*.5, cz = (z+nz)*.5;
      const cup = radius*(link<proximalLinks?.80:.55);
      const proximal = link<proximalLinks, sleeveLength=length*(proximal?.72:.80);
      for (const part of armorMeshes) write(part,index,cx,cy,cz,radius,sleeveLength,radius);
      q.multiply(cupFlip);
      for (const part of cupMeshes) write(part,index,cx-nmx*radius*.94,cy-nmy*radius*.94,
        cz-nmz*radius*.94,cup,cup,cup);
      const gap=(length-sleeveLength)*.5;
      let ax,ay,az;
      if(link===0){const a=arm*TAU/8+Math.PI/8;ax=x-Math.cos(a)*.085;ay=y;az=z-Math.sin(a)*.085;}
      else {
        const pgap=prevLen*(link-1<proximalLinks?.14:.10);
        ax=x-prevTx*pgap;ay=y-prevTy*pgap;az=z-prevTz*pgap;
      }
      const bxEnd=x+tx*gap,byEnd=y+ty*gap,bzEnd=z+tz*gap;
      position.set(bxEnd-ax,byEnd-ay,bzEnd-az);const jointLength=position.length();position.multiplyScalar(1/Math.max(1e-6,jointLength));
      q.setFromUnitVectors(yAxis,position);
      for (const part of jointMeshes) write(part,index,(ax+bxEnd)*.5,(ay+byEnd)*.5,(az+bzEnd)*.5,radius*.73,jointLength+radius*.14,radius*.73);
      px=nx; py=ny; pz=nz;
      prevTx=tx; prevTy=ty; prevTz=tz; prevLen=length;
    }
  }
  // Siphon jaws sit tucked snugly under the dead lower cap with subtle slack asymmetry.
  q.copy(yaw.setFromAxisAngle(yAxis,.06))
    .multiply(hinge.setFromAxisAngle(zAxis,-.10))
    .multiply(jawOpen.setFromAxisAngle(xAxis,-.08));
  for(const part of [jaws,jawMarks,jawMetal]) write(part,0,.012,-.78,.010,1,1,1);
  q.copy(yaw.setFromAxisAngle(yAxis,Math.PI-.05))
    .multiply(hinge.setFromAxisAngle(zAxis,.05))
    .multiply(jawOpen.setFromAxisAngle(xAxis,-.04));
  for(const part of [jaws,jawMarks,jawMetal]) write(part,1,-.008,-.77,-.010,1,1,1);
  for (const part of batches) {
    part.instanceMatrix.needsUpdate = true; part.computeBoundingBox(); part.computeBoundingSphere();
  }
  // Pay the finite envelope walk once at construction. No pose buffer, motion callback, clock,
  // private material, scene search or per-frame instance update survives on the wreck.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  root.traverse(part => { if (part!==root) { part.updateMatrix(); part.matrixAutoUpdate=false; } });
  Object.assign(root.userData, { kind:'wreck', animated:false, authoredAssetState:'authored',
    authoredVisualRoot:'iron-kraken-static-wreck', generatedVisualProducer:'iron-kraken-wreck-v2',
    visualLanguage:'scorched_pressure_hull_curled_arms_broken_roots',
    visualBounds:{center:center.toArray(),size:size.toArray()},
    ironKrakenWreck:{enemyId:profile.enemyId,variant:profile.variant,links:index,survivingArms:4,brokenRoots:4} });
  let disposed = false;
  // Both the live renderer and partsLibrary's detached/stepped teardown call this hook. The
  // latter does not itself dispose instance buffers. It is cleanup only, never an update lane.
  root.userData.detachAuthoredMotion = () => {
    if (disposed) return; disposed = true;
    for (const part of batches) part.dispose();
    for (const material of Object.values(m)) releaseLocalFinish(material);
  };
  root.userData.disposeIronKrakenWreck = () => {
    root.userData.detachAuthoredMotion();
    root.traverse(part => { if (part.castShadow) part.castShadow = false; });
    root.removeFromParent();
  };
  return root;
}
