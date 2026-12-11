---
name: shaders
description: Use when writing, debugging, porting, or optimizing a GPU shader (fragment, vertex, or compute; GLSL, HLSL, WGSL; Shadertoy, twigl, WebGL/WebGPU, GameMaker, game engines). Covers coordinate setup, procedural noise and fBm, SDFs, raymarch/raymarcher loops (sphere tracing, soft shadows, volumetrics), dither (Bayer, blue noise), blur and bloom, anti-aliasing (fwidth, FXAA), CRT and chromatic aberration, gamma, tonemapping and OkLab, 2D/3D lighting, normal maps, shadow maps, 2D GI and radiance cascades, multi-pass buffers, and GPU limits. Language-agnostic techniques distilled from Xor's GM Shaders Mini.
---

# Shaders

A fragment shader is a pure function evaluated in parallel for every pixel: coordinates and
uniforms in, one colour out. It can't see its neighbours' results. To read other pixels, render
a pass to a texture and sample it, or use screen-space derivatives within a 2×2 quad. Most
techniques below are ways of building a picture under that constraint.

The techniques are language-agnostic. Snippets use GLSL syntax as notation. Before writing for
another language or engine, see the porting table in
[references/pipeline.md](references/pipeline.md#porting-between-languages).

## Start every fragment shader the same way

```glsl
vec2 uv = fragCoord / res;                      // 0..1 across the target: texture lookups
vec2 p  = (fragCoord - 0.5*res) / res.y;        // centred, aspect-correct: y in -0.5..0.5
```

- Use `uv` to sample the input image, and `p` to draw shapes, noise and raymarch rays. Shapes
  drawn in `uv` stretch with the aspect ratio.
- Measure pixel-sized things in pixels: `px = uv*res`, a 2 px outline, a 5 px blur step.
- Know which way y points. OpenGL and Shadertoy are y-up; D3D, Metal, WebGPU and most 2D engines
  are y-down.
- A sprite on an atlas does not have 0..1 UVs. Convert to local UVs first
  ([pipeline.md](references/pipeline.md#atlases)).

## Workflow

1. **Pick the technique** from the index below and read its reference section before writing
   code.
2. **Build in layers,** checking the output after each one: coordinates, then shape or pattern,
   then colour, then lighting, then post-processing. Output intermediates directly as colour
   (`vec4(vec3(d), 1)`) to see them.
3. **Anti-alias every hard edge** you generate: `clamp(0.5 + d/fwidth(d), 0, 1)`, never `step`.
4. **Work in linear colour.** Decode authored colours and textures, light and blend, tonemap if
   values exceed 1, then encode once. Dither the 8-bit output if gradients band.
5. **Check the budget** (taps, loop counts, resolution) and precision against the target
   hardware.
6. **Test** at several resolutions and aspect ratios, after running a long time (time × 1000),
   and on the lowest target GPU.

## Technique index

| Task | Technique | Reference |
| --- | --- | --- |
| Pixelate, rotate, scale, remap, stripes | Coordinate math, `mix`, `dot`, matrices | [math.md](references/math.md) |
| Even sample patterns (blur, bokeh, shadows) | Golden-angle / Vogel disk | [math.md](references/math.md#golden-ratio-sampling) |
| Edge detection, AA width, flat normals | `dFdx`/`dFdy`/`fwidth` | [math.md](references/math.md#screen-space-derivatives) |
| Random, grain, clouds, terrain, cells | Hash, value, Perlin, simplex, Worley, fBm | [procedural.md](references/procedural.md) |
| Cheap noise inside loops | Dot noise, baked textures | [procedural.md](references/procedural.md#dot-noise) |
| Flowing fluid or fire look in one pass | Turbulence (domain warping) | [procedural.md](references/procedural.md#turbulence) |
| Stars, rain, scattered sprites | Layered rotated grids | [procedural.md](references/procedural.md#efficient-chaos-layered-grids) |
| Liquid from particles | Metaball threshold | [procedural.md](references/procedural.md#2d-particle-fluids) |
| Crisp 2D shapes, outlines, glows | SDF primitives and operators | [sdf-raymarching.md](references/sdf-raymarching.md) |
| Distance field / outline from a sprite or mask | Jump flooding | [sdf-raymarching.md](references/sdf-raymarching.md#jump-flooding) |
| 3D scenes without meshes | Sphere tracing, normals, soft shadows, AO | [sdf-raymarching.md](references/sdf-raymarching.md#sphere-tracing) |
| Glow volumes, smoke, clouds | Volumetric raymarching | [sdf-raymarching.md](references/sdf-raymarching.md#volumetric-raymarching) |
| Fractals, voxel worlds | Mandelbrot/KIFS, DDA | [sdf-raymarching.md](references/sdf-raymarching.md#fractals) |
| Retro palette, banding removal, sample jitter | Bayer / blue-noise dithering | [post-processing.md](references/post-processing.md#dithering) |
| Blur, depth of field | Separable, Kawase, disk, mip blur | [post-processing.md](references/post-processing.md#blur) |
| Glow around bright things | Bloom chain | [post-processing.md](references/post-processing.md#bloom) |
| Jagged edges | Analytic AA, FXAA | [post-processing.md](references/post-processing.md#anti-aliasing) |
| Lens / glitch fringes, retro monitor | Chromatic aberration, CRT mask | [post-processing.md](references/post-processing.md#chromatic-aberration) |
| Letterbox, crop, pixel-art upscale | Fit/fill math, sharp bilinear | [post-processing.md](references/post-processing.md#screen-fit-fill-and-pixel-art-scaling) |
| Muddy blends, harsh falloff, blown highlights | Linear colour, tonemapping | [color.md](references/color.md) |
| Perceptual gradients, palettes | OkLab | [color.md](references/color.md#oklab) |
| Screen, overlay, other blend modes | Shader blend modes | [color.md](references/color.md#blend-modes-in-a-shader) |
| 2D lights, many lights | Light buffer, forward vs deferred | [lighting.md](references/lighting.md) |
| Bumpy sprites, 3D surface detail | Normal maps, Lambert, Blinn-Phong | [lighting.md](references/lighting.md#normal-maps) |
| Shadows | Shadow maps, PCF, cascades, height-map shadows | [lighting.md](references/lighting.md#shadow-maps) |
| Light shafts | Shadowed volumetric fog | [lighting.md](references/lighting.md#volumetric-fog-with-shadows) |
| 2D global illumination | SDF raymarch GI, radiance cascades | [lighting.md](references/lighting.md#2d-global-illumination) |
| Sky, reflections | Equirectangular env maps | [lighting.md](references/lighting.md#environment-maps) |
| Wind, water, billboards | Vertex displacement, corner IDs | [pipeline.md](references/pipeline.md#vertex-shader-techniques) |
| Multi-pass effects, trails, simulations | Ping-pong and feedback targets | [pipeline.md](references/pipeline.md#multi-pass-ping-pong-feedback) |
| G-buffers, object IDs | MRT | [pipeline.md](references/pipeline.md#mrt) |
| Too slow | Optimization rules, limits | [pipeline.md](references/pipeline.md#optimization) |
| Port a Shadertoy, twigl, HLSL or WGSL shader | Porting tables | [pipeline.md](references/pipeline.md#porting-between-languages) |

## Debugging

| Symptom | Likely cause | Check |
| --- | --- | --- |
| Black or blank pixels | NaN: `sqrt`/`log` of a negative, `pow(neg, y)`, `asin`/`acos` outside ±1, `0/0`, uninitialized variable | Paint `isnan(x) \|\| isinf(x)` magenta; clamp inputs |
| Uniform has no effect | Name mismatch between CPU and shader, so the value stays 0; or the compiler removed an unused uniform | Print the uniform location; output the value as colour |
| Works on desktop, broken on mobile | `mediump` default, sin-hash precision, missing extension | `highp` for positions, time, noise and big-atlas UVs |
| Breaks after minutes of runtime | Unbounded `time` losing precision | Wrap time; test at time × 1000 |
| Stretched shapes | Coordinates divided by `res` on both axes | Divide by `res.y` |
| 1-pixel seam line | Mip selection at a `fract` or `atan` discontinuity | `textureGrad` with continuous derivatives |
| Dark, muddy halos on blur or blend | Blending in sRGB space | Decode → blend → encode |
| Banding in gradients or lights | 8-bit target or output | Float targets; dither the output |
| Effect clipped at the sprite edge | Fragments exist only inside the quad | Expand the quad or pad the texture |
| Tiling breaks for negative coords after a port | `fmod` / `%` truncate, GLSL `mod` floors | `a - b*floor(a/b)` |
| Shape rotates the wrong way | `M*v` vs `v*M`, or a y-down screen | Pick one convention; flip y |
| Varies between GPUs | `round(0.5)`, uninitialized variables, sin-hashes | `floor(x + 0.5)`, init everything, integer hash |

To inspect an unknown value, output `vec4(v/scale, 0, 0, 1)` and adjust `scale` until you see a
gradient, or output `tanh(v)` to see any range with its order preserved. Use RenderDoc to capture
real frames.

## Budgets and defaults

- Texture taps: about 32 per pixel per pass is a safe cap. Prefer more passes with fewer taps.
  Use separable passes, and run blur, bloom, fog and GI at ½–¼ resolution.
- Raymarch: 64–100 steps, hit epsilon about `0.001*t`, max distance by scene. Scale steps by
  0.5–0.8 for inexact fields.
- fBm: 4–6 octaves, persistence 0.5, rotate each octave.
- Float targets (RGBA16F) for anything above 1 or accumulated over several passes: HDR, light
  buffers, bloom, feedback, distance fields.
- Nearest filtering for data textures (dither matrices, blue noise, JFA seeds, IDs, voxel maps).
  Linear filtering for images.
- Branch on uniforms freely. Avoid per-pixel divergence inside hot loops.

## Corrections to the source posts

The posts these notes come from contain errors. If you read them directly, use these
corrections:

- 2D gradient noise spans about ±0.707, not ±√2.
- The fBm matrix `mat2(1.6, 1.2, -1.2, 1.6)` rotates by 36.87°, not 143°.
- The fit and fill labels in the scaling post are swapped: dividing by `min(res)` fits (letterbox),
  and dividing by `max(res)` fills (crop).
- The bloom post's 3×3 box divides by 25. Divide by 9.
- The in-shader alpha-over shortcut `min(a1 + a2, 1)` squares alpha; use Porter–Duff over.
- Volumetric front-to-back compositing must add, `acc += (1 - acc.a)*a*vec4(rgb, 1)`. The post's
  `mix` form scales down the samples already accumulated.
- HLSL `atan2` takes `(y, x)`, the same order as GLSL `atan`.
- Radiance cascades part 1 inverts the visibility rule. Merge only when the near interval missed.
- Mipmaps don't require power-of-two textures on modern APIs, and anisotropic filtering costs no
  extra memory.

## Related skills

- `three-webgl-game`, `react-three-fiber-game`: Three.js `ShaderMaterial` and post-processing
  integration.
- `web-game-foundations`, `phaser-2d-game`: 2D engines where these effects run as filters or
  pipelines.

## Sources

Distilled from Xor's [GM Shaders Mini](https://mini.gmshaders.com) (80 posts, 2022–2026) and
its guest posts by Yaazarai, Oakleaff, and others. Each reference file links its source posts.
Several posts are subscriber-only past their intro: Voxels, Voxels 2, Signed Distance Fields,
Efficient Chaos, Volumetric Raymarching, Blur Philosophy 2, Functions: Tanh, Reading Math
Papers, and 10 Levels of Shader Math. Material those posts would cover comes from standard
published algorithms (Amanatides–Woo DDA, Inigo Quilez's SDF articles, Ottosson's OkLab,
Narkowicz's ACES fit, Jimenez's bloom chain), cited where used.
