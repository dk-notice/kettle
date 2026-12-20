// The studio: the light that reaches the scene from every direction, and how that light becomes
// a picture. The light is a photograph of a real sky at dusk, taken in every direction at once
// ("Qwantani Dusk 2 (Pure Sky)", ASSETS.md; before it the rooms "Boiler Room", "Monochrome
// Studio 02" and "Studio Small 09", the photo studio the owner's Lepine and Antikythera projects
// use). As in those projects the studio lights the scene but is not drawn behind it: the
// picture's own backdrop is a flat dark gray. Seen through the glass walls, though, it shows:
// the sky is what lies behind them.

const PI: f32 = 3.14159265358979;

// The picture's backdrop, as those projects have it: sRGB (30, 30, 32), already display values.
const BACKDROP: vec3f = vec3f(30.0 / 255.0, 30.0 / 255.0, 32.0 / 255.0);
// Chosen by eye for the dusk sky, which is bright all over: at 1.15, Lepine's value and the
// rooms', the glass washed out to pale pastel.
const EXPOSURE: f32 = 0.5;

// The photograph: linear light, a full turn across its width (the horizon along its middle row)
// and straight up along its top row.
@group(0) @binding(2) var studio_image: texture_2d<f32>;
@group(0) @binding(3) var studio_sampler: sampler;

// How far the studio is turned round the vertical, in radians, chosen by eye for "Studio Small
// 09": from the default camera the rays bent through the liquid looked at the edge of its white
// backdrop, so the droplet showed the room's bright half and its dark half side by side. Facing
// that backdrop squarely (-0.73) the droplet was one pale patch, like porcelain. Kept for
// "Monochrome Studio 02" and "Boiler Room" without retuning. Looked at again for the dusk sky
// and kept: it puts the horizon's peach glow in a droplet, where half a turn on (3.73) the
// droplet was plain blue-gray.
const STUDIO_TURN: f32 = 0.59;

// The light arriving from direction d (unit length, in the grid's axes, z up), linear.
fn studio(d: vec3f) -> vec3f {
  // The photograph's axes have y up: (x, y, z) there is (x, z, -y) here, then the turn.
  let c = cos(STUDIO_TURN);
  let s = sin(STUDIO_TURN);
  let p = vec3f(c * d.x + s * d.y, d.z, s * d.x - c * d.y);
  // The mapping Lepine uses (its EnvironmentMapping.h): longitude from -z, the top row straight up.
  let at = vec2f(0.5 + atan2(p.x, -p.z) / (2.0 * PI), acos(clamp(p.y, -1.0, 1.0)) / PI);
  return textureSampleLevel(studio_image, studio_sampler, at, 0.0).rgb;
}

// The Khronos PBR Neutral tone mapper, as Lepine and Antikythera use it: colors below about 0.76
// pass nearly unchanged, brighter ones roll off towards white. Ported from the Khronos Group's
// reference code, PBR_Neutral/pbrNeutral.glsl:
// https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral
// Copyright 2024 The Khronos Group, Inc. (as that repository's .reuse/dep5 states).
// SPDX-License-Identifier: Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0); this function
// only is under it, changed from GLSL to WGSL.
fn pbr_neutral(input: vec3f) -> vec3f {
  let start_compression = 0.8 - 0.04;
  let desaturation = 0.15;
  var color = input;
  let x = min(color.r, min(color.g, color.b));
  let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
  color -= offset;
  let peak = max(color.r, max(color.g, color.b));
  if (peak < start_compression) {
    return color;
  }
  let d = 1.0 - start_compression;
  let new_peak = 1.0 - d * d / (peak + d - start_compression);
  color *= new_peak / peak;
  let g = 1.0 - 1.0 / (desaturation * (peak - new_peak) + 1.0);
  return mix(color, vec3f(new_peak), g);
}

// Linear light to the values a screen expects (the sRGB curve, IEC 61966-2-1).
fn srgb_from_linear(c: vec3f) -> vec3f {
  let low = 12.92 * c;
  let high = 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055);
  return select(high, low, c <= vec3f(0.0031308));
}

// Light from the scene as the picture shows it.
fn on_screen(light: vec3f) -> vec3f {
  let mapped = pbr_neutral(max(light, vec3f(0.0)) * EXPOSURE);
  return srgb_from_linear(clamp(mapped, vec3f(0.0), vec3f(1.0)));
}
