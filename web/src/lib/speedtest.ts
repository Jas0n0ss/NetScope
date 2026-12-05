/**
 * Speed test against this deployment's own edge (/api/speed/*): idle latency
 * and jitter, then download and upload with growing transfer sizes until each
 * transfer takes long enough to measure throughput reliably.
 */

import { apiUrl } from './net';

export type SpeedPhase = 'latency' | 'download' | 'upload' | 'done';
export type SpeedProgress = {
  phase: SpeedPhase;
  latencyMs: number | null;
  jitterMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  samples: { phase: 'download' | 'upload'; bytes: number; mbps: number }[];
};

const DOWN_SIZES = [100_000, 1_000_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000];
const UP_SIZES = [100_000, 1_000_000, 3_000_000, 10_000_000, 25_000_000];
const ENOUGH_MS = 1500;
const PHASE_BUDGET_MS = 9000;

export const median = (values: number[]): number => {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Mean absolute difference between consecutive samples (RFC 3550 style jitter). */
export const jitter = (values: number[]): number =>
  values.length < 2 ? 0 : values.slice(1).reduce((sum, value, index) => sum + Math.abs(value - values[index]), 0) / (values.length - 1);

export const mbps = (bytes: number, milliseconds: number): number => (bytes * 8) / (milliseconds / 1000) / 1e6;

/** Throughput estimate: the 90th percentile of transfers that took long enough to count. */
export function throughput(samples: { bytes: number; ms: number }[]): number | null {
  const usable = samples.filter((sample) => sample.ms >= 200);
  const pool = usable.length ? usable : samples;
  if (pool.length === 0) return null;
  const rates = pool.map((sample) => mbps(sample.bytes, sample.ms)).sort((a, b) => a - b);
  return rates[Math.min(rates.length - 1, Math.floor(rates.length * 0.9))];
}

async function download(bytes: number, signal: AbortSignal): Promise<number> {
  const started = performance.now();
  const response = await fetch(apiUrl(`/api/speed/down?bytes=${bytes}&r=${Math.random()}`), { cache: 'no-store', signal });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  for (;;) {
    const { done } = await reader.read();
    if (done) break;
  }
  return performance.now() - started;
}

async function upload(bytes: number, signal: AbortSignal): Promise<number> {
  const body = new Uint8Array(bytes);
  const started = performance.now();
  const response = await fetch(apiUrl('/api/speed/up'), { method: 'POST', body, cache: 'no-store', signal, headers: { 'content-type': 'application/octet-stream' } });
  await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return performance.now() - started;
}

export async function runSpeedTest(onProgress: (progress: SpeedProgress) => void, signal: AbortSignal): Promise<SpeedProgress> {
  const state: SpeedProgress = { phase: 'latency', latencyMs: null, jitterMs: null, downloadMbps: null, uploadMbps: null, samples: [] };
  const emit = () => onProgress({ ...state, samples: state.samples.slice() });
  emit();

  const pings: number[] = [];
  for (let index = 0; index < 12 && !signal.aborted; index += 1) {
    pings.push(await download(0, signal));
  }
  const idle = pings.slice(2);
  state.latencyMs = Math.round(median(idle) * 10) / 10;
  state.jitterMs = Math.round(jitter(idle) * 10) / 10;

  for (const phase of ['download', 'upload'] as const) {
    state.phase = phase;
    emit();
    const sizes = phase === 'download' ? DOWN_SIZES : UP_SIZES;
    const measured: { bytes: number; ms: number }[] = [];
    const phaseStarted = performance.now();
    let sizeIndex = 0;
    while (!signal.aborted && performance.now() - phaseStarted < PHASE_BUDGET_MS) {
      const bytes = sizes[sizeIndex];
      const elapsed = phase === 'download' ? await download(bytes, signal) : await upload(bytes, signal);
      measured.push({ bytes, ms: elapsed });
      state.samples.push({ phase, bytes, mbps: Math.round(mbps(bytes, elapsed) * 10) / 10 });
      const estimate = throughput(measured);
      if (phase === 'download') state.downloadMbps = estimate;
      else state.uploadMbps = estimate;
      emit();
      if (elapsed < ENOUGH_MS && sizeIndex < sizes.length - 1) sizeIndex += 1;
      else if (measured.filter((sample) => sample.bytes === bytes).length >= 3) break;
    }
  }
  state.phase = 'done';
  emit();
  return state;
}
