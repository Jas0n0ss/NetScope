export type Socket = { opened: Promise<unknown>; close(): Promise<void> };
export function connect(): Socket {
  throw new Error('cloudflare:sockets is not available in tests');
}
