# Temporal reconstruction and stochastic sampling

## Temporal antialiasing

Store resolved linear colour on a **fixed** grid and raw previous depth on a **jittered**
grid. For sample position p+j, p = pixelIndex+0.5, shift projected geometry by −j pixels.
One choice is `j = (Halton(frame+1,2), Halton(frame+1,3)) - 0.5`.

Use unjittered clips for both frames, including previous skinning or displacement in oldClip.
Reject invalid w and out-of-frustum history before lookup. The mapping assumes y-up NDC
and y-down UVs.

```glsl
vec2 clipUV(vec4 c) {
    return 0.5 + vec2(0.5, -0.5) * (c.xy / c.w);
}
```

```text
motion    = clipUV(oldClip) - clipUV(nowClip)
historyUV = p / resolution + motion
depthUV   = historyUV + (jNow - jOld) / resolution
```

Use `historyUV` for resolved colour. The last line is for a **raw jittered** previous
depth texture. The point sampled at `p + jNow` was at `p + jNow + motion * resolution`
in the previous unjittered image, and that frame's raster shifted geometry by `-jOld`.
Omit the correction if depth too is resolved onto the fixed grid for the target pixel.
If the engine supplies backward motion in pixels, divide by resolution once.

**Check** a stationary surface has zero motion as jitter changes. A feature moving three
pixels right reads history three pixels left. If it reads six pixels away from its old
position, the velocity sign is backwards.

