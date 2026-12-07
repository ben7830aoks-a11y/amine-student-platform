const test = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizeSubmission,
    filterSubmissions,
    validateGrade,
    extractImageUrls
} = require('../exams-utils.js');

test('extractImageUrls handles array of strings, object maps, and base64 descriptors', () => {
    const urls = extractImageUrls([
        'https://example.com/img1.jpg',
        { url: 'https://example.com/img2.jpg' },
        { mime: 'image/jpeg', data: 'abcd' }
    ]);
    assert.equal(urls.length, 3);
    assert.equal(urls[0], 'https://example.com/img1.jpg');
    assert.equal(urls[1], 'https://example.com/img2.jpg');
    assert.equal(urls[2], 'data:image/jpeg;base64,abcd');
});

test('normalizeSubmission normalizes pending student photo submission with academic labels', () => {
    const sub = normalizeSubmission('sub_101', {
        exerciseId: 'm1a1',
        exerciseTitle: 'استقلال المتجهات',
        exercisePrompt: 'أثبت أن المتجهات مرتبطة خطياً',
        referenceSolution: 'w = u + v',
        year: 'y1',
        major: 'math',
        subject: 'algebra',
        studentId: '2045',
        studentUid: 'uid_2045',
        studentName: 'ياسين',
        images: ['https://example.com/solution1.jpg'],
        submittedAt: 1700000000000
    });

    assert.equal(sub.id, 'sub_101');
    assert.equal(sub.exerciseId, 'm1a1');
    assert.equal(sub.year, 'السنة الأولى');
    assert.equal(sub.major, 'رياضيات');
    assert.equal(sub.subject, 'جبر');
    assert.equal(sub.studentId, '2045');
    assert.equal(sub.studentUid, 'uid_2045');
    assert.equal(sub.studentName, 'ياسين');
    assert.equal(sub.status, 'pending_teacher');
    assert.equal(sub.grade, null);
    assert.equal(sub.teacherFeedback, '');
});

test('filterSubmissions filters by all_pending, graded, and current_subject accurately', () => {
    const s1 = normalizeSubmission('1', { status: 'pending_teacher', grade: null, year: 'y1', major: 'math', subject: 'algebra' });
    const s2 = normalizeSubmission('2', { status: 'graded', grade: 18, year: 'y1', major: 'math', subject: 'algebra' });
    const s3 = normalizeSubmission('3', { status: 'pending_teacher', grade: null, year: 'y2', major: 'info', subject: 'analysis' });

    const allPending = filterSubmissions([s1, s2, s3], { filterMode: 'all_pending' });
    assert.equal(allPending.length, 2);
    assert.equal(allPending.map(x => x.id).sort().join(','), '1,3');

    const graded = filterSubmissions([s1, s2, s3], { filterMode: 'graded' });
    assert.equal(graded.length, 1);
    assert.equal(graded[0].id, '2');

    const curSub = filterSubmissions([s1, s2, s3], { filterMode: 'current_subject', currentYear: 'y1', currentMajor: 'math', currentSubject: 'algebra' });
    assert.equal(curSub.length, 2);
    assert.equal(curSub.map(x => x.id).sort().join(','), '1,2');
});

test('validateGrade validates score between 0 and 20 and rejects invalid inputs', () => {
    assert.deepEqual(validateGrade('18.5'), { valid: true, grade: 18.5 });
    assert.deepEqual(validateGrade(20), { valid: true, grade: 20 });
    assert.deepEqual(validateGrade(0), { valid: true, grade: 0 });

    assert.equal(validateGrade('-1').valid, false);
    assert.equal(validateGrade('25').valid, false);
    assert.equal(validateGrade('abc').valid, false);
    assert.equal(validateGrade('').valid, false);
});
