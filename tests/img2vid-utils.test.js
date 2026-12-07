const test = require('node:test');
const assert = require('node:assert/strict');
const {
    DEFAULT_EMPTY_AUDIO_LABEL,
    formatAudioSelectionLabel,
    computeImg2VidEstimate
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
