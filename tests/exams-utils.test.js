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

test('normalizeTeacherId and validateTeacherId format teacher identifiers cleanly', () => {
    const { normalizeTeacherId, validateTeacherId, resolveTeacherName } = require('../exams-utils.js');
    assert.equal(normalizeTeacherId('101'), 'T-101');
    assert.equal(normalizeTeacherId('t-101'), 'T-101');
    assert.equal(normalizeTeacherId('prof-amine'), 'PROF-AMINE');
    assert.equal(normalizeTeacherId(''), '');

    const validPreset = validateTeacherId('101');
    assert.equal(validPreset.valid, true);
    assert.equal(validPreset.teacherId, 'T-101');
    assert.match(validPreset.name, /أمين/);

    const validCustom = validateTeacherId('T-KARIM');
    assert.equal(validCustom.valid, true);
    assert.equal(validCustom.teacherId, 'T-KARIM');

    const emptyRequired = validateTeacherId('', false);
    assert.equal(emptyRequired.valid, false);

    const emptyOptional = validateTeacherId('', true);
    assert.equal(emptyOptional.valid, true);

    assert.equal(resolveTeacherName('T-101'), 'أ. أمين');
    assert.equal(resolveTeacherName('T-999'), 'الأستاذ #T-999');
});

test('filterSubmissions filters accurately by teacherId and myTeacherId', () => {
    const { normalizeSubmission, filterSubmissions } = require('../exams-utils.js');
    const s1 = normalizeSubmission('1', { teacherId: 'T-101', status: 'pending_teacher' });
    const s2 = normalizeSubmission('2', { teacherId: 'T-102', status: 'pending_teacher' });
    const s3 = normalizeSubmission('3', { teacherId: 'T-101', status: 'graded', grade: 17 });
    const s4 = normalizeSubmission('4', { teacherId: '', status: 'pending_teacher' });

    // Filter mine (T-101)
    const mine = filterSubmissions([s1, s2, s3, s4], { filterTeacherId: 'mine', myTeacherId: 'T-101' });
    assert.equal(mine.length, 3); // s1, s3 match T-101, s4 has no specific teacher
    assert.equal(mine.some(x => x.id === '2'), false);

    // Filter specific teacher (T-102)
    const t102Only = filterSubmissions([s1, s2, s3, s4], { filterTeacherId: 'T-102' });
    assert.equal(t102Only.length, 1);
    assert.equal(t102Only[0].id, '2');
});

test('normalizeAiGradingResult sanitizes mistakes list and visual annotations', () => {
    const { normalizeAiGradingResult } = require('../exams-utils.js');
    const parsed = normalizeAiGradingResult({
        grade: '16.5',
        summary: 'إجابة جيدة مع خطأ طفيف في الحساب',
        mistakes: [
            { itemNumber: 1, title: 'إشارة سالبة مفقودة', mistake: 'نسي الطالب إشارة الناقص', correction: 'الناتج الصحيح هو -5', penalty: 1.5, box_2d: [100, 200, 300, 400] }
        ],
        annotations: [
            { type: 'wrong', label: '❌ -1.5', comment: 'انتبه للإشارة', box_2d: [100, 200, 300, 400] }
        ]
    });

    assert.equal(parsed.grade, 16.5);
    assert.equal(parsed.maxGrade, 20);
    assert.equal(parsed.mistakes.length, 1);
    assert.equal(parsed.mistakes[0].penalty, 1.5);
    assert.deepEqual(parsed.mistakes[0].box_2d, [100, 200, 300, 400]);
    assert.equal(parsed.annotations.length, 1);
    assert.equal(parsed.annotations[0].type, 'wrong');
});

