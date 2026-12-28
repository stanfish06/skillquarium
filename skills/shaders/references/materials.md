# Surface materials

## Direct GGX and brushed metal

Use outward unit V and L in an orthonormal tangent frame, N = +z. Reproject T after
normal mapping and restore B's handedness. For a point light multiply the result by
`visibility * intensity * max(L.z,0) / distance²`. The height-correlated Smith term
`vis` already includes the BRDF denominator 4 V.z L.z.

- Linear base colour, metallic m and perceptual roughness r in [0,1]. Dielectric F0 =
  ((ior−1)/(ior+1))², here 0.04 at IOR 1.5.
- Signed anisotropy s in [−1,1] with `a = max(vec2(0.001), r*r*vec2(1.0+s,1.0-s))`.
  Use float32. The width floor approximates a sharp reflection. Handle a delta mirror separately.

```glsl
vec3 directBRDF(vec3 V, vec3 L, vec2 a, vec3 base, float m) {
    if (min(V.z, L.z) <= 0.0) return vec3(0.0);
    vec3 H = normalize(V + L);
    vec3 q = vec3(H.xy / a, H.z);
    float q2 = dot(q, q);
    float D = 1.0 / (3.14159265 * a.x * a.y * q2 * q2);
    float sv = length(vec3(a * V.xy, V.z));
    float sl = length(vec3(a * L.xy, L.z));
    float vis = 0.5 / (L.z * sv + V.z * sl);
    float fc = pow(clamp(1.0 - dot(V, H), 0.0, 1.0), 5.0);
    float dielectric = mix(0.04, 1.0, fc);
    vec3 F = mix(vec3(dielectric), mix(base, vec3(1.0), fc), m);
    return D * vis * F + (1.0 - m) * (1.0 - dielectric) * base / 3.14159265;
}
```

With `V = L = N`, the specular term is `F0 / (4π a.x a.y)`. Swapping V and L should preserve
the BRDF. With a normal view, swapping the two widths rotates the brushed response 90°.
Test these before adding normal maps. A rough white metal can darken because this specular
lobe omits multiple scattering.

