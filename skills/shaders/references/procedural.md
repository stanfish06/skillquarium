# Procedural patterns and noise

Pseudo-code is GLSL-flavoured. `hash`, `noise` and so on return values in [0,1) unless stated.

## Contents

- [Hashes](#hashes)
- [Lattice noise: value, gradient, simplex, Worley](#lattice-noise)
- [Fractal noise (fBm)](#fractal-noise-fbm)
- [Tileable noise and baked textures](#tileable-noise-and-baked-textures)
- [Dot noise](#dot-noise)
- [Turbulence (domain warping)](#turbulence)
- [Efficient chaos: layered grids](#efficient-chaos-layered-grids)
- [Fractal texturing](#fractal-texturing)
- [2D particle fluids](#2d-particle-fluids)
- [Choosing a noise](#choosing-a-noise)

## Hashes

A hash maps a coordinate to a value with no visible structure. Every lattice noise is built on
one.

```
hash1(p) = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453)
hash2(p) = fract(sin(M * p) * 43758.5453)        // M: 2x2 matrix of unrelated fractions
```

- sin-hashes depend on the GPU's `sin` precision. They differ across vendors and break into
  bands or blocks for large inputs, because `sin` of a large argument loses precision. Keep
  inputs small (wrap the coordinate), or use an integer hash such as PCG on hardware with `uint`
  and bit operations.
- The per-axis multipliers must not be in simple ratios, or diagonal banding shows. Check by
  viewing the raw hash full-screen.
- `mediump` on mobile breaks sin-hashes. Use `highp` for hash inputs.

## Lattice noise

All four take `cell = floor(p)` and `f = fract(p)`.

| Noise | Per lattice corner | Blend | Cost (2D / 3D) | Look |
| --- | --- | --- | --- | --- |
| Value | `hash1(cell + o)` | bilerp with `u = f*f*(3-2f)` | 4 / 8 hashes | Blobby, grid-aligned |
| Gradient (Perlin) | `dot(randomUnitDir(cell+o), f - o)` | bilerp with quintic `u` | 4 / 8 | Smoother, organic |
| Simplex | Gradient dot on 3 (2D) or 4 (3D) skewed-triangle corners | Radial kernels `max(0.5 - r², 0)⁴` | 3 / 4 | Fewer axis artifacts; cheapest in 3D+ |
| Worley / Voronoi | Random point per cell; search the 3^D neighbours | nearest distance / that cell's hash | 9 / 27 | Cells, cracks, scales |

- **Value noise:** pass the *smoothed* weight to the lerps. Linear weights show the grid as
  creases.
- **Gradient noise range:** with unit gradients, the 2D output is bounded by ±√0.5 ≈ ±0.707.
  `n*0.707 + 0.5` reaches about 0..1. The source's `n*0.7 + 0.5` only reaches about 0.25..0.75.
  If your gradients aren't unit length, measure the range instead of assuming it.
- **Simplex 2D:**
  - skew `F = (√3 - 1)/2 ≈ 0.3660254`, unskew `G = (1 - 1/√3)/2 ≈ 0.2113249`;
  - choose the triangle with `f.x > f.y ? (1,0) : (0,1)`;
  - the kernel radius² 0.5 with power 4 reaches zero exactly at the opposite edge, which keeps
    cells seamless;
  - scale the sum (about 32×, by eye) to reach full range.
- **Worley:** the 3×3 search is exact only while each feature point stays inside its own cell.
  Initialize the best distance larger than any possible one. The cost of 3^D searches makes it a
  poor choice in 3D raymarch loops.

## Fractal noise (fBm)

Sum octaves of a base noise. Each octave has a higher frequency and lower weight, and is rotated
so the lattices don't align.

```
sum = 0; wsum = 0; w = 1
for OCT octaves:
    sum += w*noise(p); wsum += w
    w *= PERSISTENCE                         // 0.5 default; lower = smoother, higher = grittier
    p = mat2(1.6, 1.2, -1.2, 1.6) * p        // ×2 scale plus a 36.87° rotation
return sum / wsum                            // weighted average keeps the base range
```

- 4–6 octaves is typical. Stop once an octave's frequency passes the Nyquist limit (about 1 cycle
  per 2 pixels); finer octaves only add aliasing.
- Plain `p *= 2` without rotation works but shows aligned creases.
- Cost is OCT × base cost, which is why raymarch loops use cheaper bases (dot noise) or baked
  textures.

## Tileable noise and baked textures

- Make square-lattice noise tile by wrapping the lattice coordinate before hashing:
  `hash(mod(cell + o, S))`, with S = tile size in cells.
- In fBm, double S each octave and skip the rotation. Swapping axes (`p.yx*2 + offset`) is fine.
- Simplex can't tile on a square texture, because its skewed grid doesn't align with it.
- Bake: render `noise(pixel/CELL, TEX/CELL)` into a TEX-sized texture once, and sample it with
  repeat wrapping.

| | Function noise | Baked texture |
| --- | --- | --- |
| Cost | Grows with octaves | One fetch regardless of complexity |
| Consistency | Varies by GPU | Identical everywhere |
| Range | Unbounded, any dimension, animatable | Must tile, hard to animate, costs memory |
| Filtering | Exact | Hardware bilinear filtering of a noise texture looks blocky; use smoothstep-warped lookups ([math.md](math.md#curves-smoothstep-quintic-tanh)) |

## Dot noise

A gyroid `dot(cos(p), sin(p.yzx))` is a smooth 3D wave field that repeats every 2π. Scale the
second term by φ and rotate the two terms differently, and the sum never repeats. It costs one
3×3 multiply and six trig calls: no hash and no interpolation.

```
G = golden-angle rotation about axis (1, φ, φ²):
    mat3(-0.571464913, 0.814921382, 0.096597072,
         -0.278044873,-0.303026659, 0.911518454,
          0.772087367, 0.494042493, 0.399753815)
dotNoise(p) = dot(cos(G * p), sin(PHI * (p * G)))      // range [-3, 3]; p*G applies the inverse rotation
```

- Use it for clouds, smoke, fluids, twisting volumes, and as the base of fBm inside volumetric
  loops.
- A cheaper unrotated variant is `dot(sin(p), cos(p*0.618).yzx)`.
- Large flat views still show quasi-regular structure.

## Turbulence

Repeatedly displace coordinates with sine waves. Each wave runs along a different rotated axis,
and each successive wave has a higher frequency and an amplitude scaled down by 1/freq. The
result is swirly, fluid-like flow in a single pass. Feed the warped coordinate to a texture,
noise or pattern.

```
freq = 2.0; R = mat2(0.6, -0.8, 0.8, 0.6)          // ≈53°, any angle far from 45°/90°
for i in 0..N-1:                                   // N = 8–10
    phase = freq*(R*p).y + SPEED*time + i          // +i desyncs layers
    p += AMP * R[0] * sin(phase) / freq            // AMP 0.7, SPEED 0.3
    R = R * mat2(0.6, -0.8, 0.8, 0.6)
    freq *= 1.4                                    // larger = tighter whirls
```

- For fire, scroll the coordinates upward. Start them compressed horizontally and stretched
  vertically, then relax that as they rise.
- Rotations of 45° or 90° realign the waves and expose the pattern.
- Turbulence is not a simulation: it has no advection memory and no incompressibility. For a real
  solver, use semi-Lagrangian advection plus Jacobi pressure projection over ping-pong targets
  (GPU Gems ch. 38).

## Efficient chaos: layered grids

Scatter points (stars, rain, sparks) without a hash or neighbour search. Draw one shape per cell
of a regular grid, then overlay 3–5 copies, each shifted, scaled and rotated differently. The
overlap reads as random, and the per-layer cost is the same in 3D.

```
c = uv / 0.1
for i in (0.5/L, 1.5/L, …) < 1:                    // L = 5 layers
    c = ROT * c                                    // any irrational-looking angle
    q = (c + 2.618*i) / (1 + 0.6*i)                // shift by φ², scale per layer
    q += 0.2*sin(q.yx)                             // warp hides grid lines when L is small
    d = length(mod(q, 2.0) - 1.0)                  // distance to cell centre
    col += max(1 - d, 0) / max(d, 1e-3)            // point glow, cut off at the cell edge
col *= 0.04
```

- A warp amplitude of 1.0 is too strong; 0.2 hides axis lines even with 2 layers.
- Zoomed out, the pattern shows again. Mask random cells per layer with a per-cell hash.
- Keep each shape inside its cell, or it clips at the cell edge.

## Fractal texturing

Sample a tiling texture at a scale proportional to view depth, snapped to powers of e, and blend
adjacent levels. Texel density stays about constant on screen, so it removes both distance tiling
and close-up blur on natural surfaces.

```
L  = log(depth * K)              // K ≈ 1000/resolution.y; tune by eye
Lf = floor(L); t = L - Lf
a = tex(uv/exp(Lf - 1)); b = tex(uv/exp(Lf)); c = tex(uv/exp(Lf + 1))
return 0.5*(b + mix(a, c, t))    // continuous across integer L
```

Three fetches. It suits terrain, rock and grass. Structured textures such as bricks look wrong at
several overlapping scales.

## 2D particle fluids

This is a metaball rendering trick for any particle system, not a solver.

1. Draw each particle as a soft radial gradient into a screen-sized target. Use additive alpha
   (colour SRC_ALPHA/ONE_MINUS_SRC_ALPHA, alpha ONE/ONE).
2. In the composite pass, threshold the summed alpha: `a = smoothstep(0.7, 0.8, w.a*w.a)`. Lower
   thresholds make larger drops, and a wider gap makes softer edges.
3. Tint multiplicatively, `mix(scene, scene*w.rgb, a)`, so the liquid reads as translucent.
4. Refraction: take the gradient of the water alpha from 4 neighbour taps and offset the scene
   lookup by it. Scale the UVs slightly toward the centre under water to magnify.

## Choosing a noise

| Need | Use |
| --- | --- |
| Per-pixel random (dither, jitter, grain) | hash, or a blue-noise texture ([post-processing.md](post-processing.md#dithering)) |
| Cheap smooth variation | value noise, or a baked noise texture |
| Natural terrain, clouds (2D) | gradient-noise fBm |
| Inside a raymarch or volume loop | dot noise or turbulence; baked 3D/2D textures |
| Cells, cracks, scales | Worley / Voronoi |
| Flowing fluid look without a sim | turbulence |
| Many scattered points | layered grids |
| Must tile | value/gradient/Worley with `mod`-wrapped lattice |

Sources: Xor, GM Shaders Mini:
[noise](https://mini.gmshaders.com/p/gm-shaders-mini-noise-1437243),
[noise 2](https://mini.gmshaders.com/p/noise2),
[noise 3](https://mini.gmshaders.com/p/noise3),
[dot noise](https://mini.gmshaders.com/p/dot-noise),
[turbulence](https://mini.gmshaders.com/p/turbulence),
[efficient chaos](https://mini.gmshaders.com/p/chaos) (subscriber-only past the intro),
[fractal texturing](https://mini.gmshaders.com/p/gm-shaders-mini-fractal-texturing-1408552),
[fluids](https://mini.gmshaders.com/p/gm-shaders-mini-fluids-1507038).
