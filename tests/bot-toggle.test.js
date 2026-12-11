const test = require('node:test');
const assert = require('node:assert/strict');
const BotToggleUtils = require('../bot-toggle-utils.js');

test('resolveNextDrawerState toggles based on .hidden unless forced', () => {
    assert.equal(BotToggleUtils.resolveNextDrawerState(true, null), true);
    assert.equal(BotToggleUtils.resolveNextDrawerState(false, null), false);
    assert.equal(BotToggleUtils.resolveNextDrawerState(true, false), false);
    assert.equal(BotToggleUtils.resolveNextDrawerState(false, true), true);
});

test('resolveNextVisibilityState flips hidden state or honors forceHidden', () => {
    assert.equal(BotToggleUtils.resolveNextVisibilityState(false), true);
    assert.equal(BotToggleUtils.resolveNextVisibilityState(true), false);
    assert.equal(BotToggleUtils.resolveNextVisibilityState(true, true), true);
    assert.equal(BotToggleUtils.resolveNextVisibilityState(false, false), false);
});

test('shouldIgnoreClickAfterDrag suppresses trailing click after drag but allows taps/clicks', () => {
    const t0 = 10000;
    assert.equal(BotToggleUtils.shouldIgnoreClickAfterDrag(true, t0, t0 + 10, 350), true);
    assert.equal(BotToggleUtils.shouldIgnoreClickAfterDrag(false, t0, t0 + 50, 350), true);
    assert.equal(BotToggleUtils.shouldIgnoreClickAfterDrag(false, t0, t0 + 400, 350), false);
    assert.equal(BotToggleUtils.shouldIgnoreClickAfterDrag(false, 0, t0, 350), false);
});

test('safe storage & JSON helpers never throw on restricted/corrupted storage', () => {
    const brokenStorage = {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('QuotaExceededError'); }
    };
    assert.equal(BotToggleUtils.safeReadStorage(brokenStorage, 'k', 'fallback'), 'fallback');
    assert.equal(BotToggleUtils.safeWriteStorage(brokenStorage, 'k', '1'), false);
    assert.deepEqual(BotToggleUtils.safeParseJson('{bad json', { fallback: true }), { fallback: true });
    assert.deepEqual(BotToggleUtils.safeParseJson('{"left":12,"top":24}', null), { left: 12, top: 24 });
});

test('computeSafePosition clamps floating assistant strictly inside desktop and mobile viewports', () => {
    const mobile = { width: 390, height: 844 };
    const drawerSize = { width: 330, height: 320 };
    const clampedMobile = BotToggleUtils.computeSafePosition({ left: 320, top: 750 }, mobile, drawerSize, 8);
    assert.deepEqual(clampedMobile, { left: 52, top: 516 });

    const negative = BotToggleUtils.computeSafePosition({ left: -90, top: -20 }, { width: 1440, height: 900 }, { width: 120, height: 180 }, 8);
    assert.deepEqual(negative, { left: 8, top: 8 });

    const aboveBottomNav = BotToggleUtils.computeSafePosition({ left: 12, top: 790 }, mobile, { width: 72, height: 72 }, 8, 84);
    assert.deepEqual(aboveBottomNav, { left: 12, top: 688 });

    assert.equal(BotToggleUtils.computeSafePosition({ left: NaN, top: 10 }, mobile, drawerSize), null);
});

test('formatRobotToggleLabels keeps show button, nav button, and profile button synchronized', () => {
    const whenHidden = BotToggleUtils.formatRobotToggleLabels(true);
    assert.equal(whenHidden.showBtnVisible, true);
    assert.equal(whenHidden.navLabel, '🤖 إظهار الروبوت');
    assert.equal(whenHidden.profileLabel, '🤖 إظهار المعلم المراقب');

    const whenShown = BotToggleUtils.formatRobotToggleLabels(false);
    assert.equal(whenShown.showBtnVisible, false);
    assert.equal(whenShown.navLabel, '🤖 إخفاء الروبوت');
    assert.equal(whenShown.profileLabel, '🤖 إخفاء المعلم المراقب');
});

test('computeDrawerAnchorRect places drawer cleanly inside viewport without overlapping #botFabBtn', () => {
    // Bottom-right FAB on desktop (1440x900)
    const fabBottomRight = { left: 1340, right: 1416, top: 800, bottom: 876, width: 76, height: 76 };
    const r1 = BotToggleUtils.computeDrawerAnchorRect(fabBottomRight, { width: 340, height: 420 }, { width: 1440, height: 900 }, 10, 10);
    assert.ok(r1.top + r1.maxHeight <= fabBottomRight.top - 10);
    assert.ok(r1.left >= 10 && r1.left + r1.width <= 1430);

    // Top-left FAB on desktop -> drawer opens below without overlapping FAB
    const fabTopLeft = { left: 16, right: 76, top: 20, bottom: 80, width: 60, height: 60 };
    const r2 = BotToggleUtils.computeDrawerAnchorRect(fabTopLeft, { width: 340, height: 420 }, { width: 1440, height: 900 }, 10, 10);
    assert.ok(r2.top >= fabTopLeft.bottom + 10);
    assert.ok(r2.top + r2.maxHeight <= 890);

    // Mobile (390x844) bottom-left FAB above mobile nav
    const fabMobile = { left: 12, right: 72, top: 708, bottom: 768, width: 60, height: 60 };
    const r3 = BotToggleUtils.computeDrawerAnchorRect(fabMobile, { width: 340, height: 420 }, { width: 390, height: 844 }, 10, 10);
    assert.ok(r3.left >= 10 && r3.left + r3.width <= 380);
    assert.ok(r3.top >= 10 && r3.top + r3.maxHeight <= fabMobile.top - 10);
});
