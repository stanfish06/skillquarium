# Participating media and Gaussian splats

## Single scattering in fog

March a unit ray D from eye to scene. Stop at the nearest opaque depth converted to distance
along the ray, or at the volume exit. For positive axial depth z, distance is
`z/dot(D,cameraForward)` for a perspective camera. Clip the final segment to the endpoint.

Use nonnegative absorption σa and scattering σs per metre, with density already included.
Extinction σt = σa + σs. A constant segment of length h has optical depth τ = σt h and
transmittance Tseg = exp(−τ). See [PBRT 4e, §11.2](https://pbr-book.org/4ed/Volume_Scattering/Transmittance).
For one distant light use the following source per metre, evaluated at a point in the segment.

```
L = unit vector from sample toward light
mu = dot(D,L)                          incoming propagation -L, outgoing -D
p(mu,g) = (1-g²) / (4π (1+g²-2g mu)^(3/2))
Tlight = exp(-sum(σt_light * h_light))
source = emissionPerMetre + σs * p(mu,g) * lightIrradiance * shadowVisibility * Tlight
```

Use |g| < 1. At g=0 phase is 1/(4π). Positive g brightens a view **toward** the light.
[PBRT's Henyey–Greenstein implementation](https://www.pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
uses two outward directions, hence its plus sign with `dot(-D,L)`. Use irradiance on a plane
perpendicular to the light. There is no surface cosine. Tlight accounts for medium between
sample and light, while shadowVisibility accounts for opaque blockers.

Integrate the source against attenuation **inside** each step. For scalar σt and RGB source,
the integral of exp(−σt x) from 0 to h is (1−Tseg)/σt. The series avoids cancellation in thin fog.

```glsl
void addSegment(float sigmaT, float h, vec3 source, inout vec3 C, inout float T) {
    float tau = sigmaT*h;
    float through = exp(-tau);
    float weight = tau < 1e-3 ? h*(1.0 - tau*(0.5 - tau/6.0))
                              : (1.0 - through)/sigmaT;
    C += T * weight * source;
    T *= through;
}
```

Start C at zero and T at one. Return `C + T*background`, or premultiplied `vec4(C,1-T)`
for later composition. Use per-channel T for coloured extinction and composite explicitly.
Jitter the evaluation point *within* each segment while keeping its full length. This is
single scattering with piecewise constant coefficients. A light march per sample multiplies
the two step counts. Precompute light transmittance on a grid if that dominates frame time.

**Check** a homogeneous 2 m slab with σt=0.5 and unit source. One step and 32 steps should both
give T≈0.367879 and C≈1.264241 before adding background. At σt=0 expect C=2. With no source
expect just the attenuated background. For artistic glows see [additive marching](sdf-raymarching.md#volumetric-raymarching).

## Projected Gaussian footprints

Draw a screen-aligned quad per splat, or bin splats into compute tiles. Input is a Gaussian
centre, positive definite world covariance Σ, colour and peak opacity a in [0,1].
With world-to-view rotation R, centre (x,y,z) in **positive forward** view space and
focal lengths fx,fy in pixels, differentiate the pinhole map. Use the same y sign for
projection and offsets. Here y increases upward in both frames.

```
centrePx = (fx*x/z, fy*y/z) + principalPoint
J = [ fx/z   0     -fx*x/z² ]
    [  0    fy/z   -fy*y/z² ]
S = J R Σ Rᵀ Jᵀ                             screen covariance in px²
B = S + s I                                 Gaussian filter variance s in px²
peak = a sqrt(det(S)/det(B))
alpha = peak exp(-0.5 * dot(delta, inverse(B)*delta))
```

For delta = pixel centre − centrePx, evaluate only the last line per fragment. Store the
symmetric inverse as three numbers. Reject degenerate inputs before inversion. Use an axis-aligned
half-extent of `3*sqrt(vec2(Bxx,Byy))` for a three-sigma cutoff, accepting the lost tails.
The linearization fails for splats spanning the camera plane. Cull fully behind, then clip,
subdivide or switch to ray evaluation for near-plane intersections.

The determinant ratio preserves the continuous integral `2π a sqrt(det(S))` before truncation
and compositing. With S=I and s=1 the peak halves and the area doubles. Plain dilation leaves
the peak unchanged and makes small splats too bright. This is the **screen** filter in
[Yu et al., Mip-Splatting, CVPR 2024, §5.2 Eq. 10](https://arxiv.org/html/2311.16493v1).
Their training-view 3D smoothing in §5.1 tackles a different sampling limit.

Sort near to far and composite `C += T*alpha*colour`, then `T *= 1-alpha`. Sorting by centre
depth may pop when extended splats cross. Hardware source-over blending of premultiplied
fragments instead needs far-to-near order. See [3D Gaussian Splatting](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/).

## Gaussian optical depth along a ray

For an actual density field use the ray integral. Let κ be **peak extinction** in inverse metres,
Q = inverse(Σ), m = origin − centre, and D the unit ray. Complete the square in
`σ(t) = κ exp(-0.5 (m+tD)ᵀ Q (m+tD))` to get the closest parameter t0 and axial width β.

```
A = Dᵀ Q D                      t0 = -(Dᵀ Q m)/A
β = 1/sqrt(A)                   v = m + t0 D
τ_full = κ exp(-0.5 vᵀ Q v) sqrt(2π) β
F(t) = 0.5 * (1 + erf((t-t0)/(sqrt(2)*β)))
τ = τ_full * (F(exit) - F(entry))
alpha = 1 - exp(-τ)
```

Use a normal CDF lookup or approximation where erf is unavailable. Use τ_full directly only
if the segment contains essentially all the mass. A ray starting at the centre and continuing
to infinity sees half the optical depth. Doubling κ squares the transmittance. For overlapping
Gaussians optical depths add, but a single colour per ordered layer misses interleaved emission.
See [Talegaonkar et al., CVPR 2025, §§4.1–4.2](https://openaccess.thecvf.com/content/CVPR2025/papers/Talegaonkar_Volumetrically_Consistent_3D_Gaussian_Rasterization_CVPR_2025_paper.pdf).
Reusing a fitted 2D opacity as κ would silently change the units.

## Stochastic point splatting

For many small projected splats, [Rijsdijk et al., SIGGRAPH 2026, §§3.1–3.4](https://momentsingraphics.de/Media/Siggraph2026/rijsdijk2026_gps_paper.pdf)
sample opaque points and keep the closest per subpixel. The key is correcting for collisions.
If the number landing in a subpixel is Poisson with mean m, visibility of at least one is
`1-exp(-m)`. Setting m=0.8 gives only 0.551. To realize opacity 0.8 use m=−ln(0.2)≈1.609.

For a projected Gaussian of peak a in (0,1) and covariance S, let LLᵀ=S (Cholesky),
A be the area of one subpixel in px² and Li₂(x) = Σ xⁿ/n² for n ≥ 1. Integrating the corrected
intensity gives the expected point count λ. The paper samples radii by inverting its CDF.

```
λ = 2π sqrt(det(S)) Li₂(a) / A
n ~ Poisson(λ)
repeat n times with independent u,v uniform in [0,1):
    b = inverseLi₂((1-u)*Li₂(a))          // inverse function on [0,1], not reciprocal
    r = sqrt(max(0, -2 ln(b/a)))
    pixel = centrePx + L * (r cos(2πv), r sin(2πv))
```

Skip zero opacity. Tabulate the monotone Li₂ and inverse for a prototype, keeping b positive.
Emit only in-bounds points. The paper uses packed 64-bit atomic depth and payload updates.
With ordinary rasterization use depth-tested points and disable alpha blending. Include the
background at uncovered samples, then average independent subpixels or frames. Applying a
second opacity factor darkens the result. The occupancy derivation approximates the subpixel
integral by its centre value times area. Check small, sharp splats at several sample rates.
