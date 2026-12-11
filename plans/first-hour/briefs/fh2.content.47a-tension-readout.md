# fh2-content-47a-tension-readout: the rope HUD shows the tow's strain as a percentage

- **Player gets:** while towing in 47-A, the rope readout shows the existing rope-tension fraction as a plain percentage.
- **Design call:** read the landed rope-tension value; build no mass system.
- **Files:** `src/ui/masslineHud.js`, `test/massline-hud-tension-percent.test.mjs`. **Lane:** sim
- **Check:** one test on the live HUD model; ui-bench still of the rope readout opened and looked at.
- **Budget:** 40 minutes.
