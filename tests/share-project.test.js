const test = require('node:test');
const assert = require('node:assert/strict');
const {
    MAX_LOCAL_VIDEO_BYTES,
    computeShareModalViewportLayout,
    parseShareTags,
    sanitizeShareHttpsUrl,
    sanitizeShareVideoUrl,
    normalizeShareVideoMeta,
    canPersistVideoDataUrlLocally,
    buildVideoShareMetaLines
} = require('../share-project-utils.js');

test('computeShareModalViewportLayout caps height cleanly on desktop', () => {
    const layout = computeShareModalViewportLayout({
        innerHeight: 900,
        vvHeight: 900,
        vvOffsetTop: 0,
        paddingY: 32,
        capHeight: 780
    });
    assert.equal(layout.overlayTop, 0);
    assert.equal(layout.overlayHeight, 900);
    assert.equal(layout.modalMaxHeight, 780);
    assert.equal(layout.isKeyboardOpen, false);
});

test('computeShareModalViewportLayout shrinks modal cleanly when mobile virtual keyboard opens', () => {
    const layout = computeShareModalViewportLayout({
        innerHeight: 844,
        vvHeight: 440,
        vvOffsetTop: 12,
        paddingY: 20,
        capHeight: 780
    });
    assert.equal(layout.overlayTop, 12);
    assert.equal(layout.overlayHeight, 440);
    assert.equal(layout.modalMaxHeight, 420);
    assert.equal(layout.isKeyboardOpen, true);
});

test('computeShareModalViewportLayout preserves usable minimum height on ultra-short viewports', () => {
    const layout = computeShareModalViewportLayout({
        innerHeight: 640,
        vvHeight: 200,
        vvOffsetTop: 0,
        paddingY: 16
    });
    assert.equal(layout.overlayHeight, 240);
    assert.equal(layout.modalMaxHeight, 224);
});

test('parseShareTags splits Arabic/English commas, strips #, deduplicates, and caps length', () => {
    const tags = parseShareTags('#Python، تفاعلي, python-lab, #Python, [تلخيص], tag5, tag6, tag7');
    assert.deepEqual(tags, ['Python', 'تفاعلي', 'python-lab', 'تلخيص', 'tag5', 'tag6']);

    const longTag = parseShareTags('SuperLongUnbrokenTagNameExceedingTwentyFourCharacters');
    assert.equal(longTag[0].length, 24);
});

test('sanitizeShareHttpsUrl permits only valid https URLs', () => {
    assert.equal(sanitizeShareHttpsUrl('  https://github.com/example/repo  '), 'https://github.com/example/repo');
    assert.equal(sanitizeShareHttpsUrl('http://github.com/example/repo'), '');
    assert.equal(sanitizeShareHttpsUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeShareHttpsUrl('not a url'), '');
});

test('sanitizeShareVideoUrl rejects temporary blob URLs and accepts persistent server/https URLs', () => {
    assert.equal(sanitizeShareVideoUrl('blob:https://example.com/1234-5678'), '');
    assert.equal(sanitizeShareVideoUrl('blob:http://localhost:3000/abc', { allowDataUrl: true }), '');
    assert.equal(sanitizeShareVideoUrl('/api/videos/vid_12345678abcdef'), '/api/videos/vid_12345678abcdef');
    assert.equal(sanitizeShareVideoUrl('https://cdn.example.com/demo.webm'), 'https://cdn.example.com/demo.webm');
    assert.equal(sanitizeShareVideoUrl('data:video/webm;base64,AAAA', { allowDataUrl: false }), '');
    assert.equal(sanitizeShareVideoUrl('data:video/webm;base64,AAAA', { allowDataUrl: true }), 'data:video/webm;base64,AAAA');
});

test('normalizeShareVideoMeta attaches persistent server video IDs and strips ephemeral blobs', () => {
    assert.equal(normalizeShareVideoMeta({ url: 'blob:http://localhost:3000/temp', mime: 'video/webm' }, { allowDataUrl: true }), null);

    const serverMeta = normalizeShareVideoMeta({
        kind: 'id',
        id: 'vid_abcdef1234567890',
        mime: 'video/webm;codecs=vp9'
    }, {
        resolveById: (id) => 'https://example.com/api/videos/' + id
    });
    assert.deepEqual(serverMeta, {
        kind: 'id',
        id: 'vid_abcdef1234567890',
        src: 'https://example.com/api/videos/vid_abcdef1234567890',
        mime: 'video/webm'
    });

    assert.deepEqual(buildVideoShareMetaLines(serverMeta), [
        '[pvideo:vid_abcdef1234567890]',
        '[pvideomime:video/webm]'
    ]);
});

test('canPersistVideoDataUrlLocally enforces safe localStorage byte threshold', () => {
    assert.equal(canPersistVideoDataUrlLocally(0), false);
    assert.equal(canPersistVideoDataUrlLocally(512 * 1024), true);
    assert.equal(canPersistVideoDataUrlLocally(MAX_LOCAL_VIDEO_BYTES), true);
    assert.equal(canPersistVideoDataUrlLocally(MAX_LOCAL_VIDEO_BYTES + 1), false);
});