See [glTF 2.0, Appendix B](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#appendix-b-brdf-implementation)
for the metallic mix, and [Filament, listings 15–16](https://google.github.io/filament/main/filament.html)
for anisotropic GGX and its matching visibility function.

## Sampling visible GGX normals

For one glossy bounce, draw a microfacet normal visible from V (the VNDF), then reflect.
Supply independent uniform `u` in [0,1)², `V.z > 0` and positive widths as above. The first
stretch maps the view to unit roughness. A uniform spherical cap there generates a half vector,
which must be transformed back **before** reflecting the original view.

```glsl
vec3 sampleGlossy(vec3 V, vec2 a, vec2 u) {
    vec3 stretch = vec3(a, 1.0);
    vec3 v = normalize(V * stretch);
    float height = (1.0 - u.x) * (1.0 + v.z);
    float z = height - v.z;
    float angle = 6.28318531 * u.y;
    vec2 xy = sqrt(max(0.0, 1.0 - z*z)) * vec2(cos(angle), sin(angle));
    vec3 H = normalize(vec3((v.xy + xy) * a, height));
    return reflect(-V, H);
}
```

For `L.z <= 0`, count zero contribution and keep the sample in the denominator. Retrying until
success changes the density. For a valid L, recover H and the quantities in `directBRDF`:

```
G1(V) = 2 V.z / (V.z + sv)
G2    = 4 V.z L.z vis
p(L)  = D(H) G1(V) / (4 V.z)                  per steradian
weight = f_spec L.z / p(L) = F G2 / G1(V)     specular only
```

Multiply incoming radiance by this weight. For mixed diffuse/specular sampling use the full
BRDF and the mixture density, e.g. `q*p(L) + (1-q)*L.z/π` if the specular choice has probability q.
Check `V=N, a=(1,1)`. Then L is uniform on the sphere, half the draws go below the horizon,
and `p(L)=1/(4π)` above it. See [Dupuy and Benyoub, listings 1 and 3, Eq. 20](https://cdrdv2-public.intel.com/782052/sampling-visible-ggx-normals.pdf).

## Split-sum image-based lighting

For isotropic GGX, bake **two different integrals**. Keep the width mapping and Smith term
identical to the runtime BRDF. This version uses the VNDF sampler above in both bakes.

1. For each cubemap direction R and roughness level, set `N=V=R`. Convert sampled L from
   local to world for the sky lookup. Store `sum(sky(L) * max(0,L.z)) / sum(max(0,L.z))`
   using local L.z and a nonzero total weight. This is a roughness convolution. Generating
   ordinary box-filtered mips gives a different kernel.
2. For each LUT texel `(mu,r)` with `mu > 0`, set `V=(sqrt(1-mu²),0,mu)`. For each valid L
   accumulate `(1-fc,fc) * G2/G1(V)`. Divide by **all** draws to get (A,B). This integrates
   the specular response to unit illumination, separated into the two Schlick coefficients.
3. At runtime use world directions for the cube. With levels spaced uniformly in r:

```
R = reflect(-Vworld, Nworld)
(A,B) = lookup2D(lut, (clamp(dot(Nworld,Vworld),0,1), r))
F0 = mix(vec3(0.04), base, m)
specular = lookupCubeLod(filteredSky, R, r * (levelCount-1)) * (F0*A + B)
```

The cosine is baked in. A white sky should return `F0*A+B`. For `mu=r=1`, the unit-Fresnel
integral is `A+B = integral[0,1] t/(1+t) dt = 1-ln(2) ≈ 0.30685`, where `t=L.z`.
This approximation loses grazing stretch and cannot encode the orientation of brushed
reflections. Use the ray estimator for those.
[Karis, Real Shading in Unreal Engine 4, pp. 5–7](https://de45xmedrsdbp.cloudfront.net/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf#page=5)
samples the full normal distribution for the LUT, so its integration weight differs.

## Retroreflective paint and fabric

For reflective road signs or jacket trim, keep L and substitute `Vp = vec3(-V.xy,V.z)`
in the microfacet evaluation. In world space this is GLSL `reflect(-V,N)`. Pass Vp to
the sampler **and** its PDF as well. At `L=V` even off-axis, `normalize(Vp+L)=N`, so a
smooth lobe returns light toward the source. For partial coverage, mix the two BRDF values,
not the two directions. In the split-sum approximation the lookup direction becomes Vworld
while the LUT coordinates stay unchanged.

[Portsmouth et al., JCGT 2026, Eq. 3 and §4](https://arxiv.org/html/2606.08739v1) require
a reflection-symmetric normal distribution for reciprocity, which includes anisotropic GGX.
This empirical model does not resolve individual glass beads or prisms.

## Rough diffuse with EON

For a matte surface that brightens toward the light direction, use this diffuse BRDF in
place of `base/π`. Keep the outer dielectric and metallic weights if combining with GGX.
Here `rho` is RGB single-scattering albedo and `d` is diffuse roughness, both in [0,1].
The white-furnace check below applies to this lobe alone.

```
c = 1/2 - 2/(3π)                       b = 2/3 - 28/(15π)
A = 1/(1+c*d)                          Eavg = A*(1+b*d)
s = dot(V.xy,L.xy)                     t = (s > 0) ? max(V.z,L.z) : 1
f_single = rho * A * (1+d*s/t) / π
x = 1-mu
g(mu) = x*(0.0571085289 + x*(0.491881867 + x*(-0.332181442 + x*0.0714429953)))
h(mu) = max(0,c-g(mu))
rho_ms = rho² * Eavg / (1-rho*(1-Eavg))
f = f_single + rho_ms * d*A * h(V.z)*h(L.z) / (π*(c-b))
```

Use positive V.z and L.z. The fit approximates unit-albedo single-scatter reflectance by
`E(mu)=A*(1+d*g(mu))`. Factoring `1-E(mu)=d*A*(c-g(mu))` and `1-Eavg=d*A*(c-b)`
cancels the zero denominator at `d=0`, recovering Lambert exactly. Clamp the tiny negative
deficit near grazing incidence. With `rho=1`, integrate `f*L.z` over the upper hemisphere
for several V and d. Expect approximately 1 with this fit.

See [Portsmouth, Kutz and Hill, JCGT 2025, Eqs. 10–20](https://jcgt.org/published/0014/01/06/)
and the authors' [GLSL albedo and BRDF](https://github.com/portsmouth/EON-diffuse/blob/main/main.glsl).

## Neural correction for measured materials

When a material fit ships with network weights, latent code z and fitted parameters p,
[De Oliveira et al., EGSR 2026, Eqs. 1–5 and §6](https://arxiv.org/html/2608.09604v1)
use a shared neural network to adjust an analytical BRDF per direction pair:

```
(c,g) = network(L,V,z)                 raw outputs before activation
f_a   = kd/π + GGX_specular(L,V,p)
f     = exp(c) + sigmoid(g) * f_a
```

Use the trained direction convention and analytical model. Substituting a different diffuse
weight changes what the residual corrects. Apply lighting and cosine after this evaluation.
Without trained assets use the analytical shader. Positivity alone cannot guarantee reciprocity
or energy conservation. Test swapped directions and integrated reflectance on held-out views.
