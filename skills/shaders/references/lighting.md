# Lighting, shadows, global illumination

Vectors: N = surface normal, L = direction **to** the light, V = direction to the camera, all unit
length. Do lighting in linear colour ([color.md](color.md#linear-vs-srgb)).

## Contents

- [2D light buffers](#2d-light-buffers)
- [Falloff](#falloff)
- [Many lights: forward vs deferred](#many-lights-forward-vs-deferred)
- [Diffuse and specular](#diffuse-and-specular)
- [Normal maps](#normal-maps)
- [Shadow maps](#shadow-maps)
- [Volumetric fog with shadows](#volumetric-fog-with-shadows)
- [2D shadows from a height map](#2d-shadows-from-a-height-map)
- [2D global illumination](#2d-global-illumination)
- [Radiance cascades](#radiance-cascades)
- [Environment maps](#environment-maps)

## 2D light buffers

Put light in its own buffer and *multiply* it onto the scene. Don't subtract light shapes from a
dark overlay: that is fine for fog of war, but coloured lights don't mix correctly.

```
lightRT.clear(ambient)
for each light: draw a falloff sprite or shader quad into lightRT, blend ADD (or MAX)
draw scene; draw lightRT over it, blend MULTIPLY (DST_COLOR, ZERO)
```

- An RGBA8 light buffer clamps at 1, so a sprite can only get darker. For overbright light, use
  RGBA16F and multiply in a shader.
- Many dim lights in 8-bit round each contribution to 1/255 before summing. For example, five
  lights at 0.2/255 sum to 0. Use float targets, plus a dither on the final output.

## Falloff

| Curve | Formula | Notes |
| --- | --- | --- |
| Physical | `1/d²` (linear space) | Never reaches 0, so it can't be culled to a radius |
| Inverse | `k/(k + d)` | Finite at d = 0; about physical when shading in gamma space |
| Windowed squared | `max(1 - d/r, 0)²` | Good 2D default; reaches 0 at r, so it is cullable |
| Windowed linear | `max(1 - d/r, 0)` | Looks harsh |
| Spot cone | `× smoothstep(cos(outer), cos(inner), dot(-L, spotDir))` | Multiply onto any falloff |

Area lights: replace `d` with the SDF of a shape (ring, box, segment). Concave shapes show seams
along their medial ridges. Line lights: use the closest point on the segment as the light
position.

## Many lights: forward vs deferred

- **Forward:** a uniform array of lights (position, radius, colour) is looped in the fragment
  shader. Blending is exact. It works up to about 32 lights before uniform and loop costs
  dominate.
- **Deferred:**
  1. Render a G-buffer once, using MRT:
     - albedo: RGBA8;
     - normal: RGBA8 or RG16F;
     - position or depth: R32F;
     - light accumulation: RGBA16F.
  2. Draw each light as a quad or volume sized to its radius, adding into the accumulation
     buffer.
  3. Combine with albedo.

  Cost scales with the screen area the lights cover, not with light count. Batching several lights
  per pass (e.g. 8) cuts draw calls.
- GLSL ES 1.00 needs constant loop bounds. Loop to a constant maximum and `break` at the uniform
  count.

## Diffuse and specular

```
lambert     = max(dot(N, L), 0)
halfLambert = (0.5 + 0.5*dot(N, L))²                // wraps light past the terminator
wrapAmbient = 0.35 + 0.65*(0.5*dot(N, L) + 0.5)     // cheap fake bounce, never fully dark
phong       = pow(max(dot(reflect(-L, N), V), 0), shininess)
blinnPhong  = pow(max(dot(N, normalize(L + V)), 0), shininess)   // about 4× Phong's exponent for the same size
```

- Blinn-Phong behaves better at grazing angles.
- For a stylized LDR screen blend use `1 - (1 - diffuse)*(1 - spec)`. For physical materials
  add the linear contributions as in [direct GGX](materials.md#direct-ggx-and-brushed-metal).
- A common sign bug is `L = pos - lightPos`. L points from the surface **to** the light:
  `normalize(lightPos - pos)`.
- A 2D point light needs a height for the light vector: `L = normalize(vec3(lightXY - fragXY,
  lightZ))`.
- Cheap 2D bump from a height map, with no normal map: compare the height here with the height one
  texel toward the light. The slope gives a normal angle, and `cos(normalAngle - lightElevation)`
  gives the light. It costs 2 taps.

## Normal maps

```
encode: rgb = n*0.5 + 0.5          decode: n = normalize(rgb*2 - 1)
```

- A tangent-space normal map has X along U, Y along V, and Z out of the surface. Flat is
  (0.5, 0.5, 1).
- 3D: `n_world = mat3(T, B, N) * n_tangent`. Transform normals with the inverse-transpose of the
  world matrix, which matters whenever the scale is non-uniform. Mirrored UVs need the bitangent
  sign stored in `tangent.w`.
- 2D sprites:
  - When the sprite rotates, rotate `n.xy` by the same rotation that was applied to its vertices.
    A normal facing the sprite's local +X must face wherever that edge now points in world space.
    Equivalently, keep normals local and rotate the world-space light vector by the inverse. In
    y-up math with counter-clockwise angles, a sprite rotated by +a needs `n.xy` rotated by +a.
    GameMaker's angles are counter-clockwise on screen while y points down, so in its coordinates
    the same rotation is -a. That is why the source post says -a.
  - Horizontal mirroring negates `n.x`.
  - For arbitrary scale, skew or rotation, build the frame from `dFdx(uv)` and `dFdy(uv)`
    ([math.md](math.md#screen-space-derivatives)).
- The green channel convention differs: OpenGL-style maps are Y+ and DirectX-style maps are Y-. If
  light seems to come from the wrong side vertically, flip green.
- Renormalize after filtering. Bilinear filtering of normals shortens them.

## Shadow maps

1. **Depth pass from the light.**
   - Use an orthographic projection for directional lights and a perspective one for spot lights.
   - Write depth to an R32F (or R16F) target at 1024–2048², blending off, cleared to the far value.
   - Store the same quantity the main pass compares against. Pass the light-space clip position
     as a varying and write `q.z/q.w`. On OpenGL, `gl_FragCoord.z` is window depth
     (`q.z/q.w*0.5 + 0.5` with the default depth range), not NDC. If you store it, convert the
     receiver's depth the same way before comparing.
   - Re-render only when the light or a caster moves.
2. **Main pass.**
   - Project each fragment with the light's view-projection: `q = lightVP * worldPos`,
     `suv = q.xy/q.w*0.5 + 0.5`. Flip y on D3D-style APIs.
   - Compare: lit if `shadowDepth(suv) + bias > q.z/q.w`.

**Bias and filtering:**
- Prefer a soft ramp to a step: `lit = clamp((stored - depth)*FADE + 2, 0, 1)` with
  FADE ≈ 1/bias, e.g. 2000. It removes most acne and softens edges with one tap.
- Slope-scaled bias: `bias * 1/max(dot(N, L), 0.1)`. Grazing surfaces get more bias.
- Acne means the bias is too small. Peter-panning (shadow detached from its caster) means it is
  too large.
- Filter the comparison **results**, never the stored depths.
  - 4 nearest texels with smoothstep weights is cheap but blocky.
  - A golden-angle disk of 8–16 taps, rotated per pixel by blue noise, then a small depth-aware
    blur, looks soft. Keep the disk radius small; wide disks thrash the texture cache.
- Outside the map, texture wrap creates phantom shadows. Fade with a vignette in light space,
  `max(1 - s*s, 0)` per axis, and treat points outside the light's depth range as unshadowed. The
  range depends on the API: `-q.w <= q.z <= q.w` on OpenGL (-1..1 depth) and `0 <= q.z <= q.w` on
  D3D, Vulkan, Metal and WebGPU. Points behind a perspective light have `q.w <= 0`. Reject them
  before dividing. For outdoor scenes, fade *the shadow* out at the edge instead of the light.
- Cascaded shadow maps:
  - split the view frustum into about 3 depth slices, each with its own 2048² map;
  - the receiver picks the first map whose bounds contain it;
  - caster draw calls multiply by the number of cascades.

## Volumetric fog with shadows

This is a full-screen pass that marches from the camera to each pixel's scene depth. It adds
light only at unshadowed samples. It leaves the background unattenuated.

```
ray = normalize(interpolated far-corner direction)      // renormalize per pixel
end = camPos + ray*sceneDistance                         // distance along the ray, not view z
t = blueNoise(px)/N                                      // jitter the sample within each segment
for i < N (≈24):
    P = mix(camPos, end, min(t, 1)); t += 1/N
    dens = n(P.xy*a)*n(P.xz*b)*n(P.yz*c)                 // 3 planar noise taps ≈ 3D noise
    fog += dens*fogRamp*(shadowTest(P) ? 0 : 1)*(sceneDistance/N)   // × step length
```

- Scaling by the step length keeps a uniform unshadowed fog independent of N. With varying
  density or shadows there is still sampling error. The source post omits the factor and tunes `fogRamp` by eye instead, so
  its fog density changes whenever the step count changes.
- Run it at ¼ resolution, upscale bilinearly, apply a 2-pass blur, and add it onto the scene tinted
  by the fog colour.
- Jitter trades bands for noise. Test after filtering at the intended camera speed.
- Convert view-axis depth to ray distance (divide by `dot(ray, camForward)`), or off-centre pixels
  overshoot.
- For extinction and directional scattering see [single scattering in fog](volumes-splats.md#single-scattering-in-fog).

## 2D shadows from a height map

For each pixel, march toward the light across the height map. The pixel is shadowed if any sample
rises above the ray: `height(s) > h0 + dist*tan(lightElevation)`. Use 16–64 steps. Keep the
minimum ratio of clearance to distance travelled for soft edges, and jitter the start to hide
banding.

## 2D global illumination

**Scene setup:**
- Draw emitters in colour and occluders in black into a scene target.
- Build a distance field from it with jump flooding
  ([sdf-raymarching.md](sdf-raymarching.md#jump-flooding)). Store 16-bit precision, either RG16F
  or 16 bits split over two 8-bit channels.

**Per-pixel raymarch GI:**
- Each empty pixel casts N rays at evenly spaced angles, offset by a per-pixel random angle, and
  sphere-traces each through the distance field.
- A hit returns the surface colour. Also check one pixel before the hit, so lit empty space next
  to walls contributes.
- The pixel's light is the average.
- Feed last frame's result back in as part of the scene for free extra bounces. Bounces then lag a
  few frames behind moving lights. Damp the feedback so energy doesn't run away.
- Noise: use blue noise plus a per-frame rotation, then accumulate over time. Without per-pixel
  jitter, low ray counts streak.
- Cost: N rays × 32–64 steps per pixel per frame. Radiance cascades replace this.

## Radiance cascades

Noise-free 2D GI at a fixed cost per frame (Alexander Sannikov's method). Resolving a penumbra
needs fine spatial and coarse angular resolution near a light or occluder, and the reverse far
away. So each ray is split into distance intervals handled by different cascades.

| Per cascade i | Value |
| --- | --- |
| Probe spacing (per axis) | `s0 * 2^i` |
| Directions | `4 * 4^i` (branching factor 4) |
| Interval start | `I0 * (4^i - 1)/3`: 0, I0, 5·I0, 21·I0, … |
| Interval length | `I0 * 4^i`, plus one probe diagonal of cascade i+1, to stop leaks |
| Count | `N = ceil(log4(3*diagonal/I0 + 1))` |

- Probes × directions is the same for every cascade, so each cascade is one target of the same
  size.
  - Store direction-first: the texture is split into blocks, one per direction, and each block is
    a downscaled probe grid.
  - Pre-average 4 adjacent rays per stored texel. Merging only needs the average of the 4 child
    directions.
- **Merge from the top cascade down.** For each ray of cascade i:

  ```
  r = march(origin + dir*start_i, dir, length_i)      // hit: (colour, vis=0); miss: (0, vis=1)
  if r.vis == 1 and i < N-1:
      r.rgb += bilinear(cascade[i+1], block(dir) + clamp(p*0.5, 1, block/2 - 1) + 0.25)
  ```

  The `p*0.5 + 0.25` offset makes the hardware bilinear filter apply the 0.25/0.75 parent weights
  in one tap, so the cascade i+1 input needs linear filtering. Clamp one texel inside each
  direction block, or the filter bleeds across blocks.
- The visibility rule is `L = near.rgb + near.vis*far.rgb`: merge only when this interval hit
  nothing. Part 1 of the guest series states it inverted; part 2's code is correct.
- At i > 0, rays that start inside an emitter return 0, or emitters light up from their interiors.
- March in pixel units and convert to UV with `1/extent`, so rectangular targets don't skew.
- Ringing (arcs of light around sources at interval boundaries) remains. The community's "bilinear
  fix" casts each cascade-i ray to the interval start of each of the 4 parent probes and
  bilinearly weights the results, at 4× the marches. Interval overlap and a smaller I0 reduce
  ringing more cheaply.
- Buffers:
  - the scene;
  - a 16-bit distance field;
  - two ping-pong cascade targets of size `extent/s0`, linear filtering, RGBA16F if light exceeds
    1.

  The final c0 holds one irradiance value per probe; upscale it bilinearly to the screen.
- Reported cost: 1920×1080, s0 = 0.25, 4 c0 rays, about 26 ms on an RTX 3080.

## Environment maps

An equirectangular (lat-long) panorama, indexed by direction, gives a sky and reflections without
cubemaps.

```
uv = vec2(atan(d.y, d.x)/τ + 0.5, asin(clamp(d.z, -1, 1))/π + 0.5)     // z-up; flip uv.y if stored top-down
sky:        d = normalize(worldPos - camPos)
reflection: d = reflect(normalize(worldPos - camPos), N)
```

- The `atan` wrap breaks mip selection along a 1-pixel seam. Sample with `textureGrad`, using the
  derivatives of a continuous coordinate, or disable mips.
- An 8-bit PNG panorama clips the sun. Use a float texture or an RGBM encoding for HDR
  reflections.
- For rough specular reflections see [split-sum image-based lighting](materials.md#split-sum-image-based-lighting).

Sources: Xor, GM Shaders Mini:
[lights](https://mini.gmshaders.com/p/gm-shaders-mini-lights),
[shading](https://mini.gmshaders.com/p/gm-shaders-mini-shading),
[normal maps](https://mini.gmshaders.com/p/gm-shaders-mini-normal-maps),
[shadow maps](https://mini.gmshaders.com/p/shadowmaps),
[environments](https://mini.gmshaders.com/p/gm-shaders-mini-environments-1475397),
[vertex shaders](https://mini.gmshaders.com/p/vertex).
Guest posts:
Oakleaff, [volume shadows](https://mini.gmshaders.com/p/volume-shadows);
Yaazarai, [2D GI](https://mini.gmshaders.com/p/yaazarai-gi),
[radiance cascades](https://mini.gmshaders.com/p/radiance-cascades),
[radiance cascades 2](https://mini.gmshaders.com/p/radiance-cascades2);
[Gaming Engineer](https://mini.gmshaders.com/p/gaming-engineer).
Height-map shadows, spot cones, Blinn-Phong and the bilinear fix are standard techniques that the
posts don't cover.
