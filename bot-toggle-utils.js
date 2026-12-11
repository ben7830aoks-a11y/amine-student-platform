/* ==========================================================================
   bot-toggle-utils.js
   Pure, API-independent state & geometry helpers for the floating AI assistant
   show/hide and drawer toggle controls. Exposed as window.BotToggleUtils and
   CommonJS module.exports for Node unit testing.
   ========================================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.BotToggleUtils = api;
    }
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function safeReadStorage(storage, key, fallback = null) {
        try {
            if (!storage || typeof storage.getItem !== 'function') return fallback;
            const val = storage.getItem(key);
            return val === null || val === undefined ? fallback : val;
        } catch (_) {
            return fallback;
        }
    }

    function safeWriteStorage(storage, key, value) {
        try {
            if (!storage || typeof storage.setItem !== 'function') return false;
            storage.setItem(key, String(value));
            return true;
        } catch (_) {
            return false;
        }
    }

    function safeParseJson(raw, fallback = null) {
        if (!raw || typeof raw !== 'string') return fallback;
        try {
            return JSON.parse(raw);
        } catch (_) {
            return fallback;
        }
    }

    function resolveNextDrawerState(isCurrentlyHidden, forceState = null) {
        if (typeof forceState === 'boolean') return forceState;
        return Boolean(isCurrentlyHidden);
    }

    function resolveNextVisibilityState(currentlyHidden, forceHidden = null) {
        if (typeof forceHidden === 'boolean') return forceHidden;
        return !Boolean(currentlyHidden);
    }

    function shouldIgnoreClickAfterDrag(dragMoved, lastDragEndAt, now = Date.now(), suppressMs = 350) {
        if (dragMoved) return true;
        if (!lastDragEndAt || typeof lastDragEndAt !== 'number') return false;
        return (now - lastDragEndAt) >= 0 && (now - lastDragEndAt) < suppressMs;
    }

    function computeSafePosition(pos, viewport, wrapperSize, margin = 8, bottomInset = null) {
        if (!pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return null;
        if (Number.isNaN(pos.left) || Number.isNaN(pos.top)) return null;
        const vw = Math.max(200, Number(viewport && viewport.width) || 1024);
        const vh = Math.max(200, Number(viewport && viewport.height) || 768);
        const ww = Math.max(40, Number(wrapperSize && wrapperSize.width) || 80);
        const wh = Math.max(40, Number(wrapperSize && wrapperSize.height) || 80);
        const safeBottom = typeof bottomInset === 'number' && !Number.isNaN(bottomInset) ? Math.max(margin, bottomInset) : margin;
        const maxLeft = Math.max(margin, vw - ww - margin);
        const maxTop = Math.max(margin, vh - wh - safeBottom);
        return {
            left: Math.round(Math.min(maxLeft, Math.max(margin, pos.left))),
            top: Math.round(Math.min(maxTop, Math.max(margin, pos.top)))
        };
    }

    function computeDrawerAnchorRect(fabRect, drawerSize, viewport, gap = 10, margin = 10) {
        const vw = Math.max(240, Number(viewport && viewport.width) || 1024);
        const vh = Math.max(240, Number(viewport && viewport.height) || 768);
        const rawW = Number(drawerSize && drawerSize.width) || 330;
        const rawH = Number(drawerSize && drawerSize.height) || 380;
        const width = Math.round(Math.min(rawW, vw - margin * 2));
        const fab = fabRect || { left: margin, right: margin + 60, top: vh - 90, bottom: vh - 24, width: 60, height: 60 };
        const spaceAbove = Math.max(0, fab.top - margin - gap);
        const spaceBelow = Math.max(0, vh - fab.bottom - margin - gap);
        const placeAbove = spaceAbove >= Math.min(rawH, 260) || spaceAbove >= spaceBelow;

        let top;
        let maxHeight;
        if (placeAbove) {
            maxHeight = Math.round(Math.max(160, Math.min(rawH, spaceAbove)));
            top = Math.round(Math.max(margin, fab.top - gap - maxHeight));
        } else {
            maxHeight = Math.round(Math.max(160, Math.min(rawH, spaceBelow)));
            top = Math.round(Math.min(vh - margin - maxHeight, fab.bottom + gap));
        }

        const fabCenterX = fab.left + (fab.width || (fab.right - fab.left)) / 2;
        const preferredLeft = fabCenterX > vw / 2 ? fab.right - width : fab.left;
        const left = Math.round(Math.min(Math.max(margin, vw - width - margin), Math.max(margin, preferredLeft)));

        return { left, top, width, maxHeight };
    }

    function formatRobotToggleLabels(isBotHidden) {
        const hidden = Boolean(isBotHidden);
        return {
            navLabel: hidden ? '🤖 إظهار الروبوت' : '🤖 إخفاء الروبوت',
            profileLabel: hidden ? '🤖 إظهار المعلم المراقب' : '🤖 إخفاء المعلم المراقب',
            showBtnAriaExpanded: hidden ? 'false' : 'true',
            showBtnVisible: hidden
        };
    }

    return {
        safeReadStorage,
        safeWriteStorage,
        safeParseJson,
        resolveNextDrawerState,
        resolveNextVisibilityState,
        shouldIgnoreClickAfterDrag,
        computeSafePosition,
        computeDrawerAnchorRect,
        formatRobotToggleLabels
    };
});
