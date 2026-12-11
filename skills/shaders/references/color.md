# Colour: gamma, tonemapping, OkLab, blend modes, palettes

## Contents

- [Linear vs sRGB](#linear-vs-srgb)
- [Tonemapping](#tonemapping)
- [OkLab](#oklab)
- [Blend modes in a shader](#blend-modes-in-a-shader)
- [Colour adjustments and palettes](#colour-adjustments-and-palettes)

## Linear vs sRGB

Image files and display buffers hold sRGB-encoded values, which spend more precision on darks.
Light adds in linear space. So: **decode, then light, blend, blur and mix, then encode once at the
end.**

```
approx:  lin = pow(c, 2.2)           c = pow(lin, 1/2.2)
exact:   lin = c <= 0.04045 ? c/12.92 : pow((c + 0.055)/1.055, 2.4)
         c   = l <= 0.0031308 ? 12.92*l : 1.055*pow(l, 1/2.4) - 0.055
cheap:   lin ≈ c*c                   c ≈ sqrt(lin)
```

- Decode only authored colours and textures. Values your shader computes (falloffs, noise, SDF
  ramps) are already "linear" quantities; decoding them just reshapes them.
- Clamp to ≥ 0 before `pow`, because negative bases give NaN.
- If the texture or target uses an sRGB format, the hardware converts on read or write. Don't
  convert a second time.
- An sRGB-space blur gives dark, muddy halos, and sRGB-space light falloff looks too harsh. These
  are the most common symptoms of skipping the decode.
- Style tricks: squaring a colour darkens and saturates it, and `sqrt` softens it. Per-channel
  exponents tint gradients.

## Tonemapping

Lighting goes above 1. Clamping each channel independently shifts the hue (an orange sun core
turns yellow) and gives a hard knee. A tonemap maps [0, ∞) smoothly into [0, 1). Accumulate light
in a float target, apply exposure (`*= exp2(EV)`), add bloom, tonemap once, then encode to sRGB.

| Operator | Formula (per channel, x ≥ 0) | Character |
| --- | --- | --- |
| Reinhard | `x/(1 + x)` | Soft, dull highlights |
| Exponential | `1 - exp(-x)` | Quick, soft |
| tanh | `tanh(x)` | Like ACES but darker; one call |
| ACES fit (Narkowicz 2015) | `clamp(x*(2.51x + 0.03)/(x*(2.43x + 0.59) + 0.14), 0, 1)` | Strong contrast, saturated. Narkowicz pre-scales x by 0.6 to match reference exposure. |
| Hable / Uncharted 2 | `f(x) = (x(Ax + CB) + DE)/(x(Ax + B) + DF) - E/F` with A..F = 0.15, 0.50, 0.10, 0.20, 0.02, 0.30; output `f(x·exposure)/f(11.2)` | Soft shoulder, smooth to white. Without the `/f(W)` white point, whites cap at about 0.93. |
| UE3 approximation | `x/(x + 0.155)*1.019` | Brightest. **Already display-encoded**, so skip the sRGB encode. |

- Every operator except the UE3 approximation outputs linear values. Encode afterwards.
- Per-channel curves push saturated highlights toward white. To keep the hue, tonemap luminance and
  rescale RGB by `Lmapped/L`.
- Accumulating several passes in 8-bit targets clips and bands. Use RGBA16F; 32F is rarely needed.

## OkLab

Linear RGB is physically right for light, but it isn't perceptually uniform: a yellow-to-blue lerp
goes through dull grey. OkLab (Björn Ottosson, 2020) is a cheap, invertible space in which
straight lines keep lightness and chroma steady. Use it for:
- gradients;
- palette generation and nearest-palette search;
- perceptual colour distance;
- hue rotation (in its polar form, OkLCh).

Published matrices, written row-wise (`out_i = Σ M[i][j]·in_j`). Input is **linear** sRGB.

```
l = 0.4122214708 r + 0.5363325363 g + 0.0514459929 b
m = 0.2119034982 r + 0.6806995451 g + 0.1073969566 b
s = 0.0883024619 r + 0.2817188376 g + 0.6299787005 b
l_ = cbrt(l); m_ = cbrt(m); s_ = cbrt(s)                  // signed cube root
L = 0.2104542553 l_ + 0.7936177850 m_ - 0.0040720468 s_
a = 1.9779984951 l_ - 2.4285922050 m_ + 0.4505937099 s_
b = 0.0259040371 l_ + 0.7827717662 m_ - 0.8086757660 s_

inverse:
l_ = L + 0.3963377774 a + 0.2158037573 b
m_ = L - 0.1055613458 a - 0.0638541728 b
s_ = L - 0.0894841775 a - 1.2914855480 b
r =  4.0767416621 l_³ - 3.3077115913 m_³ + 0.2309699292 s_³
g = -1.2684380046 l_³ + 2.6097574011 m_³ - 0.3413193965 s_³
b = -0.0041960863 l_³ - 0.7034186147 m_³ + 1.7076147010 s_³
```

- GLSL `mat3(...)` takes **columns**. Transpose the rows above when you build a `mat3`, or multiply
  as `v * M`.
- L is in [0,1]. a and b stay within about ±0.4 for sRGB colours. OkLCh: `C = length(ab)`,
  `h = atan(b, a)`.
- Fast perceptual mix (Inigo Quilez): convert both colours to the cube-rooted LMS space, lerp
  there, cube, and convert back. The L/a/b matrix is linear, so you can skip it.
- `pow(x, 1.0/3.0)` is undefined for negative x. Use `sign(x)*pow(abs(x), 1.0/3.0)`.
- Results can leave the sRGB gamut. Clamp, or reduce chroma until the colour fits.

## Blend modes in a shader

Fixed-function blending covers add, multiply, alpha-over, min and max. For screen, overlay and the
other Photoshop modes, bind a copy of the destination as a texture and blend in the shader. Read
the destination at `gl_FragCoord.xy/res`, and flip y if your API needs it.

| Mode | s = top layer, d = base |
| --- | --- |
| Multiply | `s*d` |
| Screen | `1 - (1 - s)*(1 - d)` |
| Darken / Lighten | `min(s,d)` / `max(s,d)` |
| Overlay | `d < 0.5 ? 2*s*d : 1 - 2*(1 - s)*(1 - d)` |
| Hard light | Overlay with s and d swapped in the condition: `s < 0.5 ? …` |
| Soft light | Not hard light. Use the W3C or Pegtop formula. |

Set alpha on purpose; these formulas blend alpha too. Useful hardware setups:
- light buffer onto the scene: multiply (DST_COLOR, ZERO);
- additive lights: (ONE, ONE);
- premultiplied over: (ONE, ONE_MINUS_SRC_ALPHA).

## Colour adjustments and palettes

- Luma: `dot(c, vec3(0.2126, 0.7152, 0.0722))` on linear RGB (Rec. 709). The older
  `(0.299, 0.587, 0.114)` weights are for gamma-encoded values.
- Saturation: `mix(vec3(luma), c, s)`. Contrast around a mid point: `mix(vec3(mid), c, k)`.
- Cosine palettes: `0.5 + 0.5*cos(h + vec3(0, 2, 4))` gives a rainbow. Phase sets of
  `vec3(0, 0.5, 1)` or `vec3(0, 1, 3)` give warmer and narrower ramps. Index `h` by a distance,
  height or time.
- Limited palettes read as cohesive. Check the image histogram: it should use most of the 0–255
  range unless the style says otherwise.

Sources: Xor, GM Shaders Mini:
[gamma](https://mini.gmshaders.com/p/gamma),
[tonemaps](https://mini.gmshaders.com/p/tonemaps),
[OkLab](https://mini.gmshaders.com/p/oklab),
[blend modes](https://mini.gmshaders.com/p/mini-blendmodes),
[mix](https://mini.gmshaders.com/p/func-mix),
[design choices](https://mini.gmshaders.com/p/design-choices),
[vis dev](https://mini.gmshaders.com/p/visdev).
Other references: Björn Ottosson, [OkLab](https://bottosson.github.io/posts/oklab); Krzysztof
Narkowicz, "ACES Filmic Tone Mapping Curve" (2015); John Hable, "Filmic Tonemapping Operators"
(2010).
