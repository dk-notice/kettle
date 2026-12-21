// Draws the simulation by raymarching its own fields: the liquid where the density passes the
// threshold (halfway between vapor and liquid), and the walls where the solid map has solid cells,
// each solid cell glass or metal. A scene's particle bubbles, too small for the fields, are drawn
// as the spheres the simulation holds them as. Nothing is drawn that the simulation does not hold.
// The glass view follows light as it would pass through the scene: at each surface it meets
// (vapor, liquid, glass, metal) part is mirrored and part bends through, it is tinted by the
// distance it travels inside liquid or glass, and once it leaves the box it takes the studio's
// light (studio.wgsl, joined to this file by surface.js).

struct View {
  eye: vec3f,
  // Half the picture's height, a cell in front of the eye (`halfHeight` in camera.js).
  half_height: f32,
  right: vec3f,
  aspect: f32,
  up: vec3f,
  threshold: f32,
  forward: vec3f,
  mode: u32,
  dims: vec3f,
  depth_near: f32,
  depth_far: f32,
  // The liquid's and the glass's refractive indices (the vapor's is taken as 1).
  liquid_ior: f32,
  // The shares of the picture's width hidden at its right and of its height hidden at its foot,
  // by the page's panel: the scene is centred in the rest.
  covered: f32,
  glass_ior: f32,
  below: f32,
  // The temperature view's coldest and hottest colors, in degrees above boiling
  // (TEMPERATURE_SCALE in surface.js).
  coldest: f32,
  hottest: f32,
  // How much the liquid's refractive index changes a degree (INDEX_PER_DEGREE in surface.js); 0 in
  // a scene without a temperature, where rays through liquid run straight.
  index_per_degree: f32,
  // The light the scene's metal gives off, linear (plateGlow in surface.js): the hot plate's glow.
  glow: vec3f,
}

@group(0) @binding(0) var<uniform> view: View;
// The field the renderer samples (field.wgsl): density in r, solid in g, metal in b, a texel a
// cell, read with hardware trilinear interpolation.
@group(0) @binding(1) var field: texture_3d<f32>;
@group(0) @binding(4) var field_sampler: sampler;

// The scene's live particle bubbles, spheres of gas in the liquid, gathered once a picture by
// bubble_list.wgsl (the same layout, written there with atomics), with a box round them all in
// sixteenths of a cell. A scene without them has none.
struct BubbleList {
  count: u32,
  low: array<i32, 3>,
  high: array<i32, 3>,
  // Each bubble's centre, in the field's coordinates, and its radius.
  items: array<vec4f>,
}
@group(0) @binding(5) var<storage, read> bubble_list: BubbleList;

const MODE_GLASS: u32 = 0u;
const MODE_SHADED: u32 = 1u;
const MODE_NORMALS: u32 = 2u;
const MODE_DEPTH: u32 = 3u;
const MODE_THICKNESS: u32 = 4u;
const MODE_RAYS: u32 = 5u;
const MODE_TEMPERATURE: u32 = 6u;

// What a point lies in: a solid's material, or the fluid's phase.
const GLASS: u32 = 1u;
const METAL: u32 = 2u;
const VAPOR: u32 = 10u;
const LIQUID: u32 = 11u;
// Inside a particle bubble: gas, as vapor is.
const BUBBLE: u32 = 12u;

