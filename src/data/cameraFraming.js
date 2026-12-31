// CX-019: Single source of truth for chase-camera framing parameters and Settings-ready options.
//
// Chosen framing model: B + C + E, all slow and critically damped, plus "the Line frames the swing".
//   - B: velocity lead-ahead, 6% of the screen in the travel direction.
//   - C: threat bias toward the centroid of active threats within 1.2 screens, up to 10%.
//   - E: fight-extent zoom — smoothly zoom out over ~0.8 s when (player + active threats + Line
//        target) exceed 80% of the view, clamped within ±15% (configurable zoom band).
//   - Line: a pair on the Rope is looked at where it balances, from far enough to show the whole lap;
//           let go, ship and wreck stay in the picture until just after the hit.
//   - Only a lock frames: the free pointer adds no aim bias; only telekinesis aim (telekinesisFraming) reads it.
//   - Hard laws: zero camera shake, zero impact offsets, zero punch zoom on hits, zero rotation.
//
// Pure data + option normalization only: no Three.js, no DOM, no simulation writes.

// Elevation above the flight plane. Leave enough rake to read the sides of cover.
export const OVERHEAD_TILT_DEG = 74;

export const CAMERA_FRAMING_OPTION_BOUNDS = Object.freeze({
  zoomBandMin: 0.0,
  zoomBandMax: 0.25,
  zoomBandStep: 0.05,
});

