// Opening the GPU: the first command every page and script runs.

/**
 * @typedef {object} Gpu
 * @property {GPUDevice} device
 * @property {string} adapterName what the browser or Deno says the GPU is, if it says
 * @property {boolean} timestamps whether the GPU can time its own work (WebGPU "timestamp-query")
 * @property {boolean} f16 whether shaders can store 16-bit floats (WebGPU "shader-f16")
 */

/**
 * Open the GPU with the largest buffers it allows (one lattice can take gigabytes), as many storage
 * buffers per shader as it allows (WebGPU's default is 8; the flow kernel's largest entry point
 * uses 6, and later steps may need more), and GPU timestamps and 16-bit storage when available.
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
      maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage,
    },
  });
  return { device, adapterName: adapterNameOf(adapter), timestamps, f16 };
}

/**
 * What the browser or Deno says the GPU is. The description names the chip ("Apple M4 Max");
 * some platforms leave it empty, and Deno reports the vendor as a bare id, so the vendor is only
 * a fallback.
 * @param {GPUAdapter} adapter
 * @returns {string}
 */
export function adapterNameOf(adapter) {
  const info = adapter.info;
  return info?.description || info?.device ||
    [info?.vendor, info?.architecture].filter(Boolean).join(" ") || "unknown GPU";
}

/**
 * Tell `report` when the GPU stops working: the device lost (a driver reset, the browser taking
 * the GPU back) or an error that no code was waiting for. Without this a page just freezes, with
 * nothing on screen to say why.
 * @param {Gpu} gpu
 * @param {(message: string) => void} report
 */
export function watchGpu(gpu, report) {
  gpu.device.lost.then((info) =>
    report(
      `The GPU stopped working (${info.reason}): ${
        (info.message || "no reason given").replace(/\.+$/, "")
      }.`,
    )
  );
  gpu.device.addEventListener("uncapturederror", (event) => {
    report(`GPU error: ${/** @type {GPUUncapturedErrorEvent} */ (event).error.message}`);
  });
}
