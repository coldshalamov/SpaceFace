# CX-fh2-wire-impact-dedupe-consequences-R — refute commit e0008cd5e82
**Changes:** read-only refutation, no player change.
**Number:** a concrete failing case or "holds".
**Budget:** 25 minutes.

READ-ONLY: change no tracked file.

Refute commit e0008cd5e82 (Contacts deliver their full crash consequences) and the brief plans/first-hour/briefs/fh2.wire.impact-dedupe-consequences.md. Questions, each answered with what the player sees if wrong: (1) can a thrown rock/body into an enemy still lose its consequence (cooldown bypass, tear-off chips, sustained-contact gate)? (2) can the bypass make a sustained shove spam consequences or damage every tick, so crashes double-hurt? (3) does physics.js diff carry unrelated or line-ending noise? Run the focused test through `node scripts/test-kit/own-tree.mjs --own=src/core/physics.js,src/systems/collisionConsequences.js,test/physics-impact-once-per-contact.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/physics-impact-once-per-contact.test.mjs`. Report HOLDS or REFUTED with the concrete case.