export const CAMERA_FRAMING_CONFIG = Object.freeze({
  // Critically damped springs (analytic closed-form; zero overshoot, frame-rate independent).
  // settleS is the 90% step-response time: (1 + w * settleS) * exp(-w * settleS) = 0.10.
  springs: Object.freeze({
    handoffSettleS: 0.35,     // smooth handoff decay when returning from a director mode
    followSettleS: 0.35,      // player-anchor follow smoothing on the wall presentation clock
    leadSettleS: 0.40,        // velocity lead-ahead smoothing
    threatSettleS: 0.34,      // threat-centroid bias smoothing (single-stage, no double-lag)
    lineSettleS: 0.22,        // Line-frames-the-swing smoothing (keeps pace with hummingbird orbits)
    reducedMotionLineSettleScale: 2.2, // reduced motion: a lock/Line pull glides over ~0.5 s, never a quick swing
    zoomOutSettleS: 0.80,     // fight-extent zoom-out over ~0.8 s
    zoomInSettleS: 1.05,      // gentle return when the fight clears
    maxFocusSpeedWu: 1800,    // sanity slew ceiling (WU/s)
    maxZoomRateWuPerS: 330,   // bounded zoom slew (WU/s)
    hullGlassSpeed: 1.6,      // picture heights a second the view may slide the pilot's hull: 19 px a frame at 720p, 60 Hz
  }),

  // Approach B: velocity lead-ahead in the travel direction. Small, so that the ship stands still on the
  // glass under a still hand; reduced motion takes the same.
  velocityLead: Object.freeze({
    maxScreenFraction: 0.06,  // of the screen span in the travel direction
    minSpeedWu: 6,            // deadzone when parked / hovering
    fullSpeedMult: 1.0,       // reaches the full lead at 1.0x governed combat speed
    opposingThreatScale: 0.22,// attenuate lead when moving away from active threats so pursuers stay on screen
    alignedThreatScale: 0.65, // temper lead slightly in active combat so threat centroid keeps authority
  }),

  // One push forward on the glass when a boost starts or the Rope launches the ship, then home. Sizes are
  // shares of the picture height: .125 is 90 px at 720p, the most a boost may ever show. Reduced motion has none.
  surge: Object.freeze({
    boost: 0.11,
    launch: 0.066,            // at launchFullDv and over
    launchFullDv: 40,         // WU/s the Rope added
    outS: 0.22,
    homeS: 0.6,
    loadNdc: 0.98,            // a load in the shot is never pushed past this
  }),

  // Approach C: bias toward the centroid of active threats within 1.2 screens, up to 10%.
  threatBias: Object.freeze({
    rangeScreens: 1.2,        // consider active threats within 1.2 screens of the player
    maxScreenFraction: 0.10,  // bias up to 10% of the screen toward the threat centroid
    centroidGain: 0.34,       // fraction of player->centroid screen vector applied before 10% cap
    imminentTimeS: 1.0,       // attackers within 1 s of attacking carry top framing priority
    imminentWeight: 3.5,      // weight for imminent attackers (closing/locked within ~1 s)
    activeWeight: 2.0,        // weight for active attackers
    ambientWeight: 0.60,      // weight for passive nearby hostiles inside 1.2 screens
    edgeUrgencyBoost: 1.8,    // extra weight for threats nearing the tilted viewport edge (especially -Z)
    maxThreatsConsidered: 24, // bounded work per frame in dense swarms
    reducedMotionScale: 0.60, // functional framing stays readable under reduced motion
    // The light swarm counts as one mass in the same centroid. Chosen, for the owner to judge.
    crowd: Object.freeze({
      weight: 3,            // a big crowd weighs about as much as one attacker about to fire
      halfMass: 6,          // closeness-weighted bodies at which the crowd has half its pull
      halfCount: 8,         // bodies on one side at which its edge asks half as far
      settleS: 0.7,         // ease of the mass, its direction and its edge
    }),
  }),

  // Approach E: fight-extent zoom — smoothly zoom out (over ~0.8 s) when you + active threats
  // + your Line target exceed 80% of the view, clamped within ±15% (default zoomBand).
  extentZoom: Object.freeze({
    triggerViewFraction: 0.80,// zoom out once fight extent exceeds 80% of the view
    targetViewFraction: 0.80, // bring fight extent back inside 80% of the view
    defaultBandFraction: 0.15,// default ±15% zoom band
    idleTightenFraction: 0,   // CX-019 review: never tighten the resting frame
    idleSpeedCeilingWu: 18,   // below this speed with no threats/Line counts as calm/idle
  }),

  // Amplified: "the Line frames the swing."
  // On the Rope, and just off it, the look point rests at the load's share of the pair's weight, so a crate
  // circles the ship and the ship circles a boulder. The distance is fitted once to the whole lap, so the
  // picture does not breathe with the angle. A flyby, a hail, the Gyre and telekinesis balance on the middle.
  lineFraming: Object.freeze({
    enabled: true,
    minLoadShare: 0.2,        // a crate never leaves the look point on the ship itself
    maxLoadShare: 0.8,        // and a boulder never takes it whole
    loadNdc: 0.90,            // how far out on the glass a load may swing or fly
    stretchFadeS: 4,          // how long the view remembers how far a fast swing stretched the Rope
    midpointWeight: 0.50,     // X midpoint between player and a subject that is not a load
    southZWeight: 0.58,       // perspective-true Z weight when that subject is south (-Z, foreshortened)
    northZWeight: 0.44,       // perspective-true Z weight when it is north (+Z, deeper)
    releaseTailS: 0.45,       // smooth hold-and-fade after release so throws stay readable
    threatBiasScaleWhileLatched: 0.55, // keep nearby threats legible without pulling off the swing
    leadScaleWhileLatched: 0.12,       // Line owns the swing frame; orbital velocity does not whip it off-edge
    safeNdc: 0.82,             // both Line ends plus hull extents stay inside this presentation-safe frame
    arcMarginFraction: 0.18,   // local swing-arc margin as a fraction of the current Line span
    maxZoomMultiplier: 4.50,   // Line-owned zoom may exceed the ordinary fight band, still bounded
  }),

  // Telekinesis aim: the frame widens so the boxes you can draw and the bodies near the pointer are
  // in view. Wall time only (the world is held at 0.03x): out in about 250 ms, back in about 90 ms.
  telekinesisFraming: Object.freeze({
    enabled: true,
    maxZoomMultiplier: 1.6,
    reachScreens: 0.42,        // the pointer's pull is capped at this fraction of the screen span
    pointerRadiusWu: 70,       // the reach kept in frame around the pointer (the bodies near it)
    zoomOutSettleS: 0.25,
    returnSettleS: 0.09,       // the widening and the focus bias both release this fast on exit
    maxZoomRateWuPerS: 1500,   // the ordinary slew cap would stretch a 250 ms ease to a second
    returnHoldS: 0.6,          // how long the fast return rule outlasts the aim
  }),

  // A held selection (Tab lock) frames the fight like a fighting game holds two fighters: the Line's
  // two-point fit (requiredLineSwingZoom, lineFraming.safeNdc) with a ship-weighted focus. The ceiling
  // is a minimum on-screen hull size, not a fixed zoom: the smaller of the two hulls may not fall below
  // the camera's one readable-hull floor (28 px at 720p, HOSTILE_HULL_MIN_SCREEN_FRACTION in
  // src/render/cameraFraming.js). Past it the camera holds, the ship stays in the central 70% and
  // framing.targetOffFrame is true for the off-screen arrow.
  selectionFraming: Object.freeze({
    enabled: true,
    shipNdcCap: 0.3,          // a far lock never pulls the ship further than this from centre (ceiling frame)
    shipWeight: 0.62,         // focus sits 0.62 on the ship, 0.38 toward the target
    zoomOutSettleS: 0.30,     // the widening eases in over about 300 ms
  }),

  // A boss-sized hull (fh2-feel-frame-34): a hull whose radius exceeds largeHullFraction of the
  // fit's maximum visible half-span is a large subject. The fit then uses the hull point nearest
  // the player with a radius capped at engagementRadiusFraction of that half-span, so the camera
  // frames the engagement arc instead of trying (and failing) to fit the whole hull around the
  // ship. The lock's min-hull ceiling and the central-70% law still apply on top. The break rows
  // time the boss-break look in feel.js (hold, then return).
  bossFraming: Object.freeze({
    enabled: true,
    largeHullFraction: 0.35,        // radius above this share of the max visible half-span is large
    engagementRadiusFraction: 0.30, // fitted radius cap for a large subject, same half-span basis
    breakHoldS: 0.9,                // boss-break look: seconds the shot gives the break
    breakReturnS: 0.6,              // boss-break look: seconds to ease back to the player frame
    breakZoomFactor: 0.12,          // landed fallback widening when no request queue answers (feel.js)
  }),

  // Throw release (fh2-feel-frame-11): on a rope or telekinesis release the lead thrown body
  // (largest mass x speed at release) stays in the picture with the ship: the view opens as fast as it
  // flies and the look point slides after it only as far as it must. It ends hitHoldS after the hit, or
  // when the body is slow, or gone from the widest picture allowed, or durationS has passed.
  // A held lock stays the second point while it exists (the throw is aimed at it); the throw clock
  // pauses under the lock and the tail resumes when the lock drops. The zoom ceiling is the lock's
  // minimum-hull ceiling (frame-02). One path for Swarm and Adventure.
  // A whole haul (src/systems/haul.js) goes through ships on its way, so no hit and no speed ends its
  // shot. Its burst does. durationS is its longest flight and that hold.
  throwFraming: Object.freeze({
    enabled: true,
    durationS: 2.9,
    hitHoldS: 0.4,        // seconds ship and wreck stay in the picture after the hit
    minSpeedWu: 40,       // below this speed the thrown body no longer owns the frame
    zoomOutSettleS: 0.24, // a throw is at the edge of the glass in under half a second
  }),

  // A haul on the Rope (Swarm): from `fromCount` ships aboard the view shows the whole lap. The
  // distance is solved for the full circle the ball swings through, never for where it is, so the
  // picture does not breathe as it goes round, and the look point rests a fixed way down the glass,
  // which shows more above the pilot than below. SWARM_ZOOM.open is the ceiling. A Rope too long for
  // it, or a screen too narrow, would swing the ball off the glass: there the look point leans to the
  // ball as it does for anything else on the Rope.
  haulFraming: Object.freeze({
    fromCount: 3,
    lookDownWu: 20,
    lookSettleS: 0.6,     // there, and back when fewer are aboard
    safeNdc: 0.96,        // the ball needs nearly all of the glass
    leanFrom: 1.04,       // the circle asks for this much more than the ceiling: it touches the edge
    leanFull: 1.3,        // and from here the look point leans all the way
  }),

  // Flyby Focus lease (fh2-feel-frame-06): a live lease (state.player.flybyFocus, granted by
  // src/systems/flybyFocus.js on pass geometry) is one more subject of this framing — the leased
  // contact takes the lock's two-point fit (minimum-hull ceiling, frame insets) at the Line's
  // midpoint weights, gliding in over settleS and easing home over returnS when the lease ends.
  // It never runs while the player holds the Line, telekinesis aim or a lock: the player wins.
  flybyFraming: Object.freeze({
    enabled: true,
    settleS: 0.45, // glide onto the leased pair
    returnS: 0.6,  // ease home when the lease expires
  }),

  // Player containment law: player ship stays inside the central 70% of the view in 100% of frames.
  // Central 70% = NDC [-0.70, +0.70]; clamp inside 0.65 NDC so hull radius + tilt stay well inside.
  playerSafeZone: Object.freeze({
    centralViewFraction: 0.70,
    clampNdcX: 0.64,
    clampNdcY: 0.64,
  }),

  // Hard laws (CX-019 / R10): zero camera shake, zero impact offsets, zero hit punch zoom, zero rotation.
  hardLaws: Object.freeze({
    zeroShake: true,
    zeroImpactOffset: true,
    zeroHitPunchZoom: true,
    zeroRotation: true,
  }),

  // Settings-ready defaults (CX-058): wired through camera config/state without editing UI screens yet.
  defaultOptions: Object.freeze({
    leadAhead: true,
    zoomBand: 0.15,
  }),
});

