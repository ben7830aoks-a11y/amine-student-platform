const test = require('node:test');
const assert = require('node:assert/strict');

test('Security Audit: Database rules structure and path isolation invariants', () => {
    const fs = require('fs');
    const path = require('path');
    const rulesPath = path.resolve(__dirname, '../database.rules.json');
    assert.equal(fs.existsSync(rulesPath), true);

    const rulesRaw = fs.readFileSync(rulesPath, 'utf8');
    const rules = JSON.parse(rulesRaw);

    assert.ok(rules.rules.users);
    assert.ok(rules.rules.userNotes);
    assert.ok(rules.rules.submissions);
    assert.ok(rules.rules.notifications);

    // Verify userNotes path enforces auth.uid == $uid
    assert.equal(rules.rules.userNotes['$uid']['.read'], 'auth != null && auth.uid == $uid');
    assert.equal(rules.rules.userNotes['$uid']['.write'], 'auth != null && auth.uid == $uid');

    // Verify users path enforces auth.uid == $uid for writes
    assert.equal(rules.rules.users['$uid']['.write'], 'auth != null && auth.uid == $uid');

    // Verify notifications enforce recipient uid match
    assert.equal(rules.rules.notifications['$uid']['.read'], 'auth != null && auth.uid == $uid');
});

test('Security Audit: File upload constraints and magic bytes verification helper simulation', () => {
    function verifyImageMagicBytes(buf, mime) {
        if (!buf || buf.length < 12) return false;
        if (mime === 'image/png') {
            return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
        }
        if (mime === 'image/jpeg') {
            return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
        }
        if (mime === 'image/gif') {
            const hdr = buf.slice(0, 6).toString('ascii');
            return hdr === 'GIF87a' || hdr === 'GIF89a';
        }
        if (mime === 'image/webp') {
            return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
        }
        return false;
    }

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    assert.equal(verifyImageMagicBytes(validPng, 'image/png'), true);

    const fakePng = Buffer.from('<html>not an image</html>');
    assert.equal(verifyImageMagicBytes(fakePng, 'image/png'), false);
});

test('Security Audit: Room ID and identifier sanitization against injection', () => {
    function sanitizeRoomId(raw) {
        return String(raw || '').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80);
    }

    assert.equal(sanitizeRoomId('room_math_101'), 'room_math_101');
    assert.equal(sanitizeRoomId('room<script>alert(1)</script>'), 'roomscriptalert1script');
    assert.equal(sanitizeRoomId('../../etc/passwd'), 'etcpasswd');
});
