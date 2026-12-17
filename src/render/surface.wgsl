// Draws the liquid's surface by raymarching the simulated density: each pixel's ray steps through
// the grid until the density crosses the threshold (halfway between vapor and liquid), and the
// surface's direction there is the density's gradient. Nothing is drawn that is not in the field.

struct View {
  eye: vec3f,
  tan_half_fov: f32,
  right: vec3f,
  aspect: f32,
  up: vec3f,
  threshold: f32,
  forward: vec3f,
  mode: u32,
  dims: vec3f,
  depth_near: f32,
  depth_far: f32,
}

@group(0) @binding(0) var<uniform> view: View;
// The simulation's flow field, vec4f(u, rho) a cell: only rho is read.
@group(0) @binding(1) var<storage, read> flow: array<vec4f>;

const MODE_SHADED: u32 = 0u;
const MODE_NORMALS: u32 = 1u;
const MODE_DEPTH: u32 = 2u;

// Ray step in cells. The interface is about 4 cells wide, so a step under one cell can't jump it.
const STEP: f32 = 0.7;
const REFINEMENTS: i32 = 8;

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

fn rho_at(c: vec3i) -> f32 {
  let top = vec3i(view.dims) - vec3i(1);
  let q = vec3u(clamp(c, vec3i(0), top));
  let nx = u32(view.dims.x);
  let ny = u32(view.dims.y);
  return flow[q.x + nx * (q.y + ny * q.z)].w;
}

// The density at a point, in cells, by trilinear interpolation: cell n's value sits at n + 0.5.
fn density(p: vec3f) -> f32 {
  let q = p - vec3f(0.5);
  let base = floor(q);
  let f = q - base;
  let c = vec3i(base);
  let x00 = mix(rho_at(c), rho_at(c + vec3i(1, 0, 0)), f.x);
  let x10 = mix(rho_at(c + vec3i(0, 1, 0)), rho_at(c + vec3i(1, 1, 0)), f.x);
  let x01 = mix(rho_at(c + vec3i(0, 0, 1)), rho_at(c + vec3i(1, 0, 1)), f.x);
  let x11 = mix(rho_at(c + vec3i(0, 1, 1)), rho_at(c + vec3i(1, 1, 1)), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

// The surface's outward direction: against the density's gradient, by central differences.
fn normal_at(p: vec3f) -> vec3f {
  let g = vec3f(
    density(p + vec3f(1.0, 0.0, 0.0)) - density(p - vec3f(1.0, 0.0, 0.0)),
    density(p + vec3f(0.0, 1.0, 0.0)) - density(p - vec3f(0.0, 1.0, 0.0)),
    density(p + vec3f(0.0, 0.0, 1.0)) - density(p - vec3f(0.0, 0.0, 1.0)),
  );
  let size = length(g);
  if (size < 1e-12) {
    return vec3f(0.0, 0.0, 1.0);
  }
  return -g / size;
}

// Whether a point on the grid's outer faces lies on one of the box's twelve edges.
fn on_box_edge(p: vec3f) -> bool {
  let d = min(p, view.dims - p);
  let near = select(vec3f(0.0), vec3f(1.0), d < vec3f(0.4));
  return near.x + near.y + near.z >= 2.0;
}

@fragment
fn fragment(in: VertexOut) -> @location(0) vec4f {
  let dir = normalize(
    view.forward + in.screen.x * view.aspect * view.tan_half_fov * view.right +
      in.screen.y * view.tan_half_fov * view.up,
  );

  // Where the ray is inside the grid (the slab method). A component of dir that is exactly zero
  // is nudged off it: for a camera lying in a face's plane it would give 0 / 0.
  let along = select(dir, vec3f(1e-20), abs(dir) < vec3f(1e-20));
  let t0 = (vec3f(0.0) - view.eye) / along;
  let t1 = (view.dims - view.eye) / along;
  let t_in = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), max(min(t0.z, t1.z), 0.0));
  let t_out = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));

  var hit = false;
  var t_hit = 0.0;
  if (t_in < t_out) {
    var t_before = t_in;
    let rho_first = density(view.eye + t_in * dir);
    // Liquid at the grid's face (or the camera in liquid): the surface drawn is the face.
    if (rho_first >= view.threshold) {
      hit = true;
      t_hit = t_in;
    } else {
      // The longest way through the box is its diagonal.
      let most = i32(ceil(length(view.dims) / STEP)) + 1;
      for (var k = 0; k < most; k++) {
        let t = min(t_before + STEP, t_out);
        let rho = density(view.eye + t * dir);
        if (rho >= view.threshold) {
          // Bisect between the last point in vapor and this one in liquid.
          var lo = t_before;
          var hi = t;
          for (var r = 0; r < REFINEMENTS; r++) {
            let mid = 0.5 * (lo + hi);
            if (density(view.eye + mid * dir) >= view.threshold) {
              hi = mid;
            } else {
              lo = mid;
            }
          }
          hit = true;
          t_hit = 0.5 * (lo + hi);
          break;
        }
        if (t >= t_out) {
          break;
        }
        t_before = t;
      }
    }
  }

  // The debug views carry numbers a test can read back: alpha is 1 on the surface, 0 off it.
  if (view.mode == MODE_NORMALS) {
    if (!hit) {
      return vec4f(0.0, 0.0, 0.0, 0.0);
    }
    return vec4f(0.5 * normal_at(view.eye + t_hit * dir) + vec3f(0.5), 1.0);
  }
  if (view.mode == MODE_DEPTH) {
    if (!hit) {
      return vec4f(0.0, 0.0, 0.0, 0.0);
    }
    // White nearest the camera, black farthest.
    let grey = 1.0 - (t_hit - view.depth_near) / (view.depth_far - view.depth_near);
    return vec4f(vec3f(grey), 1.0);
  }

  // Shaded: a plain backdrop, the grid's box in outline, and the surface lit from one side.
  var color = mix(vec3f(0.80, 0.82, 0.85), vec3f(0.93, 0.94, 0.95), 0.5 * in.screen.y + 0.5);
  if (t_in < t_out) {
    if (on_box_edge(view.eye + t_out * dir)) {
      color = mix(color, vec3f(0.35, 0.38, 0.42), 0.6);
    }
    if (hit) {
      let n = normal_at(view.eye + t_hit * dir);
      let to_light = normalize(vec3f(0.45, -0.35, 0.82));
      let diffuse = max(dot(n, to_light), 0.0);
      let half_way = normalize(to_light - dir);
      let shine = pow(max(dot(n, half_way), 0.0), 60.0);
      let rim = pow(1.0 - max(dot(n, -dir), 0.0), 3.0);
      color = vec3f(0.10, 0.42, 0.62) * (0.30 + 0.70 * diffuse) + vec3f(0.55) * shine +
        vec3f(0.25, 0.32, 0.38) * rim;
    }
    if (on_box_edge(view.eye + t_in * dir) && t_in > 0.0) {
      color = mix(color, vec3f(0.25, 0.28, 0.32), 0.7);
    }
  }
  return vec4f(color, 1.0);
}