// Ray step in cells. The interface is about 4 cells wide and the thinnest wall 2, so a step under
// one cell can't jump either.
const STEP: f32 = 0.7;
const REFINEMENTS: i32 = 8;
// A ray that has just crossed a surface starts looking for the next this far on, in cells: its
// starting point lies on the surface itself, where which side it is on has no clear answer.
const NUDGE: f32 = 0.1;
// How many surfaces a ray in the glass view is followed through. A droplet takes two; looking
// through a glass wall at a droplet on the far wall takes eight. Each particle bubble on the way
// takes two more, so surface.js sets 16 for a scene that has them; every surface more costs
// drawing time in every scene (the kettle's picture took 29% longer at 16 than at 10).
override SURFACES: i32 = 10;
// How strongly the liquid and the glass take red, green and blue out of light passing through
// them, per cell (Beer-Lambert: what is left after a distance L is exp(-a L)). Looks, chosen by
// eye: the model fluid has no color of its own, and the glass is tinted green as window glass is.
const LIQUID_ABSORPTION: vec3f = vec3f(0.011, 0.003, 0.0018);
const GLASS_ABSORPTION: vec3f = vec3f(0.03, 0.008, 0.02);
// The share of light polished steel mirrors head on, red, green and blue (linear): stainless
// steel's from measured optical constants, as listed in real-time rendering's tables of F0.
const METAL_F0: vec3f = vec3f(0.56, 0.57, 0.58);
// In warm liquid, the glass view's ray runs in straight legs this many cells long, turning at the
// end of each by the gradient of the refractive index there. Shorter legs follow the bend more
// closely and cost more: with legs of 3 cells the boiling pool's picture took about half as long
// again as without the shimmer, with 5 about a quarter (K5b), and looked the same.
const LEG: f32 = 5.0;
// The most legs a ray is bent at: past them it runs straight. 64 legs are 320 cells, longer than
// any scene's diagonal.
const MOST_LEGS: i32 = 64;

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) screen: vec2f,
}

// One triangle that covers the picture.
@vertex
fn vertex(@builtin(vertex_index) i: u32) -> VertexOut {
  let p = vec2f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1));
  var out: VertexOut;
  out.position = vec4f(p, 0.0, 1.0);
  out.screen = p;
  return out;
}

// The field at a point, in cells: cell n's value sits at n + 0.5, and past the box's faces the
// nearest cell's value is used.
fn field_at(p: vec3f) -> vec4f {
  return textureSampleLevel(field, field_sampler, p / view.dims, 0.0);
}

fn density(p: vec3f) -> f32 {
  return field_at(p).r;
}

// How solid a point is: its half level is the walls' surface. The debug views look through glass,
// so for them only metal counts.
fn solidity(p: vec3f, see_glass: bool) -> f32 {
  let f = field_at(p);
  return select(f.b, f.g, see_glass);
}

// Whether a point lies outside the box (by more than a hair: points on its faces are inside).
fn outside_box(p: vec3f) -> bool {
  return any(p < vec3f(-1e-4)) || any(p > view.dims + vec3f(1e-4));
}

// What a point lies in. Outside the box it is vapor: what lies past the box's faces isn't shown,
// so liquid reaching a face is drawn cut flat there.
fn medium(p: vec3f, see_glass: bool) -> u32 {
  if (outside_box(p)) {
    return VAPOR;
  }
  let f = field_at(p);
  // Where glass and metal meet inside a solid, the metal's half level parts them.
  if (f.b >= 0.5) {
    return METAL;
  }
  if (f.g >= 0.5) {
    // Views that look through glass see it as empty, not as the density the fill pass gave it.
    return select(VAPOR, GLASS, see_glass);
  }
  return select(VAPOR, LIQUID, f.r >= view.threshold);
}

fn is_solid(m: u32) -> bool {
  return m == GLASS || m == METAL;
}

// A field's outward direction from its gradient, by central differences one cell either way:
// against the gradient of what grows inwards.
fn gradient_normal(p: vec3f, of_solid: bool, see_glass: bool) -> vec3f {
  var g = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    var e = vec3f(0.0);
    e[k] = 1.0;
    if (of_solid) {
      g[k] = solidity(p + e, see_glass) - solidity(p - e, see_glass);
    } else {
      g[k] = density(p + e) - density(p - e);
    }
  }
  let size = length(g);
  if (size < 1e-12) {
    return vec3f(0.0, 0.0, 1.0);
  }
  return -g / size;
}

// The direction a surface faces at p, between media a and b: the box's face, where the surface
// lies on it (the field is clamped there, so its gradient says nothing across the face); else a
// wall's, where a solid is one of them; otherwise the liquid's.
fn surface_normal(p: vec3f, a: u32, b: u32, see_glass: bool) -> vec3f {
  let low = p;
  let high = view.dims - p;
  let nearest = min(min(low, high).x, min(min(low, high).y, min(low, high).z));
  if (nearest < 0.01) {
    for (var k = 0; k < 3; k++) {
      if (low[k] == nearest) {
        var n = vec3f(0.0);
        n[k] = -1.0;
        return n;
      }
      if (high[k] == nearest) {
        var n = vec3f(0.0);
        n[k] = 1.0;
        return n;
      }
    }
  }
  return gradient_normal(p, is_solid(a) || is_solid(b), see_glass);
}

