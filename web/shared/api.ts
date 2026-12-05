/**
 * Inspector API contract, shared by the Pages Functions (`functions/`) and the
 * React client (`src/`). Types plus one small type guard.
 * The Flask app in `pyapp/` implements the same JSON shapes.
 */

export interface ApiErrorBody {
  ok: false;
  error: { code: string; message: string; hint?: string };
}

export interface HealthResponse {
  ok: true;
  service: 'netscope';
  version: string;
  features: string[];
  runtime?: string;
  time?: string;
}

export interface TlsDetails {
  subject: string;
  issuer: string;
  valid_from: string;
  valid_to: string;
  days_remaining: number;
  sans: string[];
  serial: string;
  fingerprint_sha256: string;
  version: string;
  cipher: string;
  source: string;
}

export interface TlsError {
  error: string;
}

export type TlsResult = TlsDetails | TlsError;

export interface PageMetadata {
  title: string;
  description: string;
  canonical: string;
  robots: string;
  viewport: string;
  generator: string;
  lang: string;
  favicon: string;
  og: { title: string; description: string; image: string; type: string; site_name: string };
  twitter: { card: string; title: string; description: string; image: string };
}

export interface RedirectStep {
  url: string;
  status: number;
  location: string;
  elapsed_ms: number;
}

export interface InspectResponse {
  ok: true;
  requested_url: string;
  final_url: string;
  status: number;
  reason: string;
  elapsed_ms: number;
  redirects: RedirectStep[];
  headers: Record<string, string>;
  content_type: string;
  body_bytes: number;
  truncated: boolean;
  https: boolean;
  tls: TlsResult | null;
  meta: PageMetadata;
  ip: string;
  fetched_at: string;
}

export interface SmtpCapabilities {
  starttls: boolean;
  size: string;
  pipelining: boolean;
  '8bitmime': boolean;
  smtputf8: boolean;
  dsn: boolean;
  chunking: boolean;
  enhancedstatuscodes: boolean;
  auth: string[];
  extensions: string[];
}

export interface SmtpResponse {
  ok: true;
  reachable: boolean;
  host: string;
  port: number;
  mode: string;
  ip: string;
  elapsed_ms: number;
  error?: string;
  banner?: string[];
  banner_code?: number;
  ehlo?: string[];
  capabilities?: SmtpCapabilities;
  tls?: TlsResult | null;
  secure?: boolean;
  implicit_tls?: boolean;
  starttls_used?: boolean;
  starttls_advertised?: boolean;
  warnings?: string[];
}

export interface PortResponse {
  ok: true;
  host: string;
  port: number;
  address: string;
  open: boolean;
  latency_ms?: number;
  error?: string;
}

export const isTlsDetails = (value: TlsResult | null | undefined): value is TlsDetails =>
  Boolean(value) && typeof (value as TlsError).error !== 'string';
