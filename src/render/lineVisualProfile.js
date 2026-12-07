import { readFrameOrigin } from './frameCoordinates.js';
import { resolveMasslineScreenWidthScale } from './masslinePresentation.js';
import { worldSizeForPixels } from './weapons/pixelFloor.js';
import { lineClassForIndex } from '../data/lineProgression.js';
const WIDTH_FIELDS = Object.freeze(['coreHalfWidth', 'sheathHalfWidth', 'collarCrownHalfWidth', 'collarLipHalfWidth']);

// Row 500 — the rim mark shows on the hull part. A fitted §7.1 head's tier mark
// tints the head hardware's rim emissive; the cable keeps the class colour.
const MARK_COLORS = Object.freeze({
  copper: 0xd98a4a,
  silver: 0xc8d4e0,
  gold: 0xe8b84a,
  pearl: 0xf4f0ff,
  paper: 0xe8e0c8,
});

// Module-level scratch: the frame origin is read every frame, never allocated.
const _frameOriginScratch = { x: 0, z: 0 };

/**
 * World units per screen pixel at the cable's midpoint for this frame's camera.
 *
 * M2 floating origin: the camera is frame-local while entity.pos is galactic-global, so both ends
 * are converted to frame-local before their midpoint is measured. Returns 0 (no floor) whenever
 * the cable, its endpoints, the camera or the viewport is not readable.
 */
function cableWorldPerPixel(state, active, tether) {
  if (!state || !state.render || !state.render.camera || !state.render.camera.position) return 0;
  if (!active || !tether || tether.targetId == null) return 0;
  const player = state.entities?.get?.(state.playerId);
  const target = state.entities?.get?.(tether.targetId);
  if (!player || !target || !player.pos || !target.pos) return 0;
  const origin = readFrameOrigin(state, _frameOriginScratch);
  const midX = (player.pos.x + target.pos.x) * 0.5 - origin.x;
  const midZ = (player.pos.z + target.pos.z) * 0.5 - origin.z;
  const dx = state.render.camera.position.x - midX;
  const dy = state.render.camera.position.y - 1.5;
  const dz = state.render.camera.position.z - midZ;
  const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(distance > 0)) return 0;
  const camera = state.render.camera;
  const fov = Number.isFinite(camera.fov) ? camera.fov : 50;
  const viewportHeight = Number.isFinite(state.render.viewport?.height) && state.render.viewport.height > 0
    ? state.render.viewport.height
    : 1000;
  return worldSizeForPixels(distance, 1, fov, viewportHeight);
}

/** Presentation reads the saved class and live winch, never derives a new progression value. */
export function readLineVisualProfile(state, out = {}) {
  const bag = state?.lineProgression;
  // Ephemeral scored runs (Crucible survival, Combat Lab, sandbox) hold a borrowed state
  // and never read the career ladder — the same kinds _campaignSaveSuppressed seals.
  const kind = state?.run?.kind;
  const arcade = (kind === 'survival' || kind === 'lab' || kind === 'sandbox') && state.run.phase !== 'inactive';
  const permanent = !arcade && !state?.survival?.active && !state?.gauntlet?.active && !state?.racing?.active;
  const cls = lineClassForIndex(permanent ? bag?.classIndex : 1);
  const tether = state?.player?.tether;
  const active = !!tether?.active;
  out.classIndex = cls.index;
  out.label = cls.label;
  out.hardware = cls.hardware;
  out.headScale = .25 + (cls.index - 1) * .055;
  out.padScale = .16 + (cls.index - 1) * .012;
  out.padCount = cls.hardware.anchorPads;
  out.width = cls.hardware.cableWidth;
  out.color = cls.hardware.cableColor;
  // A fitted §7.1 behaviour head stamps `data.derived.lineHead` (systems/ships.js):
  // the head part shows its authored colour and the tier's rim mark — read-only
  // presentation of the sim stamp, never a derived value of our own.
  const holder = state?.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
  const lineHead = holder && holder.data && holder.data.derived && holder.data.derived.lineHead;
  out.headId = lineHead && typeof lineHead.headId === 'string' ? lineHead.headId : null;
  out.headMark = lineHead && typeof lineHead.mark === 'string' ? lineHead.mark : null;
  out.headColor = lineHead && lineHead.cableColor != null ? lineHead.cableColor : null;
  out.markColor = out.headMark && MARK_COLORS[out.headMark] != null ? MARK_COLORS[out.headMark] : null;
  out.heat = permanent ? Math.max(0, Math.min(1, Number(bag?.winchHeat) || 0)) : 0;
  // The worker's class verdict and the player tether are separate mirror paths. A reply
  // can contain the verdict for the previous cable while the next cable is already visible.
  // Only a matching attachment and target lifetime may name the current hold. Main-lane
  // authoritative bags have no presentationHold and keep their direct owner read.
  const projected = !!bag && Object.prototype.hasOwnProperty.call(bag, 'presentationHold');
  const hold = projected ? bag.presentationHold : null;
  const target = active && tether?.targetId != null ? state?.entities?.get?.(tether.targetId) : null;
  const matches = !projected || (!!hold && active && tether.targetId != null && tether.attachmentId != null
    && hold.targetId === tether.targetId && hold.attachmentId === tether.attachmentId
    && Number.isSafeInteger(hold.occupantGeneration) && hold.occupantGeneration > 0
    && !!target && target.alive !== false && target.occupantGeneration === hold.occupantGeneration);
  out.verdictKnown = !!(permanent && active && typeof bag?.overClass === 'boolean' && matches);
  // Null is unknown, rather than a negative verdict. Heat is the winch's own stored heat,
  // so it remains visible while a released line cools or a hold is awaiting its identity.
  out.overClass = !permanent || !active ? false : out.verdictKnown ? bag.overClass : null;
  out.ceilingT = cls.fullControlMassT;
  out.active = active;
  // Screen-space scale input for the FH1 2.5 px Line floor (applyLineClassCableProfile consumes it).
  out.worldPerPixel = cableWorldPerPixel(state, active, tether);
  return out;
}

/** Apply after the existing shape owner has chosen the cable's cross section. */
export function applyLineClassCableProfile(profile, line) {
  if (!profile || !line) return profile;
  for (const field of WIDTH_FIELDS) {
    if (Number.isFinite(profile[field])) profile[field] *= line.width;
  }
  // Give sustained heat a coloured skirt beyond the white filament at gameplay scale.
  // This is presentation coverage only; the physical line and class width stay unchanged.
  if (Number.isFinite(profile.sheathHalfWidth)) profile.sheathHalfWidth *= 1 + line.heat * 2;
  // FH1-FIGHT-READ-1: keep the Line's visible core at >= 2.5 px at any chase zoom. Applied after
  // the class width and heat sheath so the floor measures what is actually drawn. Scaling all four
  // width fields together preserves the authored proportions — taut stays thinner than slack where
  // the relation still sits above the floor, and the ferrule hardware stays proud of the filament.
  const screenScale = resolveMasslineScreenWidthScale(profile, { worldPerPixel: line.worldPerPixel });
  if (screenScale > 1) {
    for (const field of WIDTH_FIELDS) {
      if (Number.isFinite(profile[field])) profile[field] *= screenScale;
    }
  }
  return profile;
}
