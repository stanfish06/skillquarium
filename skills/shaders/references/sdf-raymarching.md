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
- [Bounds and cell pruning](#bounds-and-cell-pruning)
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
| Shell / outline | `abs(d) - t` | Hollow, total thickness 2t |
| Onion | `abs(mod(d + s/2, s) - s/2) - t` | Concentric shells |
| Mirror | `p.x = abs(p.x)`; across unit n: `p -= 2n*max(dot(p,n), 0)` | Creates concave corners the field doesn't know about |
| Repeat | `p = mod(p + s/2, s) - s/2` | Exact only for shapes symmetric in the cell. Otherwise take the min over the ±1 neighbour cells. |

A warp or displacement can overestimate the free distance. Derive a
[step bound](#bounds-and-cell-pruning) before marching. For constant-width outlines
on a sampled mask, [jump flooding](#jump-flooding) gives an approximate distance transform.

## 2D SDF rendering

- **Anti-aliasing:** `alpha = clamp(0.5 - d/w, 0, 1)` with d in pixels and w = 1–3 px (2 is a
  good default). If d isn't in pixels, use `w = max(fwidth(d), 1e-6)` in high precision.
  Take derivatives in uniform control flow.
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
- For negative inside, subtract distance to background from distance to foreground.
  Both are approximate distances to texel centres. Handle empty masks before subtracting.
- [Plain JFA](https://www.comp.nus.edu.sg/~tants/jfa/i3d06.pdf) can miss the nearest seed.
  Extra passes at jump 1 can reduce errors.
- Measure in pixels, not UV, or non-square targets skew the field.
- The gradient output is useful by itself: laser bounces, gravity toward surfaces, and normals for
  2D lighting.

## Sphere tracing

For a unit ray starting outside, advance by a lower bound on distance to the zero surface.
If |f(x)−f(y)| ≤ L |x−y|, take y on the nearest surface where f(y)=0. Then |f(x)|/L
cannot exceed |x−y|. Use L=1 for an exact SDF. See [Hart, §§2.1–2.2](https://graphics.stanford.edu/courses/cs348b-20-spring-content/uploads/hart.pdf).

```
rd = normalize(vec3(fragCoord - 0.5*res, res.y))    // rotate by camera
t = near
hit = false
for i < maxSteps:
    if t > far: break
    stepBound = abs(field(ro + t*rd)) / L           // L > 0 over the march domain
    if stepBound <= max(epsWorld, epsSlope*t):
        hit = true
        break
    t += stepBound
```

Set epsWorld > 0 in world units and start epsSlope near half a pixel's angular width,
`tan(verticalFov/2)/res.y` for a perspective camera. A small **lower** bound only suggests
a hit. A loose L can trigger early hits, so check with a tighter local field near silhouettes.
Track budget exhaustion separately from a far-plane miss. For collision tests use an exact
distance or a verified intersection. A rendering tolerance alone cannot certify contact.

## Bounds and cell pruning

- For diagonal scale s with nonzero components, evaluate the local SDF at p/s and multiply
  by min(|sx|, |sy|, |sz|). This compensates for the largest stretch of the inverse map.
- For `f(p) = sdf(p) + A*sin(dot(k,p))`, a valid L is `1 + abs(A)*length(k)` by the
  triangle inequality. For A=0.1 and |k|=40 use L=5. A fixed half-step can overshoot.
  A gradient sampled only at the current point cannot bound the whole step.
- To accelerate a large union, precompute active children per cell. For 1-Lipschitz a and b
  and a cell enclosed by a sphere of centre c and radius R, each field changes by at most R.
  If `b(c)-a(c) > 2R`, then min(a,b) equals a everywhere in the cell. Reverse the test to
  drop a. For a smooth minimum that equals min outside a blend band k use `2R+k`.
  Log-sum-exp never switches off exactly, so this exact pruning test does not apply to it.

Re-select the cell on each evaluation, including normal probes. Rebuild affected lists for
animated shapes. Compare against the unpruned field at cell corners and across boundaries.
See [Barbier et al., Eurographics 2025, §3.4 and Appendix A](https://wbrbr.org/publications/LipschitzPruning/).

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

- For smoke with extinction σt use `a = 1-exp(-σt*stepLength)`. For emission and light
  scattering use the [integrated source](volumes-splats.md#single-scattering-in-fog).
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
