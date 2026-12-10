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

    const ALLOWED_MOTIONS = ['zoomIn', 'zoomOut', 'kenBurns', 'panRight', 'panLeft', 'none'];
    const ALLOWED_TRANSITIONS = ['crossfade', 'slideLeft', 'slideUp', 'zoomThrough', 'fadeBlack', 'none'];

    function cleanSlideName(fileName) {
        if (!fileName || typeof fileName !== 'string') return '';
        const base = fileName.split(/[/\\]/).pop() || '';
        const withoutExt = base.replace(/\.[a-zA-Z0-9]{2,6}$/, '');
        return withoutExt
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function generateHeuristicVideoAssistance(params) {
        const p = params || {};
        const rawTitle = String(p.title || '').trim();
        const slides = Array.isArray(p.slides) ? p.slides : [];
        const userPrompt = String(p.userPrompt || '').trim();

        let baseTitle = rawTitle;
        if (!baseTitle && slides.length > 0) {
            const firstClean = cleanSlideName(slides[0].name);
            baseTitle = firstClean ? `عرض تقديمي — ${firstClean}` : 'مشروع تعليمي مرئي';
        } else if (!baseTitle) {
            baseTitle = 'عرض تقديمي أكاديمي';
        }

        const introTitle = baseTitle.length > 50 ? baseTitle.slice(0, 48) + '…' : baseTitle;

        const stageTemplates = [
            'مقدمة وتمهيد الموضوع الدراسي',
            'استعراض المعطيات والمفاهيم الرئيسية',
            'تحليل تفصيلي وملاحظات تطبيقية',
            'خطوات الحل والاستنتاج العلمي',
            'الخلاصة وأبرز النتائج والتوصيات'
        ];

        const slideCaptions = slides.map((s, idx) => {
            const existingCap = String((s && (s.caption || s.currentCaption)) || '').trim();
            if (existingCap) return existingCap.slice(0, 75);
            const cleanName = cleanSlideName(s && s.name);
            if (cleanName && cleanName.length > 2 && !/^(image|img|slide|شريحة)\b/i.test(cleanName)) {
                return `الشريحة ${idx + 1}: ${cleanName}`.slice(0, 70);
            }
            if (idx === 0) return stageTemplates[0];
            if (idx === slides.length - 1 && slides.length > 1) return stageTemplates[4];
            const midIndex = Math.min(stageTemplates.length - 2, Math.max(1, idx % (stageTemplates.length - 1)));
            return `الشريحة ${idx + 1} · ${stageTemplates[midIndex]}`;
        });

        const isCinematic = /سينمائي|جذاب|حماسي|متحرك/i.test(userPrompt);
        const recommendedMotion = isCinematic ? 'kenBurns' : (ALLOWED_MOTIONS.includes(p.currentMotion) ? p.currentMotion : 'zoomIn');
        const recommendedTransition = isCinematic ? 'crossfade' : (ALLOWED_TRANSITIONS.includes(p.currentTransition) ? p.currentTransition : 'crossfade');
        const recommendedDuration = Math.max(2.0, Math.min(4.0, parseFloat(p.currentDuration) || 2.5));

        return {
            title: baseTitle,
            introTitle,
            recommendedMotion,
            recommendedTransition,
            recommendedDuration,
            slideCaptions,
            summary: 'تم تنسيق عناوين الشرائح واختيار حركة سينمائية سلسة ومناسبة للعرض الأكاديمي.'
        };
    }

    function normalizeVideoAssistResult(aiResult, fallback, slideCount) {
        const raw = aiResult && typeof aiResult === 'object' ? aiResult : {};
        const fb = fallback || generateHeuristicVideoAssistance({ slides: new Array(slideCount).fill({}) });
        const count = Math.max(0, parseInt(slideCount, 10) || 0);

        const title = String(raw.title || fb.title || 'عرض تقديمي أكاديمي').trim().slice(0, 100);
        const introTitle = String(raw.introTitle || fb.introTitle || title).trim().slice(0, 75);

        const recommendedMotion = ALLOWED_MOTIONS.includes(raw.recommendedMotion)
            ? raw.recommendedMotion
            : fb.recommendedMotion;

        const recommendedTransition = ALLOWED_TRANSITIONS.includes(raw.recommendedTransition)
            ? raw.recommendedTransition
            : fb.recommendedTransition;

        let recommendedDuration = parseFloat(raw.recommendedDuration);
        if (Number.isNaN(recommendedDuration) || recommendedDuration < 1 || recommendedDuration > 15) {
            recommendedDuration = fb.recommendedDuration || 2.5;
        } else {
            recommendedDuration = Number(recommendedDuration.toFixed(1));
        }

        const rawCaptions = Array.isArray(raw.slideCaptions) ? raw.slideCaptions : [];
        const slideCaptions = [];
        for (let i = 0; i < count; i++) {
            const aiCap = String(rawCaptions[i] || '').trim();
            const fbCap = String((fb.slideCaptions && fb.slideCaptions[i]) || `الشريحة ${i + 1}`).trim();
            slideCaptions.push((aiCap || fbCap).slice(0, 75));
        }

        const summary = String(raw.summary || fb.summary || 'تم تحسين المشروع وإعداد النصوص والحركات بنجاح.').trim().slice(0, 200);

        return {
            title,
            introTitle,
            recommendedMotion,
            recommendedTransition,
            recommendedDuration,
            slideCaptions,
            summary
        };
    }

    function reverseSlidesArray(slides) {
        if (!Array.isArray(slides)) return [];
        return slides.slice().reverse();
    }

    function applyDurationPresetToSlides(slides, presetSec) {
        if (!Array.isArray(slides)) return [];
        const dur = clampDuration(presetSec, 2.5);
        return slides.map(s => {
            if (!s || typeof s !== 'object') return s;
            return { ...s, duration: dur };
        });
    }

    return {
        DEFAULT_EMPTY_AUDIO_LABEL,
        ALLOWED_MOTIONS,
        ALLOWED_TRANSITIONS,
        formatAudioSelectionLabel,
        clampDuration,
        computeImg2VidEstimate,
        cleanSlideName,
        generateHeuristicVideoAssistance,
        normalizeVideoAssistResult,
        reverseSlidesArray,
        applyDurationPresetToSlides
    };
}));
