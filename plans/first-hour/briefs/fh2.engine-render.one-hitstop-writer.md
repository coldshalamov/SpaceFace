# fh2-engine-render-one-hitstop-writer: A hero hit stops the world once, from one place

- **Player gets:** A big hit freezes the world for under a tenth of a second, exactly once, with the camera and the rope agreeing.
- **Feel / skill / environment:** Feel: weight, never a stutter. Skill: rhythm of hero beats. Environment: none.
- **Design call:**
- Advisor call 1: "a whole-world stop of at most 60 ms through timeEffects". After the time-beats job, three other writers exist: the camera hold (`camera.js` 884-896), the mass-line release snap "render-phase hitstop" (`masslinePresentation.js` 781) and `feel.js` 1248. Delete them; they listen to the one `hero:beat` stop through `timeEffects.js`.
- The single `src/core/timeEffects.js` entry is built by `fh2-engine-render-hitstop-time-effects` (sim lane); this job moves camera, mass-line and feel callers onto it and deletes their own stop writers. Moved to wave 2: a hit that stops the world twice is felt on the first big throw.
- **Build:**
1. Remove the three writers; keep death-cam hold (a camera framing, not a stop).
2. Test: only `timeEffects` changes the presentation scale on a hero beat; the other modules never write it.
- **Files:** src/render/camera.js, src/render/masslinePresentation.js, src/render/feel.js, test/hero-beat-stop.test.mjs (new). **Lane:** render
- **Deletes:** The camera hold, release-snap hitstop and feel.js hitstop writers.
- **Done means on:** Always.
- **Check:** `node --test test/hero-beat-stop.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-time-beats-presentation, fh2-engine-render-hitstop-time-effects
- **Wave:** 2
