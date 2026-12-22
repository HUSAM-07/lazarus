# Light (src/earth/light/)

References
- Hillaire 2020, *A Scalable and Production Ready Sky and Atmosphere Rendering Technique* (EGSR; slides: https://blog.selfshadow.com/publications/s2020-shading-course/). Tables, multiple-scattering series, coefficients.
- Bruneton & Neyret 2008 (transmittance table mapping): https://ebruneton.github.io/precomputed_atmospheric_scattering/
- three r187 `PMREMGenerator` (cube PMREM), and our own `render/raytrace.ts` for patching the light chunk.

How it works
- `atmosphere.ts`: transmittance 256×64 and multi-scatter 32×32, then the sky as ONE 3D table (azimuth 96 × elevation 192 × height 32,
  0–34 km), baked once: the sun is fixed and the planet bends away from under the camera, so height, elevation and azimuth are all it depends on.
  Same art-scaled planet (1,400 km) as `eBend`, so the baked horizon and the drawn one coincide.
- Haze: 24 × 48 × 32 (azimuth, elevation, distance² to 420 km) in a 768×48 atlas, redrawn only when camera height changes by 0.2 %. Two fetches
  in `eAerial`. Alpha is green transmittance; red/blue follow by a power. Above 1–9 km the last 38 % before the horizon melts into the limb;
  the drawn world fades to the dome's sea between 84 and 128 km from the origin (`eEdge`), hiding the terrain square's edge.
- `shadows.ts`: "height below which the sun is hidden", four 2560² layers (RG16F: height, distance to the blocker) along the sun's
  direction: downtown 2.1 m/texel, spaceport 1.4 m, range 14 m, far coast 100 m. Max-plus doubling, ten passes per 256-row band.
- `ShipShadow`: 1024² silhouette with mips; the mip is the penumbra (1 cm per metre of gap). Under 500 m only.
- `dome.ts`: far-plane triangle drawn after everything solid; sun disc; stars and nebula reused from `world/sky.ts`, turned so its sun is
  ours, fading in 9–25 km. Six PMREM skies by altitude band for the ship; `scene.environment` stays the ground's.

Art knobs (atmosphere.ts): `SUN_SPACE`, `SUN_PATH` (2: colour of a sun 9° up), `SKY_PATH`, `SKY_SUN`, `SKY_GAIN`, `MIE_S/A`. Sunlight gets whiter with height
but its brightness is held back (0.35th power): an eye adapts.

For shader writers
- `eSunColor` is sea-level sun; use `eSunAt(y)` for anything high (clouds, peaks). Units are irradiance: radiance = albedo × E / π.
- `eSky(dir)` is the sky seen from the GROUND (reflections); `eSkyFrom(dir)` from the camera's height (backgrounds).
- `eAmbient(n)`: sky + bounce for any normal. `eAerialAdd` / `{ additive: true }` for glows. All helpers work in vertex shaders too.
- `light.walker` (feet, or null): an analytic capsule in `eSun`. Things one texel row wide (lamp posts) are dropped from the baked casters.
- Bakes compile with compileAsync and let frames go by (`gpu.ts`: `compiled`, `nextFrame`): in the game's background build no main-thread
  task over 50 ms came from here; longest measured slice 20 ms.

Left: lamp posts and cranes' thin parts cast nothing; penumbra across a shadow's long side is one texel (1.4–2.1 m) whatever the distance;
haze is not shadowed (no shafts); reflections step between six altitude bands.
