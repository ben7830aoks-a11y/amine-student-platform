const test = require('node:test');
const assert = require('node:assert/strict');
const { computeSelectionToolbarPosition, MOBILE_BELOW_GAP } = require('../selection-toolbar-layout.js');

test('desktop places toolbar above selection when space is available', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 240, bottom: 262, left: 400, right: 560, width: 160, height: 22 },
        toolbar: { width: 380, height: 42 },
        viewport: { width: 1440, height: 900, vvTop: 0, vvHeight: 900, isMobile: false }
    });
    assert.equal(pos.placement, 'above');
    assert.equal(pos.top, 240 - 42 - 10);
    assert.equal(pos.left, 400 + 80 - 190);
    assert.equal(pos.flipTranslateMenuUp, false);
});

test('desktop flips toolbar below selection if selection is near top edge', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 20, bottom: 42, left: 500, right: 620, width: 120, height: 22 },
        toolbar: { width: 380, height: 42 },
        viewport: { width: 1440, height: 900, vvTop: 0, vvHeight: 900, isMobile: false }
    });
    assert.equal(pos.placement, 'below');
    assert.equal(pos.top, 42 + 10);
});

test('mobile places toolbar BELOW selection to avoid native Android menu above text', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 260, bottom: 286, left: 80, right: 260, width: 180, height: 26 },
        toolbar: { width: 340, height: 78 },
        viewport: { width: 390, height: 844, vvTop: 0, vvHeight: 844, isMobile: true }
    });
    assert.equal(pos.placement, 'below');
    assert.equal(pos.top, 286 + MOBILE_BELOW_GAP);
    assert.ok(pos.left >= 8 && pos.left + 340 <= 390 - 8);
});

test('mobile docks cleanly just above virtual keyboard when visualViewport shrinks', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 410, bottom: 436, left: 60, right: 280, width: 220, height: 26 },
        toolbar: { width: 340, height: 78 },
        viewport: { width: 390, height: 844, vvTop: 0, vvHeight: 510, isMobile: true }
    });
    assert.equal(pos.placement, 'docked-bottom');
    assert.equal(pos.top, 510 - 78 - 8);
    assert.equal(pos.flipTranslateMenuUp, true);
});

test('mobile near bottom without keyboard avoids overlapping text and native OS menu', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 760, bottom: 786, left: 40, right: 300, width: 260, height: 26 },
        toolbar: { width: 340, height: 78 },
        viewport: { width: 390, height: 844, vvTop: 0, vvHeight: 844, isMobile: true }
    });
    assert.equal(pos.placement, 'above-os-menu');
    assert.ok(pos.top + 78 <= 760 - 64);
});

test('mobile clamps horizontal position inside narrow 360px portrait viewport', () => {
    const pos = computeSelectionToolbarPosition({
        rect: { top: 200, bottom: 224, left: 5, right: 75, width: 70, height: 24 },
        toolbar: { width: 344, height: 76 },
        viewport: { width: 360, height: 740, vvTop: 0, vvHeight: 740, isMobile: true }
    });
    assert.equal(pos.left, 8);
    assert.ok(pos.left + 344 <= 360 - 8);
});