test('normalizeAccountId enforces 6-character uppercase alphanumeric IDs', () => {
    const { normalizeAccountId, normalizeSubmission, filterSubmissions } = require('../exams-utils.js');
    assert.equal(normalizeAccountId('a1b2-c345'), 'A1B2C3');
    assert.equal(normalizeAccountId('  998877  '), '998877');
    assert.equal(normalizeAccountId(''), '');

    const sub = normalizeSubmission('sub_acct', {
        accountId: 'ab12cd',
        teacherId: 'xy98zt',
        studentName: 'أمين'
    });
    assert.equal(sub.accountId, 'AB12CD');
    assert.equal(sub.studentId, 'AB12CD');
    assert.equal(sub.teacherId, 'XY98ZT');
    assert.equal(sub.teacherAccountId, 'XY98ZT');

    const mine = filterSubmissions([sub], { filterTeacherId: 'mine', myTeacherId: 'xy98zt' });
    assert.equal(mine.length, 1);
});

test('matchesExerciseIdQuery matches exercise teacher/author IDs and comment/reply author IDs', () => {
    const { matchesExerciseIdQuery } = require('../exams-utils.js');
    const ex = { id: 'e1', teacherId: 'T98765', authorId: 'STD111' };
    const comments = [
        {
            id: 'c1',
            authorId: 'CMT222',
            replies: {
                r1: { id: 'r1', authorId: 'RPL333' }
            }
        }
    ];

    assert.equal(matchesExerciseIdQuery(ex, comments, ''), true);
    assert.equal(matchesExerciseIdQuery(ex, comments, 'std111'), true);
    assert.equal(matchesExerciseIdQuery(ex, comments, 'T98765'), true);
    assert.equal(matchesExerciseIdQuery(ex, comments, 'cmt222'), true);
    assert.equal(matchesExerciseIdQuery(ex, comments, 'rpl333'), true);
    assert.equal(matchesExerciseIdQuery(ex, comments, 'ZZZZZZ'), false);
});

test('filterSubmissions filters by searchId across student and teacher IDs', () => {
    const { normalizeSubmission, filterSubmissions } = require('../exams-utils.js');
    const s1 = normalizeSubmission('1', { accountId: 'AB12CD', teacherId: 'TCH111', status: 'pending_teacher' });
    const s2 = normalizeSubmission('2', { accountId: 'XY98ZT', teacherId: 'TCH222', status: 'graded', grade: 19 });

    const byStudent = filterSubmissions([s1, s2], { filterMode: 'all', searchId: 'ab12' });
    assert.equal(byStudent.length, 1);
    assert.equal(byStudent[0].id, '1');

    const byTeacher = filterSubmissions([s1, s2], { filterMode: 'all', searchId: '#TCH222' });
    assert.equal(byTeacher.length, 1);
    assert.equal(byTeacher[0].id, '2');

    const noMatch = filterSubmissions([s1, s2], { filterMode: 'all', searchId: '000000' });
    assert.equal(noMatch.length, 0);
});

test('summarizePersonActivity counts matching exercises and submissions for a unified person ID', () => {
    const { normalizeSubmission, summarizePersonActivity } = require('../exams-utils.js');
    const exercises = [
        { id: 'e1', teacherId: 'AB12CD', authorId: 'AB12CD' },
        { id: 'e2', teacherId: 'OTHER1', authorId: 'OTHER1' }
    ];
    const commentsMap = {
        e2: [{ id: 'c1', authorId: 'AB12CD' }]
    };
    const submissions = [
        normalizeSubmission('1', { accountId: 'AB12CD', status: 'pending_teacher' }),
        normalizeSubmission('2', { accountId: 'XY99ZZ', teacherId: 'AB12CD', status: 'graded', grade: 18 }),
        normalizeSubmission('3', { accountId: 'XY99ZZ', teacherId: 'OTHER1', status: 'pending_teacher' })
    ];

    const summary = summarizePersonActivity(exercises, commentsMap, submissions, '#ab12-cd');
    assert.equal(summary.query, 'AB12CD');
    assert.equal(summary.exercisesCount, 2);
    assert.equal(summary.submissionsCount, 2);
});


