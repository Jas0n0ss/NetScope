/**
 * Speed-test endpoints. Download streams N bytes from one reused buffer so
 * the Worker spends almost no CPU; upload reads and discards the request body
 * and reports how much arrived and how long the Worker spent reading it.
 */

import { ApiError } from './errors';

export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
const CHUNK = new Uint8Array(64 * 1024).map((_, index) => (index * 2654435761) >>> 24);

export function parseBytes(raw: string | null, max: number): number {
  const value = Number(raw ?? '0');
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new ApiError('invalid_bytes', `bytes must be an integer between 0 and ${max}.`);
  }
  return value;
}

export function downloadStream(bytes: number): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes) {
        controller.close();
        return;
      }
      const size = Math.min(CHUNK.byteLength, bytes - sent);
      controller.enqueue(size === CHUNK.byteLength ? CHUNK : CHUNK.subarray(0, size));
      sent += size;
    },
  });
}

export async function consumeUpload(request: Request): Promise<{ bytes: number; duration_ms: number }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_UPLOAD_BYTES) throw new ApiError('payload_too_large', 'Upload is too large.', 413);
  const started = Date.now();
  let bytes = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value?.byteLength ?? 0;
      if (bytes > MAX_UPLOAD_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError('payload_too_large', 'Upload is too large.', 413);
      }
    }
  }
  return { bytes, duration_ms: Date.now() - started };
}
