// https://nuxt.com/docs/api/configuration/nuxt-config
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { SCHEDULED_TASKS } from './server/schedule'
import { PDF_ASSET_BASE, PDF_ASSET_DIRS } from './shared/utils/pdfLayout'

// pdf.js fetches its image decoders (wasm), character maps, standard fonts and ICC profiles on
// demand; they are not in its bundle. They are published from the package itself, under its
// version (see nitro.publicAssets below and shared/utils/pdfLayout.ts pdfAssetUrls).
const pdfjsPackage = createRequire(import.meta.url).resolve('pdfjs-dist/package.json')
const pdfjsVersion = (createRequire(import.meta.url)('pdfjs-dist/package.json') as { version: string }).version

export default defineNuxtConfig({
  modules: [
    '@comark/vue',
    '@nuxt/eslint',
    '@nuxt/ui',
    '@nuxtjs/seo',
    '@vueuse/nuxt',
    'nitro-cloudflare-dev',
    'nuxt-security'
  ],

  $production: {
    security: {
      removeLoggers: { consoleType: ['log', 'debug'] }
    }
  },

  devtools: { enabled: true },

  css: ['~/assets/css/main.css'],

  site: {
    name: 'jim.klonow.ski',
    url: 'https://jim.klonow.ski'
  },

  // Every display preset but PAPER is dark — default (and fall back) to dark. app.vue sets the
  // preference from the active preset; stored in a cookie (not localStorage) so the server
  // renders the right class for a returning PAPER visitor instead of flashing dark controls.
  colorMode: {
    preference: 'dark',
    fallback: 'dark',
    storage: 'cookie'
  },

  ui: {

  },

  routeRules: {
    // '/': { prerender: true }
    // The calculator, vial inventory, and Apple Health import moved out of /journal — and
    // sharing out of /labs — into the TOOLS section (Aug 2026). Old bookmarks land on the new
    // homes; the naked section URL resolves to the calculator while there's no /tools hub page.
    '/journal/calculator': { redirect: { to: '/tools/calculator', statusCode: 301 } },
    // The supplements page became the protocol page (the protocol plan, P6, Oct 2026).
    '/journal/supplements': { redirect: { to: '/journal/protocol', statusCode: 301 } },
    '/journal/inventory': { redirect: { to: '/tools/inventory', statusCode: 301 } },
    '/journal/import': { redirect: { to: '/tools/import', statusCode: 301 } },
    '/labs/sharing': { redirect: { to: '/tools/sharing', statusCode: 301 } },
    '/tools': { redirect: { to: '/tools/calculator', statusCode: 302 } },
    // X-Robots-Tag: noindex + sitemap exclusion for the private sections (see `robots` below).
    '/labs/**': { robots: false },
    '/journal/**': { robots: false },
    '/tools/**': { robots: false },
    '/ask': { robots: false },
    '/share/**': { robots: false },
    // Rate limiting is off everywhere except the routes listed below (the '/**' rule disables
    // the module's default global limiter, which would otherwise write to KV on every request). Counters live in the RATE_LIMIT KV namespace so they survive Worker
    // isolate recycling; limits are per IP via cf-connecting-ip (set by Cloudflare, unspoofable).
    '/**': { security: { rateLimiter: false } },
    '/api/labs/auth': {
      security: {
        rateLimiter: {
          tokensPerInterval: 5,
          interval: 300000, // 5 attempts per 5 minutes
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    '/api/labs/upload-auth': {
      security: {
        rateLimiter: {
          tokensPerInterval: 5,
          interval: 900000, // 5 attempts per 15 minutes — the PIN is the smaller keyspace
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    '/api/auth/redeem': {
      security: {
        rateLimiter: {
          tokensPerInterval: 10,
          interval: 300000, // share-link redemption; tokens are 24 random bytes so this is belt-and-suspenders
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    '/api/ai/ask': {
      security: {
        rateLimiter: {
          tokensPerInterval: 20,
          interval: 300000, // owner-only chat, but each request spends Anthropic tokens — cap runaways
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    // The other token-spending routes (audit #42 item 30). All owner-only, so these are caps on a
    // runaway client or a leaked owner cookie, not on normal use: one meal-estimate call per batch
    // of 50 texts, one Opus call per PDF, one per summary, one per digest. The backfill is the
    // expensive one — one request can write many digests — hence the tightest cap.
    '/api/journal/meals/estimate': {
      security: { rateLimiter: { tokensPerInterval: 20, interval: 300000, ipHeader: 'cf-connecting-ip' } }
    },
    '/api/journal/vials/parse': {
      security: { rateLimiter: { tokensPerInterval: 20, interval: 300000, ipHeader: 'cf-connecting-ip' } }
    },
    '/api/journal/digest/generate': {
      security: { rateLimiter: { tokensPerInterval: 10, interval: 300000, ipHeader: 'cf-connecting-ip' } }
    },
    '/api/journal/digest/backfill': {
      security: { rateLimiter: { tokensPerInterval: 3, interval: 600000, ipHeader: 'cf-connecting-ip' } }
    },
    // (/api/labs/process-pdf gets its limiter below, on its existing body-size rule.)
    '/api/labs/generate-summary': {
      security: { rateLimiter: { tokensPerInterval: 10, interval: 300000, ipHeader: 'cf-connecting-ip' } }
    },
    '/api/dexa/generate-summary': {
      security: { rateLimiter: { tokensPerInterval: 10, interval: 300000, ipHeader: 'cf-connecting-ip' } }
    },
    '/demo': {
      security: {
        rateLimiter: {
          tokensPerInterval: 10,
          interval: 300000, // demo sessions are free to mint, but don't let one IP spray cookies
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    '/ticker/og.png': {
      security: {
        rateLimiter: {
          tokensPerInterval: 60,
          interval: 60000, // the public OG card is edge-cached for an hour (see server/routes/ticker/og.png.get.ts); this caps what one IP can make of the misses
          ipHeader: 'cf-connecting-ip'
        }
      }
    },
    // Body-size raises over the global 2 MB / 8 MB defaults (see security.requestSizeLimiter).
    '/api/journal/photos/upload': {
      security: {
        requestSizeLimiter: {
          maxRequestSizeInBytes: 25000000 // full-res phone photos arrive as a raw binary body, not multipart
        }
      }
    },
    '/api/labs/process-pdf': {
      security: {
        requestSizeLimiter: {
          maxUploadFileRequestInBytes: 20000000 // multipart lab-PDF uploads
        },
        // One Opus call per PDF (audit #42 item 30) — the same runaway cap as the other spenders.
        rateLimiter: { tokensPerInterval: 10, interval: 300000, ipHeader: 'cf-connecting-ip' }
      }
    },
    // A Health Auto Export delivery is as large as the samples it covers — per-minute points, and
    // a workout's GPS route when the app is set to send one — not one figure per day: an evening
    // delivery passed 2 MB and was refused here with a bare 413, while the next morning's
    // smaller run went through (2026-12-07). The limiter only
    // reads Content-Length, and the route reads no body until the bearer token has matched, so
    // the raise is the owner's to use alone. The route still refuses a delivery of too many DAYS
    // itself, in words (MAX_DELIVERY_STATEMENTS).
    '/api/journal/health-webhook': {
      security: {
        requestSizeLimiter: {
          maxRequestSizeInBytes: 10000000
        }
      }
    }
  },

  // The dev server's hostname and TLS files come from the environment (.env, see .env.example):
  // which machine this runs on, and under what name, is not this public file's to say (audit
  // #44 item 58). With none set, `pnpm dev` is plain http on localhost.
  devServer: {
    ...(process.env.DEV_HOST ? { host: process.env.DEV_HOST } : {}),
    port: 3000,
    ...(process.env.DEV_TLS_CERT && process.env.DEV_TLS_KEY
      ? { https: { cert: process.env.DEV_TLS_CERT, key: process.env.DEV_TLS_KEY } }
      : {})
  },

  experimental: {
    nitroAutoImports: true
  },

  // Kept equal to wrangler.jsonc's compatibility_date — two runtimes, one behavior vintage.
  compatibilityDate: '2026-10-01',

  nitro: {
    preset: 'cloudflare_module',
    cloudflare: {
      deployConfig: true,
      nodeCompat: true
    },
    // NOT compressPublicAssets: it writes .gz/.br twins of every public file (278 of them) that
    // Workers static assets never serve — Cloudflare compresses at the edge on its own.
    experimental: { tasks: true },
    // The in-app PDF viewer's on-demand files: same origin (the CSP allows no other), static, and
    // safe to cache for good because the path carries the pdf.js version.
    publicAssets: PDF_ASSET_DIRS.map(dir => ({
      dir: join(dirname(pdfjsPackage), dir),
      baseURL: `${PDF_ASSET_BASE}/${pdfjsVersion}/${dir}`,
      maxAge: 60 * 60 * 24 * 365
    })),
    // Must match wrangler.jsonc triggers.crons — see server/schedule.ts.
    scheduledTasks: SCHEDULED_TASKS
  },

  vite: {
    optimizeDeps: {
      include: [
        'exifr',
        'three',
        'three/examples/jsm/loaders/GLTFLoader.js'
      ]
    },
    server: {
      allowedHosts: true
    }
  },

  aiReady: false,

  // Charts are Nuxt UI's Chart (TanStack Charts) behind app/components/AreaChart.vue and
  // BarChart.vue since 2026-10-19; echarts and nuxt-echarts left with that change.

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: 'stroustrup'
      }
    }
  },

  fonts: {
    // NOTE: a global `provider` deletes all other providers (including `local`),
    // which breaks per-family provider overrides — set provider per family instead
    // provider: 'fontsource',
    families: [
      {
        name: 'Departure Mono',
        provider: 'local',
        weights: [400],
        styles: ['normal']
      },
      {
        name: 'JetBrains Mono',
        provider: 'fontsource',
        weights: [400, 500, 700],
        styles: ['normal'],
        subsets: ['latin']
      },
      // The DISPLAY picker's alternate faces (shared/utils/displayFonts.ts), self-hosted like
      // JetBrains Mono. `preload: false` matters: @nuxt/fonts preloads every face it finds in the
      // entry CSS on every page's <head> by default, and a visitor only ever uses one of these.
      // (The default keeps its preload for the first paint; tests/theme.test.mjs checks the flag.)
      ...['IBM Plex Mono', 'Fira Code', 'Source Code Pro', 'Geist Mono'].map(name => ({
        name,
        provider: 'fontsource' as const,
        weights: [400, 500, 700],
        styles: ['normal' as const],
        subsets: ['latin'],
        preload: false
      }))
    ]
  },

  icon: {
    // The site mark (jck:logo). Files in this directory become `i-jck-<filename>`.
    customCollections: [
      { prefix: 'jck', dir: './app/assets/icons' }
    ],
    // Every icon the scanner finds is compiled into the app bundle, and nothing is fetched at
    // runtime. `serverBundle` defaults to 'auto', which resolves to 'remote' on the cloudflare
    // preset — under that default any icon the client scan missed was fetched from
    // api.iconify.design during SSR, which is both a third-party request on a site that claims
    // to self-host everything and a render that fails when that host is unreachable.
    clientBundle: { scan: true, includeCustomCollections: true },
    serverBundle: false,
    fallbackToApi: false
  },

  // Static og.png in /public instead of runtime generation — the takumi WASM renderer
  // alone was 1.6 MiB gzipped, for one site-wide image that never changes.
  ogImage: {
    enabled: false
  },

  // Everything behind auth (isProtectedPage in shared/utils/access.ts) plus share links and /demo
  // — crawlers only ever get login redirects there, and a crawled /demo mints a session. /api is
  // deliberately absent: the module warns that blocking it can break Google's render of pages
  // that fetch client-side, and it's JSON-only anyway. Plain prefixes rather than
  // disallowNonIndexableRoutes: that option emits '/labs/*', which doesn't cover the bare '/labs'.
  // The robots: false route rules above add the noindex header and keep these pages out of the
  // sitemap; this list is only the robots.txt half.
  // /labs/login is allowed back in (Allow is emitted before Disallow, and it's the longer match,
  // so both rule conventions agree): a signed-out /ticker redirects there carrying the pet's
  // Open Graph card, and the previewers that do honour robots.txt (X's Twitterbot, LinkedIn)
  // would otherwise refuse to read it. Slack's doesn't read robots.txt at all
  // (api.slack.com/robots) — its blank unfurls were Cloudflare Bot Fight Mode challenging
  // Slackbot's AWS IPs, which is why that setting is off for the zone. The page is still noindex
  // (header + meta), which a crawler can only obey on a page it may fetch.
  // The '*' group carries the AI-usage preferences (the top-level allow/disallow merge into it).
  // They state what Cloudflare's "Block AI bots" rule already enforces at the edge: search
  // indexing yes, training and live AI-answer fetching no. Advisory only — the edge rule is the teeth.
  robots: {
    allow: ['/labs/login'],
    disallow: ['/labs', '/journal', '/tools', '/ask', '/share', '/demo'],
    groups: [
      {
        userAgent: '*',
        contentUsage: { 'train-ai': 'n', 'search': 'y' },
        contentSignal: { 'search': 'yes', 'ai-train': 'no', 'ai-input': 'no' }
      }
    ]
  },

  // Deliberately OFF: xssValidator (regex input filter would false-positive on freeform journal
  // text; Vue escaping + CSP cover XSS), corsHandler (same-origin API — sending no CORS headers
  // is already the most restrictive state, and the Bearer-token Shortcuts flow is non-browser),
  // allowedMethodsRestricter (nitro's .get.ts/.post.ts file routing already refuses wrong methods —
  // h3 1.x matches the method literally, so a POST or HEAD at a .get.ts route falls through to the
  // page renderer's 404; routes that must answer HEAD get a .head.ts twin, see ticker/og.png).
  // The KV storage driver must be declared on the global rateLimiter object — it's the only place
  // the module reads it from — which is why global limiting is disabled via the '/**' route rule
  // above rather than here.
  security: {
    headers: {
      contentSecurityPolicy: {
        // The module REPLACES arrays rather than merging, so 'self'/data: must be restated.
        // blob: is for photo-upload previews (URL.createObjectURL in photos.vue / [date].vue).
        'img-src': ['\'self\'', 'data:', 'blob:'],
        // Everything on this site is self-hosted, so say so: the module's defaults leave `https:`
        // in several source lists, which would let injected markup pull from anywhere. default-src
        // also catches directives not spelled out here (media, frames, workers).
        'default-src': ['\'self\''],
        'connect-src': ['\'self\''],
        // The module's own default, restated to add 'wasm-unsafe-eval': the barcode scanner
        // (app/utils/barcodeScan.ts, audit #43 item 81) compiles a WebAssembly decoder served
        // from this origin. That keyword permits WebAssembly compilation only — not eval() or
        // new Function() — and the wasm file itself must still come from 'self' (connect-src).
        'script-src': ['\'self\'', 'https:', '\'unsafe-inline\'', '\'strict-dynamic\'', '\'nonce-{{nonce}}\'', '\'wasm-unsafe-eval\''],
        // Spelled out for the in-app PDF viewer's pdf.js worker (app/utils/pdfRender.ts): without
        // it a worker falls back to script-src, where 'strict-dynamic' switches 'self' off.
        'worker-src': ['\'self\''],
        'font-src': ['\'self\''],
        // The default here was `'self' https: 'unsafe-inline'`: any https origin could serve a
        // stylesheet to injected markup (CSS exfiltration tricks). 'unsafe-inline' stays for Vue's
        // dynamic `style` attributes and the per-component styles; the origin list is just us.
        'style-src': ['\'self\'', '\'unsafe-inline\'']
      }
    },
    rateLimiter: {
      driver: { name: 'cloudflareKVBinding', options: { binding: 'RATE_LIMIT' } }
    },
    // 2 MB standard bodies / 8 MB multipart (the module defaults, restated because `true` isn't
    // a valid value). Raised per-route above for the raw-binary photo upload, the lab-PDF upload
    // and the Apple Health webhook.
    requestSizeLimiter: {
      maxRequestSizeInBytes: 2000000,
      maxUploadFileRequestInBytes: 8000000,
      throwError: true
    },
    xssValidator: false,
    corsHandler: false,
    allowedMethodsRestricter: false,
    nonce: true,
    sri: true,
    // Enabled for prod builds only via the $production block (top of config). `true` is a no-op on
    // Vite 8 (it sets esbuild `drop`, which oxc transforms ignore — build prints a WARN), so the
    // object form (unplugin-remove) is required — and that form has no dev-mode guard in the
    // module, hence the env split. console.warn/error and all nitro-built server/api logging
    // survive, so `wrangler tail` stays useful.
    removeLoggers: false,
    hidePoweredBy: true
  },

  skewProtection: false
})
