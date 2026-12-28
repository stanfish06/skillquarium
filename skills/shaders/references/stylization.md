# Stylized shading and procedural filtering

## Cel shading

For a [three-colour ramp](https://github.com/Unity-Technologies/com.unity.toonshader#features),
filter the two cumulative thresholds before differencing. Keep lo < hi and the signed N·L.
Compute both ramps with the same derivative width even when they overlap.

```glsl
vec3 cel(vec3 N, vec3 L, vec3 dark, vec3 mid, vec3 lit, float lo, float hi) {
    float s = dot(N, L);
    float w = max(fwidth(s), 1e-5);
    float a = clamp(0.5 + (s - lo) / w, 0.0, 1.0);
    float b = clamp(0.5 + (s - hi) / w, 0.0, 1.0);
    return (1.0 - a)*dark + (a - b)*mid + b*lit;
}
```

The two linear ramps approximate coverage across a pixel. Since `a >= b`, the weights stay
nonnegative and sum to one even when the bands overlap. Test a sphere with `lo = -0.2`,
`hi = 0.5`. Apply a filtered shadow visibility `v` with `mix(dark, celColour, v)` to keep cast
shadows dark. For a light-independent palette, avoid multiplying the result by Lambert again.

## Hatching and halftones

Let `d` be desired ink coverage in [0,1]. For black on white use
`d = 1 - clamp(dot(rgb, vec3(0.2126, 0.7152, 0.0722)), 0, 1)`.
For a fixed print pattern set `q = fragCoord / periodPx`. For paint attached to a surface,
use unwrapped mesh UVs times the desired repeat count. In both cases mix paper and ink by
the returned coverage. Filter the tone separately if it changes faster than the marks.

**Parallel strokes.** A stripe is on for the first `d` cycles of every unit interval.
Its antiderivative is `F(x) = floor(x)*d + min(fract(x), d)` even for negative phase.
Adapt [Pharr's procedural box filter, GPU Gems §25.1](https://developer.nvidia.com/gpugems/gpugems/part-iv-image-processing/chapter-25-fast-filter-width-estimates-texture-maps)
by integrating over a scalar phase interval. Pass `phase = dot(q, unitNormalToLines)`.

```glsl
float inkIntegral(float x, float d) {
    return floor(x)*d + min(fract(x), d);
}
float hatch(float phase, float d) {
    float w = max(fwidth(phase), 1e-5); // differentiate before wrapping
    float x = fract(phase);             // keep the subtraction local
    float avg = (inkIntegral(x + 0.5*w, d) - inkIntegral(x - 0.5*w, d)) / w;
    return clamp(avg, 0.0, 1.0);
}
```

For constant tone the integral is exact for this 1D box. A diagonal screen footprint projects
to a nonuniform density, so the box can blur oblique strokes. A whole number of periods must
average to `d`. To suppress residual moiré, fade toward `d` as the width approaches one period.
For orthogonal crosshatching choose `u = 1 - sqrt(1 - d)` for each layer and combine as
`1 - (1 - hatch(q.x,u))*(1 - hatch(q.y,u))`. This matches the desired mean over a full cell
at constant tone. Multiplying separately filtered masks approximates partial pixel coverage.

**Round dots.** Threshold a periodic screen as in
[Freudenberg et al., Real-Time Halftoning §3](https://diglib.eg.org/server/api/core/bitstreams/1fc28197-5e78-4c43-b621-d2b2a3d4bcdf/content).
Using dot radius proportional to darkness changes the mean tone. Instead derive a threshold
from the area within distance `r` of the centre of a unit square. Beyond `r = 0.5`, subtract
four circular segments where the disk crosses the cell edges.

```glsl
float dotInk(vec2 q, float d) {
    vec2 span = fwidth(q);
    float r = length(fract(q) - 0.5);
    float cap = r*r*acos(0.5/max(r, 0.5)) - 0.5*sqrt(max(r*r - 0.25, 0.0));
    float area = clamp(3.14159265*r*r - 4.0*cap, 0.0, 1.0);
    float w = max(fwidth(d - area), 1e-5);
    float ink = clamp(0.5 + (d - area)/w, 0.0, 1.0);
    if (d <= 0.0 || d >= 1.0) return d;
    return mix(ink, d, smoothstep(0.25, 0.5, max(span.x, span.y)));
}
```

The hard test `area < d` covers fraction `d` of a continuous cell. The edge ramp and fade
over 4 to 2 pixels per period are approximations. At `d = π/4` adjacent dots should touch.
For many taps, tabulate the area as a function of radius to replace the inverse cosine.

For reflections or refraction in a path tracer, a screen overlay applies the same pattern
to all paths ending at a pixel. [West et al., SIGGRAPH 2026, abstract](https://doi.org/10.1145/3811359)
instead map tone fields to path vertices. That requires access to path geometry.

## Painterly Kuwahara

Smooth along contours by combining sector means with weights that favour low variance.
The following discretizes [Kyprianidis et al. §§2–3, Eqs. 1–2 and Fig. 7](https://www.kyprianidis.com/p/tpcg2010/jkyprian-tpcg2010.pdf).
Start with radius `r = 4` pixels and eight sectors.

1. Compute RGB central differences `gx, gy` in pixels. Gaussian-blur the three products
   `(dot(gx,gx), dot(gx,gy), dot(gy,gy))` into `(X,Y,Z)`. Blurring gradients before forming
   products can cancel opposite edges. Preserve signed `Y` in a floating-point target.
2. Find the dominant gradient `n` and the perpendicular stroke direction `t` from the tensor.
   Use the paper’s ellipse with tuning parameter 1 and start with `eps = 1e-8`.

```text
D = sqrt((X-Z)^2 + 4*Y^2)
A = clamp(D / max(X+Z, eps), 0, 1)
v = (D+(X-Z), 2*Y) if X >= Z else (2*Y, D+(Z-X))
n = normalize(v) if D > eps else (1,0)
t = (-n.y, n.x)
a = r*(1+A),  b = r/(1+A)
```

3. Visit integer pixel offsets `p` inside the bounding square of half-width `ceil(a)`.
   Transform to `u = (dot(p,t)/a, dot(p,n)/b)`. Skip `dot(u,u) > 1`. Fetch the source colour
   `c` once per surviving offset, clamping coordinates at the image edges. Set
   `zeta = 2/r`, `gamma = 3π/16`, `eta = (zeta + cos(gamma))/sin(gamma)^2`.
   Compute all eight weights for this offset before accumulating into each sector.

```text
(x,y) = rotate(u, -2π*i/8)                         for i = 0..7
k[i] = max(0, x + zeta - eta*y*y)^2
w[i] = exp(-dot(u,u)/(2*0.4^2)) * k[i] / sum(k)
W[i] += w[i],  S[i] += w[i]*c,  Q[i] += w[i]*c*c  starting from zero
```

4. For each sector compute `m = S/W`, `var = max(Q/W - m*m, 0)` per channel. Blend the means
   with `h = 1/(1 + ((var.r+var.g+var.b)/sigma0^2)^4)` and return `sum(h*m)/sum(h)`.
   This uses the paper's exponent 8 on standard deviation with an added contrast scale
   `sigma0`. Try 0.1 for colours in [0,1]. Use float32 accumulators to reduce cancellation.

The centre belongs to every sector. A constant image must survive the filter. A vertical
edge gives `X > 0, Y = Z = 0`, so the long axis is vertical. Since `a*b = r²`, expect roughly
`π*r²` colour reads per pixel plus tensor passes. Precompute sector rotations.

## Recolouring repeated motifs

For tiled painted stones or patches with visible repeats, vary each region's colour while
retaining the strokes. This is the mean-exchange case of
[Lutz et al., Computer Graphics Forum 2026, §§4.1–4.3 and 5](https://onlinelibrary.wiley.com/doi/10.1111/cgf.70355),
using the periodic exemplar as the fallback for minor regions.

- Give each motif an integer ID `k > 0`, reserve 0 for unchanged background, and precompute
  mean RGB `mu[k]`. Choose a target ID `j > 0` by hashing `(tileIndex,k)`. For a motif split
  across tile boundaries, store an owner tile offset on each piece so they hash identically.
- Full resolution (Eq. 7) gives `out = E + mu[j] - mu[k]` for exemplar colour `E`. This
  preserves local contrast before clipping but can shift colours outside gamut. For different
  contrasts, Eqs. 8–9 give `out = mu[j] + inverse(W[j])*W[k]*(E - mu[k])` with per-region
  whitening matrices `W`. Regularize singular covariance matrices before whitening.
- For filtered mean exchange, build each mip texel from its base-level footprint. Store average
  colour `E_l`, most frequent ID `k`, and its fractional area `f`. Never average IDs. Return
  `E_l` when `k = 0`, otherwise `E_l + f*(mu[j] - mu[k])`. This follows by leaving all
  non-dominant contributions unchanged in the approximation of §5.3.
- Resolve each texel before interpolating colours. Manual bilinear needs four reconstructions,
  trilinear eight. Derive LOD from unwrapped UVs. Test identity mapping `j = k` at every mip
  and pan across a tile seam. Distant views can reveal the original repeating layout again.
