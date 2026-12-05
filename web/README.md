# NetScope — Network Toolbox

A single-page network diagnostic console built as a dark "instrument panel": public IP, geolocation, DoH + dig,
RDAP, email authentication, website/TLS inspection, subnet math and client signals. Static-first, no cookies,
no analytics, no server-side logging.

This is the Vite + React rewrite of the original vanilla/Flask front end. It lives in `web/` and leaves the
archived vanilla console in [`../legacy`](../legacy/README.md); the Flask API in `../pyapp` serves this build in the Docker image.

![Overview](docs/screenshots/overview.png)

## Stack

| Layer | Choice |
| --- | --- |
| Build | Vite 6 + React 18 + TypeScript (strict) |
| Styling | Tailwind CSS 3 with a custom dark instrument theme |
| Icons | lucide-react |
| Fonts | self-hosted `@fontsource-variable` Inter + JetBrains Mono (no Google Fonts) |
| Hosting | Cloudflare Pages, static `dist/` |

Hash routing (`#/overview` … `#/browser`) keeps the build purely static, so no SSR and no rewrite rules are
needed at the edge. `public/_redirects` is included for safety if path routing is adopted later.

## Views

| # | Route | What it does |
| --- | --- | --- |
| 1 | `#/overview` | Dual-stack public IP, geolocation, origin latency sparkline, connection profile, local session log |
| 2 | `#/lookup` | Domain → A/AAAA → geolocation + RDAP registry data (registrar, status, DNSSEC, expiry) |
| 3 | `#/dns` | Eleven record types over DoH (Cloudflare → Google fallback), answer/authority tables, dig transcript |
| 4 | `#/email` | SPF / DKIM / DMARC / MTA-STS / TLS-RPT / BIMI matrix with weighted score and next actions |
| 5 | `#/website` | Header audit, redirect chain, TLS certificate and metadata — requires the inspector API |
| 6 | `#/tools` | Subnet/CIDR math, IP conversion, URL anatomy, latency probe, WebRTC ICE check, TCP port check |
| 7 | `#/browser` | UA parse, viewport/DPR, hardware, storage, WebGL/WebGPU, privacy flags, reported link |
| 8 | `#/report` | Domain health report: DNS, RDAP, email auth and website/TLS scored 0–100, with Markdown/JSON/PDF export |

Every view writes its query into the hash (`#/dns?name=example.com&type=MX`, `#/report?domain=example.com`), so
results can be shared by link, and Back/Forward move between views. The DNS view can **Compare all** resolvers
(Cloudflare, Google, AliDNS) side by side; the email view auto-discovers DKIM selectors.

## Install as an app (PWA)

The console is an installable Progressive Web App: the browser's install prompt (or **Install** in the top bar /
command palette) adds it to the dock or home screen. A service worker precaches the app shell, so it opens offline
and the local tools (subnet, conversions, URL anatomy, browser signals) keep working; network lookups and `/api/*`
always go to the network. After a deploy, open tabs offer a **Reload** to pick up the new version.

![DNS](docs/screenshots/dns.png)
![Email audit](docs/screenshots/email.png)

## Languages & themes

Every view ships in English and Simplified Chinese, with a light and a dark theme — both switchable from the
top bar (`中` / `EN`, sun / moon) or from **Settings → Locale preferences**.

| Preference | Values | Storage key | Default |
| --- | --- | --- | --- |
| Language | `en` / `zh` | `netscope.v2.lang` | English |
| Theme | `system` / `dark` / `light` | `netscope.v2.theme` | `system` (follows `prefers-color-scheme`) |

- Copy is translated through a tiny store (`src/lib/i18n.ts`): the English sentence is the dictionary key, so a
  missing translation falls back to English instead of an empty string. `useT()` re-renders the whole tree on
  switch, and `document.documentElement.lang` follows (`zh-CN` / `en`). English is the default regardless of system
  language; a saved choice wins.
- Colours are CSS variables in `src/index.css` exposed through Tailwind tokens (`bg-panel`, `text-ink`,
  `border-line`…). `html[data-theme="light"]` swaps the palette: paper-white surfaces with near-black accents,
  while semantic teal / amber / danger / sky are darkened for contrast. The default `system` mode follows
  `prefers-color-scheme` live; explicit `dark` / `light` pins the choice. The theme is applied by an inline
  pre-paint script to avoid a flash, and `theme-color` stays in sync.

