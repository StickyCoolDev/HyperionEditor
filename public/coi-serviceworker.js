/*! Hyperion Service Worker cleanup: single-threaded FFmpeg needs no COOP/COEP, so deregister any legacy COI worker cleanly for Google Sign-In popups */
if (typeof window === 'undefined') {
    self.addEventListener('install', () => {
        self.skipWaiting();
    });
    self.addEventListener('activate', (event) => {
        event.waitUntil(
            self.registration.unregister()
                .then(() => self.clients.claim())
                .catch(() => {})
        );
    });
    // Pass-through without injecting COOP/COEP headers
    self.addEventListener('fetch', () => {});
} else {
    (() => {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.getRegistrations().then((registrations) => {
                let removed = false;
                const promises = registrations.map((reg) => {
                    const url = (reg.active && reg.active.scriptURL) || (reg.waiting && reg.waiting.scriptURL) || (reg.installing && reg.installing.scriptURL) || '';
                    if (!url || url.includes('coi-service')) {
                        removed = true;
                        return reg.unregister();
                    }
                    return Promise.resolve(false);
                });
                Promise.all(promises).then(() => {
                    if ((removed || window.crossOriginIsolated) && !window.sessionStorage.getItem('hyperion_sw_cleared')) {
                        window.sessionStorage.setItem('hyperion_sw_cleared', '1');
                        window.location.reload();
                    }
                }).catch(() => {});
            }).catch(() => {});
        }
    })();
}
