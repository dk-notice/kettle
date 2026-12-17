// The studio: the light that reaches the liquid from every direction, and how that light becomes
// a picture. It is drawn in code, with no image file. Its layout follows the photographed studio
// the owner's Lepine and Antikythera projects light their scenes with (Poly Haven's "Studio Small
// 09", measured there): one large softbox about 25 degrees up, two small bright lamps about 13
// degrees up and 118 degrees apart, a white backdrop, and a dark ceiling. As in those projects the
// studio lights the scene but is not drawn behind it: the picture's own backdrop is a flat dark
// gray. Directions are in the grid's axes, z up.

const PI: f32 = 3.14159265358979;

// The picture's backdrop, as those projects have it: sRGB (30, 30, 32), already display values.
const BACKDROP: vec3f = vec3f(30.0 / 255.0, 30.0 / 255.0, 32.0 / 255.0);
// Chosen by eye in Lepine and kept here.
const EXPOSURE: f32 = 1.15;

// Where the lights are: the angle round the z axis (0 along +x) and the angle above the horizon,
// in degrees. The default camera sits at -60 degrees, so the softbox is above and to its left,
// and the white backdrop is across the scene from it, where rays bent through the liquid look.
const SOFTBOX_AT: vec2f = vec2f(-115.0, 32.0);
const LAMP_1_AT: vec2f = vec2f(5.0, 13.0);
const LAMP_2_AT: vec2f = vec2f(123.0, 13.0);
const BACKDROP_AT: vec2f = vec2f(120.0, 8.0);

// Light given off, in linear units where 1 is a white wall under the softbox.
const SOFTBOX_LIGHT: vec3f = vec3f(11.0, 10.6, 10.0);
const LAMP_LIGHT: vec3f = vec3f(60.0, 56.0, 50.0);
const BACKDROP_LIGHT: vec3f = vec3f(0.62, 0.63, 0.66);

fn direction_at(degrees: vec2f) -> vec3f {
  let a = radians(degrees.x);
  let e = radians(degrees.y);
  return vec3f(cos(e) * cos(a), cos(e) * sin(a), sin(e));
}

// How much of a flat rectangular light a direction sees: 1 inside, 0 outside, with an edge `soft`
// wide. `half_size` is the tangent of the rectangle's half-angles; the rectangle faces the scene
// and stands upright.
fn panel(d: vec3f, at: vec2f, half_size: vec2f, soft: f32) -> f32 {
  let centre = direction_at(at);
  let along = dot(d, centre);
  if (along <= 0.0) {
    return 0.0;
  }
  let right = normalize(vec3f(-centre.y, centre.x, 0.0));
  let up = cross(centre, right);
  let q = abs(vec2f(dot(d, right), dot(d, up)) / along);
  let inside = vec2f(1.0) - smoothstep(half_size - vec2f(soft), half_size + vec2f(soft), q);
  return inside.x * inside.y;
}

// The light arriving from direction d (unit length), linear.
fn studio(d: vec3f) -> vec3f {
  // The room: walls brightest just above the horizon, a dark ceiling, a dim floor.
  let above = smoothstep(0.05, 0.75, d.z);
  let below = smoothstep(0.0, -0.6, d.z);
  var light = vec3f(0.16, 0.165, 0.18) * (1.0 - 0.85 * above) * (1.0 - 0.6 * below);

  light += BACKDROP_LIGHT * panel(d, BACKDROP_AT, vec2f(0.75, 0.5), 0.12);

  // The softbox: four panels of cloth with a darker seam between them.
  let box = panel(d, SOFTBOX_AT, vec2f(0.23, 0.19), 0.012);
  if (box > 0.0) {
    let centre = direction_at(SOFTBOX_AT);
    let right = normalize(vec3f(-centre.y, centre.x, 0.0));
    let q = vec2f(dot(d, right), dot(d, cross(centre, right))) / dot(d, centre);
    let seam = smoothstep(0.0, 0.012, abs(q.x)) * smoothstep(0.0, 0.012, abs(q.y));
    light += SOFTBOX_LIGHT * box * (0.55 + 0.45 * seam);
  }

  light += LAMP_LIGHT * panel(d, LAMP_1_AT, vec2f(0.047, 0.021), 0.004);
  light += LAMP_LIGHT * panel(d, LAMP_2_AT, vec2f(0.047, 0.021), 0.004);
  return light;
}

// The Khronos PBR Neutral tone mapper, as Lepine and Antikythera use it: colors below about 0.76
// pass unchanged, brighter ones roll off towards white.
// https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral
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
