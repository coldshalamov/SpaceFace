#!/usr/bin/env node
// check-b1-tether-teaching.mjs — B1 massline control truth + production reel event path.
//
// Owner ruling 2026-12-13 (design/overhaul/00_RULINGS.md): F attaches the Rope and F again
// lets go, with a small launch. There is no throw on F, no hold-to-reel on F and no release
// window. This check proves:
//   1. B1 entry copy does not teach G (combat computer / auto-fire).
//   2. The dead tether:reelMax event is never listened for or emitted.
//   3. Rope entry uses the neutral rope verb on target acquire.
//   4. The latch follow-up says press the Rope key again to let go — never hold/reel/throw.
//   5. Driving the real onboarding system, tether:reel (loose or tight) teaches no throw line.
//   6. The tight-reel completion gate still works and B1 DONE resolves on tether:released.
//
// Drives the real onboarding system over the event bus — no synthetic reelMax event.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createBus } from "../src/core/eventBus.js";
import { onboarding } from "../src/systems/onboarding.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const src = readFileSync(join(ROOT, "src/systems/onboarding.js"), "utf8");
// The flight drills folded into the rope beat (five-beats): every authored line now lives
// in onboarding.js's one BEATS table; the drill module is deleted.
const authoredSrc = src;
const attachmentSrc = readFileSync(join(ROOT, "src/combat/attachments.js"), "utf8");

let sections = 0;
function ok(label) {
  sections++;
  console.log("  PASS " + label);
}

assert.doesNotMatch(authoredSrc, /Latch it\. G\./, "B1 must not teach Latch it. G. (G is combat computer)");
assert.doesNotMatch(authoredSrc, /tether:reelMax/, "B1 must not listen for dead tether:reelMax");
assert.match(src, /'Rope it\.'/, "rope entry uses the neutral rope verb on target acquire");
assert.match(src, /on:\s*'tether:latched', line: 'Press the Rope key again to let go\.'/,
  "the latch follow-up teaches the second press to let go");
assert.match(src, /Press \$\{hold\} again to let go\./, "the taught key line names press-again-to-let-go");
assert.doesNotMatch(authoredSrc, /Let go to throw/i, "the retired throw line is gone from onboarding");
assert.doesNotMatch(authoredSrc, /Hold to reel in|hold to reel/i, "F no longer teaches hold-to-reel");
assert.match(attachmentSrc, /bus\.emit\('tether:reel'/, "attachments.reel is the production tether:reel emitter");
assert.doesNotMatch(attachmentSrc, /tether:reelMax/, "attachments must not emit tether:reelMax");
ok("static B1 control + event contract");

function makeHarness() {
  const bus = createBus();
  const toasts = [];
  const state = {
    meta: { seed: 47 },
    simTime: 100,
    settings: { gameplay: { tutorialHints: true } },
    player: { hints: {} },
    playerId: "player",
    entities: new Map(),
    entityList: [],
    world: { activeSector: { stations: [], gates: [] } },
    nav: {},
    story: { beatIndex: 0 },
    onboarding: {
      active: true,
      finished: false,
      currentBeat: 0,
      beatDoneAt: {},
      firedFollowups: {},
      oreCollected: 0,
      pirateFled: false,
      tutorialLog: [],
    },
  };
  bus.on("toast", (p) => toasts.push(p));
  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers: {}, registry: null });
  // The rope beat only listens for its own training rock: stand it in as the live derelict.
  sys._derelictId = "wreck";
  sys._liveTrainingDerelict = () => ({ id: "wreck", data: { kind: "derelict" } });
  return { sys, state, bus, toasts };
}

function tutorialTexts(h) {
  const log = (h.state.onboarding && h.state.onboarding.tutorialLog) || [];
  return log.map((e) => e.text);
}

const h = makeHarness();
h.state.simTime = 105;
h.bus.emit("tether:latched", { targetId: "wreck", ownerId: "player" });
assert.equal(h.state.onboarding.firedFollowups["rope:tether:latched"], true, "tether:latched must fire the let-go follow-up");
assert.ok(tutorialTexts(h).some((t) => /Press (the Rope key|F) again to let go\./.test(t)),
  `latch follow-up must teach the second press to let go: ${JSON.stringify(tutorialTexts(h))}`);
assert.ok(!tutorialTexts(h).some((t) => /reel in|hold|throw/i.test(t)), "the latch follow-up never teaches reel or throw");
assert.equal(tutorialTexts(h).filter((t) => /Press (the Rope key|F) again to let go\./.test(t)).length, 1,
  "latch follow-up must fire exactly once");
ok("latch follow-up says press again to let go, once");

h.state.simTime = 110;
h.bus.emit("tether:reel", {
  actorId: "player",
  targetId: "wreck",
  attachmentId: "att1",
  before: 120,
  after: 90,
});
assert.equal(h.state.onboarding.firedFollowups["rope:tether:reel"], undefined, "after=90 > 60 must not fire the old cut follow-up");
assert.ok(!tutorialTexts(h).some((t) => /Let go to throw/i.test(t)), "loose reel must never emit the throw line");

h.state.simTime = 120;
h.bus.emit("tether:reel", {
  actorId: "player",
  targetId: "wreck",
  attachmentId: "att1",
  before: 72,
  after: 58,
});
assert.equal(h.state.onboarding.firedFollowups["rope:tether:reel"], undefined, "tight reel no longer teaches a throw follow-up");
assert.ok(!tutorialTexts(h).some((t) => /Let go to throw/i.test(t)), "tight reel must never emit the throw line");
assert.equal(h.state.onboarding.tetherReeled, true, "the tight-reel completion gate still records the reel");
ok("tether:reel teaches no throw line at either length");

h.state.simTime = 140;
h.bus.emit("tether:released", { targetId: "wreck" });
assert.ok(h.state.onboarding.beatDoneAt.rope != null, "rope DONE must still resolve on tether:released after a tight reel");
ok("release DONE preserved");

const h3 = makeHarness();
h3.state.simTime = 130;
h3.bus.emit("tether:reel", {
  actorId: "player", targetId: "wreck", attachmentId: "att1",
  before: 80, after: 60,
});
assert.equal(h3.state.onboarding.tetherReeled, true, "after=60 must count as tight (<= TETHER_REEL_MAX_WU)");
ok("boundary after=60 is tight");

const h4 = makeHarness();
h4.bus.emit("tether:reel", { before: 100 });
h4.bus.emit("tether:reel", { after: NaN });
assert.notEqual(h4.state.onboarding.tetherReeled, true, "missing/NaN after must not record a reel");
assert.ok(!tutorialTexts(h4).some((t) => /Let go to throw/i.test(t)), "invalid reel payload is a no-op");
ok("invalid reel payload is a no-op");

console.log("[check-b1-tether-teaching] PASS — " + sections + " sections green");
