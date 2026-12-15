# src/onboarding/

Pure first-hour predicates. `src/systems/onboarding.js` writes `state.onboarding` and speaks lines.
See `docs/systems/story.md` and `docs/systems/progression.md` for the first-hour flow.

- No DOM and no `Math.random`. Placement uses the caller's rng.
- Rescue and the drill are optional. They must not freeze the sim or block story after the rail is torn down.
- Completion reads live positions and velocities. Do not set a beat done from a toast.
- Verb shelf copy is keyed. One line per verb per save.
