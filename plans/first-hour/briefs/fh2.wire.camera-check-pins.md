# fh2-wire-camera-check-pins: check:camera and check:m1:tether-mass go green

- **Player gets:** Nothing directly; the two camera and tether guards run end to end again (follow-up to fh2-wire-camera-check-scripts, which fixed the import and legacy-spring fixture but left two stale pins red at HEAD).
- **Design call:** (1) scripts/check-m1-tether-mass-grounding.mjs:57 pins starter dry mass 33 but the live starter hull is 35: repin to the live value (read it from the data, do not hard-code a second copy if a data export exists) and repin any dependent numbers. (2) scripts/check-camera-velocity-language.mjs fails 2 groups at HEAD: decide for each failing group whether the code or the pin is right (the camera framing brain is src/render/cameraFraming.js; the chase composition was deleted), fix the pin to today's rule with the rule named in its message, or delete the assertion if it pins deleted behaviour. Then `npm run -s check:camera` and `npm run -s check:m1:tether-mass` exit 0.
- **Files:** scripts/check-m1-tether-mass-grounding.mjs, scripts/check-camera-velocity-language.mjs. **Lane:** render
- **Budget:** 30 minutes. **Seat:** ember. **Depends on:** none

Tier 1. Done when both npm scripts exit 0.
