// The live particle bubbles, gathered once a picture into a short list with a box round them all,
// so the raymarch (surface.wgsl) tests only those, and none for a ray that misses the box. The
// simulation keeps hundreds of slots, most of them empty at any moment (the boiling pool has
// 384, with about 40 alive); testing every slot at every surface made a picture of the boiling
// pool take over four times as long as one of the pool.
//
// Only reads the simulation's buffer. The list's head (the count and the box) is reset by
// surface.js before each picture; the order of the list depends on the GPU's threads.

// The simulation's particle bubbles (src/sim/particle_bubbles.wgsl): positions in cells with a
// cell's centre at whole numbers, half a cell from the field's coordinates the raymarch uses. A
// radius of zero is an empty slot; a negative one, a slot whose bubble burst last step.
struct Bubble {
  position: vec3f,
  radius: f32,
  velocity: vec3f,
  seed: u32,
}

// The list as this pass writes it: surface.wgsl reads the same layout without atomics. The box is
// in sixteenths of a cell, rounded outwards, in the field's coordinates.
struct BubbleList {
  count: atomic<u32>,
  low: array<atomic<i32>, 3>,
  high: array<atomic<i32>, 3>,
  // Each live bubble's centre, in the field's coordinates, and its radius.
  items: array<vec4f>,
}

@group(0) @binding(0) var<storage, read> bubbles: array<Bubble>;
@group(0) @binding(1) var<storage, read_write> list: BubbleList;

// Sixteenths of a cell: fine enough that the box is barely larger than the bubbles, coarse
// enough that any box fits in an i32 many times over.
const BOX_SCALE: f32 = 16.0;

@compute @workgroup_size(64)
fn gather(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= arrayLength(&bubbles)) {
    return;
  }
  let b = bubbles[k];
  if (b.radius <= 0.0) {
    return;
  }
  let centre = b.position + vec3f(0.5);
  list.items[atomicAdd(&list.count, 1u)] = vec4f(centre, b.radius);
  let low = vec3i(floor((centre - b.radius) * BOX_SCALE));
  let high = vec3i(ceil((centre + b.radius) * BOX_SCALE));
  for (var a = 0; a < 3; a++) {
    atomicMin(&list.low[a], low[a]);
    atomicMax(&list.high[a], high[a]);
  }
}
