# Ship visuals

`src/render/partsLibrary.js` selects the GLB. This folder handles fallback hulls and visible damage.
Forward is +X, up +Y, starboard +Z. Render yaw is `-entity.rot`.

`mesh.userData.updateDamageState` keeps critically damaged hulls recognizable.
`scripts/check-kestrel-damage.mjs` checks that Kestrel and other ships share damage thresholds.