// A surface direction turned to face the ray that met it, as refract and reflect need it.
fn facing_ray(n: vec3f, dir: vec3f) -> vec3f {
  return select(n, -n, dot(n, dir) > 0.0);
}

// Whether a point on the box's outer faces lies on one of its twelve edges.
fn on_box_edge(p: vec3f) -> bool {
  let d = min(p, view.dims - p);
  let near = select(vec3f(0.0), vec3f(1.0), d < vec3f(0.4));
  return near.x + near.y + near.z >= 2.0;
}

// Where a ray meets the box grown by `margin` cells on every side: x the distance in, y the
// distance out (x >= y: it misses).
fn box_span(origin: vec3f, dir: vec3f, margin: f32) -> vec2f {
  // A component of dir that is exactly zero is nudged off it: it would give 0 / 0.
  let along = select(dir, vec3f(1e-20), abs(dir) < vec3f(1e-20));
  let t0 = (vec3f(-margin) - origin) / along;
  let t1 = (view.dims + vec3f(margin) - origin) / along;
  let t_in = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let t_out = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  return vec2f(t_in, t_out);
}

struct Crossing {
  t: f32,
  crossed: bool,
  // What lies past the surface.
  next: u32,
}

// Where a ray in medium `inside` first meets another, between t_from and t_to. Not crossed: it
// reached t_to without (t is then t_to). A ray whose start already lies in another medium has
// crossed at t_from.
fn crossing(
  origin: vec3f,
  dir: vec3f,
  t_from: f32,
  t_to: f32,
  inside: u32,
  see_glass: bool,
) -> Crossing {
  let first = medium(origin + t_from * dir, see_glass);
  if (first != inside) {
    return Crossing(t_from, true, first);
  }
  var t_before = t_from;
  // The longest way through the box is its diagonal, and the margin round it.
  let most = i32(ceil((length(view.dims) + 4.0) / STEP)) + 1;
  for (var k = 0; k < most; k++) {
    let t = min(t_before + STEP, t_to);
    let here = medium(origin + t * dir, see_glass);
    if (here != inside) {
      // Bisect between the last point in `inside` and this one past it.
      var lo = t_before;
      var hi = t;
      var past = here;
      for (var r = 0; r < REFINEMENTS; r++) {
        let mid = 0.5 * (lo + hi);
        let m = medium(origin + mid * dir, see_glass);
        if (m != inside) {
          hi = mid;
          past = m;
        } else {
          lo = mid;
        }
      }
      return Crossing(0.5 * (lo + hi), true, past);
    }
    if (t >= t_to) {
      break;
    }
    t_before = t;
  }
  return Crossing(t_to, false, inside);
}

// The box round the live particle bubbles, in cells.
fn bubble_box() -> array<vec3f, 2> {
  let l = bubble_list.low;
  let h = bubble_list.high;
  return array<vec3f, 2>(vec3f(f32(l[0]), f32(l[1]), f32(l[2])) / 16.0,
    vec3f(f32(h[0]), f32(h[1]), f32(h[2])) / 16.0);
}

// Whether a ray from `origin` crosses the box round the live bubbles ahead of it: the slab test.
// No bubble can be entered by a ray that misses it, so the bubbles' own tests are skipped.
fn ahead_of_bubbles(origin: vec3f, dir: vec3f) -> bool {
  if (bubble_list.count == 0u) {
    return false;
  }
  let box = bubble_box();
  let inverse = 1.0 / dir;
  let a = (box[0] - origin) * inverse;
  let b = (box[1] - origin) * inverse;
  let near = min(a, b);
  let far = max(a, b);
  return max(max(near.x, near.y), near.z) <= min(min(far.x, far.y), far.z) &&
    min(min(far.x, far.y), far.z) > 0.0;
}

