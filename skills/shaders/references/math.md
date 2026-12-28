# Shader math shortcuts

## Frames and rotations

**Basis from a unit normal.** For isotropic sampling, construct a right-handed orthonormal
frame with one reciprocal and no normalization. The denominator has magnitude 1 + |n.z|,
avoiding cancellation near the south pole. Use an explicit ±1 at zero.

```glsl
mat3 normalFrame(vec3 n) {
    float s = n.z < 0.0 ? -1.0 : 1.0;
    vec2 u = n.xy / (1.0 + abs(n.z));
    vec3 T = vec3(vec2(1, 0) - n.x*u, -s*n.x);
    vec3 B = vec3(s*(vec2(0, 1) - n.y*u), -n.y);
    return mat3(T, B, n);
}
```

The frame jumps across n.z=0. Preserve an authored tangent for anisotropy or a coherent
orientation across frames. [Duff et al., Listing 3](https://jcgt.org/published/0006/01/01/paper.pdf#page=6).

**Shortest rotation from unit f to unit t.** Apply Rodrigues directly to v with no
angle, normalized axis or matrix. With k = f×t, c = f·t, use (1−c)/|k|² = 1/(1+c).

```
u = cross(k,v)
R(v) = v + u + cross(k,u)/(1+c)
```

For c near −1 the denominator loses precision. If k is still resolved, substitute
`(1-c)/dot(k,k)` for the reciprocal. At exact opposition choose a perpendicular unit
axis a (e.g. the first column above) and return `2*a*dot(a,v)-v`. The axis is ambiguous
there. [Möller and Hughes](https://cs.brown.edu/people/jhughes/papers/Moller-EBA-1999/paper.pdf).

- Known unit axis a and angle θ, compact positive rotation via
  `mix(a*dot(a,v), v, cos(θ)) + cross(a,v)*sin(θ)`.
- Camera origin from a rigid GLSL view matrix via `-(view[3].xyz * mat3(view))`.
  Scale or shear invalidates this transpose shortcut.
- For deformed normals use [transformed tangents](deformation-simulation.md#deformed-normals)
  to avoid inverting the per-vertex Jacobian.

## Screen-space derivatives

### Exact square-pixel coverage for a linear edge

Let d be negative inside and affine over a unit pixel. The gradient projects the two
pixel axes onto intervals of widths a ≥ b. Convolving those intervals gives a trapezoid.
Its integrated tail is quadratic near the corners and linear through the middle.
This replaces the single linear `fwidth` ramp when diagonal edge coverage matters.

```glsl
float edgeCoverage(float d) {
    vec2 g = abs(vec2(dFdx(d), dFdy(d)));
    float a = max(g.x, g.y), b = min(g.x, g.y);
    if (a == 0.0) return d < 0.0 ? 1.0 : 0.0;
    float x = max(0.0, 0.5*(a+b) - abs(d));
    float tail = x < b ? 0.5*(x/a)*(x/b) : (x-0.5*b)/a;
    return d < 0.0 ? 1.0-tail : tail;
}
```

The linear branch handles b=0. For d(x,y)=x+y+0.5 about the pixel centre, coverage is
1/8, versus 1/4 from the linear ramp. Curvature and multiple crossings violate the affine
assumption. For periodic strokes use [integrated hatching](stylization.md#hatching-and-halftones).

### Height gradients without a UV tangent frame

For position P, unit shading normal N and height h in the same length units as P, solve
G·Px = hx, G·Py = hy, G·N = 0. Subscripts denote screen derivatives.

```
A = cross(Py,N)                  B = cross(N,Px)
det = dot(Px,A)
G = (hx*A + hy*B)/det
N_bumped = normalize(N - G)
```

Skip the perturbation if |det| ≤ ε |Px| |Py|. Keep the determinant's sign across mirrored
projections. Combine height layers by adding their gradients before normalization. A varying
mask m needs the product rule G(mh) = m G(h) + h G(m) to retain the ridge at its edge.
[Mikkelsen, Surface Gradient–Based Bump Mapping](https://jcgt.org/published/0009/03/04/paper.pdf).

### Seam-free polar gradients

For q = (x,y), u = atan(y,x)/(2π) + 0.5 and v = |q|, differentiate **before** the angle wrap.
For each screen differential dq in {dFdx(q), dFdy(q)} pass the corresponding gradient to
`textureGrad` with repeat wrapping on u.

```
du = dot(vec2(-y,x),dq) / (2π dot(q,q))
dv = dot(q,dq) / length(q)
```

At the pole the angle is undefined. For pixels covering the origin use an angular average
or a prefiltered centre texel. Compute derivatives before divergent branches
([WGSL derivative rules](https://www.w3.org/TR/WGSL/#derivative-builtin-functions)).

## Curves: smoothstep, quintic, tanh

**Warp a bilinear lookup into a quintic lattice interpolant.** For a fixed mip with size S,
let t = uv*S − 0.5 and f = fract(t). Sample once at `(floor(t)+0.5+Q(f))/S`. This works
for scalar or vector lattice values with linear filtering and the intended border mode.
For trilinear filtering warp each level independently, then mix.

```
Q(f)  = f³ (f (6f − 15) + 10)
Q′(f) = 30 f² (1−f)²
```

Q has zero first and second derivatives at both ends. Cubic smoothstep loses the second
condition. Use Q′ for analytic slopes or the original unwarped gradients for LOD to avoid
over-sharpening at lattice boundaries. [Perlin, GPU Gems §5](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-5-implementing-improved-perlin-noise).

**Overflow-safe tanh fallback** for GLSL ES 1.00. Set e = exp(−2|x|) and return
`sign(x)*(1-e)/(1+e)`. Use x near zero where subtracting e from 1 loses precision.

## Incremental Gaussian weights

For unit tap spacing and σ > 0, generate the half-kernel with one exponential. The ratio
w[i+1]/w[i] = exp(−(2i+1)/(2σ²)) itself has constant ratio exp(−1/σ²).

```
w = 1, r = exp(-0.5/(σ*σ)), decay = r*r
sum = centre, norm = 1
for i = 1..radius:
    w *= r
    r *= decay
    sum += w * (sample(-i) + sample(i))
    norm += 2*w
return sum/norm
```

Use float32 for the recurrence. If r rounds to 1 the kernel flattens. Combine with
[bilinear tap merging](post-processing.md#blur) for neighbouring positive weights.
[Turkowski, GPU Gems 3 §40](https://developer.nvidia.com/gpugems/gpugems3/part-vi-gpu-computing/chapter-40-incremental-computation-gaussian).

## Golden ratio sampling

For n disk taps, start u = (cos φ,sin φ) with one rotation φ per pixel. Advance by
the golden angle θ = π(3−√5) using a constant complex multiply inside the loop.

```
c = cos(θ), s = sin(θ)                  precompute outside loop
offset[i] = radius * sqrt((i+0.5)/n) * u
u = c*u + s*vec2(-u.y,u.x)
```

For cosine-weighted hemisphere samples use the unit disk offset p and append
`sqrt(max(0,1-dot(p,p)))` as z. Rotate by the normal frame above. The density for a
uniform disk lifted this way is z/π, cancelling the cosine and 1/π in Lambert sampling.
The spiral is deterministic quadrature. Randomizing φ alone leaves the radii fixed.
See [PBRT, cosine-weighted sampling](https://pbr-book.org/4ed/Sampling_Algorithms/Sampling_Multidimensional_Functions)
and [Xor, golden ratio](https://mini.gmshaders.com/p/phi).
