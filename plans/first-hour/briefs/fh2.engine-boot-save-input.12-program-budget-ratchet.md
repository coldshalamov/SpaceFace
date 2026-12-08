# fh2-engine-boot-save-input-12-program-budget-ratchet: The number of shader programs is held to a budget, and the biggest variant family becomes uniforms

- **Player gets:** Less to compile on the cold first launch and fewer programs for the GPU driver to hold; no look changes.
- **Feel / skill / environment:** Feel: faster first start. Skill: none. Environment: none.
- **Design call:**
- Critic defect 7: the live set is 166 programs (T4 Swarm) to about 300, against INVARIANTS I16 (28 to 40) and `PROGRAM_KEY_BUDGET = 40` (`programCanon.js` 509). The extra programs are per-material defines and custom ShaderMaterials. A named render stage, not a contingency.
- Design call: `test/program-budget.test.mjs` runs `programKeyTable` (`programCanon.js` 597) over the Swarm and Adventure opening material sets and fails above a committed ratchet number (`design/program/engine/program-budget.json`, only ever lowered). The failure output groups keys by the define that separates them. The family converted is the TINT family: the hull-material variants that differ only by a tint or emissive colour define; they become the instance colour attribute from `fh2-engine-render-instance-appearance-channels`. The light-count family goes second only if the tint family leaves the count above the ratchet (light count is already constant from `fh2-engine-render-light-pool-uniform`) and lowers the ratchet to the new count. This is a visible render change, so the builder shoots `node scripts/engine/world-stills.mjs` on the hull materials before and after, opens both PNGs, and the two must look identical.
- **Build:**
1. Write the test and the ratchet file with today's count.
2. Convert the largest define family; regenerate stills with `scripts/engine/world-stills.mjs` and open both.
3. Lower the ratchet; the test now fails if anyone adds back.
- **Files:** src/render/programCanon.js, src/render/sharedMaterialRoles.js, design/program/engine/program-budget.json (new), test/program-budget.test.mjs (new). **Lane:** render
- **Deletes:** The define variants of the converted family.
- **Done means on:** Every launch.
- **Check:** `node --test test/program-budget.test.mjs`; `node scripts/engine/world-stills.mjs` before and after on the hull and tint materials, both opened and compared by the builder.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-engine-render-light-pool-uniform
- **Wave:** 3