// Where a ray running through liquid first enters a particle bubble: x the distance (none: a
// huge one), y the bubble's place in the list (none: -1).
fn bubble_entry(origin: vec3f, dir: vec3f) -> vec2f {
  var first = vec2f(1e30, -1.0);
  if (!ahead_of_bubbles(origin, dir)) {
    return first;
  }
  for (var k = 0u; k < bubble_list.count; k++) {
    let b = bubble_list.items[k];
    let o = origin - b.xyz;
    let along = dot(o, dir);
    let reach = along * along - dot(o, o) + b.w * b.w;
    // A miss, or a bubble behind: a ray that has just left a bubble starts on its surface
    // heading away.
    if (reach <= 0.0 || along >= 0.0) {
      continue;
    }
    let t = -along - sqrt(reach);
    if (t > 0.0 && t < first.x) {
      first = vec2f(t, f32(k));
    }
  }
  return first;
}

// How far a ray inside a particle bubble runs before it leaves it.
fn bubble_exit(origin: vec3f, dir: vec3f, place: i32) -> f32 {
  let b = bubble_list.items[place];
  let o = origin - b.xyz;
  let along = dot(o, dir);
  return -along + sqrt(max(along * along - dot(o, o) + b.w * b.w, 0.0));
}

// The place in the list of the particle bubble a point lies inside; none: -1. A point on a
// bubble's own surface, where a ray has just left it, is not inside it.
fn bubble_holding(p: vec3f) -> i32 {
  if (bubble_list.count == 0u) {
    return -1;
  }
  let box = bubble_box();
  if (any(p < box[0]) || any(p > box[1])) {
    return -1;
  }
  for (var k = 0u; k < bubble_list.count; k++) {
    let b = bubble_list.items[k];
    if (distance(p, b.xyz) < b.w - 1e-3) {
      return i32(k);
    }
  }
  return -1;
}

struct Meeting {
  t: f32,
  crossed: bool,
  // What lies past the surface.
  next: u32,
  // The place in the list of the particle bubble whose surface it is; -1: a surface of the
  // fields.
  bubble: i32,
  // The place in the list of the particle bubble the ray is in past the surface; -1: none.
  into: i32,
}

// Where a ray next meets a surface, of the fields or of a particle bubble: `crossing`, with the
// bubbles a ray through liquid may enter first. `within` is the bubble the ray is in, when
// `inside` is BUBBLE. A bubble's far side gives onto whatever the fields hold there: liquid, or
// vapor where the bubble has reached the pool's surface. Where the fields hold liquid but the
// point lies inside a particle bubble, what lies past is that bubble: the liquid's surface seen
// from above a bubble that has reached it, or the far side of a bubble that overlaps another.
fn meet(
  origin: vec3f,
  dir: vec3f,
  t_from: f32,
  t_to: f32,
  inside: u32,
  within: i32,
  see_glass: bool,
) -> Meeting {
  var m = Meeting(0.0, true, VAPOR, within, -1);
  if (inside == BUBBLE) {
    m.t = bubble_exit(origin, dir, within);
    m.next = medium(origin + m.t * dir, see_glass);
  } else {
    let c = crossing(origin, dir, t_from, t_to, inside, see_glass);
    if (inside == LIQUID) {
      let entry = bubble_entry(origin, dir);
      if (entry.y >= 0.0 && entry.x < c.t) {
        return Meeting(entry.x, true, BUBBLE, i32(entry.y), i32(entry.y));
      }
    }
    m = Meeting(c.t, c.crossed, c.next, -1, -1);
  }
  if (m.crossed && m.next == LIQUID) {
    m.into = bubble_holding(origin + m.t * dir);
    if (m.into >= 0) {
      m.next = BUBBLE;
    }
  }
  return m;
}

// The direction the surface a ray met faces: a particle bubble's is a sphere's.
fn meeting_normal(p: vec3f, a: u32, m: Meeting, see_glass: bool) -> vec3f {
  if (m.bubble >= 0) {
    return normalize(p - bubble_list.items[m.bubble].xyz);
  }
  return surface_normal(p, a, m.next, see_glass);
}

// The refractive index of medium m at p. The liquid's falls as it warms, the same index the ray
// bends by inside it (`bent`), so a surface of warm liquid bends light as that liquid would.
fn index_of(m: u32, p: vec3f) -> f32 {
  if (m == LIQUID) {
    return view.liquid_ior + view.index_per_degree * field_at(p).a;
  }
  if (m == GLASS) {
    return view.glass_ior;
  }
  return 1.0;
}

