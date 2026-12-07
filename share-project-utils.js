(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ShareProjectUtils = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    /**
     * Computes viewport-safe dimensions for #shareProjectModal and .sp-modal-box
     * so the scrollable form body and bottom Publish/Cancel footer stay visible
     * even when mobile virtual keyboards reduce visualViewport height.
     */
    function computeShareModalViewportLayout(params) {
        const p = params || {};
        const innerHeight = Number(p.innerHeight) > 0 ? Number(p.innerHeight) : 844;
        const vvHeight = Number(p.vvHeight) > 0 ? Number(p.vvHeight) : innerHeight;
        const vvOffsetTop = Number.isFinite(Number(p.vvOffsetTop)) ? Math.max(0, Number(p.vvOffsetTop)) : 0;
        const paddingY = Number.isFinite(Number(p.paddingY)) ? Math.max(0, Number(p.paddingY)) : 24;
        const capHeight = Number(p.capHeight) > 0 ? Number(p.capHeight) : 780;

        const overlayTop = Math.round(vvOffsetTop);
        const overlayHeight = Math.max(240, Math.round(vvHeight));
        const availableBoxHeight = Math.max(220, overlayHeight - paddingY);
        const modalMaxHeight = Math.min(capHeight, availableBoxHeight);
        const isKeyboardOpen = vvHeight < innerHeight - 80;

        return {
            overlayTop,
            overlayHeight,
            modalMaxHeight,
            isKeyboardOpen
        };
    }

    /**
     * Normalizes comma / Arabic-comma separated tags into a clean deduplicated list.
     */
    function parseShareTags(rawTags, maxTags) {
        const limit = Number(maxTags) > 0 ? Number(maxTags) : 6;
        const source = Array.isArray(rawTags)
            ? rawTags
            : String(rawTags || '').split(/[,،]+/);
        const clean = [];
        for (let i = 0; i < source.length; i++) {
            const normalized = String(source[i] || '')
                .replace(/[\[\]\r\n]+/g, ' ')
                .trim()
                .replace(/^#+/, '')
                .trim()
                .slice(0, 24);
            if (normalized && clean.indexOf(normalized) === -1) {
                clean.push(normalized);
                if (clean.length >= limit) break;
            }
        }
        return clean;
    }

    /**
     * Validates an HTTPS URL cleanly for preview/repository links and remote image URLs.
     */
    function sanitizeShareHttpsUrl(rawUrl) {
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed) return '';
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'https:') return parsed.href;
        } catch (_) {}
        return '';
    }

    const VIDEO_ID_RE = /^vid_[a-zA-Z0-9_-]{8,40}$/;
    const MAX_LOCAL_VIDEO_BYTES = Math.floor(2.2 * 1024 * 1024);

    /**
     * Validates persistent video URLs (/api/videos/..., https://..., or optional data:video/*;base64,...)
     * and strictly rejects temporary blob: URLs that break across reloads or devices.
     */
    function sanitizeShareVideoUrl(rawUrl, options) {
        const opts = options || {};
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed) return '';
        if (/^blob:/i.test(trimmed)) return '';
        if (/^\/api\/videos\/[a-zA-Z0-9_-]{8,40}$/.test(trimmed)) {
            return trimmed;
        }
        if (opts.allowDataUrl && /^data:video\/(webm|mp4|ogg)(?:;[a-z0-9.+-]+=[^;,]+)*;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
            return trimmed;
        }
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'https:') return parsed.href;
            if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') && /^\/api\/videos\/[a-zA-Z0-9_-]{8,40}$/.test(parsed.pathname)) {
                return parsed.href;
            }
        } catch (_) {}
        return '';
    }

    function normalizeVideoMime(rawMime) {
        const base = String(rawMime || '').toLowerCase().split(';')[0].trim();
        if (base === 'video/mp4' || base === 'video/ogg' || base === 'video/webm') {
            return base;
        }
        return 'video/webm';
    }

    /**
     * Normalizes a video attachment descriptor and strips invalid or temporary blob: sources.
     */
    function normalizeShareVideoMeta(rawVideo, options) {
        if (!rawVideo) return null;
        const opts = options || {};
        const allowDataUrl = Boolean(opts.allowDataUrl);
        const resolveById = typeof opts.resolveById === 'function'
            ? opts.resolveById
            : function (id) { return '/api/videos/' + id; };

        if (typeof rawVideo === 'string') {
            const trimmed = rawVideo.trim();
            if (VIDEO_ID_RE.test(trimmed)) {
                return {
                    kind: 'id',
                    id: trimmed,
                    src: resolveById(trimmed),
                    mime: 'video/webm'
                };
            }
            const safeUrl = sanitizeShareVideoUrl(trimmed, { allowDataUrl: allowDataUrl });
            if (!safeUrl) return null;
            return {
                kind: /^data:/i.test(safeUrl) ? 'data' : 'url',
                id: '',
                src: safeUrl,
                mime: 'video/webm'
            };
        }

        if (typeof rawVideo !== 'object') return null;
        const rawId = String(rawVideo.id || rawVideo.videoId || '').trim();
        const mime = normalizeVideoMime(rawVideo.mime || rawVideo.videoMime);
        if (VIDEO_ID_RE.test(rawId)) {
            const safeGiven = sanitizeShareVideoUrl(rawVideo.src || rawVideo.url || '', { allowDataUrl: false });
            return {
                kind: 'id',
                id: rawId,
                src: safeGiven || resolveById(rawId),
                mime: mime
            };
        }

        const safeUrl = sanitizeShareVideoUrl(rawVideo.src || rawVideo.url || rawVideo.videoUrl || '', { allowDataUrl: allowDataUrl });
        if (!safeUrl) return null;

        return {
            kind: /^data:/i.test(safeUrl) ? 'data' : 'url',
            id: '',
            src: safeUrl,
            mime: mime
        };
    }

    function canPersistVideoDataUrlLocally(byteSize, maxLocalBytes) {
        const limit = Number(maxLocalBytes) > 0 ? Number(maxLocalBytes) : MAX_LOCAL_VIDEO_BYTES;
        const size = Number(byteSize);
        return Number.isFinite(size) && size > 0 && size <= limit;
    }

    function buildVideoShareMetaLines(videoMeta) {
        const normalized = normalizeShareVideoMeta(videoMeta, { allowDataUrl: false });
        if (!normalized) return [];
        const lines = [];
        if (normalized.kind === 'id' && normalized.id) {
            lines.push('[pvideo:' + normalized.id + ']');
        } else if (normalized.src) {
            lines.push('[pvideourl:' + normalized.src + ']');
        }
        if (normalized.mime) {
            lines.push('[pvideomime:' + normalized.mime + ']');
        }
        return lines;
    }

    return {
        MAX_LOCAL_VIDEO_BYTES,
        computeShareModalViewportLayout,
        parseShareTags,
        sanitizeShareHttpsUrl,
        sanitizeShareVideoUrl,
        normalizeShareVideoMeta,
        canPersistVideoDataUrlLocally,
        buildVideoShareMetaLines
    };
}));
