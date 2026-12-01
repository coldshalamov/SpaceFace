# CX-050: Light like the three reference frames: every glow has a source and lands on a surface

Chunk: H · Wave 4 · Owners: `07_LOOK_AND_LIGHT.md` (read it fully: §1 describes the three frames in words), the
renderer's lighting (`src/render/**`, Nocturne lights), and the materials

## The bar (01 §6, §8.4)
"Industrial machinery pushed to arcade energy, lit like a real place. Every glow has a source that you can point at;
light travels from it, is shaped by the geometry it passes, and lands on surfaces... Space is deep blue-black, never
grey; each region has a sky you would recognise in a screenshot; the key light is warm and the shadows are deep blue."

The three reference frames:
- Fable's blue braziers on rain-wet stone stairs;
- Freelancer's sunlit station before an emerald nebula;
- Dead Space's light shaft through corridor ribs.

They are local-only at `.devshots/director/references/` on the owner's machine. Never commit them.

## Build
1. **A light audit:** list every emissive, bloom and point/spot light in Swarm's Foundry and in Helios. Each glow
   must have:
   - (a) a source mesh you can point at;
   - (b) a light that lands on a nearby surface;
   - (c) no flat radial halo sprite.
   Fix or delete each failure.
2. **Wet and metal surfaces that catch light:** deck plating and hull materials need roughness variation (roughness
   maps), so key lights make readable specular highlights, like the braziers on wet stone.
3. **Volumetric shafts,** only where there is air or dust (the Foundry's hall, a dusty quarry): one cheap ray-marched
   or slice-based shaft from a light through geometry gaps, the Dead Space ribs. They must cost ≤ 0.8 ms at preset
   Low (CX-001's budget).
4. **Region skies:** each Adventure region and each Swarm arena has a sky you could recognise (CX-026's palettes).
   Space is deep blue-black (measure: the sky's mean luminance is low and its blue channel dominant, never grey).
5. **The key and shadow rule:** a warm key (2800-3600 K equivalent tint) and deep blue shadows (the shadow fill tint
   in blue), per scene.

## Targets
| Target | Measure |
|---|---|
| 100% of emissives on the show route have a source mesh and a light landing on a surface | the audit test (data) plus frames |
| 0 flat radial halo sprites on the show route | a grep or asset test |
| The sky check: mean RGB of sky pixels has B > R, B > G, and luminance < 0.08 | a frame metric |
| Side-by-side filmstrip vs the three frames' qualities (light from a source landing on a surface), judged in the receipt | the frames |

## Don'ts
- No bloom blur blobs as light (the owner: "cheapo web game techniques").
- Never change quality at runtime. Shafts are preset-gated once at boot.
