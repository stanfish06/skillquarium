# Vertex deformation and grid simulation

## Deformed normals

For the deformation F with Jacobian J, skip the inverse transpose using
`cross(J*T,J*B) = det(J) * transpose(inverse(J)) * cross(T,B)` for nonsingular J.
Normalize the left side. A negative determinant flips winding and the oriented normal.
See [GPU Gems, Deformers, §42.2](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-42-deformers).

For a wind-bent stalk anchored at y=0, try F = (x + a y² sin(kx − ωt), y, z), y in [0,H].
The y² envelope pins both position and slope at the root. Write θ = kx − ωt. Then

```
J*T = ( (1 + a k y² cos θ) T.x + 2 a y sin θ T.y, T.y, T.z )
```

Keep |a k| H² < 1 to prevent a fold along x. If F is a black box, approximate J*T by
`(F(P+h*T) - F(P-h*T))/(2*h)` and repeat for B. Choose h in model units below the
smallest bend wavelength. Check convergence at h/2. Transform to world space afterwards,
renormalize interpolated normals and reuse F for depth, shadows and previous-frame positions.

## Gerstner water

Use xz as the horizontal plane and +y up. For each wave set a unit direction D in xz,
amplitude A ≥ 0 in metres, wavelength λ > 0, horizontal scale Q ≥ 0, phase φ in radians.
Evaluate all waves at the **same rest coordinate** X. Moving the sampling position with each
wave changes both the function and its derivatives.

```
k = 2π/λ             ω = sqrt(g k tanh(k depth))       g ≈ 9.81 m/s²
θ = k D·X − ω t + φ
ΔP = (Q A D.x cos θ, A sin θ, Q A D.y cos θ)
```

