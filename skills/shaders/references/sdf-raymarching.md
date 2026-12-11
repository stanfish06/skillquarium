# Distance fields and raymarching

A signed distance function (SDF) returns the distance from a point to a surface: negative inside,
positive outside. That one number gives anti-aliasing, outlines, glows, collision, and a safe
step size for raymarching.

## Contents

- [Primitives](#primitives)
- [Operators](#operators)
- [2D SDF rendering: AA, outline, glow, tiling](#2d-sdf-rendering)
- [Jump flooding: distance fields from images](#jump-flooding)
- [Sphere tracing](#sphere-tracing)
- [Normals, soft shadows, ambient occlusion](#normals-soft-shadows-ambient-occlusion)
- [Volumetric raymarching](#volumetric-raymarching)
- [Fractals](#fractals)
- [Voxels: DDA traversal](#voxels-dda-traversal)

## Primitives

```
circle / sphere(p, r) = length(p) - r
box(p, halfSize):  q = abs(p) - halfSize
                   return length(max(q, 0)) + min(max(q.x, max(q.y, q.z)), 0)   // 2D: drop q.z
plane(p, n, h)     = dot(p, n) + h            // n unit length
```

For everything else, use Inigo Quilez's catalogues: iquilezles.org/articles/distfunctions2d and
/distfunctions. They list exact and bound versions of most shapes.

## Operators

| Kind | Formula | Notes |
| --- | --- | --- |
| Union | `min(a, b)` | Exact outside; the interior distance is wrong |
| Intersection | `max(a, b)` | The exterior distance becomes a bound |
| Subtraction | `max(a, -b)` | a minus b |
| Smooth union | `-k*log2(exp2(-a/k) + exp2(-b/k))`, or iq's polynomial `smin` | The polynomial form has bounded influence |
| Round | `d - r` | Shrink the base shape by r first to keep its size |
| Shell / outline | `abs(d) - t` | Hollow, thickness t |
| Onion | `abs(mod(d + s/2, s) - s/2) - t` | Concentric shells |
| Mirror | `p.x = abs(p.x)`; across unit n: `p -= 2n*max(dot(p,n), 0)` | Creates concave corners the field doesn't know about |
| Repeat | `p = mod(p + s/2, s) - s/2` | Exact only for shapes symmetric in the cell. Otherwise take the min over the ±1 neighbour cells. |

Twists, bends, displacement, smooth unions and non-uniform scale return a *bound*, not an exact
distance. A raymarcher must then scale its step by about 0.5–0.8, or it tunnels through thin
parts. When an exact field matters (outlines, glow width), regenerate it with jump flooding.

## 2D SDF rendering

- **Anti-aliasing:** `alpha = clamp(0.5 - d/w, 0, 1)` with d in pixels and w = 1–3 px (2 is a
  good default). If d isn't in pixels, use `w = fwidth(d)`, or
  `length(vec2(dFdx(d), dFdy(d)))`.
- **Outline:** evaluate the same AA formula on `d - thickness` and draw it under the fill.
- **Glow / soft shadow:** use a falloff of the distance as intensity, `1/d` or `exp(-k*d)`. A drop
  shadow is the same falloff evaluated at an offset position.
- **Tiling:** wrap the coordinate before evaluating. One shape per pixel then renders thousands of
  instances (snow, rain, stars). Break up the regularity with layered grids
  ([procedural.md](procedural.md#efficient-chaos-layered-grids)).

## Jump flooding

Build a distance field from any mask (sprite alpha, text, a scene buffer) in `ceil(log2(range))`
full-screen passes.

```
seed pass: opaque texel -> store its own coordinate; else store "none"
for jump = 2^k, 2^(k-1), ..., 1:            // ping-pong two targets
    for each of 9 neighbours n at offsets {-1,0,1}² * jump:
        s = stored seed at n
        keep the s nearest to this texel
distance = |texel - nearestSeed|            // gradient = normalize(texel - nearestSeed)
```

- Use nearest sampling. Bilinear filtering blends encoded coordinates into garbage.
- Precision:
  - 8-bit channels hold only 256 steps, so they cap the range at about ±127 px or the target
    width at 256.
  - Use RG16F/RG32F, or split 16-bit values across two 8-bit channels.
  - Store distance divided by the target diagonal so it fits 0..1.
- For a true signed field, run a second JFA on the inverted mask and subtract.
- Plain JFA has rare errors; one or two extra passes at jump 1 remove most of them.
- Measure in pixels, not UV, or non-square targets skew the field.
- The gradient output is useful by itself: laser bounces, gravity toward surfaces, and normals for
  2D lighting.

## Sphere tracing

The SDF value is the radius of an empty sphere around the point, so the ray can always advance
that far.

```
rd = normalize(vec3(fragCoord - 0.5*res, res.y))    // ≈53° vertical FOV; then rotate by camera
t = 0
for i < 100:
    d = sdf(ro + rd*t)
    if d < 0.001*t or t > 50: break                 // hit epsilon grows with distance
    t += d                                          // ×0.5–0.8 for bound (inexact) fields
hit = d < 0.001*t
```

- A fixed epsilon makes distant hits over-precise and slow. An epsilon proportional to `t` (a
  cone) fixes that.
- Too few steps band on grazing rays. Raise the step count or relax the epsilon.
- Shade a first test with `1/t` to check the geometry.
- Raymarched SDFs port to the CPU unchanged: march for projectile hits, and push the player out
  along the gradient for collision.

## Normals, soft shadows, ambient occlusion

**Normal:** the gradient of the SDF.

```
central (6 taps):    n = normalize(vec3(sdf(p+ex)-sdf(p-ex), sdf(p+ey)-sdf(p-ey), sdf(p+ez)-sdf(p-ez)))
tetrahedral (4 taps): k ∈ {(1,-1,-1), (-1,-1,1), (-1,1,-1), (1,1,1)}; n = normalize(Σ k*sdf(p + h*k))
```

Use an `h` of about 0.001–0.01 of the scene scale.

**Soft shadow:** march from the surface toward the light, and track how close the ray passes to
geometry relative to the distance travelled.

```
light = 1; s = start*(1 + 0.4*dither); n = 0
while s < end:
    light *= clamp(2*sdf(p + L*s)/s, 0.002, 1); n++
    s *= 1.4                                     // geometric steps
shadow = pow(light, 2/n)                         // normalize by sample count
```

The more common form is `res = min(res, k*d/s)` with linear steps; k sets the softness. Dither
the start distance per pixel to trade banding for noise.

**Ambient occlusion:** run the same clearance test along the normal. Two to five samples are
enough.

## Volumetric raymarching

Instead of stopping at one surface, accumulate colour at every step. Using a hollow field as the
step size makes steps shrink near surfaces and keeps them positive.

```
// additive glow (cheap)
for i < STEPS:
    v = abs(shapeSDF(pos))/1.6 + 0.1           // density 1.6, passthrough 0.1 keeps v > 0
    pos += rd*v
    col += colorAt(pos)/v
col = tanh(col*0.002)                          // tonemap

// alpha-blended (smoke, clouds), front to back
acc += (1 - acc.a)*a*vec4(rgb, 1)
if acc.a > 0.998: break
```

The source post writes the blend as `acc = mix(acc, vec4(rgb, 1), (1 - acc.a)*a)`. That scales down
what is already accumulated at every step. For two 50 % samples, red then blue, it gives alpha 0.625
instead of 0.75 and shifts the foreground colour. Add the new sample instead, as above.

- Physically based media need Beer–Lambert transmittance, `T *= exp(-σ*density*Δt)`, plus a
  short march toward the light per sample for self-shadowing.
- Jitter the start per pixel (blue noise), or fixed steps band.
- Per-sample noise is the main cost. Use dot noise or turbulence, not multi-octave lattice noise
  ([procedural.md](procedural.md#choosing-a-noise)).

## Fractals

**Mandelbrot:**

```
z = 0; c = uv*zoom + center
for i < N (100–500): z = vec2(z.x*z.x - z.y*z.y, 2*z.x*z.y) + c; if dot(z,z) > 256²: break
smooth_i = i - log2(log2(dot(z,z))) + 4        // continuous colouring
```

fp32 runs out at about 1e-5 zoom. Deeper zooms need emulated doubles or perturbation.

**3D fold-and-scale (KIFS) SDF:**

```
s = 1
repeat 5–10: p = abs(p) - offset; p = rot*p; p *= k; s *= k     // k ≈ 2–3
d = box(p, size)/s                                              // divide by the accumulated scale
```

Forgetting `/s` breaks the distance bound.

A shipped game (MandelBots) rendered its levels this way. Notes from that post:
- deferred G-buffer: albedo 8-bit, normal 8-bit, world position 32F, light accumulation 16F;
- lights batched 8 per pass;
- line lights shaded from the closest point on the segment;
- tonemap `x/(x + 0.155)*1.019`, which has gamma built in, so skip the sRGB encode.

## Voxels: DDA traversal

Step through a grid one cell at a time, always crossing the nearest boundary next
(Amanatides–Woo). It visits every voxel the ray touches, in order.

```
cell = floor(ro); stp = sign(rd)
tDelta = abs(1/rd)
tMax = (cell + max(stp, 0) - ro)/rd
// for each axis with rd == 0: tDelta = tMax = 1e30, so that axis never wins the selection below
for i < MAX:
    if solid(cell): break
    mask = (tMax.x < tMax.y) ? (tMax.x < tMax.z ? X : Z) : (tMax.y < tMax.z ? Y : Z)
    cell += stp*mask; tMax += tDelta*mask
normal = -stp*mask; t = dot(tMax - tDelta, mask)
```

- Face UV, for textures or edge lines: `fract` of the hit position on the two axes not in `mask`.
- Without 3D textures or storage buffers, store the volume as Z-slices tiled across a 2D texture
  (like a colour-grading LUT). Use nearest sampling, add half a texel to hit texel centres, and
  clamp z.
- Rendering into that texture makes the map editable at runtime.

Sources: Xor, GM Shaders Mini:
[SDF tricks](https://mini.gmshaders.com/p/gm-shaders-mini-sdf-tricks),
[signed distance fields](https://mini.gmshaders.com/p/sdf) (subscriber-only past the intro),
[JFA](https://mini.gmshaders.com/p/gm-shaders-mini-jfa),
[raymarching](https://mini.gmshaders.com/p/gm-shaders-mini-raymarching-1351092),
[volumetric](https://mini.gmshaders.com/p/volumetric) (subscriber-only past alpha blending),
[MandelBots](https://mini.gmshaders.com/p/gm-shaders-mini-mandelbots),
[voxels](https://mini.gmshaders.com/p/voxels), [voxels 2](https://mini.gmshaders.com/p/voxels2)
(both subscriber-only past the intro; the DDA above is the standard Amanatides–Woo algorithm),
[modeling the world in 280 characters](https://mini.gmshaders.com/p/modeling-the-world).
