const test = require('node:test');
const assert = require('node:assert/strict');
const {
    computeShareModalViewportLayout,
    parseShareTags,
    sanitizeShareHttpsUrl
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