![Overview in light theme, Chinese](docs/screenshots/overview-light-zh.png)
![DNS in light theme, Chinese](docs/screenshots/dns-light-zh.png)

## Run locally

```bash
cd web
npm ci
npm run dev        # http://localhost:5180
npm test           # Vitest: tools, email scoring, report scoring, routing, SSRF guards, rate limiter
npm run build      # typecheck (app + Functions) + production build to dist/
npm run preview    # serve dist/
```

Node 20+. `package-lock.json` is committed; CI runs typecheck, tests and build on every push and pull request.

## Deploy to Cloudflare Pages

Live: **https://lsp.404x.io** (Pages project `netscope`, production branch `main`; also https://netscope-160.pages.dev).

**CLI** — Wrangler is a dev dependency, so no global install is needed:

```bash
npm run deploy     # build + wrangler pages deploy dist
```

**Dashboard** — create a Pages project from this repository:

- Root directory: `web`
- Build command: `npm run build`
- Build output: `dist`

`wrangler.toml` already pins `pages_build_output_dir = "dist"`, and `public/_headers` sets immutable caching for
hashed assets plus `no-referrer` / `nosniff` / locked-down permissions.

## Inspector API (Cloudflare Workers)

Website inspection, SMTP probing and TCP port checks run on the same origin under `/api/*`, served by Pages
Functions in [`functions/`](functions/README.md) — no separate backend or configuration needed:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` · `/api/features` | Service heartbeat and capability list |
| `GET` | `/api/ip` · `/ip` | Client public IP (JSON / plain text) |
| `GET` | `/api/inspect?url=` | Headers, redirect chain, metadata, certificate, header audit |
| `GET` | `/api/tls?host=&port=` | Certificate details (SSL Labs cache → Certificate Transparency) |
| `GET` | `/api/dns?name=&type=` | Server-side DNS over DoH |
| `GET` | `/api/smtp?host=&port=&mode=` | Banner, EHLO capabilities, STARTTLS — read-only |
| `GET` | `/api/port?host=&port=` | Single TCP port reachability |

Runtime notes: Workers cannot read peer certificates, so TLS details are reconstructed — first from the SSL Labs
cached analysis (fast for public hosts), then from Certificate Transparency (`crt.sh`), with successful lookups
cached for an hour; `version`/`cipher` stay empty when the data comes from a log. Outbound port 25 is blocked by
Cloudflare, so SMTP probing uses 465/587/2525, and Cloudflare-owned IP ranges cannot be dialled at all. Rate
limits are enforced per isolate in memory and per Cloudflare data centre through the Cache API (custom domains
only); if the runtime provides a `RATE_LIMITER` [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/),
it is applied as well. The request/response shapes live in [`shared/api.ts`](shared/api.ts) and are imported by
both the Functions and the client. Leave **Settings → Inspector API** empty to use this origin, or point it at an
absolute URL to use another instance. The legacy Flask app in `../pyapp` still implements the same contract for
self-hosting.

```bash
npm run dev:api     # wrangler pages dev dist — serves dist/ + the API locally
```

## Privacy model

- No cookies, no analytics, no third-party fonts or trackers.
- All lookups are client-side `fetch` calls with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`.
- History lives in `localStorage` only (`netscope.v2.*`), capped at 8 entries, clearable from Settings.
- IP geolocation degrades `ipwho.is` → `ipinfo.io` → `api.ip.sb`; DoH uses Cloudflare then Google; RDAP via
  `rdap.org`.

## Keyboard

- `1`–`8` jump between views
- `⌘K` / `Ctrl+K` command palette
- `↑` `↓` `↵` `esc` inside the palette

## Structure

```
web/
├── public/            favicon, manifest, _redirects, _headers
├── src/
│   ├── components/    shell, palette, settings, toasts, UI primitives
│   ├── lib/           typed data layer (net, dns, dig, email, tools, store, format)
│   ├── views/         seven screens
│   └── index.css      design tokens: void/panel/line/acid + panel, ticked, terminal
├── tailwind.config.js
└── wrangler.toml
```

More screens: [lookup](docs/screenshots/lookup.png) · [website](docs/screenshots/website.png) ·
[tools](docs/screenshots/tools.png) · [mobile overview](docs/screenshots/overview-mobile.png) ·
[mobile tools](docs/screenshots/tools-mobile.png)
