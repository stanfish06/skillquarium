---
name: shaders
description: Use when writing, debugging, porting, or optimizing a GPU shader (fragment, vertex, or compute; GLSL, HLSL, WGSL; Shadertoy, twigl, WebGL/WebGPU, GameMaker, game engines). Covers coordinate setup, procedural noise and fBm, SDFs, raymarch/raymarcher loops (sphere tracing, soft shadows, volumetrics), dither (Bayer, blue noise), blur and bloom, anti-aliasing (fwidth, FXAA), CRT and chromatic aberration, gamma, tonemapping and OkLab, 2D/3D lighting, normal maps, shadow maps, 2D GI and radiance cascades, multi-pass buffers, and GPU limits. Includes GGX PBR, BRDF sampling, image-based lighting, toon and halftone shaders, Kuwahara, temporal AA (TAA), stochastic filtering, Gaussian splatting, Gerstner waves and compute fluid simulation. Covers spline evaluation, Bézier distance, Catmull-Rom, Hermite, PCHIP, NURBS, curvature and cubic B-spline texture filtering.
---

# Shaders

Jump to the relevant formula. Preserve its coordinate frame, sign conventions and sampling
measure when [porting](references/pipeline.md#porting-between-languages).

## Technique index

| Task | Technique | Reference |
| --- | --- | --- |
| Orient a sample lobe, align two vectors | One-reciprocal frame, shortest rotation without trigonometry | [math.md](references/math.md#frames-and-rotations) |
| Diagonal edge coverage | Integrate the affine edge over a square pixel | [math.md](references/math.md#exact-square-pixel-coverage-for-a-linear-edge) |
| Blend height layers without a tangent frame | Surface gradients and the mask product rule | [math.md](references/math.md#height-gradients-without-a-uv-tangent-frame) |
| Mip seam at atan wrap | Analytic polar gradients | [math.md](references/math.md#seam-free-polar-gradients) |
| Smooth lattice noise in one tap | Quintic coordinate warp | [math.md](references/math.md#curves-smoothstep-quintic-tanh) |
| Variable blur radius | Gaussian weights with one exponential per kernel | [math.md](references/math.md#incremental-gaussian-weights) |
| Disk and hemisphere samples | Golden-angle recurrence | [math.md](references/math.md#golden-ratio-sampling) |
| Paths, animation, monotone ramps | [Hermite and Bézier](references/splines.md#hermite-and-bezier-spans), Catmull-Rom, PCHIP, modified Akima | [splines.md](references/splines.md#choosing-knot-slopes) |
| Smooth silhouettes and strokes | [C² to C⁴ fits](references/splines.md#global-interpolation), Hobby, G² and κ-curves, curvature profiles | [splines.md](references/splines.md#designing-curvature) |
| Curve distance, dashes, circular arcs | Closest point, arc-length inversion, [NURBS](references/splines.md#rational-curves) | [splines.md](references/splines.md#distance-and-arc-length) |
| Reconstruct a volume, height patch or UV warp | Cubic filtering, [tensor patches and thin-plate splines](references/splines.md#patches-and-warps) | [splines.md](references/splines.md#cubic-texture-filtering) |
| Random, grain, clouds, terrain, cells | Hash, value, Perlin, simplex, Worley, fBm | [procedural.md](references/procedural.md) |
| Cheap noise inside loops | Dot noise, baked textures | [procedural.md](references/procedural.md#dot-noise) |
| Flowing fluid or fire look in one pass | Turbulence (domain warping) | [procedural.md](references/procedural.md#turbulence) |
| Stars, rain, scattered sprites | Layered rotated grids | [procedural.md](references/procedural.md#efficient-chaos-layered-grids) |
| Liquid from particles | Metaball threshold | [procedural.md](references/procedural.md#2d-particle-fluids) |
| Cel shading, shadow bands | Filtered palette thresholds | [stylization.md](references/stylization.md#cel-shading) |
| Ink strokes, comic dots | Integrated hatching, area-correct halftones | [stylization.md](references/stylization.md#hatching-and-halftones) |
| Painterly brush strokes | Anisotropic Kuwahara filter | [stylization.md](references/stylization.md#painterly-kuwahara) |
| Hide tiled colour repetition | Motif recolouring with filtered IDs | [stylization.md](references/stylization.md#recolouring-repeated-motifs) |
| Crisp 2D shapes, outlines, glows | SDF primitives and operators | [sdf-raymarching.md](references/sdf-raymarching.md) |
| Distance field / outline from a sprite or mask | Jump flooding | [sdf-raymarching.md](references/sdf-raymarching.md#jump-flooding) |
| 3D scenes without meshes | Sphere tracing, normals, soft shadows, AO | [sdf-raymarching.md](references/sdf-raymarching.md#sphere-tracing) |
| Thin surfaces vanish or CSG is slow | Lipschitz bounds and cell pruning | [sdf-raymarching.md](references/sdf-raymarching.md#bounds-and-cell-pruning) |
| Glow volumes, smoke, clouds | Volumetric raymarching | [sdf-raymarching.md](references/sdf-raymarching.md#volumetric-raymarching) |
| Fog changes with step count | Single scattering and exact constant segments | [volumes-splats.md](references/volumes-splats.md#single-scattering-in-fog) |
| Render Gaussian splats | Project and filter ellipses | [volumes-splats.md](references/volumes-splats.md#projected-gaussian-footprints) |
| Density or stochastic splats | [Gaussian ray integral](references/volumes-splats.md#gaussian-optical-depth-along-a-ray), Poisson point counts | [volumes-splats.md](references/volumes-splats.md#stochastic-point-splatting) |
| Fractals, voxel worlds | Mandelbrot/KIFS, DDA | [sdf-raymarching.md](references/sdf-raymarching.md#fractals) |
| Retro palette, banding removal, sample jitter | Bayer / blue-noise dithering | [post-processing.md](references/post-processing.md#dithering) |
| Blur, depth of field | Separable, Kawase, disk, mip blur | [post-processing.md](references/post-processing.md#blur) |
| Glow around bright things | Bloom chain | [post-processing.md](references/post-processing.md#bloom) |
| Jagged edges | Analytic AA, FXAA | [post-processing.md](references/post-processing.md#anti-aliasing) |
| Moving edges, ghost trails | TAA jitter, reprojection, [history rejection and clipping](references/reconstruction.md#history-validation) | [reconstruction.md](references/reconstruction.md#temporal-antialiasing) |
| Noisy shadows or glints | Spatiotemporal blue noise, [filtering after shading](references/reconstruction.md#stochastic-texture-filtering) | [reconstruction.md](references/reconstruction.md#spatiotemporal-noise) |
| Fewer than one ray per pixel | Stochastic rounding and sample weights | [reconstruction.md](references/reconstruction.md#fractional-ray-budgets) |
| Lens / glitch fringes, retro monitor | Chromatic aberration, CRT mask | [post-processing.md](references/post-processing.md#chromatic-aberration) |
| Letterbox, crop, pixel-art upscale | Fit/fill math, sharp bilinear | [post-processing.md](references/post-processing.md#screen-fit-fill-and-pixel-art-scaling) |
| Muddy blends, harsh falloff, blown highlights | Linear colour, tonemapping | [color.md](references/color.md) |
| Perceptual gradients, palettes | OkLab | [color.md](references/color.md#oklab) |
| Screen, overlay, other blend modes | Shader blend modes | [color.md](references/color.md#blend-modes-in-a-shader) |
| 2D lights, many lights | Light buffer, forward vs deferred | [lighting.md](references/lighting.md) |
| Bumpy sprites, 3D surface detail | Normal maps, Lambert, Blinn-Phong | [lighting.md](references/lighting.md#normal-maps) |
| PBR plastics, brushed metal | Anisotropic GGX and Smith visibility | [materials.md](references/materials.md#direct-ggx-and-brushed-metal) |
| Glossy rays or prefiltered reflections | Visible-normal sampling, [split-sum IBL](references/materials.md#split-sum-image-based-lighting) | [materials.md](references/materials.md#sampling-visible-ggx-normals) |
| Road signs, rough diffuse, measured BRDFs | Retroreflection, [EON](references/materials.md#rough-diffuse-with-eon), [neural correction](references/materials.md#neural-correction-for-measured-materials) | [materials.md](references/materials.md#retroreflective-paint-and-fabric) |
| Shadows | Shadow maps, PCF, cascades, height-map shadows | [lighting.md](references/lighting.md#shadow-maps) |
| Light shafts | Shadowed volumetric fog | [lighting.md](references/lighting.md#volumetric-fog-with-shadows) |
| 2D global illumination | SDF raymarch GI, radiance cascades | [lighting.md](references/lighting.md#2d-global-illumination) |
| Sky, reflections | Equirectangular env maps | [lighting.md](references/lighting.md#environment-maps) |
| Wind, water, billboards | Vertex displacement, corner IDs | [pipeline.md](references/pipeline.md#vertex-shader-techniques) |
| Bend a mesh, animate the ocean | Deformation Jacobians, [Gerstner waves](references/deformation-simulation.md#gerstner-water) | [deformation-simulation.md](references/deformation-simulation.md#deformed-normals) |
| Spherical or hyperbolic VR | Central projection and stereo scale | [deformation-simulation.md](references/deformation-simulation.md#curved-space-stereo-projection) |
| Interactive ripples | Compute stencil, timestep stability and barriers | [deformation-simulation.md](references/deformation-simulation.md#ripple-compute-kernel) |
| Advect dye or smoke | Staggered velocity grid and pressure projection | [deformation-simulation.md](references/deformation-simulation.md#incompressible-dye-and-smoke) |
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

## Corrections to the source posts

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

The original notes draw on Xor's [GM Shaders Mini](https://mini.gmshaders.com) (80 posts, 2022–2026) and
its guest posts by Yaazarai, Oakleaff, and others.
The advanced references cite the papers and implementations used for each formula.