fn absorption_of(m: u32) -> vec3f {
  if (m == LIQUID) {
    return LIQUID_ABSORPTION;
  }
  if (m == GLASS) {
    return GLASS_ABSORPTION;
  }
  return vec3f(0.0);
}

// A ray's direction after a leg through liquid whose refractive index changes with temperature:
// the ray equation of geometrical optics, d(n d)/ds = grad n (Born & Wolf, section 3.2), taken
// one leg at a time, as in Ihrke et al. 2007's rendering of gradient-index media. The ray turns
// towards where the index is higher, the cooler liquid, by the gradient across its path. The
// temperature's gradient is by central differences one cell either way; walls carry on the
// liquid's temperature (field.wgsl), so they make no false step.
fn bent(p: vec3f, d: vec3f) -> vec3f {
  var g = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    var e = vec3f(0.0);
    e[k] = 1.0;
    g[k] = field_at(p + e).a - field_at(p - e).a;
  }
  let grad_n = 0.5 * view.index_per_degree * g;
  let across = grad_n - dot(grad_n, d) * d;
  return normalize(d + LEG * across / index_of(LIQUID, p));
}

// The share of light a clear surface mirrors, by Schlick's approximation to Fresnel's equations
// (Schlick 1994), for light going from index n1 into n2; `cosine` is of the angle on the side of
// the lower index (the light's own angle going in, its bent angle coming out).
fn mirrored(n1: f32, n2: f32, cosine: f32) -> f32 {
  let head_on = pow((n1 - n2) / (n1 + n2), 2.0);
  return head_on + (1.0 - head_on) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
}

struct Path {
  light: vec3f,
  // The direction the light finally came from, reversed: where the ray last headed.
  dir: vec3f,
  // Whether it met anything at all.
  hit: bool,
}

// The light a ray from `eye` gathers in the glass view. At each surface it splits: the larger
// share is followed, the smaller takes the studio's light in its direction (Whitted-style
// raytracing, one branch deep). Metal only mirrors, tinted by Schlick's approximation with
// steel's F0, and gives off the hot plate's glow. In liquid with a temperature the ray runs in
// legs and bends between them (`bent`); the legs don't count as surfaces.
fn follow(eye: vec3f, start_dir: vec3f) -> Path {
  var p = eye;
  var d = start_dir;
  var light = vec3f(0.0);
  var carried = vec3f(1.0);
  var hit = false;
  // The box grown by two cells: outside it there is only vapor, and room to see a surface that
  // lies on a face.
  var span = box_span(p, d, 2.0);
  if (span.x >= span.y || span.y <= 0.0) {
    return Path(vec3f(0.0), d, false);
  }
  var here = medium(p, true);
  var within = -1;
  var t_from = max(span.x, 0.0);
  var legs = 0;
  var s = 0;
  loop {
    if (s >= SURFACES) {
      break;
    }
    let bending = here == LIQUID && view.index_per_degree != 0.0 && legs < MOST_LEGS;
    let t_to = select(span.y, min(span.y, t_from + LEG), bending);
    let c = meet(p, d, t_from, t_to, here, within, true);
    carried *= exp(-absorption_of(here) * (c.t - t_from));
    if (!c.crossed) {
      if (t_to < span.y) {
        // The end of a leg, still in liquid: turn, and go on from here.
        p += t_to * d;
        d = bent(p, d);
        legs++;
        t_from = 0.0;
        span = box_span(p, d, 2.0);
        continue;
      }
      // Out of the box, into the studio.
      return Path(light + carried * studio(d), d, hit);
    }
    s++;
    hit = true;
    p += c.t * d;
    let n = facing_ray(meeting_normal(p, here, c, true), d);
    let cosine = dot(n, -d);
    if (index_of(here, p) == index_of(c.next, p) && c.next != METAL) {
      // Gas on both sides, where a particle bubble has reached the pool's surface or overlaps
      // another: no surface.
      here = c.next;
      within = c.into;
    } else if (c.next == METAL) {
      light += carried * view.glow;
      carried *= METAL_F0 + (vec3f(1.0) - METAL_F0) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
      d = reflect(d, n);
    } else {
      let n1 = index_of(here, p);
      let n2 = index_of(c.next, p);
      let through = refract(d, n, n1 / n2);
      // refract gives no direction when the surface mirrors everything back (total internal
      // reflection: past 49 degrees from liquid into vapor, 42 from glass).
      var share = 1.0;
      if (dot(through, through) > 0.0) {
        share = mirrored(n1, n2, select(cosine, dot(-n, through), n1 > n2));
      }
      if (share >= 0.5) {
        light += carried * (1.0 - share) * select(vec3f(0.0), studio(through), share < 1.0);
        carried *= share;
        d = reflect(d, n);
      } else {
        light += carried * share * studio(reflect(d, n));
        carried *= 1.0 - share;
        d = through;
        here = c.next;
        within = c.into;
      }
    }
    t_from = NUDGE;
    span = box_span(p, d, 2.0);
  }
  // Whatever is still carried after the last surface is taken from where it is heading.
  return Path(light + carried * studio(d), d, hit);
}

