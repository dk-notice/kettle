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

Deno.test("openGpu asks for as many storage buffers per shader as the GPU allows, not WebGPU's default 8", async () => {
  const { openGpu } = await import("../src/commands/gpu.js");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("no WebGPU adapter");
  const { device } = await openGpu();
  const got = device.limits.maxStorageBuffersPerShaderStage;
  const allowed = adapter.limits.maxStorageBuffersPerShaderStage;
  device.destroy();
  if (got !== allowed) {
    throw new Error(`device has ${got} storage buffers a stage, adapter ${allowed}`);
  }
});

Deno.test("a project file the server answers 404 for fails where it is loaded, naming the file", async () => {
  const { fetchOwnFile } = await import("../src/sim/own_file.js");
  // A browser gets a 404 page for a missing file, not an error: stand in for that server.
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response("Not found", { status: 404 }));
  let message = "";
  try {
    await fetchOwnFile(new URL("https://example.test/src/sim/no_such_shader.wgsl"));
  } catch (e) {
    message = String(e instanceof Error ? e.message : e);
  } finally {
    globalThis.fetch = realFetch;
  }
  if (!message.includes("no_such_shader.wgsl") || !message.includes("404")) {
    throw new Error(`expected an error naming the file and the 404, got "${message}"`);
  }
});
