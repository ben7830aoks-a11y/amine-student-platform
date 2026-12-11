const test = require('node:test');
const assert = require('node:assert/strict');
const {
    DEFAULT_EMPTY_AUDIO_LABEL,
    formatAudioSelectionLabel,
    computeImg2VidEstimate,
    cleanSlideName,
    generateHeuristicVideoAssistance,
    normalizeVideoAssistResult,
    reverseSlidesArray,
    applyDurationPresetToSlides
} = require('../img2vid-utils.js');

test('formatAudioSelectionLabel returns Arabic empty state when no file is chosen', () => {
    assert.equal(formatAudioSelectionLabel(''), DEFAULT_EMPTY_AUDIO_LABEL);
    assert.equal(formatAudioSelectionLabel('   '), DEFAULT_EMPTY_AUDIO_LABEL);
    assert.equal(formatAudioSelectionLabel(null), DEFAULT_EMPTY_AUDIO_LABEL);
});

test('formatAudioSelectionLabel preserves short names and cleanly truncates long filenames with extension', () => {
    assert.equal(formatAudioSelectionLabel('nasheed-intro.mp3'), 'nasheed-intro.mp3');
    const longName = 'extremely_long_background_audio_track_recording_for_physics_presentation_2026.mp3';
    const formatted = formatAudioSelectionLabel(longName, 32);
    assert.ok(formatted.length <= 32);
    assert.ok(formatted.endsWith('.mp3'));
    assert.ok(formatted.includes('…'));
});

test('computeImg2VidEstimate calculates duration from slide durations and optional intro', () => {
    const empty = computeImg2VidEstimate({ slideCount: 0, perSlideSec: 2.5, introTitle: 'Intro', introSec: 3 });
    assert.equal(empty.count, 0);
    assert.equal(empty.formattedDuration, '0.0');

    const custom = computeImg2VidEstimate({
        perSlideSec: 2.5,
        slideDurations: [null, 4, 3.5],
        introTitle: 'عرض الفيزياء',
        introSec: 2
    });
    assert.equal(custom.count, 3);
    assert.equal(custom.totalSec, 12);
    assert.equal(custom.formattedDuration, '12.0');
});

test('cleanSlideName removes path and extensions and formats readable text', () => {
    assert.equal(cleanSlideName('C:\\Users\\student\\photo_experiment_one.png'), 'photo experiment one');
    assert.equal(cleanSlideName('intro-slide.webp'), 'intro slide');
    assert.equal(cleanSlideName(''), '');
});

test('generateHeuristicVideoAssistance produces coherent Arabic project metadata', () => {
    const result = generateHeuristicVideoAssistance({
        title: '',
        userPrompt: 'أريد عرضاً سينمائياً وممتعاً',
        slides: [
            { name: 'thermodynamics_intro.jpg' },
            { name: 'carnot_cycle_diagram.png' },
            { name: 'conclusion.png' }
        ],
        currentDuration: 2.5
    });

    assert.ok(result.title.includes('thermodynamics intro'));
    assert.equal(result.recommendedMotion, 'kenBurns');
    assert.equal(result.recommendedTransition, 'crossfade');
    assert.equal(result.slideCaptions.length, 3);
    assert.ok(result.summary.length > 10);
});

test('normalizeVideoAssistResult validates motion, transition, and fills missing slide captions', () => {
    const normalized = normalizeVideoAssistResult(
        {
            title: 'مشروع كيمياء متميز',
            introTitle: 'كيمياء عضوية',
            recommendedMotion: 'invalidMotion',
            recommendedTransition: 'zoomThrough',
            recommendedDuration: 3.2,
            slideCaptions: ['مقدمة المركبات']
        },
        null,
        3
    );

    assert.equal(normalized.title, 'مشروع كيمياء متميز');
    assert.equal(normalized.recommendedTransition, 'zoomThrough');
    // invalid motion falls back to safe default
    assert.ok(['zoomIn', 'kenBurns'].includes(normalized.recommendedMotion));
    assert.equal(normalized.recommendedDuration, 3.2);
    assert.equal(normalized.slideCaptions.length, 3);
    assert.equal(normalized.slideCaptions[0], 'مقدمة المركبات');
});

test('reverseSlidesArray cleanly reverses slides order without mutating original array', () => {
    const original = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const reversed = reverseSlidesArray(original);
    assert.equal(reversed[0].id, 3);
    assert.equal(reversed[2].id, 1);
    assert.equal(original[0].id, 1);
});

test('applyDurationPresetToSlides updates duration on all slide items with clamped values', () => {
    const original = [{ id: 's1', duration: 1.5 }, { id: 's2', duration: null }];
    const updated = applyDurationPresetToSlides(original, 4.0);
    assert.equal(updated[0].duration, 4.0);
    assert.equal(updated[1].duration, 4.0);
});

test('parseLocaleNumber and clampDecimal parse Latin, comma, Arabic-Indic digits, and Arabic decimal separators', () => {
    const { parseLocaleNumber, clampDecimal, clampDuration } = require('../img2vid-utils.js');
    assert.equal(parseLocaleNumber('2.5'), 2.5);
    assert.equal(parseLocaleNumber('2,5'), 2.5);
    assert.equal(parseLocaleNumber('٢٫٥'), 2.5);
    assert.equal(parseLocaleNumber('٠,٥'), 0.5);
    assert.equal(parseLocaleNumber(' ۱۸.۷۵ '), 18.75);
    assert.equal(parseLocaleNumber('bad', -1), -1);

    assert.equal(clampDecimal('0,1', 0.15, 1.5, 0.5), 0.15);
    assert.equal(clampDuration('٣,٥', 2.5), 3.5);
    assert.equal(computeImg2VidEstimate({ perSlideSec: '2,5', slideDurations: ['١٫٥', '2,5'] }).totalSec, 4.0);
});

test('formatVideoProgressState produces clamped percentages and Arabic stage labels', () => {
    const { formatVideoProgressState } = require('../img2vid-utils.js');
    const rendering = formatVideoProgressState({ stage: 'rendering', pct: 48.6, currentSlide: 2, totalSlides: 5 });
    assert.equal(rendering.pct, 49);
    assert.equal(rendering.percentLabel, '49%');
    assert.match(rendering.stageText, /2 من 5/);

    const ai = formatVideoProgressState({ stage: 'ai-analyzing', pct: 120 });
    assert.equal(ai.pct, 100);
    assert.match(ai.stageText, /NVIDIA AI/);
});
