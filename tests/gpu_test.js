// The headless GPU every simulation test needs. If this fails, every GPU test will: check it first.

Deno.test("a WebGPU device is available headless, with room for a simulation grid", async () => {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter: is this machine's GPU supported by Deno?");
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize },
  });
  // 256 MiB holds one D3Q19 float32 lattice of about 3.5 million cells: the smallest grid the
  // real-speed table (docs/features/real-speed.md) considers.
  const needed = 256 * 1024 * 1024;
  if (device.limits.maxStorageBufferBindingSize < needed) {
    throw new Error(
      `largest storage buffer ${device.limits.maxStorageBufferBindingSize} < ${needed}`,
    );
  }
  device.destroy();
});
