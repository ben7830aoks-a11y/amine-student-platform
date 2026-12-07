/* ==========================================================================
   exams-utils.js
   Pure helpers for exams submissions, teacher grading, and student history sync
   ========================================================================== */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ExamsUtils = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    const SPECS = { info: 'إعلام آلي', math: 'رياضيات' };
    const SUBJECTS = { algebra: 'جبر', analysis: 'تحليل' };
    const YEARS = { y1: 'السنة الأولى', y2: 'السنة الثانية', y3: 'السنة الثالثة' };

    function resolveYearLabel(raw) {
        if (!raw) return 'السنة الأولى';
        if (YEARS[raw]) return YEARS[raw];
        return String(raw);
    }

    function resolveMajorLabel(raw) {
        if (!raw) return 'إعلام آلي';
        if (SPECS[raw]) return SPECS[raw];
        return String(raw);
    }

    function resolveSubjectLabel(raw) {
        if (!raw) return 'جبر';
        if (SUBJECTS[raw]) return SUBJECTS[raw];
        return String(raw);
    }

    function extractImageUrls(rawImages) {
        if (!rawImages) return [];
        if (Array.isArray(rawImages)) {
            return rawImages.map(item => {
                if (typeof item === 'string') return item;
                if (item && item.url) return item.url;
                if (item && item.serverUrl) return item.serverUrl;
                if (item && item.data && item.mime) return 'data:' + item.mime + ';base64,' + item.data;
                if (item && item.id) return '/api/images/' + item.id;
                return '';
            }).filter(Boolean);
        }
        if (typeof rawImages === 'object') {
            return Object.values(rawImages).map(item => {
                if (typeof item === 'string') return item;
                if (item && item.url) return item.url;
                if (item && item.serverUrl) return item.serverUrl;
                if (item && item.data && item.mime) return 'data:' + item.mime + ';base64,' + item.data;
                if (item && item.id) return '/api/images/' + item.id;
                return '';
            }).filter(Boolean);
        }
        return [];
    }

    function normalizeSubmission(rawId, data) {
        const d = (data && typeof data === 'object') ? data : {};
        const id = String(rawId || d.id || '').trim();
        const exerciseId = String(d.exerciseId || d.exId || '').trim();
        const exerciseTitle = String(d.exerciseTitle || d.exercise || d.title || 'تمرين').trim() || 'تمرين';
        const exercisePrompt = String(d.exercisePrompt || d.statement || '').trim();
        const referenceSolution = String(d.referenceSolution || d.solution || '').trim();

        const year = resolveYearLabel(d.year || d.yearKey);
        const major = resolveMajorLabel(d.major || d.spec || d.majorKey);
        const subject = resolveSubjectLabel(d.subject || d.sub || d.subjectKey);
        const yearKey = String(d.yearKey || (Object.keys(YEARS).find(k => YEARS[k] === d.year)) || d.year || 'y1');
        const majorKey = String(d.majorKey || (Object.keys(SPECS).find(k => SPECS[k] === d.major)) || d.major || 'math');
        const subjectKey = String(d.subjectKey || (Object.keys(SUBJECTS).find(k => SUBJECTS[k] === d.subject)) || d.subject || 'algebra');

        const studentId = String(d.studentId || d.id || '').replace(/^#/, '').trim() || '1001';
        const studentUid = String(d.studentUid || d.uid || '').trim();
        const studentName = String(d.studentName || d.name || ('طالب #' + studentId)).trim() || 'طالب';

        const images = extractImageUrls(d.images || d.shots);
        const submittedAt = Number(d.submittedAt || d.timestamp || d.createdAt || 0);

        let status = String(d.status || '').trim();
        let grade = (d.grade !== undefined && d.grade !== null) ? Number(d.grade) : ((d.score !== undefined && d.score !== null) ? Number(d.score) : null);
        if (grade !== null && isNaN(grade)) grade = null;

        if (!status) {
            status = grade !== null ? 'graded' : 'pending_teacher';
        }

        const teacherFeedback = String(d.teacherFeedback || d.feedback || '').trim();
        const gradedAt = d.gradedAt ? Number(d.gradedAt) : (status === 'graded' ? (submittedAt || Date.now()) : null);

        return {
            id,
            exerciseId,
            exerciseTitle,
            exercisePrompt,
            referenceSolution,
            year,
            major,
            subject,
            yearKey,
            majorKey,
            subjectKey,
            studentId,
            studentUid,
            studentName,
            images,
            submittedAt,
            status,
            grade,
            teacherFeedback,
            gradedAt
        };
    }

    function filterSubmissions(submissionsList, opts) {
        const list = Array.isArray(submissionsList) ? submissionsList : [];
        const { filterMode, currentYear, currentMajor, currentSubject } = opts || {};

        return list.filter(sub => {
            if (!sub) return false;
            if (filterMode === 'all_pending') {
                return sub.status === 'pending_teacher' || sub.grade === null;
            }
            if (filterMode === 'graded') {
                return sub.status === 'graded' && sub.grade !== null;
            }
            if (filterMode === 'current_subject') {
                const yearMatch = !currentYear || sub.yearKey === currentYear || sub.year === resolveYearLabel(currentYear);
                const majorMatch = !currentMajor || sub.majorKey === currentMajor || sub.major === resolveMajorLabel(currentMajor);
                const subjectMatch = !currentSubject || sub.subjectKey === currentSubject || sub.subject === resolveSubjectLabel(currentSubject);
                return yearMatch && majorMatch && subjectMatch;
            }
            return true; // 'all'
        }).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
    }

    function validateGrade(gradeVal) {
        if (gradeVal === '' || gradeVal === null || gradeVal === undefined) {
            return { valid: false, grade: null, error: 'أدخل العلامة المستحقة للطالب' };
        }
        const num = Number(gradeVal);
        if (isNaN(num)) {
            return { valid: false, grade: null, error: 'العلامة يجب أن تكون رقماً' };
        }
        if (num < 0 || num > 20) {
            return { valid: false, grade: null, error: 'العلامة يجب أن تكون بين 0 و 20' };
        }
        const rounded = Math.round(num * 10) / 10;
        return { valid: true, grade: rounded };
    }

    return {
        SPECS,
        SUBJECTS,
        YEARS,
        resolveYearLabel,
        resolveMajorLabel,
        resolveSubjectLabel,
        extractImageUrls,
        normalizeSubmission,
        filterSubmissions,
        validateGrade
    };
}));
