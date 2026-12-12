const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('ZegoCloud Room component file exists and implements required guards and fallbacks', () => {
    const roomPath = path.resolve(__dirname, '../src/Room.jsx');
    assert.equal(fs.existsSync(roomPath), true);
    const content = fs.readFileSync(roomPath, 'utf8');

    // 1. Check join repeat guard (hasJoinedRef)
    assert.match(content, /hasJoinedRef/);
    assert.match(content, /\[ZEGOCLOUD\] joinRoom repeat/);
    assert.match(content, /zp\.destroy\(\)/);

    // 2. Check userName and appID validation / fallback
    assert.match(content, /cleanUserName/);
    assert.match(content, /generateKitTokenForTest/);
    assert.match(content, /numericAppId/);

    // 3. Check container ref check and error boundary fallback UI
    assert.match(content, /containerRef\.current/);
    assert.match(content, /العودة للجدول/);
});
