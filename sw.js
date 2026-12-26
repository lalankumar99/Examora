/* =========================================================
   EXAMORA — Progressive Web App Service Worker (Upgraded)
   File: sw.js
   Version: 2.0.0
   ========================================================= */

const CACHE_VERSION = "examora-v2";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL = [
    "/",
    "/index.html",
    "/manifest.json",
    "/tests/tests.html",

    // Global & Component CSS
    "/css/style.css",
    "/css/progress.css",
    "/css/header.css",
    "/css/hero.css",
    "/css/category.css",
    "/css/test.css",
    "/css/footer.css",
    "/css/menu.css",
    "/css/exam-engine.css",

    // JavaScript
    "/js/progress.js",
    "/js/menu.js",
    "/js/app.js",
    "/js/certificate.js",
    "/js/exam-engine.js",

    // HTML Components
    "/components/header.html",
    "/components/hero.html",
    "/components/category.html",
    "/components/test.html",
    "/components/footer.html",
    "/components/menu.html",

    // Master Test Catalog
    "/data/test/catalog.json"
];

/* =========================
   INSTALL (RESILIENT)
========================= */
self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE).then((cache) =>
            Promise.allSettled(
                APP_SHELL.map((url) =>
                    cache.add(url).catch((err) => {
                        console.warn(`[Examora SW] Skipped caching ${url}:`, err);
                    })
                )
            )
        )
    );
    self.skipWaiting();
});

/* =========================
   ACTIVATE (PURGE OLD CACHES)
========================= */
self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) =>
            Promise.all(
                cacheNames
                    .filter((name) => name.startsWith("examora-") && !name.startsWith(CACHE_VERSION))
                    .map((name) => caches.delete(name))
            )
        )
    );
    self.clients.claim();
});

/* =========================
   FETCH (NETWORK-FIRST + OFFLINE FALLBACK)
========================= */
self.addEventListener("fetch", (event) => {
    const { request } = event;

    if (request.method !== "GET") return;
    if (!request.url.startsWith(self.location.origin)) return;

    event.respondWith(
        fetch(request)
            .then((response) => {
                if (response && response.status === 200 && response.type === "basic") {
                    const cloned = response.clone();
                    caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, cloned));
                }
                return response;
            })
            .catch(async () => {
                const cached = await caches.match(request, { ignoreSearch: true });
                if (cached) return cached;

                if (request.mode === "navigate") {
                    const fallback = await caches.match("/index.html");
                    if (fallback) return fallback;
                }

                return new Response("Offline — Internet connection check karein.", {
                    status: 503,
                    statusText: "Offline"
                });
            })
    );
});

/* =========================
   MESSAGE HANDLER
========================= */
self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});