// The temperature view's color for a temperature: blue at the coldest and below, white at boiling,
// yellow halfway to the hottest and red at it and above.
fn temperature_color(t: f32) -> vec3f {
  let white = vec3f(0.92, 0.93, 0.95);
  if (t < 0.0) {
    return mix(white, vec3f(0.15, 0.35, 0.85), clamp(t / view.coldest, 0.0, 1.0));
  }
  let f = clamp(t / view.hottest, 0.0, 1.0);
  if (f < 0.5) {
    return mix(white, vec3f(1.0, 0.82, 0.25), 2.0 * f);
  }
  return mix(vec3f(1.0, 0.82, 0.25), vec3f(0.85, 0.12, 0.08), 2.0 * f - 1.0);
}

// The hottest liquid along a straight line through the box, looking through glass, metal and gas
// alike: a maximum intensity projection. x, the temperature; y, 1 if the line met liquid at all.
fn hottest_along(origin: vec3f, dir: vec3f, span: vec2f) -> vec2f {
  var hottest = -1e9;
  var met = 0.0;
  let most = i32(ceil((length(view.dims) + 4.0) / STEP)) + 1;
  for (var k = 0; k < most; k++) {
    let t = max(span.x, 0.0) + f32(k) * STEP;
    if (t > span.y) {
      break;
    }
    let f = field_at(origin + t * dir);
    if (f.g < 0.5 && f.r >= view.threshold) {
      hottest = max(hottest, f.a);
      met = 1.0;
    }
  }
  return vec2f(hottest, met);
}

