/*! coi-serviceworker v0.1.7 - Guido Zuidhof, licensed under MIT (patched for cross-origin bypass) */
const isChromium = typeof navigator !== 'undefined' && /Chrome/.test(navigator.userAgent);
let coepCredentialless = isChromium;
if (typeof window === 'undefined') {
    self.addEventListener("install", () => self.skipWaiting());
    self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

    self.addEventListener("message", (ev) => {
        if (!ev.data) {
            return;
        } else if (ev.data.type === "deregister") {
            self.registration.unregister().then(() => {
                return self.clients.matchAll();
            }).then(clients => {
                clients.forEach((client) => client.navigate(client.url));
            });
        }
    });

    self.addEventListener("fetch", function (event) {
        const r = event.request;
        if (r.cache === "only-if-cached" && r.mode !== "same-origin") {
            return;
        }

        // Only inject COOP/COEP headers on same-origin http(s) responses.
        // Bypass cross-origin requests (Cohere, WhisperX, Gemini, LRCLIB, CDNs, etc.)
        // so the browser handles CORS and Local Network Access natively.
        let url;
        try {
            url = new URL(r.url);
        } catch {
            return;
        }
        if (
            (url.protocol !== "http:" && url.protocol !== "https:") ||
            url.origin !== self.location.origin
        ) {
            return;
        }

        const coep = coepCredentialless ? "credentialless" : "require-corp";

        event.respondWith(
            fetch(r).then((response) => {
                if (response.status === 0) {
                    return response;
                }

                const newHeaders = new Headers(response.headers);
                newHeaders.set("Cross-Origin-Embedder-Policy", coep);
                newHeaders.set("Cross-Origin-Opener-Policy", "same-origin");

                return new Response(response.body, {
                    status: response.status,
                    statusText: response.statusText,
                    headers: newHeaders,
                });
            })
        );
    });

} else {
    // Adapter for client code
    const scriptSrc = (window.document.currentScript && window.document.currentScript.src) || "./coi-serviceworker.js";

    const getReloaded = () => {
        try {
            return window.sessionStorage.getItem("coiReloaded");
        } catch {
            return null;
        }
    };

    const setReloaded = () => {
        try {
            window.sessionStorage.setItem("coiReloaded", "true");
        } catch {
            // Ignore storage errors (privacy mode)
        }
    };

    const clearReloaded = () => {
        try {
            window.sessionStorage.removeItem("coiReloaded");
        } catch {
            // Ignore storage errors (privacy mode)
        }
    };

    (async function () {
        if (window.crossOriginIsolated) {
            clearReloaded();
            console.log("Integrity check: crossOriginIsolated is true. COI active.");
            return;
        }

        if (!window.isSecureContext) {
            console.warn("COI Service Worker requires a secure context (HTTPS or localhost).");
            return;
        }

        // Guard against infinite loops
        if (getReloaded()) {
            console.warn("COI Service Worker reloaded but privacy headers are still missing. GitHub Pages or browser restrictions might be interfering with SharedArrayBuffer.");
            // We do NOT return here effectively, we let it try to register again just in case,
            // but we stop the RELOAD loop below.
        }

        const n = navigator;
        if (n.serviceWorker) {
            try {
                // Ensure we register with the correct relative path and bypass stale HTTP cache
                const registration = await n.serviceWorker.register(scriptSrc, { updateViaCache: "none" });
                console.log("COI SW Registered");

                const reloadOnce = (reason) => {
                    if (!window.crossOriginIsolated && !getReloaded()) {
                        setReloaded();
                        console.log(reason);
                        window.location.reload();
                    }
                };

                // If active (even if clients.claim() already set controller), reload once so this document gets COOP/COEP headers.
                if (registration.active && !registration.installing && !window.crossOriginIsolated) {
                    console.log("COI SW Active, checking reload guard...");
                    reloadOnce("Reloading to activate COI...");
                }

                registration.addEventListener("updatefound", () => {
                    const worker = registration.installing;
                    if (!worker) return;
                    worker.addEventListener("statechange", () => {
                        if (worker.state === "activated" && !window.crossOriginIsolated) {
                            reloadOnce("COI SW Activated, reloading...");
                        }
                    });
                });

            } catch (err) {
                console.error("COI SW Register Failed", err);
            }
        }
    })();
}
