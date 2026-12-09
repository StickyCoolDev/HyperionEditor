(function () {
    if (window.HyperionErrorTracker) return;

    const MAX_QUEUE = 25;
    const MAX_EVENTS_PER_SESSION = 25;
    const DEDUPE_WINDOW_MS = 30000;
    const FLUSH_INTERVAL_MS = 400;
    const MAX_FLUSH_ATTEMPTS = 40;

    const eventQueue = [];
    const recentSignatures = new Map();
    let sentCount = 0;
    let flushTimer = null;
    let flushAttempts = 0;

    function sanitizeString(value, maxLen) {
        if (value === undefined || value === null) return '';
        let str = String(value)
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        // Redact email addresses, bearer tokens, and query strings with potential secrets
        str = str
            .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]')
            .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [token]')
            .replace(/([?&](?:token|key|apiKey|auth|secret|code|password)=)[^&\s]+/gi, '$1[redacted]');

        if (str.length > maxLen) {
            str = str.slice(0, maxLen - 3) + '...';
        }
        return str;
    }

    function sanitizeSource(rawSource) {
        if (!rawSource) return '';
        try {
            const url = new URL(String(rawSource), window.location.origin);
            if (url.origin === window.location.origin) {
                return sanitizeString(url.pathname, 120);
            }
            return sanitizeString(`${url.hostname}${url.pathname}`, 120);
        } catch (_e) {
            return sanitizeString(String(rawSource).split('?')[0], 120);
        }
    }

    function formatStackSnippet(stack) {
        if (!stack || typeof stack !== 'string') return '';
        const lines = stack
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('Error'))
            .slice(0, 2)
            .map((l) => l.replace(/https?:\/\/[^/\s]+/g, ''));
        return sanitizeString(lines.join(' | '), 220);
    }

    function isIgnoredNoise(message, source) {
        const msg = String(message || '').toLowerCase();
        const src = String(source || '').toLowerCase();

        if (!msg && !src) return true;
        if (src.includes('cloud.umami.is') || src.includes('umami')) return true;
        if (
            src.startsWith('chrome-extension://') ||
            src.startsWith('moz-extension://') ||
            src.startsWith('safari-extension://') ||
            src.startsWith('safari-web-extension://')
        ) {
            return true;
        }
        if (msg.includes('resizeobserver loop')) return true;
        if (msg === 'script error.' && !src) return true;
        return false;
    }

    function extractErrorFields(errorOrMessage) {
        if (errorOrMessage instanceof Error) {
            return {
                name: sanitizeString(errorOrMessage.name || 'Error', 60),
                message: sanitizeString(errorOrMessage.message || errorOrMessage.name || 'Unknown error', 200),
                stack: formatStackSnippet(errorOrMessage.stack || '')
            };
        }
        if (errorOrMessage && typeof errorOrMessage === 'object') {
            const obj = errorOrMessage;
            const rawMsg = obj.message || obj.error || obj.reason || obj.code || '';
            let serialized = rawMsg;
            if (!serialized) {
                try {
                    serialized = JSON.stringify(obj);
                } catch (_e) {
                    serialized = String(obj);
                }
            }
            return {
                name: sanitizeString(obj.name || obj.code || 'Error', 60),
                message: sanitizeString(serialized || 'Unknown error', 200),
                stack: formatStackSnippet(typeof obj.stack === 'string' ? obj.stack : '')
            };
        }
        return {
            name: 'Error',
            message: sanitizeString(errorOrMessage || 'Unknown error', 200),
            stack: ''
        };
    }

    function formatDetail(meta) {
        if (!meta || typeof meta !== 'object') return '';
        const parts = [];
        for (const key of Object.keys(meta)) {
            if (key === 'source' || key === 'line' || key === 'col') continue;
            const val = meta[key];
            if (val === undefined || val === null || val === '') continue;
            parts.push(`${key}=${sanitizeString(val, 60)}`);
        }
        return sanitizeString(parts.join(' '), 160);
    }

    function isUmamiReady() {
        return Boolean(window.umami && typeof window.umami.track === 'function');
    }

    function sendToUmami(payload) {
        try {
            if (!isUmamiReady()) return false;
            const res = window.umami.track('app_error', payload);
            if (res && typeof res.catch === 'function') {
                res.catch(() => {});
            }
            return true;
        } catch (_e) {
            return false;
        }
    }

    function flush() {
        if (eventQueue.length === 0) {
            if (flushTimer) {
                clearInterval(flushTimer);
                flushTimer = null;
            }
            return;
        }
        if (!isUmamiReady()) return;

        while (eventQueue.length > 0 && sentCount < MAX_EVENTS_PER_SESSION) {
            const payload = eventQueue.shift();
            if (sendToUmami(payload)) {
                sentCount++;
            } else {
                eventQueue.unshift(payload);
                break;
            }
        }

        if (eventQueue.length === 0 && flushTimer) {
            clearInterval(flushTimer);
            flushTimer = null;
        }
    }

    function scheduleFlush() {
        if (flushTimer || eventQueue.length === 0) return;
        flushAttempts = 0;
        flushTimer = setInterval(() => {
            flushAttempts++;
            if (isUmamiReady()) {
                flush();
            } else if (flushAttempts >= MAX_FLUSH_ATTEMPTS) {
                clearInterval(flushTimer);
                flushTimer = null;
            }
        }, FLUSH_INTERVAL_MS);
    }

    function trackError(category, errorOrMessage, meta) {
        try {
            if (sentCount + eventQueue.length >= MAX_EVENTS_PER_SESSION) return;

            const safeCategory = sanitizeString(category || 'runtime_error', 50) || 'runtime_error';
            const extracted = extractErrorFields(errorOrMessage);
            const rawSource = meta && meta.source ? meta.source : '';
            const safeSource = sanitizeSource(rawSource);

            if (isIgnoredNoise(extracted.message, rawSource || safeSource)) return;

            const now = Date.now();
            const sig = `${safeCategory}|${extracted.message}|${safeSource}`;
            const prevTs = recentSignatures.get(sig);
            if (prevTs && now - prevTs < DEDUPE_WINDOW_MS) return;
            recentSignatures.set(sig, now);

            if (recentSignatures.size > 100) {
                const oldestKey = recentSignatures.keys().next().value;
                recentSignatures.delete(oldestKey);
            }

            const payload = {
                category: safeCategory,
                name: extracted.name,
                message: extracted.message,
                page: sanitizeString(window.location.pathname || '/', 80)
            };

            if (safeSource) payload.source = safeSource;
            if (meta && typeof meta.line === 'number' && meta.line > 0) payload.line = meta.line;
            if (meta && typeof meta.col === 'number' && meta.col > 0) payload.col = meta.col;
            if (extracted.stack) payload.stack = extracted.stack;

            const detail = formatDetail(meta);
            if (detail) payload.detail = detail;

            if (isUmamiReady()) {
                flush();
                if (sentCount < MAX_EVENTS_PER_SESSION && sendToUmami(payload)) {
                    sentCount++;
                }
            } else if (eventQueue.length < MAX_QUEUE) {
                eventQueue.push(payload);
                scheduleFlush();
            }
        } catch (_err) {
            // Error tracking must never throw
        }
    }

    // Capture uncaught runtime errors and static resource loading failures
    window.addEventListener(
        'error',
        (event) => {
            try {
                if (event && typeof ErrorEvent !== 'undefined' && event instanceof ErrorEvent) {
                    const errObj = event.error || event.message || 'Uncaught runtime error';
                    trackError('runtime_error', errObj, {
                        source: event.filename || '',
                        line: event.lineno || 0,
                        col: event.colno || 0
                    });
                    return;
                }

                // Resource load error (capture phase)
                const target = event && event.target;
                if (!target || target === window || !(target instanceof HTMLElement)) return;

                const tag = (target.tagName || '').toLowerCase();
                if (!['script', 'link', 'img', 'video', 'audio'].includes(tag)) return;

                const rawUrl = target.src || target.href || '';
                if (!rawUrl || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return;

                trackError('resource_error', `Failed to load <${tag}> resource`, {
                    source: rawUrl,
                    tag
                });
            } catch (_e) {
                // Ignore
            }
        },
        true
    );

    // Capture unhandled Promise rejections
    window.addEventListener('unhandledrejection', (event) => {
        try {
            const reason = event ? event.reason : 'Unhandled promise rejection';
            trackError('unhandled_rejection', reason, {});
        } catch (_e) {
            // Ignore
        }
    });

    function bindUmamiScriptListener() {
        try {
            const umamiScript = document.querySelector('script[src*="umami"]');
            if (umamiScript && !umamiScript.dataset.errTrackerBound) {
                umamiScript.dataset.errTrackerBound = '1';
                umamiScript.addEventListener('load', flush);
            }
        } catch (_e) {}
    }

    bindUmamiScriptListener();
    window.addEventListener('DOMContentLoaded', () => {
        bindUmamiScriptListener();
        flush();
    });
    window.addEventListener('load', flush);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
    });

    window.HyperionErrorTracker = {
        trackError,
        flush
    };
})();
