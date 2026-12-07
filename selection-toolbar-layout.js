(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.SelectionToolbarLayout = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const DESKTOP_GAP = 10;
    const MOBILE_BELOW_GAP = 18;
    const EDGE_PAD = 8;

    function clamp(val, min, max) {
        if (max < min) return min;
        return Math.max(min, Math.min(max, val));
    }

    /**
     * Computes viewport-safe fixed coordinates for #editorSelectionToolbar.
     * On desktop: prefers above selection, flips below when near top.
     * On mobile: renders below selection with safe offset to avoid native
     * Android/Chrome Cut/Copy/Translate popup above text, or docks cleanly
     * above the virtual keyboard using visualViewport metrics.
     */
    function computeSelectionToolbarPosition(params) {
        const rect = params.rect || { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
        const toolbar = params.toolbar || { width: 280, height: 42 };
        const vp = params.viewport || {};

        const vpWidth = Number(vp.width) > 0 ? Number(vp.width) : 390;
        const vpHeight = Number(vp.height) > 0 ? Number(vp.height) : 844;
        const vvTop = Number.isFinite(vp.vvTop) ? Number(vp.vvTop) : 0;
        const vvHeight = Number(vp.vvHeight) > 0 ? Number(vp.vvHeight) : vpHeight;
        const isMobile = Boolean(vp.isMobile);

        const tbWidth = Math.min(Math.max(1, Number(toolbar.width) || 280), Math.max(1, vpWidth - EDGE_PAD * 2));
        const tbHeight = Math.max(1, Number(toolbar.height) || 42);

        const visibleTop = Math.max(0, vvTop);
        const visibleBottom = Math.min(vpHeight, vvTop + vvHeight);
        const minSafeTop = visibleTop + EDGE_PAD;
        const maxSafeTop = Math.max(minSafeTop, visibleBottom - tbHeight - EDGE_PAD);

        // Center horizontally over the selection, clamped strictly inside viewport
        const rawLeft = rect.left + (rect.width / 2) - (tbWidth / 2);
        const left = Math.round(clamp(rawLeft, EDGE_PAD, vpWidth - tbWidth - EDGE_PAD));

        let top;
        let placement;

        if (!isMobile) {
            const aboveTop = rect.top - tbHeight - DESKTOP_GAP;
            if (aboveTop >= minSafeTop) {
                top = aboveTop;
                placement = 'above';
            } else {
                top = clamp(rect.bottom + DESKTOP_GAP, minSafeTop, maxSafeTop);
                placement = 'below';
            }
        } else {
            const keyboardOpen = vvHeight < vpHeight - 80;
            const belowTop = rect.bottom + MOBILE_BELOW_GAP;

            if (belowTop <= maxSafeTop) {
                top = belowTop;
                placement = 'below';
            } else if (keyboardOpen) {
                // Dock cleanly just above the virtual keyboard
                top = maxSafeTop;
                placement = 'docked-bottom';
            } else {
                // Near bottom edge on mobile without keyboard: dock cleanly at bottom
                // unless docking would directly obscure the text & OS menu and there is
                // ample room well above the ~64px native OS popup.
                const candidateDock = maxSafeTop;
                const overlapsSelection = candidateDock < rect.bottom + 4 && (candidateDock + tbHeight) > (rect.top - 64);
                const highAboveNativeMenu = rect.top - 74 - tbHeight;
                if (overlapsSelection && highAboveNativeMenu >= minSafeTop) {
                    top = highAboveNativeMenu;
                    placement = 'above-os-menu';
                } else {
                    top = candidateDock;
                    placement = 'docked-bottom';
                }
            }
        }

        top = Math.round(clamp(top, minSafeTop, maxSafeTop));
        const flipTranslateMenuUp = (top + tbHeight + 130) > visibleBottom;

        return {
            top,
            left,
            placement,
            flipTranslateMenuUp
        };
    }

    return {
        DESKTOP_GAP,
        MOBILE_BELOW_GAP,
        EDGE_PAD,
        computeSelectionToolbarPosition
    };
}));
