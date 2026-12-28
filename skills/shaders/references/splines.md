# Splines for shaders

For a static path, solve for derivatives or controls once and upload per-span coefficients.
In a vertex or compute shader, evaluate the span and its derivatives together. For a fragment
stroke, bin spans by their control hull bounds expanded by the stroke radius and AA width.
Measure distance and arc length in the space where the width and dash period are specified.

## Hermite and Bezier spans

For nonuniform knots use `h = x₁−x₀ > 0`, `t = (x−x₀)/h`, `u = 1−t`.
Let `mᵢ = dP/dx` and `aᵢ = d²P/dx²` at the endpoints. Contract each basis with
`(P₀,P₁,m₀,m₁[,a₀,a₁])`. Share the physical derivatives across joins for C¹ or C².

```text
H₃ = (u²(1+2t), t²(1+2u), h t u², −h u t²)
H₅ = (u³(1+3t+6t²), t³(1+3u+6u²),
      h t u³(1+3t), −h u t³(1+3u), h² t² u³/2, h² u² t³/2)
```

The equivalent cubic Bézier controls are `(P₀, P₀+h m₀/3, P₁−h m₁/3, P₁)`.
For degree n, the derivative control nets in x are `n ΔB/h` and `n(n−1) Δ²B/h²`,
where `ΔBᵢ = Bᵢ₊₁−Bᵢ`. When packing power coefficients from a polynomial in
`x−x₀` into one in t, multiply coefficient k by `hᵏ`.