/** Clamp a zoom-band option into [0, 0.25], falling back to the authored 0.15 (±15%). */
export function normalizeCameraZoomBand(value, fallback = CAMERA_FRAMING_CONFIG.defaultOptions.zoomBand) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(
    CAMERA_FRAMING_OPTION_BOUNDS.zoomBandMin,
    Math.min(CAMERA_FRAMING_OPTION_BOUNDS.zoomBandMax, n),
  );
}

/** Normalize a partial camera framing options bag into a clean immutable-ready shape. */
export function normalizeCameraFramingOptions(raw = null, base = CAMERA_FRAMING_CONFIG.defaultOptions) {
  const defaults = base || CAMERA_FRAMING_CONFIG.defaultOptions;
  const src = raw && typeof raw === 'object' ? raw : null;
  const leadAhead = src && typeof src.leadAhead === 'boolean'
    ? src.leadAhead
    : defaults.leadAhead !== false;
  const zoomBand = src && src.zoomBand !== undefined
    ? normalizeCameraZoomBand(src.zoomBand, defaults.zoomBand)
    : normalizeCameraZoomBand(defaults.zoomBand, CAMERA_FRAMING_CONFIG.defaultOptions.zoomBand);
  return { leadAhead, zoomBand };
}

/** Share of the picture the look point leads the ship by at `speed`: the page's camera and the worker's stand-in. */
export function velocityLeadFraction(speed, governedSpeed, lead = CAMERA_FRAMING_CONFIG.velocityLead) {
  const full = Math.max(lead.minSpeedWu + 1, governedSpeed * lead.fullSpeedMult);
  return lead.maxScreenFraction * Math.max(0, Math.min(1, (speed - lead.minSpeedWu) / (full - lead.minSpeedWu)));
}