@fragment
fn fragment(in: VertexOut) -> @location(0) vec4f {
  let dir = normalize(
    view.forward + (in.screen.x + view.covered) * view.aspect * view.half_height * view.right +
      (in.screen.y - view.below) * view.half_height * view.up,
  );

  // Where the ray is inside the grid: the box's outline is drawn from these.
  let grid = box_span(view.eye, dir, 0.0);
  let t_in = max(grid.x, 0.0);
  let t_out = grid.y;

  if (view.mode == MODE_GLASS || view.mode == MODE_RAYS) {
    let path = follow(view.eye, dir);
    if (view.mode == MODE_RAYS) {
      // Where the light finally came from, as 0.5 + 0.5 d; alpha 1 where the ray met anything.
      return select(vec4f(0.0), vec4f(0.5 * path.dir + vec3f(0.5), 1.0), path.hit);
    }
    // The studio is drawn behind the scene too: a ray that meets nothing shows the photograph in
    // its own direction, so the sky inside the glass is the sky round it.
    var color = on_screen(studio(dir));
    if (t_in < t_out) {
      if (on_box_edge(view.eye + t_out * dir)) {
        color = mix(color, vec3f(0.42, 0.44, 0.47), 0.35);
      }
      if (path.hit) {
        color = on_screen(path.light);
      }
      if (on_box_edge(view.eye + t_in * dir) && grid.x > 0.0) {
        color = mix(color, vec3f(0.42, 0.44, 0.47), 0.5);
      }
    }
    return vec4f(color, 1.0);
  }

  if (view.mode == MODE_TEMPERATURE) {
    // On the shaded view's backdrop, with the box's outline; alpha 1 where the line met liquid.
    var color = mix(vec3f(0.80, 0.82, 0.85), vec3f(0.93, 0.94, 0.95), 0.5 * in.screen.y + 0.5);
    var met = 0.0;
    if (t_in < t_out) {
      let hottest = hottest_along(view.eye, dir, grid);
      met = hottest.y;
      if (met > 0.0) {
        color = temperature_color(hottest.x);
      }
      if (on_box_edge(view.eye + t_out * dir) || (on_box_edge(view.eye + t_in * dir) && grid.x > 0.0)) {
        color = mix(color, vec3f(0.25, 0.28, 0.32), 0.7);
      }
    }
    return vec4f(color, met);
  }

  // The debug views and the shaded one see the first surface straight ahead, looking through
  // glass: the liquid, or metal.
  var hit = false;
  var t_hit = 0.0;
  var met = VAPOR;
  var first = Meeting(0.0, false, VAPOR, -1, -1);
  let span = box_span(view.eye, dir, 2.0);
  if (span.x < span.y && span.y > 0.0) {
    let start = medium(view.eye, false);
    first = meet(view.eye, dir, max(span.x, 0.0), span.y, start, -1, false);
    // From inside liquid or metal, the first surface is the one in front of the camera.
    hit = first.crossed || start != VAPOR;
    t_hit = select(max(span.x, 0.0), first.t, first.crossed);
    met = select(start, first.next, first.crossed);
    first.next = met;
  }
  let at = view.eye + t_hit * dir;
  let n = meeting_normal(at, VAPOR, first, false);

  // The debug views carry numbers a test can read back: alpha is 1 on a surface, 0 off it.
  if (view.mode == MODE_NORMALS) {
    if (!hit) {
      return vec4f(0.0, 0.0, 0.0, 0.0);
    }
    return vec4f(0.5 * n + vec3f(0.5), 1.0);
  }
  if (view.mode == MODE_DEPTH) {
    if (!hit) {
      return vec4f(0.0, 0.0, 0.0, 0.0);
    }
    // White nearest the camera, black farthest.
    let grey = 1.0 - (t_hit - view.depth_near) / (view.depth_far - view.depth_near);
    return vec4f(vec3f(grey), 1.0);
  }
  if (view.mode == MODE_THICKNESS) {
    if (!hit) {
      return vec4f(0.0, 0.0, 0.0, 0.0);
    }
    if (met != LIQUID) {
      return vec4f(0.0, 0.0, 0.0, 1.0);
    }
    // How far the ray, bent on its way in, runs through the liquid before it first meets another
    // surface: white is the box's diagonal.
    let d = refract(dir, facing_ray(n, dir), 1.0 / view.liquid_ior);
    let out = meet(at, d, NUDGE, box_span(at, d, 2.0).y, LIQUID, -1, false);
    return vec4f(vec3f(out.t / length(view.dims)), 1.0);
  }

  // Shaded: a plain backdrop, the grid's box in outline, and the surface lit from one side.
  var color = mix(vec3f(0.80, 0.82, 0.85), vec3f(0.93, 0.94, 0.95), 0.5 * in.screen.y + 0.5);
  if (t_in < t_out) {
    if (on_box_edge(view.eye + t_out * dir)) {
      color = mix(color, vec3f(0.35, 0.38, 0.42), 0.6);
    }
    if (hit) {
      let to_light = normalize(vec3f(0.45, -0.35, 0.82));
      let diffuse = max(dot(n, to_light), 0.0);
      let half_way = normalize(to_light - dir);
      let shine = pow(max(dot(n, half_way), 0.0), 60.0);
      let rim = pow(1.0 - max(dot(n, -dir), 0.0), 3.0);
      // Liquid blue, metal gray.
      let base = select(vec3f(0.10, 0.42, 0.62), vec3f(0.55, 0.56, 0.58), met == METAL);
      color = base * (0.30 + 0.70 * diffuse) + vec3f(0.55) * shine + vec3f(0.25, 0.32, 0.38) * rim;
    }
    if (on_box_edge(view.eye + t_in * dir) && grid.x > 0.0) {
      color = mix(color, vec3f(0.25, 0.28, 0.32), 0.7);
    }
  }
  return vec4f(color, 1.0);
}