For local power coefficients, reuse `v = c₃t+c₂` in the cubic and its t derivatives.
`C = (vt+c₁)t+c₀`, `C′ = (2v+c₃t)t+c₁`, `C″ = 6c₃t+2c₂`.
For a Bernstein net with large offsets, use de Casteljau interpolation with
`fma(t,b,fma(−t,a,a))`. True fused operations preserve both finite endpoints even
when forming `b−a` first loses b. Check contraction and precision on the target.
See [Ebertolazzi’s bases](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/include/Splines.hh#L398-L529)
and [Valasek et al., 2026, §4.1](https://onlinelibrary.wiley.com/doi/10.1111/cgf.70403).

## Choosing knot slopes

At knot i let `hL,hR` be the left and right intervals. Write `A,L,R,B` for four
consecutive secants `(Pⱼ₊₁−Pⱼ)/hⱼ` with L and R adjacent to i.

**Centripetal Catmull-Rom** for unevenly sampled trails. Use the same knot metric in
the slopes and Hermite basis. For chord ΔP, choose `h = |ΔP|ᵅ` with α equal to 0
(uniform), ½ (centripetal) or 1 (chordal). Merge coincident points before dividing.

```text
h_centripetal = sqrt(sqrt(dot(ΔP,ΔP)))
mᵢ = (hR L + hL R)/(hL+hR)
```

The [centripetal guarantee](https://www.cemyuksel.com/research/catmullrom_param/catmullrom.pdf)
excludes internal cusps and self-intersections within a nondegenerate span. Distinct
spans can still cross. See the [knot implementation](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineParametrization.cc#L83-L107).

**PCHIP** for a scalar opacity, exposure or radius ramp. Set `mᵢ = 0` if either
secant vanishes or their signs differ. Otherwise use the weighted harmonic mean.

```text
wL = 2hR+hL,  wR = hR+2hL
mᵢ = (wL+wR)/(wL/L+wR/R)
m₀ = ((2h₀+h₁)d₀−h₀d₁)/(h₀+h₁)    dⱼ = secant j
```

Zero the endpoint slope if its sign disagrees with d₀. If d₀ and d₁ differ in
sign, cap its magnitude at `3|d₀|`. Mirror at the last endpoint. With two samples,
use the secant at both ends. Componentwise monotonicity depends on the chosen axes.

**Modified Akima** for a local fit near abrupt changes. Extend the secants linearly
by two on each end. Use (L+R)/2 when the denominator vanishes.

```text
W(p,q) = |p−q| + |p+q|/2
mᵢ = (W(R,B)L + W(A,L)R)/(W(R,B)+W(A,L))
```

Dropping the sum term recovers classical Akima. For the library’s **Van Leer** variant,
take `C = (hR L+hL R)/(hL+hR)` and use `3/(1/L+1/C+1/R)` only when L,C,R have
the same strict sign, else zero. See [the three slope builders](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineBuild.cc#L40-L254).

**Quintic Hermite with estimated accelerations.** For Ebertolazzi’s
[second derivative estimate](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineBuild.cc#L439-L519)
on a uniform interior stencil, now take A,L,R,B as secants of **m**. The three
quadratic estimates get smaller weights across rapid slope changes.

```text
σ = max(|A|,|L|,|R|,|B|)                       if σ = 0 return 0
D = ((3L−A)/2, (L+R)/2, (3R−B)/2)
r = (L−A, R−L, B−R)/(2σ)
wⱼ = (1,4,1)ⱼ/(0.01+rⱼ²)²
aᵢ = clamp(dot(w,D)/sum(w), min(L,R), max(L,R))
```

Near ends differentiate the nearest three-point quadratic through m and retain the
interior clamp. **PCHIP slopes alone do not preserve a plateau in a quintic.**
For `x=(0,1,2), P=(0,0,1)`, the [two-stage fit](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineBuild.cc#L627-L643)
gives `m=(0,0,1.5), a=(−0.75,0.75,2.25)`. At x=¼ the quintic is −27/4096.
Use the cubic PCHIP for a bounded ramp, or zero both derivatives at both ends of a
required plateau and recheck the adjacent quintics.

## Global interpolation

**Natural cubic C².** With n ≥ 2 uniform spans from P₀ to Pₙ, solve for the first
Bézier handles Aᵢ. Recover the second handles Bᵢ by reflection at each interior join.

```text
2A₀ + A₁             = P₀ + 2P₁
Aᵢ₋₁ + 4Aᵢ + Aᵢ₊₁   = 4Pᵢ + 2Pᵢ₊₁       1 ≤ i ≤ n−2
2Aₙ₋₂ + 7Aₙ₋₁        = 8Pₙ₋₁ + Pₙ
Bᵢ = 2Pᵢ₊₁−Aᵢ₊₁                           i < n−1
Bₙ₋₁ = (Pₙ+Aₙ₋₁)/2
```

Reuse the [same tridiagonal factorization](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineCubicC2.cpp#L102-L153)
across coordinates and frames while the grid and boundary conditions stay fixed.

**Periodic quartic C³ and quintic C⁴.** For centered cardinal B-spline coefficients
c, enforce interpolation at integer samples Pᵢ via a symmetric stencil on cᵢ₋₂…cᵢ₊₂.

| Degree | Stencil (1,b,a,b,1) | Scale k multiplying Pᵢ | Polynomial joins |
| --- | --- | --- | --- |
| [Quartic](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineQuarticC3.cpp#L8-L35) | 1,76,230,76,1 | 384 | Half-integers |
| [Quintic](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineQuinticC4.cpp#L8-L65) | 1,26,66,26,1 | 120 | Integers |

Let S shift one sample cyclically, `T = S+S⁻¹`. Since `T² = S²+2I+S⁻²`, replace the
pentadiagonal solve with [two cyclic tridiagonal solves](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/BSplineInterpolation.cpp#L6-L51).

```text
d₊ = b/2 + sqrt((b/2)²−(a−2)),    d₋ = (a−2)/d₊
(T+d₊I)y = kP,                     (T+d₋I)c = y
```

The product form of d₋ avoids subtractive cancellation. Open curves need separate
boundary rows. Keep the original degree when continuity matters. Approximating the
result with cubics to a positional tolerance can introduce derivative jumps.

## Designing curvature

For planar strokes, measure signed curvature with `κ = det(C′,C″)/|C′|³` in a
right-handed frame. A normal offset `C + r N_left` has tangent factor `1−rκ` for
constant r. Test for zero before extruding a ribbon. A zero-speed centerline needs
a separate split or cusp treatment.

**Hobby and G² cubics.** Rotate each chord of length D onto +x and scale it to unit
length. For start and end tangent angles a and −b relative to the chord, take controls
`(0,0), A(cos a,sin a), (1−B cos b,B sin b), (1,0)`.

For a [closed Hobby curve](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineHobby.cpp#L8-L101)
with unit tensions, let γᵢ be the signed turn from chord i−1 to chord i. Solve the
cyclic linear system for start angles, then evaluate the asymmetric handles.

```text
(aᵢ₋₁ + 2aᵢ + 2γᵢ)/Dᵢ₋₁ + (2aᵢ + aᵢ₊₁ + γᵢ₊₁)/Dᵢ = 0
bᵢ = −γᵢ₊₁−aᵢ₊₁
V(a,b) = [4+√8 (sin a−sin b/16)(sin b−sin a/16)(cos a−cos b)]
         / [2+(√5−1)cos a+(3−√5)cos b]
A = V(a,b)/3,  B = V(b,a)/3
```

Hobby matches a linearized curvature. To match **signed geometric curvature**,
use the [G² fit](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineCubicG2.cpp#L200-L356)
with the same angle convention and positive handles.

```text
c = cos(a−0.3 sin(2b−0.4 sin(2b)))
U(a,b) = c(2−c²)/3
A = U(a,b),  B = U(b,a)
κstart = 2(B sin(a+b)−sin a)/(3D A²)
κend   = 2(A sin(a+b)−sin b)/(3D B²)
```

Solve `κend(i−1)−κstart(i)=0` for the knot headings. Each residual touches only
three headings, giving a tridiagonal Newton step (cyclic for loops). Reject collapsed
chords or handles and check the residual after fitting. The factor 1/D matters when
neighboring chord lengths differ.

**κ-curves** put a curvature peak at an artist’s knot P on a quadratic Bézier
(A,Q,B). For a regular noncollinear quadratic the curvature numerator is constant,
so minimize speed by solving `C′(t)·C″(t)=0` together with `C(t)=P`.

```text
v = B−A,  e = A−P
|v|² t³ + 3(v·e)t² + (2|e|²−v·e)t − |e|² = 0,   0 < t < 1
Q = (P−(1−t)²A−t²B)/(2t(1−t))
```

For a pair (A,Q,J), (J,R,B), take `J=(1−λ)Q+λR` where
`λ=√area(A,Q,R)/(√area(A,Q,R)+√area(Q,R,B))` uses unsigned triangle areas.
Alternate join and parameter updates with a tridiagonal control solve. Split off
degenerate spans if an area vanishes. At a convexity change only |κ| matches and the
join is G¹. See [Yan et al., equations 6–7](https://zhipeiyan.github.io/projects/kCurves/kCurves.pdf#page=4)
and [the solver](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/SplineKappa.cpp#L258-L318).

**S9 and clothoids.** To concentrate turning near one end, use the
[aurimasg S9 profile](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/S9Curve.h#L79-L94).
Here t is normalized arc length. For each end choose `0 < w ≤ 1` and rounding η ≥ 0.
Compute the [corner term](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/S9Curve.cpp#L77-L122)
and normalize each basis by its integral.

```text
λ = (1−w)/w,  φ = λ/(λ+½),  x = λr
H(r) = (1+x)^(−3/2) + ηφx/(1+x)³
c(r) = λH(r)/∫₀¹ H(s) ds
g₀(t) = 1−t+c₀(t),   g₁(t) = t+c₁(1−t)
f(t) = q g₀(t)/(½+λ₀) + (Δθ−q) g₁(t)/(½+λ₁)
θ(t) = θ₀ + ∫₀ᵗ f(s) ds
```

For fixed total turn Δθ in the chord frame, solve for q so `∫₀¹ sin θ dt = 0`
with `I = ∫₀¹ cos θ dt > 0`. Length is D/I, curvature is `f(t) I/D`. Both weights
at 1 give linear curvature, a clothoid. Precompute the integral of the unit tangent
and tabulate positions for rendering. Very small weights need extra samples near the ends.

## Distance and arc length

**Closest point.** For X and cubic C(t), minimize squared distance over the endpoints
and every real root in [0,1] of the quintic `F=(C−X)·C′`. For a quadratic, F is
cubic. Translate the controls by −X first to reduce cancellation. A single Newton
seed can select the wrong lobe. For global coverage, isolate roots on monotone
intervals split by the roots of F′, testing the split points too for repeated roots.
Drop vanishing leading coefficients. See [GPU cubic distance](https://blog.pkh.me/p/46-fast-calculation-of-the-distance-to-cubic-bezier-curves-on-the-gpu.html).

```text
F′ = |C′|² + (C−X)·C″
t_newton = t − F/F′
t_local  = clamp(t − F/(|C′|² + max(0,(C−X)·C″)), 0, 1)
```

Use the [local projection](https://github.com/aurimasg/splines/blob/97e4a0b9be76bd4f751f83ccabae8a99c8745c71/Splines/PolynomialSpan.cpp#L555-L600)
for an already close seed. Bisect a sign bracket if a Newton step escapes or the
denominator is tiny. Compare squared distances before taking a single square root.
Subtracting a constant radius gives a round-capped stroke field. A filled contour
needs a winding or parity test. For varying radius minimize `|C(t)−X|−r(t)` directly.

**Constant-speed motion and dashes.** Cache prefix lengths and a monotone table of
`s(t)=∫₀ᵗ |C′(v)| dv` per span using quadrature. For target local length ℓ,
bracket it in the table, interpolate an initial t, then refine with
`t ← t − (s(t)−ℓ)/|C′(t)|` using quadrature only from the lower table entry.
Bisect if speed vanishes or the iterate leaves the bracket. Skip zero-length spans.
For screen-space dashes, update lengths after projection when the camera changes.

## Rational curves

**NURBS.** With knots K, weights w and degree p, seed `Nᵢ,₀ = 1[Kᵢ ≤ t < Kᵢ₊₁]`.
Use the left limit at the final domain endpoint. Omit terms with zero knot denominator.

```text
Nᵢ,ⱼ = (t−Kᵢ)/(Kᵢ₊ⱼ−Kᵢ) Nᵢ,ⱼ₋₁ + (Kᵢ₊ⱼ₊₁−t)/(Kᵢ₊ⱼ₊₁−Kᵢ₊₁) Nᵢ₊₁,ⱼ₋₁
(Y,W) = Σᵢ Nᵢ,ₚ (wᵢPᵢ,wᵢ)
C = Y/W,   C′ = (Y′−C W′)/W,   C″ = (Y″−2C′W′−C W″)/W
```

Only p+1 controls contribute per span. An interior knot of multiplicity m gives
generic continuity C^(p−m). For fixed topology, insert knots to multiplicity p
in homogeneous space and upload rational Bézier spans. Keep W away from zero.
An [exact circular arc](https://pages.mtu.edu/~shene/PUBLICATIONS/2004/NURBS.pdf)
of sweep `0 < |θ| < π` takes a quadratic, tangent intersection as middle control,
and weights `(1,cos(θ/2),1)`. Split larger sweeps. Apply a projective transform to
homogeneous controls before division to preserve the projected curve.

## Cubic texture filtering

At one mip level, `x = uv N−½` in texel units, `i = floor(x)`, `t = x−i`,
`u = 1−t`. For centered cubic B-spline taps i−1 through i+2 use

```text
w  = (u³, 4−6t²+3t³, 4−6u²+3u³, t³)/6
w′ = (−u²/2, 1.5t²−2t, 2u−1.5u², t²/2)
```

Combine adjacent same-sign taps a,b at j,j+1 into one linear fetch with gain
`a+b` at normalized coordinate `(j+½+b/(a+b))/N`. Skip an all-zero pair.
Weights w pair into two reads per axis. For w′ the negative and positive pairs
also merge, giving derivatives per texel. Multiply by N for UV derivatives.
Tensor products need **4 bilinear reads in 2D or 8 trilinear reads in 3D** per
value or partial derivative. Catmull-Rom’s negative outer lobes allow only the
middle pair to merge, giving 9 reads in 2D. Evaluate mip levels separately with
their own N and explicit LOD, then blend.

**Sampler precision.** A fractional-coordinate error δ in a merged read of texels
p,q contributes exactly `(a+b)δ(q−p)` before arithmetic rounding. Large coefficient
jumps amplify sampler error even with a float texture. For sensitive gradients,
compare against explicit texel loads and shader-side interpolation on the target.

Raw samples smooth at integer centers. For interpolation, [prefilter](https://www.dannyruijters.nl/cubicinterpolation/)
each axis by solving `cᵢ₋₁+4cᵢ+cᵢ₊₁=6Pᵢ` with boundary extension matching the sampler.
Store signed, unclipped coefficients. Prefilter each mip separately. See
[GPU Gems 2, chapter 20](https://developer.nvidia.com/gpugems/gpugems2/part-iii-high-quality-rendering/chapter-20-fast-third-order-texture-filtering).

## Patches and warps

**Bicubic and biquintic Hermite patches.** Use the physical bases above with
independent cell sizes. For r,s in 0…1 (cubic) or 0…2 (quintic) and corners i,j in {0,1},

```text
M[2r+i,2s+j] = ∂xʳ∂yˢ z(xᵢ,yⱼ)
v = M Hᵧ,   z = Hₓᵀv,   zₓ = (dHₓ/dtₓ)ᵀv/hₓ,   zᵧ = HₓᵀM(dHᵧ/dtᵧ)/hᵧ
```

Reuse v for height and x slope. Share corner derivatives across cells. The
[6×6 patch](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineBiQuinticBase.cc#L35-L72)
needs mixed derivatives through xxyy. When two estimates of xy disagree,
[Ebertolazzi’s limiter](https://github.com/ebertolazzi/Splines/blob/4a8cbfcf2b3846dfebc33fa0ee7c116e4be69d9f/src/SplineBiQuintic.cc#L59-L69)
takes zero for conflicting signs and the smaller magnitude otherwise.

**Thin-plate splines** for scattered 2D warp handles. Fit destination points pᵢ
to source UVs Yᵢ so each fragment can sample the inverse map. Set `U(r)=r² log r`,
`U(0)=0`, `Kᵢⱼ=U(|pᵢ−pⱼ|)`, and rows `Pᵢ=(1,pᵢ.x,pᵢ.y)`.
Solve once for vector weights W and affine coefficients A with smoothing λ ≥ 0.

```text
[K+λI  P] [W] = [Y]
[Pᵀ    0] [A]   [0]
F(x) = Aᵀ(1,x₁,x₂)ᵀ + Σᵢ Wᵢ U(|x−pᵢ|)
J(x) = A_linearᵀ + Σᵢ Wᵢ [(2 log |dᵢ| + 1)dᵢ]ᵀ,    dᵢ = x−pᵢ
```

Treat each Wᵢ as a column in the sums. The kernel gradient is zero at a handle.
Pass `J dFdx(x)` and `J dFdy(x)` as explicit texture gradients. A vanishing
determinant signals local collapse. Check sign changes for folds. Use distinct,
noncollinear handles for [exact interpolation](https://docs.scipy.org/doc/scipy-1.11.4/reference/generated/scipy.interpolate.RBFInterpolator.html)
at λ=0. For many handles, bake the field to a texture to avoid a sum per pixel.