See [Yang, Liu and Salvi, §§3.1–3.3, Eqs. 1–2](https://www.leiy.cc/publications/TAA/TemporalAA.pdf)
and [AMD FSR2, Motion vectors and Camera jitter](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/)
for the engine-side conventions. The grid conversion above follows from the stated sampling offsets.

## History validation

Return the current sample on first use, camera cuts, size changes, invalid projection or
out-of-bounds lookups. Never let wrapping pull history from the opposite edge.

- Predict the surface's **previous** positive view depth `zPred` from its old view position.
  Point-sample previous depth at `depthUV`, linearized in the same units. Reject if
  `abs(zOld - zPred) > absTol + relTol * zPred`. Tune this heuristic for depth precision
  and slopes. A camera dolly changes current depth even on a static wall.
- Reject mismatched object IDs if available. Bilinear history can still import colour
  across silhouettes. With fixed-grid geometry per history pixel, test each of the four
  taps, discard invalid ones and renormalize surviving weights. Fall back to current if
  their sum is zero.
- For shading changes on matching geometry, constrain history to the current 3×3 colour
  neighbourhood. Accumulate RGB moments in float32. Use the same exposure for history
  and current. If stored colour is radiance times exposure, scale history by
  `exposureNow / exposureOld` before testing it.

```text
mu    = mean(Ci)
sigma = sqrt(max(mean(Ci * Ci) - mu * mu, 0))      // componentwise
halfExtent = max(gamma * sigma, epsilon)           // gamma = 1 to start
d = bilinearHistory - mu
q = abs(d) / halfExtent
clipped = mu + d / max(1, q.r, q.g, q.b)
a = mix(baseCurrentWeight, 1, clamp(reactivity, 0, 1))
resolved = mix(clipped, current, a)
```

This clips the line from the box centre toward history, preserving its direction in RGB.
Choose a small positive `epsilon` in linear colour units. Smaller boxes suppress trails but
can erase subpixel highlights. Raise reactivity on particles without reliable velocity.
To diagnose ghosting, display the rejection mask, then the clipping distance, then `a`.

For a fixed current weight `0 < a <= 1`, history decays by `(1-a)^k` after k updates.
The steady-state variance equals that of `(2-a)/a` equally weighted independent samples
(19 at `a=0.1`) **only** for independent equal-variance inputs, perfect reprojection
and no clipping or resets. This estimate doesn't predict quality on a moving edge.

See [Salvi, variance clipping, slides 23–32](https://developer.download.nvidia.com/gameworks/events/GDC2016/msalvi_temporal_supersampling.pdf#page=23),
[Yang et al., Fig. 4 and §4, Eq. 6](https://www.leiy.cc/publications/TAA/TemporalAA.pdf#page=5)
and [AMD, Reactive mask](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/).

## Spatiotemporal noise

For one stochastic decision per pixel per frame, use a scalar spatiotemporal blue noise
(STBN) volume. For two coordinates use a jointly generated vector texture. Fetch raw
values with integer coordinates, no interpolation or sRGB decode. Advance one slice per
sample. Independent blue noise images have no designed temporal ordering. Motion can
also move a surface across different pixel sequences.

[Wolfe et al., STBN (2022)](https://research.nvidia.com/publication/2022-07_spatiotemporal-blue-noise-masks)
and [the authors' motion caveat](https://developer.nvidia.com/blog/rendering-in-real-time-with-spatiotemporal-blue-noise-textures-part-2/)
explain when temporal structure helps. [FAST (2024)](https://doi.org/10.1145/3651283)
optimizes the pattern for a chosen reconstruction filter. Match the texture to the
spatial kernel and temporal blend used in the pass.

For longer sequences, translate the **whole tile** once per cycle of D slices. Given
width W, height H and `N = W*H`, pick G coprime to N near `N/1.618034`. Use nonnegative
integer indices and integer division below. For `128 × 128 × 32`, use `G = 10127`.

```text
cycle = (sampleIndex / D) % N
s = (seed + G * cycle) % N
offset = (s % W, s / W)
value = fetch3D((pixel + offset) % (W,H), sampleIndex % D)
```

With a fixed seed, each pixel visits all N starting positions before repetition.
For shaped bokeh, a texture generated directly from the normalized aperture distribution
already contains lens samples. Applying a second uniform-to-disk warp changes the shape.
See [Wolfe et al., JCGT 2025, §§3.1–3.3](https://jcgt.org/published/0014/01/08/paper.pdf#page=5).

## Stochastic texture filtering

When neighbouring normal or roughness texels produce very different highlights, estimate
`sum(w_i * shade(texel_i))` by picking one texel with probability `w_i` and shading it.
Ordinary bilinear filtering computes `shade(sum(w_i * texel_i))`. Nonlinear shading
makes these differ. For values 0 and 1 with equal weight and a square function, the
two results are 0.5 and 0.25 respectively.

```glsl
// Fixed mip, clamp-to-edge. xi is uniform on [0,1)^2.
ivec2 chooseTexel(vec2 uv, ivec2 size, vec2 xi) {
    vec2 t = uv * vec2(size) - 0.5;
    ivec2 next = ivec2(lessThan(xi, fract(t)));
    return clamp(ivec2(floor(t)) + next, ivec2(0), size - 1);
}
```

Use `texelFetch` at that mip, sharing the choice across aligned material channels.
Average shaded samples. No extra bilinear weight is needed. At a texel centre selection
is deterministic. At a four-way corner each texel gets 25% away from borders. This
doesn't recover details already averaged into a coarse mip or cover anisotropic footprints.
See [Pharr et al., I3D 2024, Listing 1](https://research.nvidia.com/publication/2024-05_filtering-after-shading-stochastic-texture-filtering).
Their version remaps one random number. This version takes two uniform dimensions.

## Fractional ray budgets

Given an expected sample count `s > 0` per pixel, allocate rays by stochastic rounding.
Use a uniform draw independent of the path samples. Each path contribution includes
its own sampling weights.

```text
n = floor(s) + (u < fract(s) ? 1 : 0)
noisy = sum(trace(i) for i in [0,n)) / s          // empty sum = 0
```

Because `E[n] = s`, dividing by **s** preserves expected radiance. At `s = 0.25`,
a constant unit signal produces 4 one quarter of the time and 0 otherwise. Dividing
by n on hits and returning 0 on misses would average to 0.25. Carry the count so a
denoiser can distinguish missing observations from dark hits. Tiny s amplifies variance,
the frame budget holds in expectation, and nonlinear history clipping can bias the result.

This isolates the discrete estimator in [Bálint et al., TOG 2026](https://balint.io/fssa/),
[§4.2, Eqs. 3–4](https://arxiv.org/abs/2602.08642). The paper also learns a density map
and denoiser and introduces a relaxed training estimator. Rounding alone supplies none
of those components.
