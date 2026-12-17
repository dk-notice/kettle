// Opening the GPU: the first command every page and script runs.

/**
 * @typedef {object} Gpu
 * @property {GPUDevice} device
 * @property {string} adapterName what the browser or Deno says the GPU is, if it says
 * @property {boolean} timestamps whether the GPU can time its own work (WebGPU "timestamp-query")
 * @property {boolean} f16 whether shaders can store 16-bit floats (WebGPU "shader-f16")
 */

/**
 * Open the GPU with the largest buffers it allows (one lattice can take gigabytes), and GPU
 * timestamps and 16-bit storage when available.
 * @returns {Promise<Gpu>}
 */
export async function openGpu() {
  if (!navigator.gpu) throw new Error("This browser has no WebGPU.");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("WebGPU is present but found no GPU adapter.");
  const timestamps = adapter.features.has("timestamp-query");
  // 16-bit rows also need JavaScript's Float16Array to upload and read them (Chrome 135 and later).
  const f16 = adapter.features.has("shader-f16") && typeof Float16Array === "function";
  /** @type {GPUFeatureName[]} */
  const requiredFeatures = [];
  if (timestamps) requiredFeatures.push("timestamp-query");
  if (f16) requiredFeatures.push("shader-f16");
  const device = await adapter.requestDevice({
    requiredFeatures,
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  // The description names the chip ("Apple M4 Max"); some platforms leave it empty, and Deno
  // reports the vendor as a bare id, so the vendor is only a fallback.
  const info = adapter.info;
  const adapterName = info?.description || info?.device ||
    [info?.vendor, info?.architecture].filter(Boolean).join(" ") || "unknown GPU";
  return { device, adapterName, timestamps, f16 };
}
