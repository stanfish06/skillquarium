# Post-processing and image filters

Full-screen passes that read the rendered image (`input`) and write a new one. `px = uv*res`
are integer-ish pixel coordinates and `texel = 1/res`.

## Contents

- [Dithering and quantization](#dithering)
- [Blur](#blur)
- [Bloom](#bloom)
- [Anti-aliasing: analytic and FXAA](#anti-aliasing)
- [Chromatic aberration](#chromatic-aberration)
- [CRT](#crt)
- [Screen fit, fill, and pixel-art scaling](#screen-fit-fill-and-pixel-art-scaling)

## Dithering

Quantizing cuts a value to a few levels. Dithering gives neighbouring pixels different rounding
thresholds, so the local average still matches the input and the eye sees the in-between tones.

```
posterize L levels:  q = floor(x*(L-1) + 0.5) / (L-1)
dithered:            q = floor(x*(L-1) + t(px)) / (L-1)       // t ∈ [0,1) per pixel
```

If `t` is uniform over [0,1), the expected output equals x. The threshold source sets the look:

| Threshold `t` | How | Look | Use |
| --- | --- | --- | --- |
| Ordered (Bayer) | `M[px mod N] / N²` | Regular crosshatch; stable under motion | Retro, stylized, low palettes |
| White noise | `hash(px)` | Grainy, with clumps and voids | Quick tests only |
| Blue noise | Tiled precomputed texture, 64²–128² | Even, no clumps, no pattern | Best general dither; sample jitter |
| Interleaved gradient noise | `fract(52.9829189*fract(dot(px, vec2(0.06711056, 0.00583715))))` (Jimenez 2014) | Close to blue, no texture needed | Jitter for TAA, shadows, volumes |

Bayer matrices (Bayer 1973). Use `(M + 0.5)/N²` to centre the thresholds:

```
2×2: [0 2; 3 1]/4
4×4: [ 0  8  2 10; 12  4 14  6;  3 11  1  9; 15  7 13  5 ]/16
recursive: M₂ₙ = [4Mₙ+0, 4Mₙ+2; 4Mₙ+3, 4Mₙ+1]
```

- An N×N matrix gives N² + 1 apparent tones between each pair of output levels: 2 colours with
  4×4 gives 17 shades. 4×4 or 8×8 is the norm; 2×2 shows an obvious grid.
- Store the matrix or blue noise in a tiny tiling texture. Sample it with **nearest filtering and
  repeat wrap** at `px/N`. Bilinear filtering blurs the thresholds and destroys the pattern.
- Index by screen pixels. On an upscaled low-res image the pattern scales up too, which may be the
  look you want (chunky) or a bug.

**Uses beyond style:**
- Removing 8-bit banding in skies, fog and vignettes: add `(t - 0.5)/255` to the encoded output
  right before writing. Triangular noise (`t1 + t2 - 1`) hides the noise better than uniform.
- Undersampled effects (raymarched shadows, volumetrics, DOF, motion blur): offset each ray's
  start or sample position by `t*stepSize`. Banding turns into fine noise, which a small blur or
  temporal accumulation can reduce. See [spatiotemporal noise](reconstruction.md#spatiotemporal-noise).
- Animate the noise for temporal accumulation: `fract(t + frame*0.618034)`. Keep it static for
  stylized looks, or it flickers.

**Pitfalls:**
- Quantize in sRGB-encoded space when you want visually even levels. Linear values crowd the
  levels into highlights.
- Error diffusion (Floyd–Steinberg) is sequential and doesn't fit a per-pixel shader.
- Palette dithering: find the two nearest palette colours (in OkLab, see
  [color.md](color.md#oklab)), then pick between them by comparing `t` against the blend factor.

## Blur

A blur is a weighted average of taps. The weights set the quality: a box looks boxy, a Gaussian
looks natural. The tap count sets the cost.

| Method | Taps per pixel | Notes |
| --- | --- | --- |
| Box (2r+1)² | 9 (r=1), 25 (r=2) | Square halos. Stay at or below about 25 taps per pass on mobile. |
| Separable Gaussian | 2·(2r+1) over 2 passes | `G(x,y) = G(x)·G(y)`: 17×17 costs 34 taps, not 289. Needs a ping-pong target. |
| Bilinear tap merging | About half of separable | Merge taps k and k+1 into one at offset `(k·wₖ + (k+1)·wₖ₊₁)/(wₖ + wₖ₊₁)` with weight `wₖ + wₖ₊₁` |
| Repeated small kernels | Two 5×5 passes cover 9×9 for 50 taps | Repeated boxes converge to a Gaussian |
| Dual Kawase | 5 down + 8 up per level | Radius about doubles per level, so cost is logarithmic in radius. Best quality per cost for large blurs. |
| Golden-angle disk | 16–64, one pass | Vogel spiral, `r = R·sqrt(k/N)`, angle `k·2.39996`. Round, bokeh-like. Rotate per pixel with noise. |
| Mip blur | 1–2 | `textureLod(uv, log2(radiusPx))`. Nearly free, blocky alone; add a few jittered taps. |

- Gaussian: `w(x) = exp(-x²/(2σ²))`. Divide by the sum of the weights you actually use, and the
  normalization constant drops out. Use a radius of about 3σ; a shorter radius truncates the
  kernel and looks box-like.
- Four bilinear taps at (±0.5, ±0.5) texels cover a 3×3 area with weights `[1 2 1]⊗[1 2 1]/16`.
  You get a free small Gaussian.
- Dual Kawase:
  - downsample: `(4·centre + 4 corners at ±0.5 texel)/8`;
  - upsample: `(4 edges at ±1 texel ×1 + 4 diagonals at ±0.5 ×2)/12`.
- Blur in **linear** colour. Blurring sRGB values darkens bright-on-dark edges.
- Run large blurs at reduced resolution.
- Handle edges: clamp, wrap, or pad sprites with transparent pixels.
- Never call `sin`/`cos` inside the tap loop; precompute offsets.

## Bloom

Select the glowing pixels, blur them wide, and add them back.

1. **Select.**
   - Best: draw emissive things (fire, projectiles, lamps) into a separate bloom target.
   - Automatic: `c * smoothstep(0.6, 0.8, luma(c))` in LDR. In HDR, threshold above 1.0 with a soft
     knee.
2. **Blur with several radii.** A sum of radii (a tight core plus a wide halo) looks richer than one
   Gaussian. Standard chain (Jimenez, SIGGRAPH 2014):
   - downsample about 6 mips;
   - on the way up, `up[i] = upsample(up[i+1]) + down[i]`.
   It costs about 1.33 full-resolution passes. Successive 3×3 blurs with a growing step (summed)
   also work.
3. **Combine** additively with the scene, then tonemap ([color.md](color.md#tonemapping)).

- Use RGBA16F targets. An 8-bit target bands, and the banding gets worse each pass.
- Fireflies (single bright pixels that flicker): weight the first downsample's taps by
  `1/(1 + luma)` (Karis average).
- Keep it subtle. Blooming the whole image gives a washed-out haze.

## Anti-aliasing

**Analytic (preferred).** Turn a hard `d < 0` test into estimated pixel coverage:

```glsl
float aa(float d) {                         // d: signed field, negative inside
    float w = length(vec2(dFdx(d), dFdy(d)));
    return clamp(0.5 - d/max(w, 1e-7), 0.0, 1.0);
}
```

- `fwidth(d)` (L1) is cheaper but over-softens diagonals by up to √2.
- Known pixel scale (an exact SDF with a known pixels-per-unit) needs no derivatives:
  `clamp((r - dist)/pixelSize + 0.5, 0, 1)`.
- Hardware derivatives break at `floor`, `fract`, `mod` and `step`. Take the derivative of the
  continuous field, then threshold the discontinuous one. For stripes, edges come from
  `fract(g) - 0.5` but the scale comes from `g`.
- If the 2×2 hardware derivatives are too coarse (blocky checkers), compute them manually from 3
  evaluations: `f(p)`, `f(p + 1px x)`, `f(p + 1px y)`.
- Features thinner than a pixel still alias. Fade their contrast by `w`.

**FXAA (one LDR post pass, 9 taps):**

```
nw,ne,sw,se = luma(input(uv ± 0.5 texel))            // with bilinear filtering each tap averages 2×2
dir = vec2((sw+se) - (nw+ne), (nw+sw) - (ne+se))     // along the edge
reduce = max((nw+ne+sw+se)*(1/32), 1/128)
dir = clamp(dir/(min(|dir.x|,|dir.y|) + reduce), -8, 8) * texel
A = avg(input(uv ± dir/6)); B = 0.5*A + 0.25*(input(uv - dir/2) + input(uv + dir/2))
out = luma(B) outside [min, max] of the 5 lumas ? A : B
```

FXAA misses edges between equal-luma colours and softens text, so run it before drawing the UI.
Feed it sRGB-encoded values. For stability in motion, see [TAA and history validation](reconstruction.md#temporal-antialiasing).

## Chromatic aberration

Sample R, G and B at different offsets so edges get coloured fringes.

- **3 taps:** `r = input(uv - off).r; g = input(uv).g; b = input(uv + off).b`. Hard,
  glitch-style fringes.
- **Spectral (smooth):** N taps (8–16) along the offset, each weighted per channel, accumulated in
  linear space:

```
for k in 0..N: i = k/N
    w = vec3(i, 1 - |2i - 1|, 1 - i)              // R ramps up, G tent, B ramps down
    w = mix(vec3(0.5), w, CONTRAST)               // 0–2; higher separates colours without more blur
    sum += input(uv + (i - 0.5)*off).rgb² * w;  wsum += w
out = sqrt(max(sum/wsum, 0))
```

- Offset direction options:
  - constant (linear);
  - toward the centre, `mix(uv, centre, (i - 0.5)*0.01)` (radial, lens-like, grows toward the
    edges);
  - along the tangent (twist).
- Loop over an integer index. Float loops like `i += 1.0/N` run N or N + 1 times depending on
  rounding.
- Feedback variant ("chromatic motion"): R = current grey, G = last frame's R, B = last frame's G.
  Motion then leads in red and trails in blue.
- Give players a setting to turn it off.

## CRT

Use any subset of these layers, in this order, in one pass:

```
s = uv*2 - 1
s *= 1 + (dot(s,s) - 1)*CURV                   // barrel warp, CURV 0–0.1
px = (s*0.5 + 0.5)*res
cell = px/MASK                                 // MASK ≈ 3–8 px per phosphor triad
stagger = vec2(0, fract(floor(cell.x)*0.5))    // slot-mask: odd columns shift half a cell
idx = mod(floor(cell.x*3), 3)                  // 0 R, 1 G, 2 B subcell
mask = vec3(idx==0, idx==1, idx==2)*3          // ×3 keeps mean brightness
c = fract(cell*vec2(3,1) + stagger)*2 - 1
mask *= (1 - c.x*c.x*BORDER)*(1 - c.y*c.y*BORDER)
col = input(floor(cell + stagger)*MASK/res)*mask   // pixelate to the cell
edge = max(1 - s*s, 0)
col *= pow(edge.x*edge.y, 0.4)                 // vignette, also blacks out warped corners
col *= 1 + 0.03*cos(px.y/60*τ)                 // horizontal scanlines (add time for a rolling band)
```

- Finish with bloom. The mask removes two thirds of the light, and bloom restores the glow.
- Apply the mask at display resolution, with MASK/3 a whole number of output pixels. Rescaling
  after masking causes moiré.
- Scanline period: an integer number of output pixels per source row.
- A monochrome green mask gives a terminal look.

## Screen fit, fill, and pixel-art scaling

Do layout math in pixels, then convert to UV. To make content bigger, divide the coordinates.

```
p = px - res*origin                       // origin (0.5,0.5) = centre
fit  (letterbox, all content visible): uv = p/min(res.x, res.y) + origin
fill (crop, no empty space):           uv = p/max(res.x, res.y) + origin
content with aspect R = (w,h):          rr = res/R; uv = p/max(rr.x, rr.y)/R + origin
```

The source post has the fit/fill labels swapped; the formulas above are labelled correctly.

**Pixel-art upscaling:**
- Nearest at integer scale is exact. At non-integer scale, pixels get uneven widths that shimmer
  in motion.
- Sharp bilinear keeps texels crisp but antialiases their borders over one screen pixel:

```
t = uv*texSize; f = fract(t) - 0.5; w = fwidth(t)
uv' = (floor(t) + 0.5 + clamp(f/w, -0.5, 0.5))/texSize       // sample with bilinear on
```

- Rule-based scalers (EPX, hqx, xBR, MMPX) match edge patterns between neighbours. They are
  heavier and suit emulator-style output.

Sources: Xor, GM Shaders Mini:
[dither](https://mini.gmshaders.com/p/gm-shaders-mini-dither),
[blur philosophy](https://mini.gmshaders.com/p/blur-philosophy),
[blur philosophy 2](https://mini.gmshaders.com/p/blur2) (subscriber-only past the bilinear trick),
[bloom](https://mini.gmshaders.com/p/gm-shaders-mini-bloom),
[FXAA](https://mini.gmshaders.com/p/gm-shaders-mini-fxaa),
[anti-aliasing](https://mini.gmshaders.com/p/antialiasing),
[chromatic aberration](https://mini.gmshaders.com/p/gm-shaders-mini-chromatic-aberration),
[CRT](https://mini.gmshaders.com/p/gm-shaders-mini-crt),
[scaling](https://mini.gmshaders.com/p/gm-shaders-mini-scaling),
[recursive shaders](https://mini.gmshaders.com/p/gm-shaders-mini-recursive-shaders-1308459).
Other references: Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare"
(SIGGRAPH 2014); Lottes, FXAA; blue-noise textures by Christoph Peters
(momentsingraphics.de/BlueNoise.html).
