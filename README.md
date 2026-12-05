<div align="center">
  <img src="web/public/icons/icon-192.png" width="88" height="88" alt="NetScope icon">
  <h1>NetScope</h1>
  <p><strong>Modern network, email &amp; website diagnostics.</strong><br>
  Public IP, geolocation, DNS, SMTP, TLS, security headers, a scored domain health report and everyday network math — in one fast, bilingual, installable console.</p>

  **Live:** <https://lsp.404x.io> · [Web console](web/README.md) · [API](#api) · [Self-hosting](#self-hosting) · [Development](#development)
</div>

![NetScope overview](web/docs/screenshots/overview.png)

## What's in the box

| Path | What it is |
| --- | --- |
| [`web/`](web/README.md) | The console: Vite + React + TypeScript + Tailwind, PWA, English/中文, dark/light. Deployed to Cloudflare Pages with its inspector API as Pages Functions (`web/functions/`). |
| [`pyapp/`](pyapp/README.md) | The same inspector API in Flask, for self-hosting. The Docker image serves the `web/` build from it. |
| [`legacy/`](legacy/README.md) | The archived vanilla-JS console. Still runnable, no longer developed. |

## Features

- **Overview**: dual-stack public IP, geolocation, ASN/ISP, latency sparkline, connection profile, local history.
- **IP & domain lookup**: A/AAAA → geolocation plus RDAP registry data (registrar, expiry, status, DNSSEC).
- **DNS**: eleven record types over DoH with dig-style transcripts; **compare Cloudflare, Google and AliDNS** side by side.
- **Email**: SPF, DKIM (with **automatic selector discovery**), DMARC, MTA-STS, TLS-RPT and BIMI, scored 0–100; read-only SMTP banner/EHLO/STARTTLS probe.
- **Website**: headers, redirect chain, metadata, TLS certificate and a security-header grade.
- **Domain health report**: DNS, registry, email and website in one weighted score with prioritized findings; share by link, copy as Markdown, download JSON or print to PDF.
- **Tools** (20): subnet calculator, CIDR merge with firewall export (iptables, nftables, nginx, Apache, Cisco, AWS, Cloudflare), IP converter, IPv6 helpers (ip6.arpa, prefix split, ULA, embedded IPv4), MAC vendor and EUI-64, Base64/URL/hex/HTML encoders, JWT decoder with HMAC verification, Unix timestamps, MD5/SHA/HMAC hashes, URL anatomy, User-Agent parser with bot detection, SPF/DMARC builders, WHOIS/RDAP with expiry, SSL certificate plus Certificate Transparency log, HTTP request debugger, ASN/BGP/RPKI, DNSBL blocklists, TCP port check, latency probe, WebRTC check.
- **Speed**: speed test against the nearest Cloudflare edge, browser latency to every region of AWS, Azure, Google Cloud, Alibaba Cloud and Tencent Cloud, ping/HTTP/TCP/DNS-propagation checks from ~40 locations, VPN/WebRTC leak test.
- **Browser**: what any site can read about this device.
- **Installable PWA** that opens offline; shareable deep links for every view; keyboard shortcuts `1`–`9` and `⌘K`.
- No cookies, no analytics, no third-party fonts. WCAG AA contrast, keyboard and screen-reader support.

## API

All responses are JSON; errors are `{ "ok": false, "error": { "code", "message", "hint" } }`. The contract is typed in
[`web/shared/api.ts`](web/shared/api.ts) and implemented by both the Pages Functions and `pyapp`.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` · `/api/features` | Service, version and feature list |
| `GET` | `/api/ip` · `/ip` | Client public IP (JSON / plain text for `curl`) |
| `GET` | `/api/inspect?url=https://example.com` | Website inspection |
| `GET` | `/api/tls?host=example.com&port=443` | TLS certificate details |
| `GET` | `/api/dns?name=example.com&type=A` | Server-side DNS lookup |
| `GET` | `/api/smtp?host=smtp.gmail.com&port=587&mode=auto` | Read-only SMTP banner, EHLO, STARTTLS and AUTH capabilities |
| `GET` | `/api/port?host=example.com&port=443` | Single TCP port reachability |
| `GET` | `/api/http?url=…&method=GET&ua=chrome&h=Name:%20value&follow=1` | HTTP debugger: every hop's status, headers and TTFB, body preview (Workers only) |
| `GET` | `/api/ct?domain=example.com` | Valid certificates in Certificate Transparency logs (Workers only) |
| `GET` | `/api/probe?type=ping\|http\|tcp\|dns&host=…` · `/api/probe/result?id=` | Multi-location checks via check-host.net (Workers only) |
| `GET` | `/api/mac?mac=00:1A:2B:3C:4D:5E` | MAC vendor from the IEEE OUI registry (Workers only) |
| `GET` · `POST` | `/api/speed/down?bytes=N` · `/api/speed/up` | Speed-test download and upload (Workers only) |

Every outbound request is checked against private, loopback, link-local, CGNAT and metadata ranges (SSRF protection),
and every endpoint is rate limited per client IP.

## Self-hosting

**Docker (console + API in one container):**

```bash
docker compose up --build                     # http://localhost:8080
# or the published image
docker run -d -p 8080:8080 ghcr.io/jas0n0ss/webip:latest
```

The image builds `web/` and serves it from the Flask API with Gunicorn as a non-root user, with a `/api/health`
healthcheck.

**Cloudflare Pages:** see [web/README.md](web/README.md#deploy-to-cloudflare-pages) (`npm run deploy`).

| Variable (Flask) | Default | Purpose |
| --- | --- | --- |
| `STATIC_DIR` | `web/dist`, else `legacy/` | Directory with the built console |
| `PORT` | `8080` | Port for `python pyapp/app.py` |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy to read `X-Forwarded-For` |
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins for `/api/*` |
| `RATE_LIMIT_GENERAL` / `_INSPECT` / `_PORT` / `_SMTP` | `120` / `12` / `12` / `15` | Requests per minute per IP |

## Development

```bash
# console
cd web && npm ci && npm run dev               # http://localhost:5180
npm test && npm run build                     # Vitest + typecheck (app and Functions) + build
npm run dev:api                               # wrangler pages dev: console + Functions API on :8788

# Flask API
python3 -m venv .venv && source .venv/bin/activate
pip install -r pyapp/requirements.txt pytest
pytest -q
python pyapp/app.py                           # serves web/dist (build it first) + API on :8080
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the Flask tests, the web typecheck/tests/build and a
container smoke test on every push and pull request. Pushes to `main` that touch `web/` deploy to Cloudflare Pages.

## Credits

- Fonts: [Inter](https://rsms.me/inter/) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/) — SIL Open Font License 1.1.
- Icons: [Lucide](https://lucide.dev) — ISC License.
- Data: [ipwho.is](https://ipwho.is), [ipinfo.io](https://ipinfo.io), [ipify](https://www.ipify.org), [Cloudflare DNS](https://1.1.1.1), [Google Public DNS](https://developers.google.com/speed/public-dns), [AliDNS](https://www.alidns.com), [RDAP](https://rdap.org), [flagcdn](https://flagcdn.com).
- Original project by [Jas0n0ss](https://github.com/Jas0n0ss).
