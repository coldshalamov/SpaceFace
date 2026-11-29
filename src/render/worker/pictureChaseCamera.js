import { createChaseCamera } from '../camera.js';
import { createRenderFrameMembrane } from '../frameCoordinates.js';
import { DEFAULT_ZOOM } from '../tabletopPolicy.js';
import { PerspectiveCamera } from 'three';
import { laneCameraFramePayload } from '../../core/simLaneSharedCommands.js';

const finiteXZ = point => Number.isFinite(point?.x) && Number.isFinite(point?.z);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

/**
 * Worker-local instance of the window chase rig. Actor poses and aim coordinates
 * stay absolute in the rig's state; only the presented anchor and eye are local.
 * The caller owns the scene origin and must use it for every rendered layer.
 */
export function createPictureChaseCamera({
  viewport, settings = {}, cameraSettings = {}, frameOrigin, fieldRunway = false,
}) {
  const width = viewport?.width;
  const height = viewport?.height;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) || !finiteXZ(frameOrigin)) {
    throw new TypeError('Chase camera requires a scene origin and viewport');
  }
  const cssViewport = { innerWidth: width, innerHeight: height };
  const camera = new PerspectiveCamera();
  const state = {
    camera: { tilt: 60, zoom: DEFAULT_ZOOM, lerp: 6, trauma: 0, ...cameraSettings },
    settings: { ...settings, video: { fov: 50, ...settings.video } },
    player: { tether: null },
    world: { frameOrigin, frameOriginSeq: 0 },
  };
  const membrane = createRenderFrameMembrane().reset(state);
  const presented = {};
  let chase = createChaseCamera(state, cssViewport, camera);
  let revision = 0;
  let previousTime = null;
  let epoch = null;
  let playerId = null;
  let generation = null;
  let birthTick = null;
  let sequence = 0;
  let panX = 0;
  let panZ = 0;
  let capability = null;

  return {
    camera,
    get revision() { return revision; },
    get capability() { return capability; },
    readCameraFrame() { return revision > 0 ? laneCameraFramePayload(state.camera, camera.aspect, fieldRunway) : null; },
    resize(next) {
      if (!(Number.isFinite(next?.width) && next.width > 0 && Number.isFinite(next.height) && next.height > 0)) {
        return false;
      }
      cssViewport.innerWidth = next.width;
      cssViewport.innerHeight = next.height;
      chase.onResize();
      return true;
    },
    update(snapshot, { dt, intent, cameraControls, origin = frameOrigin, originSequence = 0, clearanceAt } = {}) {
      const { observation, actors, line } = snapshot ?? {};
      const player = actors?.byId?.get(observation?.playerId);
      if (!observation || observation.complete === false || !actors?.active
        || !positiveInteger(observation.epoch) || !positiveInteger(observation.sequence)
        || actors.epoch !== observation.epoch || actors.coverageTick !== observation.coverageTick
        || !player?.isPlayer || player.alive === false || player.worldEpoch !== observation.epoch
        || player.id !== observation.playerId || !positiveInteger(player.occupantGeneration)
        || !finiteXZ(player.pos) || !finiteXZ(origin)
        || (epoch != null && (observation.epoch < epoch || (observation.epoch === epoch && observation.sequence < sequence)))) {
        return false;
      }
      const matchingIntent = intent != null
        && intent.resolvedInputSequence === observation.resolvedInputSequence
        && Number.isSafeInteger(intent.resolvedInputSequence);
      if (intent != null && (!matchingIntent || (intent.aimWorld != null && !finiteXZ(intent.aimWorld))
        || (intent.fieldBuild?.active === true && !finiteXZ(intent.fieldBuild))
        || (intent.zoom != null && !(Number.isFinite(intent.zoom) && intent.zoom > 0)))) return false;

      const changedLife = epoch !== observation.epoch || playerId !== player.id
        || generation !== player.occupantGeneration || birthTick !== player.birthTick;
      if (epoch != null && changedLife) {
        chase = createChaseCamera(state, cssViewport, camera);
        panX = panZ = 0;
        previousTime = null;
      }
      epoch = observation.epoch;
      playerId = player.id;
      generation = player.occupantGeneration;
      birthTick = player.birthTick;
      sequence = observation.sequence;
      state.playerId = player.id;
      state.tick = observation.coverageTick;
      state.entities = actors.byId;
      state.entityList = actors.entities;
      state.input = matchingIntent ? intent : null;
      state.world.frameOrigin = origin;
      state.world.frameOriginSeq = originSequence;

      const tether = line?.managed ? line.tether : null;
      const target = tether && actors.byId.get(tether.targetId);
      const playerLine = tether?.remote === false && tether.active === true && tether.sourceId === player.id
        && tether.worldEpoch === epoch && tether.sourceGeneration === generation && target?.alive !== false
        && target?.occupantGeneration === tether.targetGeneration && target?.worldEpoch === epoch;
      state.player.tether = playerLine ? tether : null;

      const shift = membrane.sync(state);
      if (!changedLife && shift.changed) chase.reprojectFrame(shift.dx, shift.dz);
      membrane.toLocal(player.pos, presented);
      const zoom = cameraControls?.zoom ?? (matchingIntent ? intent.zoom : null);
      if (zoom != null) chase.setZoom(zoom);
      if (cameraControls && camera.fov !== cameraControls.fov) {
        state.settings.video.fov = cameraControls.fov;
        camera.fov = cameraControls.fov;
        camera.updateProjectionMatrix();
      }
      const fieldBuild = cameraControls?.fieldBuild ?? (matchingIntent ? intent.fieldBuild : null);
      chase.setFieldBuildMode(fieldBuild?.active === true);
      if (fieldBuild?.active === true) {
        const { zoomMult } = fieldBuild;
        const x = cameraControls ? fieldBuild.panX : fieldBuild.x;
        const z = cameraControls ? fieldBuild.panZ : fieldBuild.z;
        chase.panFieldBuild(x - panX, z - panZ);
        chase.setFieldBuildZoomMult(zoomMult);
      }
      const now = performance.now();
      const delta = Number.isFinite(dt) ? dt : previousTime == null ? 0 : (now - previousTime) / 1000;
      previousTime = now;
      chase.follow(delta, 1, presented, clearanceAt);
      camera.updateMatrixWorld(true);
      const field = chase.getFieldBuildState();
      panX = field.panX;
      panZ = field.panZ;
      revision++;
      capability = {
        aimAndManualIntent: matchingIntent,
        playerLine: !!playerLine || (line?.managed === true && tether == null),
        scriptedCamera: false,
      };
      return true;
    },
  };
}
