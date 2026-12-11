// The default settings object a fresh profile starts from. A zero-graph leaf (it imports only the
// stamp versions and the video defaults): the title chunk builds its own state from this before the
// game graph exists, and createGameState fills a New Game with the same defaults.
import { AUDIO_DEFAULT_MUTE_VERSION, AUTO_FRAME_CAP_VERSION, GAME_MOTION_DEFAULT_VERSION, SHADOWS_DEFAULT_VERSION, STUNT_MOMENTS_DEFAULT_VERSION, RESOLUTION_DEFAULT_VERSION } from './graphicsProfileBootstrap.js';
import { DEFAULT_VIDEO_FRAME_CAP, DEFAULT_WORLD_RESOLUTION } from './videoSettingsDefaults.js';

export function defaultSettings() {
  return {
    uiScale: 1,
    // RC-GLASS 474: the glass preset (clean | hauler | fighter) — which instruments stay lit;
    // persisted with the rest of settings, so it survives reload.
    glassPreset: 'clean',
    audio: {
      master: 0.55,
      sfx: 0.7,
      music: 0.32,
      // PQ-158.00: the designed sample library is the default voice — new games start unmuted.
      // Stored profiles keep the player's own choice (graphicsProfileBootstrap owns that migration).
      muted: false,
      muteOnFocusLoss: false,
      mono: false,
      nightMode: false,
      // FB-100: the voice gate (barkDirector reads `audio.voice !== 0`) and the five channel
      // buses (audioSystem falls back to 0.7 when absent) are real keys now — same values as
      // the fallbacks they replace, so the shipped mix is unchanged.
      voice: 1,
      engine: 0.7,
      ambient: 0.7,
      combat: 0.7,
      ui: 0.7,
      comms: 0.7,
      defaultMuteVersion: AUDIO_DEFAULT_MUTE_VERSION,
    },
    // renderScale raised from 0.85 after a matched A/B on the 60fps target hardware
    // (Intel iGPU, ANGLE/D3D11, 1920x1080, 20s warmup so authored admission had settled): baseline
    // p95 16.80ms max 17.20ms vs full-res p95 16.80ms max 17.00ms. Identical — the frame is
    // vsync-locked with headroom at 44-108 draw calls, so 85% resolution was quality given away for
    // perf that was never needed. Evidence: .devshots/gfx/ab2-a-base.json vs ab2-b-quality.json.
    // shadows default OFF (2026-09-21 owner report): at the ~1 WU/texel the neighbourhood ortho
    // affords, sun shadow-maps read as crawling miscolored clumps, not depth. The pooled contact
    // shadow carries grounding; the toggle/Quality preset still live-applies the opt-in pass.
    // shadowsDefaultVersion stamps the migration policy (graphicsProfileBootstrap owns it).
    video: { resolution: DEFAULT_WORLD_RESOLUTION, resolutionDefaultVersion: RESOLUTION_DEFAULT_VERSION, renderScale: 1.0, bloom: true, bloomStrength: 0.40, bloomThreshold: 1.0, vsync: true, fov: 50, particleQuality: 'medium', engineTrails: true, pixelRatioCap: 2, motionReduce: false, shadows: false, shadowsDefaultVersion: SHADOWS_DEFAULT_VERSION, autoFrameCapVersion: AUTO_FRAME_CAP_VERSION, nocturne: true, nocturneShadows: false, nocturneAtmosphere: true, nocturneQuality: 'auto', energyMaterials: true, renderGraph: false, dynamicResolution: false, qualityMode: 'manual', chaseClose: false, qualityPreset: 'medium', frameCap: DEFAULT_VIDEO_FRAME_CAP, bloomLevels: 2, postFx: true, sharpen: false, screenShake: 100, brightness: 1, hudScale: 1, hudOpacity: 1, arcadeEffects: 'full' },
    // Capture is strictly opt-in: while this is off the flight-clip recorder never installs —
    // no captureStream, no MediaRecorder, no per-frame present hook in flight (the recorder
    // killed the renderer on machines without a power-efficient encoder). The logbook's
    // stills come from the sim-side pose tape instead.
    capture: { recordFlightClips: false },
    gameplay: {
      // 300s default: the worker-lane autosave captures in one synchronous task,
      // which stalls sim ticks for its full duration on mature saves. Until the
      // capture is sliced, a longer interval trades a staler recovery point for
      // materially fewer blocking pauses per session — the user-authorized
      // playability tradeoff. Still selectable Off/60/120/300 in Settings.
      autosaveIntervalS: 300,
      tutorialHints: true,
      // Floating damage numbers are on by default; the toggle (Settings -> Gameplay) turns them off.
      // This is the one damage-numbers key: floatingText suppresses on `=== false`.
      damageNumbers: true,
      difficulty: 'standard',
      pauseOnFocusLoss: true,
      physicsBackend: 'rapier-dynamic',
      aiBackend: 'sg06-tactical',
      // Explicit runtime profile (Phase 2). Never inferred from host environment.
      runtimeProfile: 'production',
      // R17 (2026-11-20): new profiles fly the scheme a stranger expects — the ship faces the cursor,
      // W/S thrust and brake, A/D strafe. Pilot (A/D turn) stays one Settings row away.
      controlScheme: 'helm-assist',
      controlSchemeV2: true,
      orbitAssistStrength: 'standard',
      // FB-001: the pursuit-slot chase assist, re-surfaced as an opt-in assisted-flight option.
      // Default off so the default route, its feel, and every golden stay exactly as shipped;
      // flightV3 gates on strict `=== true` for the same reason.
      pursuitSlotAssist: false,
      // VERB-17: auto-target aim correction. Full is the authored solution (the behaviour
      // everything shipped with); off is zero correction. Persisted like the orbit assist.
      targetAssistStrength: 'full',
      masslineReleaseAssist: 'snap',
      stuntMoments: 'flow',
      stuntMomentsDefaultVersion: STUNT_MOMENTS_DEFAULT_VERSION,
      gameSpeed: 1,
      // FB-019: three-state hit pips (shield ring / armor chevron / hull cross) at the impact
      // point. A control receipt independent of damage numbers — they stay on when numbers are
      // off; this key turns the pips themselves.
      hitPips: true,
    },
    controls: {
      bindings: null,       // null = use input.js DEFAULT_BINDINGS; populated on first rebind
      masslineBindingProfile: 'space-v1', // new profiles: Space primary + persistent F alias
      flightMode: 'assisted',
      // CONTROLLER-1: 'twinstick' is the shipping pad scheme — left stick is a world-frame
      // drive vector, right stick aims and steers the nose. 'drive' remains as the legacy
      // wheel-like opt-out (left stick = yaw + throttle); old saves normalize to it and the
      // one-shot pad-connect toast points those profiles at the default. schemeSuggested is
      // that toast's latch.
      // FB-004: curve/feel tuning. 'linear' + deadzoneRight = deadzone + sensitivity 1 reproduces
      // the shipped numbers exactly; 'expo' softens the center without losing the edges, and the
      // right stick's deadzone is its own axis so aim jitter never tunes out fly precision.
      gamepad: {
        enabled: true, deadzone: 0.12, invertY: false, scheme: 'twinstick', schemeSuggested: false,
        curve: 'linear', deadzoneRight: 0.12, sensitivityAim: 1, sensitivityFly: 1,
        // FB-002/B117: which face-button vocabulary prompts print — 'xb' A/B/X/Y, 'ds'
        // DualShock shapes, 'fh' Field Hardware circled letters. Speech and prompt chips
        // both read this one address.
        glyphSet: 'xb',
      },
      // FB-004: pointer aim gets the same tuning maturity — a sensitivity multiplier on the
      // normalized cursor axis and an invert for players who read screen-up as world-down.
      mouse: { sensitivity: 1, invertY: false },
    },
    // Accessibility (V2 §9/§12). motionReduce lives under video (feel/vfx read it there); uiScale is the
    // root field above. These are the net-new a11y fields driven by src/ui/accessibility.js.
    accessibility: {
      colorblindMode: 'none', highContrast: false, flashReduce: false, dyslexiaFont: false,
      // Full by default: the OS reduced-motion hint is an explicit opt-in (System), never a silent
      // one — Windows "Animation effects: off" is a desktop tweak, not a request to strip combat feel.
      motionPreference: 'full', motionAsked: false, motionPrompted: false, motionDefaultVersion: GAME_MOTION_DEFAULT_VERSION, captions: false, audioCues: true, captionSize: 'medium', captionBackground: true,
      // FB-005: rumble is its own accessibility axis — 'off' | 'low' | 'full'. Reduce-motion is
      // vestibular and deliberately does NOT silence it; a calmer screen often wants more haptic
      // feedback, not less. Profile-scoped (never inside a save slot).
      haptics: 'full',
      // FB-113: per-verb set of hold verbs that toggle on press instead of requiring a sustained
      // hold — boost, brake, bulletTime, tether (Massline hold), reelIn, reelOut. Empty = off.
      holdToToggle: {},
    },
  };
}
