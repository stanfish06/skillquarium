# Shader math

Notation is GLSL-flavoured pseudo-code: `mix` = lerp, `fract(x) = x - floor(x)`, vectors are
component-wise. Port names per [pipeline.md](pipeline.md#porting-between-languages).

## Contents

- [Coordinates](#coordinates)
- [Dot product](#dot-product)
- [mix, remap, weighted averages](#mix-remap-weighted-averages)
- [Curves: smoothstep, quintic, tanh](#curves-smoothstep-quintic-tanh)
- [Matrices](#matrices)
- [Rotation](#rotation)
- [Golden ratio sampling](#golden-ratio-sampling)
- [Screen-space derivatives](#screen-space-derivatives)
- [Fake perspective](#fake-perspective)
- [Reading math papers](#reading-math-papers)
- [Code golf identities](#code-golf-identities)

## Coordinates

| Space | Range / origin | Use |
| --- | --- | --- |
| Texture UV | 0..1 across the bound texture | Sampling. Not 0..1 for a sprite on a shared atlas page. |
| Texel / pixel | `px = uv * res`, `uv = px / res` | Effects measured in pixels (blur radius, outline width) |
| Fragment coord | Pixel centres at `n + 0.5` of the render target | Screen-space patterns, independent of the sprite |
| Centred, aspect-corrected | `p = (fragCoord - 0.5*res) / res.y` | Procedural shapes: y spans -0.5..0.5, circles stay round |
| Object / world / view / clip | `clip = P * V * M * vec4(pos, 1)` | Vertex stage. Compose right to left. |

- `w = 1` for points (translation applies), `w = 0` for directions (translation ignored).
- The divide by `w` after the vertex stage is what makes perspective; a matrix alone can't divide.
- Clip xy is -1..1 after the divide on every API. Depth range is -1..1 on OpenGL and 0..1 on
  D3D/Vulkan/Metal/WebGPU.
- Y direction differs: OpenGL/Shadertoy fragment y points up; D3D, GameMaker and most 2D engines
  point y down. Flip when porting.
- Nearest texel centre: `uv_c = (floor(uv*res) + 0.5) / res`. Without the `+0.5`, a linear
  sampler blends four texels.

## Dot product

`dot(a, b) = Σ aᵢbᵢ = |a||b|cos θ`: the length of `a` measured along `b`, scaled by `|b|`.

- Alignment of unit vectors: 1 same, 0 perpendicular, -1 opposite.
- Luma: `dot(rgb, vec3(0.2126, 0.7152, 0.0722))` (Rec. 709, linear RGB).
- Stripes along any direction: `mod(floor(dot(p, dir)), 2.0)`. `|dir|` sets the frequency.
- Squared length without sqrt: `dot(d, d)`. Inverse-square falloff `1/dot(d,d)` needs an epsilon
  or clamp near 0.
- Lambert diffuse: `max(dot(N, L), 0)`.

## mix, remap, weighted averages

- `mix(x, y, a) = x + (y - x)*a`. `a` outside 0..1 extrapolates, which is useful:
  - saturation: `mix(vec3(luma), c, s)`; s > 1 boosts, s < 0 shifts toward the complement;
  - contrast: `mix(vec3(mid), c, k)`.
- Atlas sub-rect: `uv_atlas = mix(rect.xy, rect.zw, uv_local)`.
- Remap [a,b] → [c,d]: `(x - a)/(b - a)*(d - c) + c`. Guard a = b.
- Radial blur / god rays: sample along `mix(uv, focus, i*strength)` for i in 0..1. The source uses
  20 steps with strength 0.2.
- Weighted average: accumulate `Σ wᵢxᵢ` and `Σ wᵢ`, divide once at the end. You never need
  pre-normalized weights. Blur kernels and fBm octaves both use this.
- Perceptually even colour blends: mix in OkLab, not RGB ([color.md](color.md#oklab)).

**Alpha "over" in a shader.** `mix(dst, src, src.a)` is right for rgb, but applying it to alpha
makes an opaque destination partly transparent. Correct straight-alpha over:

```
a   = src.a + dst.a*(1 - src.a)
rgb = (src.rgb*src.a + dst.rgb*dst.a*(1 - src.a)) / a
```

Premultiplied alpha makes it one line: `out = src + dst*(1 - src.a)` for all four channels. The
fixed-function equivalent is a separate alpha blend: colour (SRC_ALPHA, ONE_MINUS_SRC_ALPHA),
alpha (ONE, ONE_MINUS_SRC_ALPHA). The target then holds premultiplied colour, so composite it
with (ONE, ONE_MINUS_SRC_ALPHA). The source post's `min(top.a + bot.a, 1)` shortcut gives
`top.a²` over a transparent target; don't copy it.

## Curves: smoothstep, quintic, tanh

| Curve | Formula | Notes |
| --- | --- | --- |
| Cubic Hermite | `x*x*(3 - 2x)` = `smoothstep(0,1,x)` | Zero slope at the ends; value noise |
| Quintic | `x*x*x*(x*(6x - 15) + 10)` | Also zero 2nd derivative; gradient noise |
| tanh | `2/(1 + exp(-2x)) - 1` | (-∞,∞) → (-1,1), no hard endpoints |

- tanh uses:
  - endpoint-free blends: `mix(a, b, tanh(k*x)*0.5 + 0.5)`;
  - a one-call tonemap: `tanh(col)`;
  - a debug view of unbounded values that preserves order.
- GLSL ES 1.00 / WebGL 1 has no `tanh`; use the single-exp form above. The naive
  `(eˣ - e⁻ˣ)/(eˣ + e⁻ˣ)` returns NaN for large |x|.

## Matrices

- GLSL fills matrices **column by column**: `mat2(a, b, c, d)` has column 0 = (a, b). `m[i]` is
  column i. `matN(s)` is s on the diagonal.
- `M * v = Σ vᵢ·M[i]` (sum of columns). `v * M = (dot(v, M[0]), dot(v, M[1]), …)`, which is the
  same as multiplying by the transpose. The two rotate in opposite directions.
- Translation needs homogeneous coordinates: `vec4(p, 1)` with the offset in column 3.
- Scalars multiply matrices fine (`s * M`).
- `mat2(a,b,c,d) * mat2(x,y,z,w)` has column 0 = (ax + cy, bx + dy) and column 1 =
  (az + cw, bz + dw). The source post's expansion of this product is wrong.
- Camera position from a rigid view matrix [R|t]: `-(view[3].xyz * mat3(view))`, i.e. `-Rᵀt`.
- Square grid → triangular grid: `mat2(1.155, 0, 0.577, 1)` (2/√3, 1/√3).
- GLSL ES 1.00 lacks `inverse`, `transpose`, `determinant` and non-square matrices; write them by
  hand.

HLSL `float2x2(a,b,c,d)` fills **rows**, so the same literal is the transpose of GLSL's. See
[pipeline.md](pipeline.md#porting-between-languages).

## Rotation

2D, angle θ in radians:

```glsl
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
p = rot(a) * p;   // counter-clockwise with y up: (x c - y s, x s + y c)
```

- `p * rot(a)` rotates the other way. Pick one form per codebase.
- In 3D, rotate one plane at a time: `p.xz = rot(yaw)*p.xz; p.yz = rot(pitch)*p.yz`. Order
  matters, and Euler chains gimbal-lock at 90° pitch.
- Axis-angle (Rodrigues), unit axis `k`:
  `v' = v*cos θ + cross(k, v)*sin θ + k*dot(k, v)*(1 - cos θ)`.
  Golfed form: `mix(dot(v,k)*k, v, cos θ) + sin θ*cross(v, k)`, which rotates by -θ because
  `cross(v,k) = -cross(k,v)`.
- To interpolate orientations, use quaternions, not Euler angles.
- Golf: `mat2(cos(a + vec4(0, 11, 33, 0)))` ≈ `mat2(c, s, -s, c)`, since 11 ≈ 3.5π and 33 ≈ 10.5π.
  The error is about 0.004 rad.

## Golden ratio sampling

φ = 1.6180340, 1/φ = 0.6180340, golden angle = 2.3999632 rad (137.5°). Stepping by φ and
wrapping with `fract` never lines up, so any sample count covers an area evenly.

- Rectangle, n samples: `(i/n, fract(i*φ))`.
- Disk, n samples (Vogel spiral):
  `off = r*sqrt((i + 0.5)/n) * vec2(cos(i*2.39996), sin(i*2.39996))`. The `sqrt` is required:
  area grows with r², so a linear radius clusters samples at the centre.
- Temporal sequences: `fract(noise + frame*0.618034)` gives each pixel a low-discrepancy
  sequence over time.
- Use these for single-pass blurs, bokeh, soft-shadow taps, and hemisphere samples.

## Screen-space derivatives

Fragments run in 2×2 quads. `dFdx(v)` / `dFdy(v)` return the difference of any expression `v`
between horizontal / vertical neighbours in the quad. `fwidth(v) = |dFdx v| + |dFdy v|`.

- Resolution-independent AA for any distance or threshold: `alpha = clamp(d/fwidth(d) + 0.5, 0, 1)`
  with d > 0 inside. `length(vec2(dFdx(d), dFdy(d)))` is more accurate than `fwidth`.
- Flat face normal from an interpolated position: `normalize(cross(dFdx(p), dFdy(p)))`.
- Normal maps on rotated or scaled sprites: build the tangent frame from `dFdx(uv)` and `dFdy(uv)`.
- Cheap emboss: `dFdx(luma)` reuses the neighbour's expensive value at no cost, but it is blocky
  per 2×2 quad.
- Mip selection uses UV derivatives. A discontinuity such as `fract(uv)` tiling or an `atan` seam
  selects the smallest mip on a 1-pixel line. Fix it with `textureGrad(tex, uv, dFdx(uvCont),
  dFdy(uvCont))` using the continuous coordinate.
- Derivatives are undefined inside non-uniform control flow. Compute them before the branch.
- GLSL ES 1.00 needs `GL_OES_standard_derivatives`.

## Fake perspective

A floor or ceiling plane without raytracing: centre the pixel coords, then divide by a scale that
varies linearly with y.

```glsl
vec2 p  = fragCoord - 0.5*res;
vec2 uv = p / (res.y - p.y*ratio);   // ratio 0 = flat, 1 = strong perspective
```

Use `fract(uv)` for a grid. Use `p.x` for a wall, or `dot(p, dir)` for any axis.

## Reading math papers

- Bold **v** or v⃗ is a vector, with components indexed from 1 (GLSL: from 0). â is a unit vector.
  **A** is a matrix written row by row (GLSL constructors take columns).
- Σ and Π are sum and product loops. `‖v‖` = `length(v)`, `·` = `dot`, `×` = `cross`.
- `[a,b]` is closed and `(a,b)` open, so `fract ∈ [0,1)`. ℤ ↔ int, ℝ ↔ float. Treat ℂ as vec2.
  GLSL returns NaN or undefined where the result would be complex, e.g. `sqrt(-1)`.

## Code golf identities

Useful outside golf too, for spotting what a terse shader does:

- `floor(x) = x - fract(x)`, `ceil(x) = x + fract(-x)`, `mod(x,y) = x - y*floor(x/y)`.
- `step(e, x) = x < e ? 0 : 1`, `abs(x) = x*sign(x)`.
- `dot(v,v) = length(v)²`, `reflect(i,n) = i - 2*dot(i,n)*n`, `cos(x) = sin(x + π/2)`.
- Golf habits:
  - single-letter names;
  - `1e3` and `.5` literals;
  - one shared vec4 type;
  - `for(init; cond; step)` loops with comma-joined bodies;
  - ternaries instead of `if`.
  These cut a typical Shadertoy by about 40 %.
- `round(0.5)` is implementation-defined. Use `floor(x + 0.5)` when the result must match across
  GPUs. `modf` truncates toward zero, so it differs from `floor`/`fract` for negative x.

Sources: Xor, GM Shaders Mini:
[texels-and-pixels](https://mini.gmshaders.com/p/gm-shaders-mini-texels-and-pixels-1308242),
[vector-spaces](https://mini.gmshaders.com/p/vector-spaces),
[dot product](https://mini.gmshaders.com/p/gm-shaders-mini-the-dot-product-1329407),
[mix](https://mini.gmshaders.com/p/func-mix),
[common formulas](https://mini.gmshaders.com/p/math1),
[interpolation](https://mini.gmshaders.com/p/gm-shaders-mini-interpolation-1430549),
[tanh](https://mini.gmshaders.com/p/func-tanh),
[matrix](https://mini.gmshaders.com/p/matrix),
[rotation](https://mini.gmshaders.com/p/gm-shaders-mini-rotation-1364623),
[3D rotation](https://mini.gmshaders.com/p/3d-rotation),
[phi](https://mini.gmshaders.com/p/phi),
[derivatives](https://mini.gmshaders.com/p/gm-shaders-mini-derivatives),
[limits](https://mini.gmshaders.com/p/limits),
[reading math](https://mini.gmshaders.com/p/readingmath),
[code golfing](https://mini.gmshaders.com/p/code-golfing).