/**
 * Resolve live camera framing options from state.settings.video (Settings CX-058 hook) and/or
 * state.camera.options (controller/runtime state). Settings overrides take precedence when explicitly set.
 */
export function resolveCameraFramingOptions(state, out = null) {
  const dst = out || { leadAhead: true, zoomBand: CAMERA_FRAMING_CONFIG.defaultOptions.zoomBand };
  const video = state && state.settings && state.settings.video;
  const camOpts = state && state.camera && (state.camera.options || state.camera.framingOptions);
  const defaults = CAMERA_FRAMING_CONFIG.defaultOptions;

  let leadAhead = defaults.leadAhead;
  if (camOpts && typeof camOpts.leadAhead === 'boolean') leadAhead = camOpts.leadAhead;
  if (video && typeof video.cameraLeadAhead === 'boolean') leadAhead = video.cameraLeadAhead;

  let zoomBand = defaults.zoomBand;
  if (camOpts && camOpts.zoomBand !== undefined) {
    zoomBand = normalizeCameraZoomBand(camOpts.zoomBand, zoomBand);
  }
  if (video && video.cameraZoomBand !== undefined) {
    zoomBand = normalizeCameraZoomBand(video.cameraZoomBand, zoomBand);
  }

  dst.leadAhead = leadAhead;
  dst.zoomBand = zoomBand;
  return dst;
}
