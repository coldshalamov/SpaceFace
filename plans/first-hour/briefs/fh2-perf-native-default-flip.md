# Preserve the pilot's resolution and keep the reference laptop at 720

`fh2-perf-native-default-flip` · Risk 3

The Intel integrated graphics run in batch M missed simulation pace in both doors at the existing setting. Increasing the raster would spend more GPU time without fixing the simulation. Keep the 720 short-side target for new and unspecified profiles. Respect explicit 720, 1080 and native, including old profiles. Preserve the display-size HUD. The graph uses CAS below display size and FXAA at native size for single-sampled targets.

The next opportunity to change the default is a normal integrated run with native Balanced GPU time at or below 11 ms median and stable movement and delivery in both modes. A result on one hardware class applies only to that class. Keep settings available throughout.

Run `node --test test/graphics-profile-bootstrap.test.mjs test/frame-cap-fixed.test.mjs test/pq-165-00-presets.test.mjs`. Exercise the stored profile, actual raster plan and graph targets together.