For deep water use ω = sqrt(g k). This uses linear gravity-wave dispersion to animate a
parametric surface. See [Tessendorf, Eqs. 31–32](https://jtessen.people.clemson.edu/reports/papers_files/coursenotes2004.pdf)
and [Finch, GPU Gems §1.2.3](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models).

```glsl
void addWave(vec2 X, vec2 D, float k, float A, float Q, float phase,
             inout vec3 P, inout vec3 Px, inout vec3 Pz) {
    float t = k * dot(D, X) + phase;  // phase = φ - ω*time
    float s = sin(t), c = cos(t);
    vec3 h = vec3(D.x, 0.0, D.y);
    vec3 up = vec3(0.0, 1.0, 0.0);
    P += A * (Q*c*h + s*up);
    vec3 slope = k*A * (c*up - Q*s*h);
    Px += D.x * slope;
    Pz += D.y * slope;
}
```

Initialize P = (X.x,0,X.y), Px = (1,0,0), Pz = (0,0,1). After the loop use
`N = normalize(cross(Pz,Px))`. Check that zero amplitude gives +y. Keep Σ Q k A < 1
to prevent horizontal folding. Each wave subtracts Q k A sin θ times the rank-one matrix
D Dᵀ from the horizontal identity. For a 2 m wave of amplitude 0.1 m and Q=1 the contribution
to the bound is 0.314. Four such waves exceed this sufficient bound. Fade wavelengths near
twice the vertex spacing into filtered normal detail to avoid moving silhouette aliases.

## Curved-space stereo projection

For a spherical or hyperbolic scene in a conventional VR engine, map vertices into a shared
Euclidean space **before** applying either eye's view and projection. Use a head-centred
4D frame with the midpoint of the eyes at (0,0,0,R), x along the eye baseline, curvature
radius R > 0 and half the eye separation d. Use the same length units for d, R and the mesh.
The fourth coordinate w here belongs to the embedded geometry, before clip space.

```
sphere:      dot(xyz,xyz) + w² = R²         use the near hemisphere w > 0
hyperbolic:  w² - dot(xyz,xyz) = R²         use the sheet w > 0
q = R * xyz / w
δ = d/R
sphere:      scale = (δ/sin δ)  * (cos δ,  1, 1)
hyperbolic:  scale = (δ/sinh δ) * (cosh δ, 1, 1)
clip = eyeProjection * headToEye * vec4(q * scale, 1)
```

Precompute the scale per headset configuration, using (1,1,1) in the zero-angle limit.
Check that the spherical eye point (R sin δ,0,0,R cos δ) maps to (d,0,0). Substituting
sinh and cosh gives the same check in hyperbolic space. Clip spherical geometry crossing
the equator before dividing. Central projection preserves straight images of geodesics
but cannot show the far hemisphere. An azimuthal equidistant map can show more of the
sphere at the cost of curved edges that require subdivision. See
[Weeks, JCGT 2026, §§2–4 and Appendix A.2–A.3](https://jcgt.org/published/0015/02/05/paper.pdf).

## Ripple compute kernel

Use a fixed timestep Δt and square cell size h. Discretize ∂²u/∂t² = c² ∇²u with height u,
wave speed c and `r2 = (c*Δt/h)²`. Store (current, previous) in an RG32F image.
Both channels zero give still water. For a specified initial height with zero initial velocity,
set previous = current + 0.5*r2*lap(current), where lap is the unscaled stencil below.

```glsl
#version 430 core
layout(local_size_x=8, local_size_y=8) in;
layout(rg32f, binding=0) readonly uniform image2D src;
layout(rg32f, binding=1) writeonly uniform image2D dst;
uniform float r2;
float heightAt(ivec2 q) {
    return imageLoad(src, clamp(q, ivec2(0), imageSize(src)-1)).x;
}
void main() {
    ivec2 p = ivec2(gl_GlobalInvocationID.xy);
    if (any(greaterThanEqual(p, imageSize(src)))) return;
    vec2 u = imageLoad(src, p).xy;
    ivec2 x = ivec2(1,0), y = ivec2(0,1);
    float lap = heightAt(p-x) + heightAt(p+x)
              + heightAt(p-y) + heightAt(p+y) - 4.0*u.x;
    float nextH = 2.0*u.x - u.y + r2*lap;
    imageStore(dst, p, vec4(nextH, u.x, 0.0, 0.0));
}
```

- Use equal-size images and dispatch (ceil(W/8), ceil(H/8), 1). The clamped ghost cells give
  zero normal flux at the boundary. At r2=0.25 a unit centre impulse in **both** channels gives
  zero at the centre and 0.25 in each axial neighbour after one step.
- Keep 0 < r2 < 0.5. The checkerboard mode has lap = −8u, so its amplification roots solve
  z² − (2 − 8 r2)z + 1 = 0. Above 0.5 one root has magnitude >1. Substep frame spikes.
  See [Langtangen and Linge, §2.10](https://hplgit.github.io/fdm-book/doc/pub/book/pdf/fdm-book-4screen.pdf).
- Between OpenGL dispatches use `glMemoryBarrier(GL_SHADER_IMAGE_ACCESS_BARRIER_BIT)` before
  the next image access, then swap src and dst. Before sampling via a sampler use
  `GL_TEXTURE_FETCH_BARRIER_BIT`. See [OpenGL 4.6 §7.13](https://registry.khronos.org/OpenGL/specs/gl/glspec46.core.pdf#page=184).
  In WebGL2 use two render targets with `texelFetch` and an [RG32F attachment](https://registry.khronos.org/webgl/extensions/EXT_color_buffer_float/).
- If staging tiles in shared memory, load the one-cell halo too. All lanes must reach the
  workgroup barrier, including padding lanes. Move the early return **after** the barrier
  and clamp loads. A [WGSL workgroup barrier](https://www.w3.org/TR/WGSL/#sync-builtin-functions)
  cannot synchronize different workgroups. Keep successive time steps in separate dispatches.
- For a surface mesh, sample u as y displacement. The normal is proportional to
  (u_left − u_right, 2h, u_down − u_up) with up in the grid meaning increasing z.

## Incompressible dye and smoke

A wave height cannot carry a dye pattern sideways. For a 2D flow use a staggered MAC grid.
Cell (i,j) has centre ((i+½)h,(j+½)h) and stores dye and pressure. Its left face stores u[i,j]
and bottom face v[i,j] in length/second. Use periodic boundaries for this recipe. Wrap every
index including interpolation neighbours. See [Bridson and Müller-Fischer, chapters 2–4](https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf)
and [Harris, GPU Gems §38.3](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu).

1. Advect each component at its own face centre X. Sample the old velocity V by bilinearly
   interpolating u and v on their respective grids. In texel-index units the coordinates are
   X/h − (0,½) and X/h − (½,0). Backtrace with midpoint velocity
   `Y = X - dt*V(X - 0.5*dt*V(X))`. Fetch the old component at Y. Add dt times acceleration.
   Call the resulting faces u*, v*.
2. Compute divergence b at centres. Solve for scaled pressure q = dt*pressure/density,
   so ∇²q = b. For each Jacobi pass, read only the previous q and write a new buffer.
   The 2/3 weighting damps the alternating checkerboard mode of ordinary Jacobi.

```
b[i,j] = (u*[i+1,j] - u*[i,j] + v*[i,j+1] - v*[i,j]) / h
candidate = (q_left + q_right + q_top + q_bottom - h²*b[i,j]) / 4
q_new[i,j] = q[i,j] + (2/3)*(candidate - q[i,j])
```

3. Start q at zero. On a periodic grid b must sum to zero up to roundoff. Only pressure
   differences matter. Iterate until the residual b − ∇²q meets the divergence tolerance
   or the pass budget runs out. Long wavelengths converge slowly.
4. Project faces with `u[i,j] = u*[i,j] - (q[i,j]-q[i-1,j])/h`, and analogously subtract
   `(q[i,j]-q[i,j-1])/h` from v*. Advect dye at cell centres with this projected velocity.

Recompute divergence. It should match the final residual cell by cell because these face and
centre differences compose to the same five-point Laplacian. Uniform flow must survive unchanged.
If dye blurs while the residual stays small, inspect the backtrace and interpolation first.
