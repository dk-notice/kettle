// Copying GPU buffers back to the CPU, for tests and measurements.

/**
 * Read a storage buffer (or part of it) as float32 values. The buffer needs COPY_SRC usage.
 * @param {GPUDevice} device
 * @param {GPUBuffer} buffer
 * @param {number} [byteOffset]
 * @param {number} [byteLength] defaults to the rest of the buffer
 * @returns {Promise<Float32Array>}
 */
export async function readFloats(device, buffer, byteOffset = 0, byteLength) {
  return new Float32Array(await readBytes(device, buffer, byteOffset, byteLength));
}

/**
 * Read a buffer (or part of it) as raw bytes. The buffer needs COPY_SRC usage.
 * @param {GPUDevice} device
 * @param {GPUBuffer} buffer
 * @param {number} [byteOffset]
 * @param {number} [byteLength] defaults to the rest of the buffer
 * @returns {Promise<ArrayBuffer>}
 */
export async function readBytes(device, buffer, byteOffset = 0, byteLength) {
  const length = byteLength ?? buffer.size - byteOffset;
  const staging = device.createBuffer({
    size: length,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, byteOffset, staging, 0, length);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const copy = staging.getMappedRange().slice(0);
  staging.destroy();
  return copy;
}
