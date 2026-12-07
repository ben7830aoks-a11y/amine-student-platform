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

    return {
        computeShareModalViewportLayout,
        parseShareTags,
        sanitizeShareHttpsUrl
    };
}));
