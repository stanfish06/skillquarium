# Pipeline, performance, porting

## Contents

- [Stages and what they can do](#stages-and-what-they-can-do)
- [Vertex shader techniques](#vertex-shader-techniques)
- [Render targets and formats](#render-targets-and-formats)
- [Multi-pass, ping-pong, feedback](#multi-pass-ping-pong-feedback)
- [MRT](#mrt)
- [Mipmaps](#mipmaps)
- [Atlases](#atlases)
- [Combining effects into one pass](#combining-effects-into-one-pass)
- [Optimization](#optimization)
- [Hardware limits](#hardware-limits)
- [Porting between languages](#porting-between-languages)
- [Shadertoy and twigl](#shadertoy-and-twigl)

## Stages and what they can do

The pipeline runs vertex shader → primitive assembly → rasterization → fragment shader → blending.

- A vertex shader moves vertices and writes varyings and the clip-space `gl_Position`. It can't
  add or remove vertices; to hide a triangle, collapse it.
- A fragment shader runs only inside rasterized primitives, including fully transparent pixels.
  It outputs colours (one per target) or `discard`s.
- Fragments run in 2×2 quads. A cheap pixel next to an expensive one pays for the expensive one,
  and divergent branches cost the worse path.
- Sprites and glyphs are textured quads, so an effect can't draw outside its quad. For a blur,
  glow or outline that spills out, expand the quad in the vertex shader and pad the UVs, or render
  into a larger target.

## Vertex shader techniques

- Displacement before projection gives wind, water, ripples and shockwaves, e.g.
  `pos.xy += amp*cos(pos.yx/8 + time)`.
- Varyings interpolate linearly. Compute linear quantities per vertex; per-vertex (Gouraud)
  lighting gives a cheap retro look.
- Flat normals per face, without vertex normals: `normalize(cross(dFdx(wpos), dFdy(wpos)))`.
- Per-quad transforms inside one batched draw: recover the corner index (`gl_VertexID % 4`, or
  data hidden in a vertex attribute), then offset from the quad centre to billboard, tilt or flap
  sprites without a per-sprite matrix.
- A draw whose vertex format lacks an attribute the shader expects fails or reads garbage. Use one
  shader per vertex layout.

## Render targets and formats

| Format | Bytes/px | Range | Use |
| --- | --- | --- | --- |
| RGBA8 unorm | 4 | 0..1 in 1/255 steps | Final colour, masks |
| R8 / RG8 | 1 / 2 | 0..1 | IDs (255), single masks |
| RGBA16F / RG16F / R16F | 8 / 4 / 2 | ±65504, about 3 decimal digits | HDR, bloom, light accumulation, velocity, JFA seeds |
| R32F / RGBA32F | 4 / 16 | full float | Depth, world position, precise simulation |

- At 1080p, RGBA8 takes about 8.3 MB and RGBA32F about 33 MB. Drop the depth buffer on 2D targets.
- Check format support before creating a target. Some engines and devices lose targets, so check
  and recreate them each frame.
- Shadertoy buffers are float. When porting to 8-bit targets, rescale values into 0..1 or
  allocate float targets.
- In 8-bit, small per-frame decrements freeze, because 0.5/255 rounds to 0. Decay and feedback
  effects need float.

## Multi-pass, ping-pong, feedback

- **Why split:** work shared by many taps runs once per pixel instead of once per tap. A separable
  blur costs 2N taps instead of N².
- **Ping-pong:** two targets alternate (A→B, B→A) for any number of passes. A 10-pass effect
  needs 2 targets, not 10.
- **Feedback:** read last frame's result and write into the other target. Flip which is which every
  frame. This is the basis for trails, reaction–diffusion, fluid sims, GI bounces and temporal
  accumulation. Shadertoy's self-reading buffers and twigl's `b` work the same way.
- Never read and write the same target in one pass.

## MRT

One draw writes several targets: `gl_FragData[i]`, `layout(location=i) out` (GLSL ES 3),
`SV_Target{i}` (HLSL), or `@location(i)` (WGSL).

- Uses:
  - a deferred G-buffer;
  - an object-ID buffer for outline-on-hover (an R8 channel holds 255 IDs, RGB8 holds 16.7M);
  - custom depth when the engine hides its depth buffer.
- All outputs share one rasterization, so `discard` drops every output.
- Each target costs VRAM and bandwidth. On low-end GPUs, MRT can be slower than separate passes;
  test it there.
- Output counts: WebGL2 guarantees ≥ 4 (WebGL1 via `WEBGL_draw_buffers`); D3D11 and WebGPU
  allow 8.

## Mipmaps

- A mip chain costs +33 % memory. It removes minification shimmer and is usually faster, because
  of cache locality.
- LOD estimate: `0.5*log2(max(dot(dx,dx), dot(dy,dy)))` with `dx = dFdx(uv*texSize)`.
- Bias blur: `texture(s, uv, bias)` shifts the LOD, and +1 is about half resolution. Varying the
  bias gives cheap DOF or glow. `textureLod` picks an absolute level.
- Seams: `fract` tiling and `atan` wraps make derivatives jump, which selects the smallest mip on
  a 1-pixel line. Use hardware repeat, or `textureGrad` with continuous derivatives.
- Atlased sprites bleed into their neighbours in the low mips, and blurred sprites need
  transparent padding.
- Anisotropic filtering takes extra taps from the normal chain, with no extra memory.
- Mipmapping non-power-of-two textures works on ES3, WebGL2, D3D10+, Metal and WebGPU.

## Atlases

A sprite on a shared texture page has UVs that cover only a sub-rectangle `r = (x0, y0, w, h)`.
Pass the rectangle as a uniform:

```glsl
vec2 toLocal(vec2 uv, vec4 r) { return (uv - r.xy)/r.zw; }
vec2 toAtlas(vec2 uv, vec4 r) { return uv*r.zw + r.xy; }
```

- Anything that assumes 0..1 needs local UVs. Examples: gradients across a sprite, a second
  texture (`uvB = toAtlas(toLocal(uvA, rA), rB)`), and flips.
- Clamp neighbour-reading effects to the rectangle, or they sample the next sprite.

## Combining effects into one pass

Turn each effect into a function of its inputs (`vec4 fxA(vec2 uv)`) and nest them. **The inner
function runs once per tap of the outer one.** An 8-tap effect inside a 32-tap effect is 256
taps.

- Put heavy single-tap work outside multi-tap loops: `saturate(blur(uv))`, not a blur whose every
  tap calls `saturate`. The order changes the look, so decide which you want.
- Before merging two effects, check that:
  - their coordinate spaces agree (screen, world, texel);
  - their texture settings match (filter, wrap);
  - their blend and alpha-test assumptions agree;
  - the combined uniforms and varyings stay under the limits.

## Optimization

- **Branches are not evil. Divergence is.** `x > y ? a : b` is usually cheaper than
  `mix(b, a, step(y, x))` once both sides must be computed anyway. One formula that serves every
  pixel beats per-pixel special cases. For example, `all(equal(clamp(p, -h, h), p))` replaces four
  `if`s.
- Move work up the pipeline, from cheapest to most expensive:
  - constant;
  - uniform (once per draw);
  - vertex (once per vertex);
  - fragment (once per pixel).
- Constant expressions fold at compile time. Write `(sqrt(5.)+1.)/2.` rather than a magic number.
- Bake expensive functions (noise, colour grades, curves) into textures (LUTs). An artist can then
  edit them too.
- Loops dominate cost. Keep counts low, `break` early, and prefer more passes with fewer taps.
  Budget about 32 texture taps per pixel as a conservative cap; mid-range GPUs handle hundreds,
  low-end mobile doesn't.
- Run blurs, bloom, fog and GI at ½ or ¼ resolution and upscale.
- `atan`, `acos` and `asin` are expensive in hot loops.
- Use precision qualifiers on mobile: `lowp` for colours, `mediump` for small UVs, `highp` for
  positions, noise inputs, time and UVs on big atlases.
- Profile on the target hardware. RenderDoc captures frames; SHADERed and FragCoord.xyz help
  iterate.

## Hardware limits

GLSL ES 1.00 (WebGL 1, GameMaker) lacks:
- integer `% << >> & | ^` and `uint`;
- `texelFetch`, `textureSize`, `textureGrad` (core), and `textureLod` in fragment shaders;
- `tanh`, `round`, `trunc`, `inverse`, `transpose`, `determinant`;
- `isnan` / `isinf`, non-square matrices, array initializers and `switch`.

Loop bounds must be constants. Varyings must be float types; ES 3 adds `flat` integers.

| Limit (ES 2.0 minimum / typical desktop) | Value |
| --- | --- |
| Texture units (fragment) | 8 / 16–32 |
| Fragment uniform vectors | 16 / 1024+ |
| Vertex uniform vectors | 128 / 1024+ |
| Varyings | 8 / 32 |
| Vertex attributes | 8 / 16 |

| Precision (ES minimum) | Float range | Relative precision | Use |
| --- | --- | --- | --- |
| lowp | ±2 | 2⁻⁸ | Colours |
| mediump | ±2¹⁴ | 2⁻¹⁰ | Small UVs, normals |
| highp | ±2⁶² | 2⁻¹⁶ (fp32 in practice) | Positions, time, noise |

- A `time` uniform grows without bound. In fp16 it loses sub-frame precision within minutes;
  around 256–512 s the step is already 0.25 s. Wrap time at a multiple of your animation
  periods, and test with time × 1000.
- fp32 runs out for fractal zooms at about 1e-5 to 1e-6.

## Porting between languages

| GLSL | HLSL | WGSL |
| --- | --- | --- |
| `vec3`, `ivec2`, `mat4` | `float3`, `int2`, `float4x4` | `vec3f`, `vec2i`, `mat4x4f` |
| `mix`, `fract` | `lerp`, `frac` | `mix`, `fract` |
| `mod(a,b)` (floored) | `fmod` (truncated) | `%` (truncated) |
| `inversesqrt` | `rsqrt` | `inverseSqrt` |
| `clamp(x, 0., 1.)` | `saturate(x)` | `saturate(x)` |
| `atan(y, x)` | `atan2(y, x)` | `atan2(y, x)` |
| `dFdx`, `dFdy` | `ddx`, `ddy` | `dpdx`, `dpdy` |
| `c ? a : b` | `c ? a : b` | `select(b, a, c)` (false value first) |
| `texture(s, uv)` | `tex.Sample(samp, uv)` | `textureSample(t, s, uv)` |
| `textureLod` / `texelFetch` | `SampleLevel` / `Load` | `textureSampleLevel` / `textureLoad` |
| `M * v` | `mul(M, v)` | `M * v` |
| `gl_FragCoord` | `SV_Position` | `@builtin(position)` |
| `gl_FragData[i]` / `out` at location i | `SV_Target{i}` | `@location(i)` return field |

- **mod:** `fmod` and WGSL `%` differ from GLSL `mod` for negative inputs, which breaks tiling left
  of or below the origin. Port it as `a - b*floor(a/b)`.
- **Matrix constructors:** GLSL `mat3(a,b,c)` takes columns, while HLSL `float3x3(a,b,c)` takes
  rows. Transpose, or swap the `mul` argument order.
- **HLSL:** stage I/O is structs with semantics (`POSITION`, `TEXCOORD0`, `SV_Target`), and
  textures and samplers are separate objects bound to registers.
- **WGSL:**
  - `var` / `let` / `const`;
  - no implicit int↔float conversion (abstract literals adapt);
  - stage I/O only through entry-point parameters and return values;
  - `f16` needs `enable f16;` and the `shader-f16` device feature;
  - uniforms are `@group(g) @binding(b) var<uniform> u: T;`.
  WebGPU ships in Chrome, Edge and Safari, and in Firefox on Windows. compute.toys is a Shadertoy
  for WGSL compute.
- **Y origin:** OpenGL and Shadertoy are bottom-left; D3D, Metal, WebGPU and most 2D engines are
  top-left. Flip with `y = res.y - y`.

## Shadertoy and twigl

**Shadertoy → engine:**

1. Turn `mainImage(out fragColor, in fragCoord)` into `main`, with `fragCoord = gl_FragCoord.xy`.
   Shadertoy is fragment-only on a full-screen quad, so the default vertex shader is enough.
2. Supply these uniforms:
   - `iResolution` (vec3, z = 1);
   - `iTime`, `iTimeDelta`, `iFrame`;
   - `iMouse` (xy = drag position; zw = click position, with the sign encoding button state);
   - `iChannel0–3`, each with its own filter, wrap and mip settings.
3. Each Buffer tab is its own pass into a float target. The Common tab is prepended to every pass.
4. **Write alpha = 1 in the final Image pass only.** Shadertoy ignores alpha on screen, but
   your engine blends with it. Buffer passes often keep simulation state or other data in alpha,
   which later passes read through `iChannelN`. Preserve all four channels there, and draw them
   with blending disabled.
5. Flip y if your engine is top-left.
6. When targeting GLSL ES 1.00: use `texture2D`, and replace `round`, bit operations and
   `texelFetch`.
7. Keep the license header and credit the author. Shadertoy defaults to CC BY-NC-SA unless the
   shader says otherwise.

**twigl** (twigl.app) is a 280-character shader format. Its implicit names:

| Name | Meaning |
| --- | --- |
| `FC` | fragment coord |
| `r` | resolution |
| `t` | time |
| `m` | mouse, 0..1 |
| `b` | backbuffer |
| `f` | frame |
| `o` | output |

Twigl helpers include `snoise2D/3D/4D`, `rotate2D`, `rotate3D` and `hsv`. When porting, paste the
helpers, **initialize every variable** (golfed code relies on zero-init), set alpha, and flip y.

Sources: Xor, GM Shaders Mini:
[mistakes](https://mini.gmshaders.com/p/mistakes),
[optimization](https://mini.gmshaders.com/p/gm-shaders-mini-optimization-1497479),
[formats](https://mini.gmshaders.com/p/mini-formats),
[mipmaps](https://mini.gmshaders.com/p/mipmaps),
[limits](https://mini.gmshaders.com/p/limits),
[vertex](https://mini.gmshaders.com/p/vertex),
[MRT](https://mini.gmshaders.com/p/mrt),
[two textures](https://mini.gmshaders.com/p/gm-shaders-mini-two-textures-1376349),
[recursive shaders](https://mini.gmshaders.com/p/gm-shaders-mini-recursive-shaders-1308459),
[combining shaders](https://mini.gmshaders.com/p/combiningshaders),
[HLSL](https://mini.gmshaders.com/p/gm-shaders-mini-hlsl-1486931),
[WebGPU](https://mini.gmshaders.com/p/webgpu),
[ShaderToy](https://mini.gmshaders.com/p/gm-shaders-mini-shadertoy-1392217),
[twigl](https://mini.gmshaders.com/p/gm-shaders-mini-twigl),
[FragCoord](https://mini.gmshaders.com/p/fragcoord).
Guest: [Bart](https://mini.gmshaders.com/p/guest-bart) (corner-ID batching).
