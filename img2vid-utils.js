(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.Img2VidUtils = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const DEFAULT_EMPTY_AUDIO_LABEL = 'لم يتم اختيار ملف صوتي';

    function formatAudioSelectionLabel(fileName, maxLen) {
        const limit = Number(maxLen) > 10 ? Number(maxLen) : 42;
        const clean = String(fileName || '').trim();
        if (!clean) return DEFAULT_EMPTY_AUDIO_LABEL;
        if (clean.length <= limit) return clean;
        const dotIdx = clean.lastIndexOf('.');
        if (dotIdx > 0 && clean.length - dotIdx <= 6) {
            const ext = clean.slice(dotIdx);
            const headLen = Math.max(6, limit - ext.length - 1);
            return clean.slice(0, headLen) + '…' + ext;
        }
        return clean.slice(0, limit - 1) + '…';
    }

    function clampDuration(val, fallback) {
        const num = parseFloat(val);
        if (Number.isNaN(num)) return fallback;
        return Math.max(1, Math.min(20, num));
    }

    function computeImg2VidEstimate(params) {
        const p = params || {};
        const globalDur = clampDuration(p.perSlideSec, 2.5);
        const durations = Array.isArray(p.slideDurations) ? p.slideDurations : null;
        const count = durations ? durations.length : Math.max(0, parseInt(p.slideCount, 10) || 0);

        let totalSec = 0;
        if (durations) {
            for (let i = 0; i < durations.length; i++) {
                totalSec += durations[i] != null && !Number.isNaN(parseFloat(durations[i]))
                    ? clampDuration(durations[i], globalDur)
                    : globalDur;
            }
        } else {
            totalSec = count * globalDur;
        }

        const hasIntroTitle = Boolean(String(p.introTitle || '').trim());
        const introDurRaw = parseFloat(p.introSec);
        const introDur = (count > 0 && hasIntroTitle && !Number.isNaN(introDurRaw) && introDurRaw > 0)
            ? Math.max(0, Math.min(5, introDurRaw))
            : 0;
        totalSec += introDur;

        return {
            count,
            totalSec: Number(totalSec.toFixed(1)),
            formattedDuration: totalSec.toFixed(1)
        };
    }

    return {
        DEFAULT_EMPTY_AUDIO_LABEL,
        formatAudioSelectionLabel,
        computeImg2VidEstimate
    };
}));
