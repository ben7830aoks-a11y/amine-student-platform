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

    const PRESET_TEACHERS = [
        { id: 'T-101', name: 'أ. أمين', role: 'خوارزميات وجبر' },
        { id: 'T-102', name: 'د. بلقاسم', role: 'رياضيات وتحليل' },
        { id: 'T-103', name: 'أ. سارة', role: 'نظم وهندسة برمجيات' }
    ];

    function normalizeAccountId(raw) {
        if (!raw) return '';
        return String(raw).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    }

    function normalizeTeacherId(raw) {
        if (!raw) return '';
        let s = String(raw).trim().toUpperCase();
        if (/^\d{2,6}$/.test(s)) {
            s = 'T-' + s;
        } else if (!s.startsWith('T-') && !s.startsWith('PROF-')) {
            s = 'T-' + s;
        }
        return s.replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    }

    function validateTeacherId(raw, isOptional = false) {
        const cleaned = normalizeTeacherId(raw);
        if (!cleaned) {
            if (isOptional) return { valid: true, teacherId: '', name: 'بدون توجيه خاص (الكل)' };
            return { valid: false, teacherId: '', error: 'يرجى إدخال أو اختيار معرّف الأستاذ (مثال: T-101)' };
        }
        if (cleaned.length < 3) {
            return { valid: false, teacherId: cleaned, error: 'معرّف الأستاذ قصير جداً (مثال: T-101)' };
        }
        const preset = PRESET_TEACHERS.find(t => t.id === cleaned);
        const name = preset ? `${preset.name} (${preset.role})` : `الأستاذ (${cleaned})`;
        return { valid: true, teacherId: cleaned, name, preset: !!preset };
    }

    function resolveTeacherName(teacherId) {
        if (!teacherId) return '';
        const cleaned = normalizeTeacherId(teacherId);
        const preset = PRESET_TEACHERS.find(t => t.id === cleaned);
        return preset ? preset.name : `الأستاذ #${cleaned}`;
    }

    function extractMistakesList(raw) {
        if (!raw) return [];
        const arr = Array.isArray(raw) ? raw : (typeof raw === 'object' ? Object.values(raw) : []);
        return arr.map((item, idx) => {
            if (!item || typeof item !== 'object') return null;
            const itemNumber = String(item.itemNumber || item.number || (idx + 1)).trim();
            const title = String(item.title || item.name || ('خطأ #' + itemNumber)).trim();
            const mistake = String(item.mistake || item.error || item.desc || '').trim();
            const correction = String(item.correction || item.fix || item.correct || '').trim();
            const penalty = Number(item.penalty != null ? item.penalty : (item.deduction != null ? item.deduction : 0)) || 0;
            const box = Array.isArray(item.box_2d) ? item.box_2d : (Array.isArray(item.box) ? item.box : null);
            return {
                id: 'm_' + idx,
                itemNumber,
                title,
                mistake,
                correction,
                penalty: Math.abs(penalty),
                box_2d: box
            };
        }).filter(Boolean);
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

        const accountId = normalizeAccountId(d.accountId || d.studentAccountId || '');
        const studentId = String(d.studentId || accountId || d.id || '').replace(/^#/, '').trim() || '1001';
        const studentUid = String(d.studentUid || d.uid || '').trim();
        const studentName = String(d.studentName || d.name || ('طالب #' + studentId)).trim() || 'طالب';

        // Teacher routing (supports both 6-char account IDs and legacy T-* IDs)
        const rawTeacher = String(d.teacherId || d.targetTeacherId || '').trim();
        const teacherAccountId = normalizeAccountId(d.teacherAccountId || (/^[A-Za-z0-9]{1,6}$/.test(rawTeacher) ? rawTeacher : ''));
        const teacherId = /^[A-Za-z0-9]{6}$/.test(rawTeacher) ? rawTeacher.toUpperCase() : normalizeTeacherId(rawTeacher);
        const teacherName = String(d.teacherName || (teacherAccountId ? `الأستاذ #${teacherAccountId}` : resolveTeacherName(teacherId))).trim();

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

        // AI Mistakes breakdown & annotated paper image
        const mistakes = extractMistakesList(d.mistakes);
        const annotatedImageUrl = String(d.annotatedImageUrl || d.correctedImageUrl || '').trim();
        const annotations = Array.isArray(d.annotations) ? d.annotations : [];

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
            accountId: accountId || normalizeAccountId(studentId),
            studentId,
            studentUid,
            studentName,
            teacherId,
            teacherAccountId,
            teacherName,
            images,
            submittedAt,
            status,
            grade,
            teacherFeedback,
            gradedAt,
            mistakes,
            annotatedImageUrl,
            annotations
        };
    }

    function matchesExerciseIdQuery(exercise, commentsList, rawQuery) {
        const q = normalizeAccountId(rawQuery);
        if (!q) return true;
        const ex = exercise || {};
        const candidates = [
            ex.teacherId,
            ex.authorId,
            ex.studentId,
            ex.accountId,
            ex.createdBy
        ].map(v => String(v || '').replace(/^#/, '').toUpperCase());

        if (candidates.some(c => c && c.includes(q))) return true;

        const comms = Array.isArray(commentsList) ? commentsList : [];
        for (const c of comms) {
            if (!c) continue;
            const cId = String(c.authorId || c.authorUid || '').replace(/^#/, '').toUpperCase();
            if (cId && cId.includes(q)) return true;
            const replies = Array.isArray(c.replies) ? c.replies : (c.replies && typeof c.replies === 'object' ? Object.values(c.replies) : []);
            for (const r of replies) {
                if (!r) continue;
                const rId = String(r.authorId || r.authorUid || '').replace(/^#/, '').toUpperCase();
                if (rId && rId.includes(q)) return true;
            }
        }
        return false;
    }

    function filterSubmissions(submissionsList, opts) {
        const list = Array.isArray(submissionsList) ? submissionsList : [];
        const { filterMode, currentYear, currentMajor, currentSubject, filterTeacherId, myTeacherId, searchId } = opts || {};
        const normSearchId = normalizeAccountId(searchId || '');

        return list.filter(sub => {
            if (!sub) return false;

            // Search by 6-char ID across student and teacher IDs
            if (normSearchId) {
                const idCandidates = [
                    sub.accountId,
                    sub.studentId,
                    sub.teacherId,
                    sub.teacherAccountId,
                    sub.studentUid
                ].map(v => String(v || '').replace(/^#/, '').toUpperCase());
                if (!idCandidates.some(v => v && v.includes(normSearchId))) {
                    return false;
                }
            }

            // Teacher ID routing filter
            if (filterTeacherId === 'mine') {
                const rawMine = String(myTeacherId || '').trim().toUpperCase();
                const normMine = normalizeTeacherId(myTeacherId);
                const acctMine = normalizeAccountId(myTeacherId);
                if (rawMine && sub.teacherId) {
                    const matches = sub.teacherId === rawMine || sub.teacherId === normMine || sub.teacherAccountId === acctMine;
                    if (!matches) return false;
                }
            } else if (filterTeacherId && filterTeacherId !== 'all') {
                const targetTeacher = normalizeTeacherId(filterTeacherId);
                const rawTarget = String(filterTeacherId).trim().toUpperCase();
                if (sub.teacherId !== targetTeacher && sub.teacherId !== rawTarget && sub.teacherAccountId !== rawTarget) {
                    return false;
                }
            }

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

    function normalizeAiGradingResult(raw) {
        let obj = raw;
        if (typeof raw === 'string') {
            try {
                const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
                obj = JSON.parse(cleaned);
            } catch (_) {
                obj = {};
            }
        }
        if (!obj || typeof obj !== 'object') obj = {};

        let grade = (obj.grade !== undefined && obj.grade !== null) ? Number(obj.grade) : null;
        if (grade === null || isNaN(grade)) {
            grade = 15; // default fallback if unparseable
        }
        grade = Math.max(0, Math.min(20, Math.round(grade * 10) / 10));

        const summary = String(obj.summary || obj.feedback || obj.overallFeedback || 'تم فحص الورقة وتحديد الملاحظات.').trim();
        const mistakes = extractMistakesList(obj.mistakes || obj.errors);
        const annotations = Array.isArray(obj.annotations) ? obj.annotations.map(a => {
            if (!a || typeof a !== 'object') return null;
            return {
                type: String(a.type || 'wrong').toLowerCase(),
                label: String(a.label || a.title || 'ملاحظة').trim(),
                comment: String(a.comment || a.note || '').trim(),
                box_2d: Array.isArray(a.box_2d) ? a.box_2d : (Array.isArray(a.box) ? a.box : null)
            };
        }).filter(Boolean) : [];

        return {
            grade,
            maxGrade: 20,
            summary,
            mistakes,
            annotations
        };
    }

    function summarizePersonActivity(exercisesList, commentsMap, submissionsList, rawQuery) {
        const q = normalizeAccountId(rawQuery);
        if (!q) return { query: '', exercisesCount: 0, submissionsCount: 0 };
        const exArr = Array.isArray(exercisesList) ? exercisesList : [];
        const comms = commentsMap && typeof commentsMap === 'object' ? commentsMap : {};
        const subArr = Array.isArray(submissionsList) ? submissionsList : [];

        const exercisesCount = exArr.filter(ex => matchesExerciseIdQuery(ex, comms[ex && ex.id], q)).length;
        const submissionsCount = filterSubmissions(subArr, { filterMode: 'all', searchId: q }).length;
        return {
            query: q,
            exercisesCount,
            submissionsCount
        };
    }

    return {
        SPECS,
        SUBJECTS,
        YEARS,
        PRESET_TEACHERS,
        resolveYearLabel,
        resolveMajorLabel,
        resolveSubjectLabel,
        extractImageUrls,
        normalizeAccountId,
        normalizeTeacherId,
        validateTeacherId,
        resolveTeacherName,
        extractMistakesList,
        normalizeSubmission,
        matchesExerciseIdQuery,
        summarizePersonActivity,
        filterSubmissions,
        validateGrade,
        normalizeAiGradingResult
    };
}));
