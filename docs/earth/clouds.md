# Clouds

Volumetric cumulus deck (1,350–3,700 m) with 2D cirrus at 9 km. `src/earth/clouds/`: `weather.ts` (where), `bake.ts` (noise), `shaders.ts`, `index.ts` (pass, shadows, `densityAt`).

**How it works**
- *Where*: a 64 km tiling field of cells (equalised, so "coverage 0.4" covers 40%) drifting at 10 m/s, cut by a fixed 131 km region map: 10% over the harbour, Manhattan and the way in from the south (stretched towards the sun, whose clouds would shade the city from 4–10 km away), 54% at sea, 22% over the near Highlands so their ridges show, 64% behind them. The wind starts nine minutes in: the first half hour keeps the airfield and the city in sun. Both made on the CPU, so `densityAt(x, y, z)` agrees with the picture. Height follows the size of the whole group.
- *Shape*: Perlin–Worley 128³ over 5.2 km in one channel (one fetch a sample), eroded by Worley 64³ over 940 m, plus 200 m and 45 m repeats close by.
- *March*: up to 230,400 rays and never over 0.4 of an axis (about a quarter of each at 1440p; low quality 105,000 and 0.27, with 56 steps), 88 steps of about four pixels, three times longer in clear air. Rays run in the bent space the scene is drawn in, where true height along a ray is a parabola: exact entry and exit, right to the horizon.
- *Light*: dual-lobe HG (0.8 / −0.25), three octaves (two of Wrenninge's, the last a 1/(1 + τ) diffusion tail so the heart of a cloud stays white), five doubling steps to the sun (the first with detail, so billows shade each other), powder away from the sun, ambient from `eAmbient` and the zenith, haze from `eAerial`. Within ~160 m of the eye the light is lifted and made neutral: a white-out with the finest noise streaming past.
- *Resolve*: four offset frames fill a grid twice as fine. History is reprojected at the cloud's own mean distance, clipped to this frame's neighbours (variance), dropped when something else was in front, or on a camera cut (over 600 m or 30° in a frame).
- *Composite*: neighbours weighted by matching scene depth; a surface in front of the cloud's first metre gets none.
- *Shadows*: 1024² over 82 km, along the sun's rays, one of 16 tiles a frame, snapped; published as `eCloudShadow` (transmittance) and `eCloudShadowRect` (x0, z0, 1/size, strength).

**References**
- Schneider & Vos 2015, Schneider 2017/2022 (Nubis): Perlin–Worley, height profiles, powder.
- Hillaire 2016, *Physically Based Sky, Atmosphere & Cloud Rendering in Frostbite*: https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016_pbs_frostbite_sky_clouds.pdf (octaves from Wrenninge 2013, energy-conserving steps).
- Toft, Bowles & Zimmermann 2016: https://arxiv.org/abs/1609.05344 (long steps in clear air, reprojection, jitter).
- takram three-clouds: https://github.com/takram-design-engineering/three-geospatial (step sizes and sun-march lengths to compare against).
