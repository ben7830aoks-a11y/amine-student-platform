/* ==========================================================================
   exams.js  (الاختبارات - منصة طلاب الأمين)
   - Permanent cleanup of bot/junk exercises from Firebase Database
   - 6-character alphanumeric account ID in photo/text grading submission
   - Facebook-style comments + nested threaded replies + live image previews
   - Teacher submissions & AI/manual paper grading strictly via 6-char teacherId
   ========================================================================== */
(function () {
    const SPECS = { info: 'إعلام آلي', math: 'رياضيات' };
    const SUBJECTS = { algebra: 'جبر', analysis: 'تحليل' };
    const YEARS = { y1: 'السنة الأولى', y2: 'السنة الثانية', y3: 'السنة الثالثة' };
    const MAX_IMAGES = 3;
    const MAX_SIDE = 1400;
    const LS_SUBMIT_ACCT_ID = 'ssp_last_submit_account_id';
    const LS_TEACHER_ACCT_ID = 'ssp_teacher_account_id';

    const SEED = {
        y1: {
            math: {
                algebra: [{
                    id: 'm1a1', title: 'استقلال المتجهات والأساس',
                    statement: 'في الفضاء R³ نعتبر المتجهات u = (1, 0, 1)، v = (0, 1, 1)، w = (1, 1, 2).\n1) أثبت أن المتجهات u و v و w مرتبطة خطياً.\n2) أوجد علاقة خطية غير تافهة بينها.',
                    solution: 'w = u + v، إذن 1·u + 1·v − 1·w = 0 مع معاملات غير معدومة، فالمتجهات مرتبطة خطياً.',
                    verified: true, source: 'platform'
                }],
                analysis: [{
                    id: 'm1n1', title: 'نهاية أساسية للدوال الأسية',
                    statement: 'احسب النهاية: lim(x→0) sin(3x) / x، مع تبرير الخطوات بالتفصيل.',
                    solution: 'sin(3x)/x = 3 · sin(3x)/(3x)، وعندما x→0 يكون sin(3x)/(3x)→1، فالنهاية = 3.',
                    verified: true, source: 'platform'
                }]
            },
            info: {
                algebra: [{
                    id: 'i1a1', title: 'حساب المعادلات في Z/5Z',
                    statement: 'في الحلقة Z/5Z، حُلّ المعادلة 2x + 1 = 0 وبيّن خطوات الحل.',
                    solution: '2x = −1 = 4 (mod 5)، وبما أن 2·2 = 4 فإن x = 2 (mod 5).',
                    verified: true, source: 'platform'
                }],
                analysis: [{
                    id: 'i1n1', title: 'تكامل الدوال بالتجزئة',
                    statement: 'احسب التكامل: ∫ من 0 إلى 1 للدالة x·eˣ dx، باستعمال التجزئة.',
                    solution: 'نضع u = x و dv = eˣ dx، فيكون التكامل = [x·eˣ − eˣ] من 0 إلى 1 = 1.',
                    verified: true, source: 'platform'
                }]
            }
        }
    };

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length ? firebase.database() : null);
    const ts = () => (firebase.database && firebase.database.ServerValue ? firebase.database.ServerValue.TIMESTAMP : Date.now());
    const esc = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const msg = (t, bad) => { const el = $('exStatus'); if (el) { el.textContent = t || ''; el.style.color = bad ? '#ef4444' : '#059669'; } };
    const U = () => window.ExamsUtils || null;

    let items = [];
    let shots = [];
    let view = 'list'; // 'list' | 'correct' | 'history' | 'teacher'
    let attempted = {};          // exId -> result object
    let submissions = {};        // subId -> normalized submission object
    let studentSubmissions = {}; // subId -> normalized submission object for current student
    let tchFilterMode = 'mine';  // 'mine' | 'all_pending' | 'current_subject' | 'graded' | 'all'
    let tchDirectPhoto = null;
    let transcript = '';
    let pendingEx = null;
    let shareImgs = { statement: [], solution: [] };
    let isTeacherMode = false;
    let realtimeBound = false;
    let activeCommentRefs = [];
    let isLoadingList = false;
    let lastLoadFailed = false;
    let pendingDeleteId = null;

    // Track expanded discussion threads & duplicate-submit locks
    const openCommentThreads = new Set();
    const inFlightOps = new Set();

    // Facebook-style comments & nested replies draft state (kept strictly inside module, accessed via window handlers)
    const commentsData = {};     // exId -> array of comments (each has replies array)
    const commentDrafts = {};    // exId -> { text: '', images: [] }
    const replyDrafts = {};      // `${exId}::${commentId}` -> { open: bool, text: '', images: [] }

    const MAX_SHARE_IMGS = 2;
    const MAX_B64 = 300000;

    function sanitizeAcctId(raw) {
        const utils = U();
        if (utils && typeof utils.normalizeAccountId === 'function') {
            return utils.normalizeAccountId(raw);
        }
        return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
    }

    function getDefaultAccountId() {
        const curUser = window.currentUser || {};
        return sanitizeAcctId(
            curUser.id ||
            localStorage.getItem('ssp_ff_player_id') ||
            ''
        );
    }

    function getSubmitAccountId() {
        const inputEl = $('exSubmitAccountId');
        const fromInput = inputEl ? sanitizeAcctId(inputEl.value) : '';
        if (fromInput) return fromInput;
        try {
            const stored = sanitizeAcctId(localStorage.getItem(LS_SUBMIT_ACCT_ID));
            if (stored) return stored;
        } catch (_) {}
        return getDefaultAccountId();
    }

    function getTeacherAccountId() {
        const inputEl = $('tchAccountIdInput');
        const fromInput = inputEl ? sanitizeAcctId(inputEl.value) : '';
        if (fromInput) return fromInput;
        try {
            const stored = sanitizeAcctId(localStorage.getItem(LS_TEACHER_ACCT_ID));
            if (stored) return stored;
        } catch (_) {}
        return getDefaultAccountId();
    }

    function syncAccountIdInputs() {
        const submitInput = $('exSubmitAccountId');
        if (submitInput && !submitInput.value) {
            let prefill = '';
            try { prefill = sanitizeAcctId(localStorage.getItem(LS_SUBMIT_ACCT_ID)); } catch (_) {}
            if (!prefill) prefill = getDefaultAccountId();
            if (prefill) submitInput.value = prefill;
        }

        const tchId = getTeacherAccountId();
        const tchInput = $('tchAccountIdInput');
        if (tchInput && !tchInput.value && tchId) {
            tchInput.value = tchId;
        }
        const badge = $('tchActiveIdBadge');
        if (badge) badge.textContent = tchId || '—';
    }

    window.onExAccountIdInput = function (val) {
        const cleaned = sanitizeAcctId(val);
        const el = $('exSubmitAccountId');
        if (el && el.value !== cleaned) el.value = cleaned;
        try { localStorage.setItem(LS_SUBMIT_ACCT_ID, cleaned); } catch (_) {}
    };

    window.onTchAccountIdInput = function (val) {
        const cleaned = sanitizeAcctId(val);
        const el = $('tchAccountIdInput');
        if (el && el.value !== cleaned) el.value = cleaned;
        try { localStorage.setItem(LS_TEACHER_ACCT_ID, cleaned); } catch (_) {}
        const badge = $('tchActiveIdBadge');
        if (badge) badge.textContent = cleaned || '—';
        if (view === 'teacher') renderTeacher();
    };

    function getPersonSearchQuery() {
        return sanitizeAcctId(($('exPersonIdInput') && $('exPersonIdInput').value) || '');
    }

    function renderPersonSummary() {
        const bar = $('exPersonSummaryBar');
        const q = getPersonSearchQuery();
        $('exPersonIdClearBtn')?.classList.toggle('hidden', !q.length);
        if (!bar) return;
        if (!q) {
            bar.classList.add('hidden');
            bar.innerHTML = '';
            return;
        }
        const utils = U();
        const allSubs = Object.values(submissions)
            .concat(Object.values(studentSubmissions))
            .filter((v, i, a) => v && a.findIndex(t => t.id === v.id) === i);
        const summary = utils && typeof utils.summarizePersonActivity === 'function'
            ? utils.summarizePersonActivity(items, commentsData, allSubs, q)
            : { query: q, exercisesCount: 0, submissionsCount: 0 };

        bar.classList.remove('hidden');
        bar.innerHTML = `
            <div class="ex-person-summary-text">
                <strong>#${esc(summary.query)}</strong>
                <span class="ex-meta-sep">·</span>
                <span>التمارين: ${summary.exercisesCount}</span>
                <span class="ex-meta-sep">·</span>
                <span>الأوراق والحلول: ${summary.submissionsCount}</span>
            </div>
            <button type="button" class="ex-person-reset-btn" onclick="clearExPersonId()">عرض الكل ✕</button>
        `;
    }

    function refreshAllPersonFilteredViews() {
        renderPersonSummary();
        if (view === 'list') renderList();
        if (view === 'correct') renderCorrectPicker();
        if (view === 'history') renderHistory();
        if (view === 'teacher' && isTeacherMode) renderTeacher();
    }

    window.onExPersonIdInput = function (val) {
        const cleaned = sanitizeAcctId(val);
        const el = $('exPersonIdInput');
        if (el && el.value !== cleaned) el.value = cleaned;
        refreshAllPersonFilteredViews();
    };

    window.searchExPersonById = function () {
        const el = $('exPersonIdInput');
        const q = sanitizeAcctId(el ? el.value : '');
        if (el && el.value !== q) el.value = q;
        if (!q) {
            msg('أدخل معرّف الشخص (6 رموز) للبحث', true);
            el?.focus();
            refreshAllPersonFilteredViews();
            return;
        }
        refreshAllPersonFilteredViews();
        const utils = U();
        const allSubs = Object.values(submissions)
            .concat(Object.values(studentSubmissions))
            .filter((v, i, a) => v && a.findIndex(t => t.id === v.id) === i);
        const summary = utils && typeof utils.summarizePersonActivity === 'function'
            ? utils.summarizePersonActivity(items, commentsData, allSubs, q)
            : { exercisesCount: 0, submissionsCount: 0 };
        const total = summary.exercisesCount + summary.submissionsCount;
        msg(total ? `تم العثور على ${summary.exercisesCount} تمارين و ${summary.submissionsCount} حلول للمعرّف #${q}` : `لا يوجد نشاط مسجّل للمعرّف #${q}`, !total);
    };

    window.clearExPersonId = function () {
        const el = $('exPersonIdInput');
        if (el) el.value = '';
        refreshAllPersonFilteredViews();
        el?.focus();
    };

    function getDisplayName() {
        const curUser = window.currentUser || {};
        return String(curUser.username || $('navUsername')?.textContent || 'طالب').trim() || 'طالب';
    }

    function fill(sel, map) {
        const el = $(sel); if (!el) return;
        el.innerHTML = '';
        Object.keys(map).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = map[k]; el.appendChild(o); });
    }
    function toArr(o) { return o ? Object.values(o) : []; }
    function safeImgUrl(raw) {
        const val = String(raw || '').trim();
        if (!val) return '';
        const resolved = (window.ImageServer && typeof window.ImageServer.resolveUrl === 'function')
            ? window.ImageServer.resolveUrl(val)
            : val;
        if (resolved.startsWith('/api/') || /^https?:\/\//i.test(resolved)) return resolved;
        if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(resolved)) return resolved;
        return '';
    }
    function imgSrc(i) {
        if (!i) return '';
        if (typeof i === 'string') return safeImgUrl(i);
        if (i.id) return safeImgUrl(i.id);
        if (i.url) return safeImgUrl(i.url);
        if (i.serverUrl) return safeImgUrl(i.serverUrl);
        if (i.previewUrl) return safeImgUrl(i.previewUrl);
        if (i.mime && i.data) return safeImgUrl('data:' + i.mime + ';base64,' + i.data);
        return '';
    }

    function current() {
        return {
            y: $('exYear')?.value || 'y1',
            s: $('exSpec')?.value || 'math',
            sub: $('exSubject')?.value || 'algebra'
        };
    }

    window.exHandleImgError = function (imgEl) {
        if (!imgEl || imgEl.dataset.fallbackApplied) return;
        imgEl.dataset.fallbackApplied = '1';
        const fallback = document.createElement('div');
        fallback.className = 'ex-img-fallback';
        fallback.textContent = '🖼️ تعذر عرض الصورة';
        imgEl.replaceWith(fallback);
    };

    function updateNetworkBanner(customMsg) {
        const banner = $('exNetworkBanner');
        const msgEl = $('exNetworkMsg');
        if (!banner) return;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (offline || lastLoadFailed || customMsg) {
            if (msgEl) {
                msgEl.textContent = customMsg || (offline
                    ? '⚠️ أنت غير متصل بالإنترنت حالياً — ستتوفر التمارين المحلية فقط حتى يعود الاتصال.'
                    : '⚠️ تعذر تحديث البيانات من الخادم. تحقق من الشبكة وأعد المحاولة.');
            }
            banner.classList.remove('hidden');
        } else {
            banner.classList.add('hidden');
        }
    }

    window.exRetryLoad = function () {
        lastLoadFailed = false;
        updateNetworkBanner();
        load();
    };

    function skeletonCardsHtml(count) {
        return Array.from({ length: count || 3 }).map(() => `
            <div class="ex-skeleton-card" aria-hidden="true">
                <div class="ex-skeleton-line w-40"></div>
                <div class="ex-skeleton-line w-70"></div>
                <div class="ex-skeleton-line w-95"></div>
                <div class="ex-skeleton-line w-60"></div>
            </div>
        `).join('');
    }

    function formatRelativeTime(timestamp) {
        const t = Number(timestamp);
        if (!t) return 'الآن';
        const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
        if (diffSec < 60) return 'الآن';
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `منذ ${diffMin} د`;
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return `منذ ${diffHr} س`;
        const diffDays = Math.floor(diffHr / 24);
        if (diffDays < 7) return `منذ ${diffDays} ي`;
        try {
            return new Date(t).toLocaleDateString('ar', { month: 'short', day: 'numeric' });
        } catch (_) {
            return '';
        }
    }

    function detachCommentListeners() {
        activeCommentRefs.forEach(({ ref, cb }) => {
            try { ref.off('value', cb); } catch (_) {}
        });
        activeCommentRefs = [];
    }

    function isJunkExerciseRecord(v) {
        const title = String(v.title || '').trim();
        const statement = String(v.statement || '').trim();
        const hasImgs = v.statementImages && Object.keys(v.statementImages).length > 0;
        if (!title || title === 'تمرين' || title.length < 3 || /^[.!?\-_\s]+$/.test(title)) return true;
        if (!hasImgs && (statement.length < 10 || /^[.!?\-_\s]+$/.test(statement))) return true;
        if (v.studentName === 'طالب' && statement.length < 15 && !hasImgs) return true;
        return false;
    }

    // Load exercises list and permanently delete bot/junk exercises from Firebase
    async function load() {
        const { y, s, sub } = current();
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        items = seed.map(x => Object.assign({}, x, { source: 'platform' }));
        detachCommentListeners();
        lastLoadFailed = false;

        const d = db();
        if (d) {
            isLoadingList = true;
            if (view === 'list' && $('exList')) {
                $('exList').innerHTML = skeletonCardsHtml(3);
            }
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get();
                if (snap && snap.forEach) {
                    snap.forEach(c => {
                        const v = c.val() || {};
                        if (!v.verified && isJunkExerciseRecord(v)) {
                            d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + c.key).remove().catch(() => {});
                            return;
                        }
                        items.push({
                            id: c.key,
                            title: v.title || 'تمرين',
                            statement: v.statement || '',
                            solution: v.solution || '',
                            verified: !!v.verified,
                            source: v.source || 'platform',
                            createdBy: v.createdBy || '',
                            teacherId: v.teacherId || '',
                            authorId: v.authorId || '',
                            studentName: v.studentName || '',
                            statementImages: toArr(v.statementImages),
                            solutionImages: toArr(v.solutionImages)
                        });
                    });
                }
            } catch (_) {
                lastLoadFailed = true;
            } finally {
                isLoadingList = false;
            }

            // Bind real-time comment listeners once per loaded exercise
            items.forEach(it => {
                const ref = d.ref('exerciseComments/' + y + '/' + s + '/' + sub + '/' + it.id);
                const cb = (snap) => {
                    const list = [];
                    if (snap && snap.forEach) {
                        snap.forEach(child => {
                            const val = child.val() || {};
                            const rawReplies = val.replies && typeof val.replies === 'object' ? Object.entries(val.replies) : [];
                            const replies = rawReplies.map(([rKey, rVal]) => ({
                                id: rKey,
                                ...(rVal || {})
                            })).sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));

                            list.push({
                                id: child.key,
                                ...val,
                                replies
                            });
                        });
                    }
                    list.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
                    commentsData[it.id] = list;
                    if (view === 'list') {
                        updateCommentsThreadDom(it.id);
                    }
                };
                ref.on('value', cb, () => {});
                activeCommentRefs.push({ ref, cb });
            });
        }
        updateNetworkBanner();
        initRealtimeListeners();
        render();
    }

    // Bind real-time listeners for submissions and student history
    function initRealtimeListeners() {
        const d = db();
        const u = uid();
        if (!d || realtimeBound) return;
        realtimeBound = true;

        const utils = U();

        const handleSubSnap = (snap) => {
            if (!snap) return;
            const curAcct = getDefaultAccountId();
            snap.forEach(c => {
                const norm = utils ? utils.normalizeSubmission(c.key, c.val()) : { id: c.key, ...(c.val() || {}) };
                submissions[c.key] = norm;
                if (norm.studentUid === u || (curAcct && (norm.studentId === curAcct || norm.accountId === curAcct))) {
                    studentSubmissions[c.key] = norm;
                }
            });
            if (getPersonSearchQuery()) renderPersonSummary();
            renderTeacher();
            renderHistory();
        };

        d.ref('submissions').on('value', handleSubSnap, () => {});
        d.ref('examSubmissions').on('value', handleSubSnap, () => {});

        if (u) {
            d.ref('studentSubmissions/' + u).on('value', (snap) => {
                if (!snap) return;
                snap.forEach(c => {
                    const norm = utils ? utils.normalizeSubmission(c.key, c.val()) : { id: c.key, ...(c.val() || {}) };
                    studentSubmissions[c.key] = norm;
                    submissions[c.key] = norm;
                });
                if (getPersonSearchQuery()) renderPersonSummary();
                renderHistory();
                renderTeacher();
            }, () => {});

            d.ref('userExamResults/' + u).on('value', (snap) => {
                if (!snap) return;
                attempted = {};
                snap.forEach(c => { attempted[c.key] = c.val() || {}; });
                renderHistory();
                renderList();
            }, () => {});
        }
    }

    function visibleItems() {
        const q = String(($('exSearch') && $('exSearch').value) || '').trim().toLowerCase();
        const qId = getPersonSearchQuery();
        const f = ($('exFilter') && $('exFilter').value) || 'all';
        const utils = U();
        return items.filter(it => {
            const text = (it.title + ' ' + it.statement).toLowerCase();
            if (q && !text.includes(q)) return false;
            if (qId) {
                const comms = commentsData[it.id] || [];
                const idMatch = utils && typeof utils.matchesExerciseIdQuery === 'function'
                    ? utils.matchesExerciseIdQuery(it, comms, qId)
                    : [it.teacherId, it.authorId, it.createdBy].some(v => String(v || '').toUpperCase().includes(qId));
                if (!idMatch) return false;
            }
            const res = attempted[it.id];
            const done = res && res.score !== undefined;
            if (f === 'todo' && done) return false;
            if (f === 'done' && !done) return false;
            if (f === 'mine' && it.createdBy !== uid()) return false;
            if (f === 'pending' && it.verified) return false;
            return true;
        });
    }

    function render() {
        const curUser = window.currentUser || {};
        const isAuthTeacher = curUser.email === 'ben7830aoks@gmail.com' || localStorage.getItem('ssp_teacher_mode') === '1';
        isTeacherMode = isAuthTeacher;

        const teacherTab = $('exTabTeacher');
        if (teacherTab) teacherTab.classList.toggle('hidden', !isTeacherMode);

        document.querySelectorAll('.ex-tab').forEach(b => {
            const active = b.dataset.view === view;
            b.classList.toggle('active', active);
            b.setAttribute('aria-selected', active ? 'true' : 'false');
        });

        $('exViewList')?.classList.toggle('hidden', view !== 'list');
        $('exViewCorrect')?.classList.toggle('hidden', view !== 'correct');
        $('exViewHistory')?.classList.toggle('hidden', view !== 'history');
        $('exViewTeacher')?.classList.toggle('hidden', view !== 'teacher');

        const teacherBadge = $('exTeacherToggleBtn');
        if (teacherBadge) {
            teacherBadge.textContent = isTeacherMode ? '👑 وضع الأستاذ ✓' : '🎓 وضع الأستاذ';
            teacherBadge.className = isTeacherMode ? 'ex-teacher-toggle active' : 'ex-teacher-toggle';
            teacherBadge.setAttribute('aria-pressed', isTeacherMode ? 'true' : 'false');
        }

        syncAccountIdInputs();
        updateNetworkBanner();
        renderPersonSummary();

        if (view === 'list') renderList();
        if (view === 'correct') renderCorrectPicker();
        if (view === 'history') renderHistory();
        if (view === 'teacher' && isTeacherMode) renderTeacher();
    }

    window.toggleTeacherMode = function () {
        const cur = localStorage.getItem('ssp_teacher_mode') === '1';
        localStorage.setItem('ssp_teacher_mode', cur ? '0' : '1');
        if (cur && view === 'teacher') view = 'list';
        msg(cur ? 'تم إلغاء وضع الأستاذ' : 'تم تفعيل وضع الأستاذ وتصحيح التمارين ✅');
        render();
    };

    /* ================= Facebook-Style Comments, Replies & Live Previews ================= */
    function getCommentDraft(exId) {
        if (!commentDrafts[exId]) commentDrafts[exId] = { text: '', images: [] };
        return commentDrafts[exId];
    }

    function getReplyDraft(exId, commentId) {
        const key = `${exId}::${commentId}`;
        if (!replyDrafts[key]) replyDrafts[key] = { open: false, text: '', images: [] };
        return replyDrafts[key];
    }

    async function readCommentImageFile(file, scope) {
        if (window.ImageServer && typeof window.ImageServer.uploadFile === 'function') {
            const up = await window.ImageServer.uploadFile(file, { scope, maxDim: 1000, quality: 0.78, allowFallbackDataUrl: true });
            if (up.fromServer && up.id) {
                return { mime: up.mime, id: up.id, url: up.url, previewUrl: up.fullUrl };
            }
            if (up.dataBase64 && up.dataBase64.length <= MAX_B64) {
                return { mime: up.mime, data: up.dataBase64, url: up.dataUrl, previewUrl: up.previewSrc };
            }
        }
        return smallJpeg(file);
    }

    function renderCommentPreviewHtml(exId) {
        const draft = getCommentDraft(exId);
        if (!draft.images.length) return '';
        return `<div class="ex-comment-thumbs">${draft.images.map((img, idx) => `
            <div class="ex-comment-thumb">
                <img src="${esc(safeImgUrl(img.previewUrl || img.url || imgSrc(img)))}" alt="معاينة">
                <button type="button" class="ex-rm" onclick="exCommentRmImg('${esc(exId)}', ${idx})" aria-label="حذف الصورة">✕</button>
            </div>
        `).join('')}</div>`;
    }

    function renderReplyPreviewHtml(exId, commentId) {
        const draft = getReplyDraft(exId, commentId);
        if (!draft.images.length) return '';
        return `<div class="ex-comment-thumbs">${draft.images.map((img, idx) => `
            <div class="ex-comment-thumb">
                <img src="${esc(safeImgUrl(img.previewUrl || img.url || imgSrc(img)))}" alt="معاينة الرد">
                <button type="button" class="ex-rm" onclick="exReplyRmImg('${esc(exId)}', '${esc(commentId)}', ${idx})" aria-label="حذف الصورة">✕</button>
            </div>
        `).join('')}</div>`;
    }

    function renderSingleCommentHtml(exId, c) {
        const cImgs = (c.images ? Object.values(c.images) : []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
        const cImgsHtml = cImgs.length
            ? `<div class="ex-comment-media-grid">${cImgs.map(src => `<div class="ex-comment-img-card" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="صورة تعليق" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
            : '';

        const initial = String(c.authorName || 'ط').charAt(0);
        const acctBadge = c.authorId ? `<span class="ex-comment-id-badge">#${esc(c.authorId)}</span>` : '';
        const replyDraft = getReplyDraft(exId, c.id);
        const replies = Array.isArray(c.replies) ? c.replies : [];

        const repliesHtml = replies.length
            ? `<div class="ex-comment-replies">${replies.map(r => {
                const rImgs = (r.images ? Object.values(r.images) : []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
                const rImgsHtml = rImgs.length
                    ? `<div class="ex-comment-media-grid">${rImgs.map(src => `<div class="ex-comment-img-card" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="صورة رد" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
                    : '';
                const rInitial = String(r.authorName || 'ط').charAt(0);
                const rAcctBadge = r.authorId ? `<span class="ex-comment-id-badge">#${esc(r.authorId)}</span>` : '';
                return `
                    <div class="ex-comment-item">
                        <div class="ex-comment-avatar is-reply">${esc(rInitial)}</div>
                        <div class="ex-comment-body-wrap">
                            <div class="ex-comment-bubble">
                                <div class="ex-comment-header">
                                    <span class="ex-comment-author-meta">
                                        <span class="ex-comment-author">${esc(r.authorName || 'طالب')}</span>
                                        ${rAcctBadge}
                                    </span>
                                    <span class="ex-comment-time">${formatRelativeTime(r.timestamp)}</span>
                                </div>
                                ${r.text ? `<div class="ex-comment-text">${esc(r.text).replace(/\n/g, '<br>')}</div>` : ''}
                                ${rImgsHtml}
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}</div>`
            : '';

        const replyComposerHtml = `
            <div id="ex-reply-box-${esc(exId)}-${esc(c.id)}" class="ex-reply-form ${replyDraft.open ? '' : 'hidden'}">
                <div class="ex-comment-form" style="margin-top:0;">
                    <input type="text" id="ex-reply-input-${esc(exId)}-${esc(c.id)}" class="ex-comment-input" placeholder="اكتب رداً أو أرفق صورة..." value="${esc(replyDraft.text || '')}" oninput="exReplyTextChanged('${esc(exId)}', '${esc(c.id)}', this.value)">
                    <label class="word-tool-btn" style="cursor:pointer; min-height:40px; padding:7px 12px; font-size:12px; background:var(--c-surface); border:1px solid var(--c-border); display:inline-flex; align-items:center; gap:4px;">
                        <span>📷</span>
                        <input type="file" accept="image/*" multiple hidden onchange="exReplyAddImgs('${esc(exId)}', '${esc(c.id)}', this.files); this.value='';">
                    </label>
                    <button type="button" id="ex-reply-btn-${esc(exId)}-${esc(c.id)}" class="vc-btn vc-btn-primary" onclick="exSubmitReply('${esc(exId)}', '${esc(c.id)}')" style="min-height:40px; color:#fff; padding:7px 14px; font-size:12px; font-weight:700;">نشر الرد</button>
                    <button type="button" class="word-tool-btn" onclick="exToggleReply('${esc(exId)}', '${esc(c.id)}')" style="min-height:40px; padding:7px 10px; font-size:12px;">إلغاء</button>
                </div>
                <div id="ex-reply-preview-${esc(exId)}-${esc(c.id)}">${renderReplyPreviewHtml(exId, c.id)}</div>
            </div>
        `;

        return `
            <div class="ex-comment-thread">
                <div class="ex-comment-item">
                    <div class="ex-comment-avatar">${esc(initial)}</div>
                    <div class="ex-comment-body-wrap">
                        <div class="ex-comment-bubble">
                            <div class="ex-comment-header">
                                <span class="ex-comment-author-meta">
                                    <span class="ex-comment-author">${esc(c.authorName || 'طالب')}</span>
                                    ${acctBadge}
                                </span>
                                <span class="ex-comment-time">${formatRelativeTime(c.timestamp)}</span>
                            </div>
                            ${c.text ? `<div class="ex-comment-text">${esc(c.text).replace(/\n/g, '<br>')}</div>` : ''}
                            ${cImgsHtml}
                        </div>
                        <div class="ex-comment-actions">
                            <button type="button" class="ex-comment-reply-btn" onclick="exToggleReply('${esc(exId)}', '${esc(c.id)}')">💬 رد${replies.length ? ` (${replies.length})` : ''}</button>
                        </div>
                        ${replyComposerHtml}
                        ${repliesHtml}
                    </div>
                </div>
            </div>
        `;
    }

    function buildCommentsListHtml(exId) {
        const exComms = commentsData[exId] || [];
        if (!exComms.length) {
            return '<div style="font-size:12.5px; color:var(--c-muted); text-align:center; padding:10px;">لا توجد تعليقات بعد. شارك حلك أو ناقش زملاءك هنا!</div>';
        }
        return exComms.map(c => renderSingleCommentHtml(exId, c)).join('');
    }

    window.exToggleCommentsThread = function (exId) {
        if (openCommentThreads.has(exId)) openCommentThreads.delete(exId);
        else openCommentThreads.add(exId);
        const bodyEl = $('ex-comments-body-' + exId);
        const toggleEl = $('ex-comments-toggle-' + exId);
        const isOpen = openCommentThreads.has(exId);
        if (bodyEl) bodyEl.classList.toggle('hidden', !isOpen);
        if (toggleEl) {
            toggleEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            const hint = toggleEl.querySelector('.ex-comments-toggle-hint');
            if (hint) hint.textContent = isOpen ? 'إخفاء ▲' : 'عرض والمشاركة ▼';
        }
    };

    function updateCommentsThreadDom(exId) {
        const listEl = $('ex-comments-list-' + exId);
        const countEl = $('ex-comments-count-' + exId);
        const previewEl = $('ex-comments-preview-' + exId);
        const exComms = commentsData[exId] || [];
        if (countEl) countEl.textContent = String(exComms.length);
        if (previewEl) {
            const last = exComms[exComms.length - 1];
            previewEl.textContent = last ? `${last.authorName || 'طالب'}: ${last.text || '📷 صورة حل'}` : '';
        }
        if (listEl) listEl.innerHTML = buildCommentsListHtml(exId);
    }

    function updateCommentPreviewDom(exId) {
        const prevEl = $('ex-comment-preview-' + exId);
        if (prevEl) prevEl.innerHTML = renderCommentPreviewHtml(exId);
    }

    function updateReplyPreviewDom(exId, commentId) {
        const prevEl = $('ex-reply-preview-' + exId + '-' + commentId);
        if (prevEl) prevEl.innerHTML = renderReplyPreviewHtml(exId, commentId);
    }

    window.exCommentTextChanged = function (exId, val) {
        getCommentDraft(exId).text = String(val || '');
    };

    window.exCommentAddImgs = async function (exId, files) {
        const draft = getCommentDraft(exId);
        const list = Array.from(files || []);
        if (!list.length) return;
        msg('⏳ جارٍ تجهيز الصورة للتعليق...');
        for (const f of list) {
            if (draft.images.length >= 2) { msg('الحد الأقصى صورتان لكل تعليق', true); break; }
            if (!/^image\//.test(f.type)) continue;
            try {
                const imgObj = await readCommentImageFile(f, 'exam-comments');
                draft.images.push(imgObj);
                openCommentThreads.add(exId);
                updateCommentPreviewDom(exId);
                msg('تم إرفاق الصورة بنجاح ✅');
            } catch (_) { msg('تعذرت قراءة الصورة', true); }
        }
    };

    window.exCommentRmImg = function (exId, idx) {
        const draft = getCommentDraft(exId);
        draft.images.splice(idx, 1);
        updateCommentPreviewDom(exId);
    };

    window.exSubmitComment = async function (exId) {
        const lockKey = 'comment:' + exId;
        if (inFlightOps.has(lockKey)) return;
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً لإضافة تعليق', true); return; }
        const draft = getCommentDraft(exId);
        const inputEl = $('ex-comment-input-' + exId);
        const text = String(inputEl ? inputEl.value : draft.text || '').trim();
        const imgs = draft.images || [];
        if (!text && !imgs.length) { msg('اكتب تعليقاً أو أرفق صورة للحل', true); return; }

        const btn = $('ex-comment-submit-' + exId);
        inFlightOps.add(lockKey);
        if (btn) { btn.disabled = true; btn.textContent = '⏳...'; }

        const authorName = getDisplayName();
        const authorId = getDefaultAccountId();
        const { y, s, sub } = current();

        const commentKey = d.ref('exerciseComments/' + y + '/' + s + '/' + sub + '/' + exId).push().key || ('c_' + Date.now());
        const commentRecord = {
            id: commentKey,
            authorUid: u,
            authorId,
            authorName,
            text: text.slice(0, 2000),
            images: toObj(imgs),
            timestamp: ts()
        };

        try {
            await d.ref('exerciseComments/' + y + '/' + s + '/' + sub + '/' + exId + '/' + commentKey).set(commentRecord);
            commentDrafts[exId] = { text: '', images: [] };
            openCommentThreads.add(exId);
            if (inputEl) inputEl.value = '';
            updateCommentPreviewDom(exId);
            msg('تم نشر التعليق بنجاح ✅');
        } catch (err) {
            msg('تعذر نشر التعليق: ' + ((err && err.code) || 'تحقق من الشبكة'), true);
        } finally {
            inFlightOps.delete(lockKey);
            if (btn) { btn.disabled = false; btn.textContent = 'نشر'; }
        }
    };

    window.exToggleReply = function (exId, commentId) {
        openCommentThreads.add(exId);
        const draft = getReplyDraft(exId, commentId);
        draft.open = !draft.open;
        const box = $('ex-reply-box-' + exId + '-' + commentId);
        if (box) {
            box.classList.toggle('hidden', !draft.open);
            if (draft.open) {
                const inp = $('ex-reply-input-' + exId + '-' + commentId);
                if (inp) inp.focus();
            }
        }
    };

    window.exReplyTextChanged = function (exId, commentId, val) {
        getReplyDraft(exId, commentId).text = String(val || '');
    };

    window.exReplyAddImgs = async function (exId, commentId, files) {
        const draft = getReplyDraft(exId, commentId);
        const list = Array.from(files || []);
        if (!list.length) return;
        msg('⏳ جارٍ تجهيز صورة الرد...');
        for (const f of list) {
            if (draft.images.length >= 2) { msg('الحد الأقصى صورتان لكل رد', true); break; }
            if (!/^image\//.test(f.type)) continue;
            try {
                const imgObj = await readCommentImageFile(f, 'exam-replies');
                draft.images.push(imgObj);
                updateReplyPreviewDom(exId, commentId);
                msg('تم إرفاق صورة الرد ✅');
            } catch (_) { msg('تعذرت قراءة الصورة', true); }
        }
    };

    window.exReplyRmImg = function (exId, commentId, idx) {
        const draft = getReplyDraft(exId, commentId);
        draft.images.splice(idx, 1);
        updateReplyPreviewDom(exId, commentId);
    };

    window.exSubmitReply = async function (exId, commentId) {
        const lockKey = 'reply:' + exId + ':' + commentId;
        if (inFlightOps.has(lockKey)) return;
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً لإضافة رد', true); return; }
        const draft = getReplyDraft(exId, commentId);
        const inputEl = $('ex-reply-input-' + exId + '-' + commentId);
        const text = String(inputEl ? inputEl.value : draft.text || '').trim();
        const imgs = draft.images || [];
        if (!text && !imgs.length) { msg('اكتب رداً أو أرفق صورة', true); return; }

        const btn = $('ex-reply-btn-' + exId + '-' + commentId);
        inFlightOps.add(lockKey);
        if (btn) { btn.disabled = true; btn.textContent = '⏳...'; }

        const authorName = getDisplayName();
        const authorId = getDefaultAccountId();
        const { y, s, sub } = current();

        const repliesRef = d.ref('exerciseComments/' + y + '/' + s + '/' + sub + '/' + exId + '/' + commentId + '/replies');
        const replyKey = repliesRef.push().key || ('r_' + Date.now());
        const replyRecord = {
            id: replyKey,
            parentId: commentId,
            authorUid: u,
            authorId,
            authorName,
            text: text.slice(0, 2000),
            images: toObj(imgs),
            timestamp: ts()
        };

        try {
            await repliesRef.child(replyKey).set(replyRecord);
            replyDrafts[`${exId}::${commentId}`] = { open: false, text: '', images: [] };
            if (inputEl) inputEl.value = '';
            updateReplyPreviewDom(exId, commentId);
            msg('تم نشر الرد بنجاح ✅');
        } catch (err) {
            msg('تعذر نشر الرد: ' + ((err && err.code) || 'تحقق من الشبكة'), true);
        } finally {
            inFlightOps.delete(lockKey);
            if (btn) { btn.disabled = false; btn.textContent = 'نشر الرد'; }
        }
    };

    function renderProgressBanner() {
        const banner = $('exProgressBanner');
        if (!banner) return;
        if (!items.length || isLoadingList) {
            banner.classList.add('hidden');
            return;
        }
        const total = items.length;
        const solvedCount = items.filter(it => attempted[it.id] && attempted[it.id].score !== undefined).length;
        const pct = Math.round((solvedCount / total) * 100);

        banner.classList.remove('hidden');
        banner.innerHTML = `
            <div class="ex-progress-info">
                <div class="ex-progress-top">
                    <span class="ex-progress-title">تقدمك في المادة</span>
                    <span class="ex-progress-ratio">${solvedCount} / ${total} (${pct}%)</span>
                </div>
                <div class="ex-progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
                    <div class="ex-progress-fill" style="width:${pct}%"></div>
                </div>
            </div>
        `;
    }

    window.exStartSolving = function (exId) {
        pendingEx = exId;
        exSetView('correct');
    };

    function renderList() {
        const box = $('exList');
        if (!box) return;
        renderProgressBanner();
        if (isLoadingList) {
            box.innerHTML = skeletonCardsHtml(3);
            return;
        }
        box.innerHTML = '';
        const shown = visibleItems();
        if (!items.length) {
            box.innerHTML = `<div class="ex-empty">
                <div style="font-size:32px; margin-bottom:8px;">📚</div>
                <div style="font-weight:700; color:var(--c-text); margin-bottom:4px;">لا توجد تمارين في هذا القسم بعد</div>
                <div>يمكنك مشاركة تمرين جديد مع زملائك باستخدام زر «➕ نشر تمرين» بالأعلى.</div>
            </div>`;
            return;
        }
        if (!shown.length) {
            box.innerHTML = `<div class="ex-empty">
                <div style="font-weight:700; color:var(--c-text); margin-bottom:6px;">لا توجد تمارين تطابق البحث أو الفلتر المحدد</div>
                <button type="button" class="word-tool-btn" onclick="if(document.getElementById('exSearch'))document.getElementById('exSearch').value=''; if(document.getElementById('exFilter'))document.getElementById('exFilter').value='all'; clearExPersonId();">↺ إعادة ضبط البحث والفلتر</button>
            </div>`;
            return;
        }

        shown.forEach(it => {
            const card = document.createElement('div');
            card.className = 'ex-card';

            const sourceLabel = it.verified
                ? '<span class="ex-meta-ok">✓ معتمد</span>'
                : '<span class="ex-meta-warn">' + esc(it.studentName || 'طالب') + '</span>';
            const metaParts = [sourceLabel];
            if (it.createdBy && it.createdBy === uid()) metaParts.push('<span class="ex-meta-accent">مشاركتي</span>');
            const displayId = it.teacherId || it.authorId;
            if (displayId) metaParts.push(`<span class="ex-comment-id-badge">#${esc(displayId)}</span>`);
            const metaLine = `<div class="ex-meta-line">${metaParts.join('<span class="ex-meta-sep">·</span>')}</div>`;

            const res = attempted[it.id];
            const scoreBadge = res && res.score !== undefined
                ? `<span class="ex-tag done">🏆 ${res.score} / 20</span>`
                : '';

            const imgs = (it.statementImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean)
                .map(src => `<img class="ex-pic" src="${esc(src)}" alt="صورة نص التمرين" loading="lazy" onclick="openExImageLightbox('${esc(src)}')" style="cursor:zoom-in;" onerror="window.exHandleImgError(this)">`).join('');
            const solPics = (it.solutionImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const sol = solPics.length
                ? `<details class="ex-solpics"><summary>🖼️ عرض صور الحل المرجعي</summary>${solPics.map(src => `<img class="ex-pic" src="${esc(src)}" alt="صورة الحل المرجعي" loading="lazy" onclick="openExImageLightbox('${esc(src)}')" style="cursor:zoom-in;" onerror="window.exHandleImgError(this)">`).join('')}</details>`
                : (it.solution ? `<details class="ex-solpics"><summary>💡 عرض الحل المرجعي والتلميحات</summary><div class="ex-statement" style="font-size:13.5px; color:var(--c-muted); margin-top:8px; margin-bottom:0;">${esc(it.solution).replace(/\n/g, '<br>')}</div></details>` : '');

            let teacherActions = '';
            if (isTeacherMode && !it.verified) {
                const isConfirmDel = pendingDeleteId === it.id;
                teacherActions = `<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
                    <button type="button" class="vc-btn vc-btn-ok" style="color:#fff; min-height:40px;" onclick="exTeacherApprove('${esc(it.id)}')">✅ اعتماد ونشر التمرين</button>
                    ${isConfirmDel
                        ? `<button type="button" class="vc-btn vc-btn-danger" style="color:#fff; min-height:40px;" onclick="exTeacherDelete('${esc(it.id)}', true)">⚠️ تأكيد الحذف النهائي</button>
                           <button type="button" class="word-tool-btn" style="min-height:40px;" onclick="exTeacherCancelDelete()">إلغاء</button>`
                        : `<button type="button" class="vc-btn vc-btn-danger" style="color:#fff; min-height:40px;" onclick="exTeacherDelete('${esc(it.id)}')">🗑️ حذف</button>`}
                </div>`;
            }

            const exComms = commentsData[it.id] || [];
            const commDraft = getCommentDraft(it.id);
            const hasDraft = Boolean((commDraft.text && commDraft.text.trim()) || (commDraft.images && commDraft.images.length));
            const isOpen = openCommentThreads.has(it.id) || hasDraft;
            const lastComm = exComms[exComms.length - 1];
            const previewSnippet = lastComm ? `${lastComm.authorName || 'طالب'}: ${lastComm.text || '📷 صورة حل'}` : '';

            const commentsSection = `
                <div class="ex-comments-section" id="ex-comments-wrap-${esc(it.id)}">
                    <button type="button" id="ex-comments-toggle-${esc(it.id)}" class="ex-comments-toggle" aria-expanded="${isOpen ? 'true' : 'false'}" onclick="exToggleCommentsThread('${esc(it.id)}')">
                        <span class="ex-comments-toggle-meta">
                            <span>💬 مناقشة الحلول (<span id="ex-comments-count-${esc(it.id)}">${exComms.length}</span>)</span>
                            <span id="ex-comments-preview-${esc(it.id)}" class="ex-comments-toggle-preview">${esc(previewSnippet)}</span>
                        </span>
                        <span class="ex-comments-toggle-hint" style="font-size:12px; color:var(--c-accent); flex-shrink:0;">${isOpen ? 'إخفاء ▲' : 'عرض والمشاركة ▼'}</span>
                    </button>
                    <div id="ex-comments-body-${esc(it.id)}" class="ex-comments-body ${isOpen ? '' : 'hidden'}">
                        <div id="ex-comments-list-${esc(it.id)}" style="max-height:360px; overflow-y:auto; margin-bottom:8px;">
                            ${buildCommentsListHtml(it.id)}
                        </div>
                        <div class="ex-comment-form">
                            <input type="text" id="ex-comment-input-${esc(it.id)}" class="ex-comment-input" placeholder="اكتب تعليقاً أو أرفق حلّك بالصور..." value="${esc(commDraft.text || '')}" oninput="exCommentTextChanged('${esc(exId_safe(it.id))}', this.value)">
                            <label class="word-tool-btn" style="cursor:pointer; min-height:44px; padding:8px 12px; font-size:12.5px; background:var(--c-surface); border:1px solid var(--c-border); display:inline-flex; align-items:center; gap:4px;">
                                <span>📷 صورة</span>
                                <input type="file" accept="image/*" multiple hidden onchange="exCommentAddImgs('${esc(it.id)}', this.files); this.value='';">
                            </label>
                            <button type="button" id="ex-comment-submit-${esc(it.id)}" class="vc-btn vc-btn-primary" onclick="exSubmitComment('${esc(it.id)}')" style="min-height:44px; color:#fff; padding:8px 16px; font-size:12.5px; font-weight:700;">نشر</button>
                        </div>
                        <div id="ex-comment-preview-${esc(it.id)}">${renderCommentPreviewHtml(it.id)}</div>
                    </div>
                </div>
            `;

            card.innerHTML = `<div class="ex-card-head">${metaLine}${scoreBadge}</div>`
                + `<div class="ex-title">${esc(it.title)}</div>`
                + `<div class="ex-statement">${esc(it.statement).replace(/\n/g, '<br>')}</div>${imgs}${sol}${teacherActions}${commentsSection}`;
            box.appendChild(card);
        });
    }

    function exId_safe(id) {
        return String(id || '').replace(/['"\\]/g, '');
    }

    window.exTeacherApprove = async function (id) {
        const d = db();
        if (!d) return;
        const { y, s, sub } = current();
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + id).update({ verified: true });
            msg('تم اعتماد ونشر التمرين رسمياً ✅');
            load();
        } catch (err) { msg('تعذر الاعتماد: ' + (err && err.code), true); }
    };

    window.exTeacherCancelDelete = function () {
        pendingDeleteId = null;
        renderList();
    };

    window.exTeacherDelete = async function (id, confirmed) {
        if (!confirmed) {
            pendingDeleteId = id;
            renderList();
            return;
        }
        pendingDeleteId = null;
        const d = db();
        if (!d) return;
        const { y, s, sub } = current();
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + id).remove();
            msg('تم حذف التمرين نهائياً');
            load();
        } catch (err) { msg('تعذر الحذف: ' + (err && err.code), true); }
    };

    function updateCorrectStepper() {
        const stepper = $('exCorrectStepper');
        if (!stepper) return;
        const hasEx = Boolean(($('exPickEx') && $('exPickEx').value) || String($('exTypedStatement')?.value || '').trim().length >= 3);
        const hasSolution = shots.length > 0 || String($('exTypedStatement')?.value || '').trim().length > 0;
        const hasOutput = Boolean(transcript || String($('exResult')?.textContent || '').trim());

        stepper.querySelectorAll('.ex-step').forEach(el => {
            const st = el.dataset.step;
            el.classList.remove('is-active', 'is-done');
            if (st === '1') {
                el.classList.add(hasEx ? 'is-done' : 'is-active');
            } else if (st === '2') {
                if (hasSolution) el.classList.add('is-done');
                else if (hasEx) el.classList.add('is-active');
            } else if (st === '3') {
                if (hasOutput) el.classList.add('is-done');
                else if (hasSolution) el.classList.add('is-active');
            }
        });
    }

    function updateCorrectButtons() {
        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        const hasShots = shots.length > 0;
        const hasAnyContent = hasShots || typed.length > 0;
        const readBtn = $('exReadBtn');
        const submitTeacherBtn = $('exSubmitTeacherBtn');
        if (readBtn) readBtn.disabled = !hasShots || inFlightOps.has('read');
        if (submitTeacherBtn) submitTeacherBtn.disabled = !hasAnyContent || inFlightOps.has('submitDirect');
        updateCorrectStepper();
    }

    window.onExTypedStatementInput = function () {
        updateCorrectButtons();
    };

    function renderCorrectPicker() {
        syncAccountIdInputs();
        const sel = $('exPickEx');
        if (!sel) return;
        const prevVal = sel.value;
        const qId = getPersonSearchQuery();

        const utils = U();
        const filteredItems = qId
            ? items.filter(it => utils && typeof utils.matchesExerciseIdQuery === 'function'
                ? utils.matchesExerciseIdQuery(it, commentsData[it.id], qId)
                : [it.teacherId, it.authorId, it.createdBy].some(v => String(v || '').toUpperCase().includes(qId)))
            : items;

        const hintEl = $('exCorrectPickerHint');
        if (hintEl) {
            hintEl.textContent = qId
                ? (filteredItems.length ? `مصفّى حسب #${qId}: ${filteredItems.length} من ${items.length}` : `لا توجد تمارين للمعرّف #${qId}`)
                : '';
        }

        sel.innerHTML = '';
        if (!filteredItems.length) {
            const o = document.createElement('option');
            o.value = '';
            o.textContent = qId ? 'لا توجد تمارين مطابقة للمعرّف' : 'لا توجد تمارين متاحة';
            sel.appendChild(o);
        } else {
            filteredItems.forEach(it => {
                const o = document.createElement('option');
                o.value = it.id;
                const tag = it.teacherId ? ` [#${it.teacherId}]` : (it.authorId ? ` [#${it.authorId}]` : '');
                o.textContent = it.title + tag + (it.verified ? '' : ' (قيد المراجعة)');
                sel.appendChild(o);
            });
        }
        if (pendingEx && filteredItems.some(i => i.id === pendingEx)) {
            sel.value = pendingEx;
        } else if (prevVal && filteredItems.some(i => i.id === prevVal)) {
            sel.value = prevVal;
        }
        drawShots();
        renderTranscript();
        updateCorrectStepper();
    }

    // Save and submit student photo/text solution directly to teacher queue
    window.exSubmitDirectToTeacher = async function () {
        if (inFlightOps.has('submitDirect')) return;
        const d = db();
        const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً لإرسال الحل', true); return; }

        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        if (!shots.length && !typed) { msg('التقط صوراً للحل أو اكتب نص الحل أولاً', true); return; }

        let ex = items.find(i => i.id === $('exPickEx')?.value);
        if (typed.length >= 10 && (!ex || !$('exPickEx')?.value)) {
            ex = { id: 'typed', title: 'تمرين حر (' + typed.slice(0, 30) + '...)', statement: typed, solution: '' };
        }
        if (!ex) {
            ex = { id: 'typed', title: typed ? ('تمرين: ' + typed.slice(0, 30)) : 'تمرين بالصور', statement: typed, solution: '' };
        }

        const btn = $('exSubmitTeacherBtn');
        inFlightOps.add('submitDirect');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ إرسال الحل...'; }

        const cur = current();
        const utils = U();
        const studentName = getDisplayName();
        const accountId = getSubmitAccountId();
        if (accountId) {
            try { localStorage.setItem(LS_SUBMIT_ACCT_ID, accountId); } catch (_) {}
        }
        const studentId = accountId || getDefaultAccountId() || '1001';

        const imgList = shots.map(s => safeImgUrl(s.serverUrl || s.url) || (s.mime && s.data ? 'data:' + s.mime + ';base64,' + s.data : '')).filter(Boolean);

        const subKey = d.ref('submissions').push().key || ('sub_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        const subRecord = {
            id: subKey,
            exerciseId: ex.id || 'typed',
            exerciseTitle: ex.title || 'تمرين',
            exercisePrompt: typed || ex.statement || '',
            referenceSolution: ex.solution || '',
            year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
            major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
            subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub,
            yearKey: cur.y,
            majorKey: cur.s,
            subjectKey: cur.sub,
            accountId,
            studentId,
            studentUid: u,
            studentName,
            images: imgList,
            submittedAt: ts(),
            status: 'pending_teacher',
            grade: null,
            teacherFeedback: '',
            gradedAt: null,
            mistakes: [],
            annotatedImageUrl: '',
            annotations: []
        };

        try {
            await Promise.allSettled([
                d.ref('submissions/' + subKey).set(subRecord),
                d.ref('studentSubmissions/' + u + '/' + subKey).set(subRecord),
                d.ref('examSubmissions/' + subKey).set(subRecord)
            ]);

            studentSubmissions[subKey] = subRecord;
            submissions[subKey] = subRecord;

            shots = [];
            transcript = '';
            drawShots();
            renderTranscript();
            if ($('exTypedStatement')) $('exTypedStatement').value = '';

            const confirmMsg = 'تم إرسال الحل مباشرة إلى الأستاذ بنجاح ✅';
            msg(confirmMsg);
            if (typeof showToast === 'function') showToast(confirmMsg);

            exSetView('history');
        } catch (err) {
            msg('تعذر الإرسال: ' + ((err && err.code) || 'تحقق من الشبكة'), true);
        } finally {
            inFlightOps.delete('submitDirect');
            if (btn) btn.textContent = '📤 إرسال الحل للأستاذ للتصحيح';
            updateCorrectButtons();
        }
    };

    // Render Student History ("سجلي")
    function renderHistory() {
        const box = $('exHistory');
        if (!box) return 0;

        const u = uid();
        const curSid = getSubmitAccountId() || getDefaultAccountId();
        const searchId = getPersonSearchQuery();

        const utils = U();
        let allList = [];
        if (searchId) {
            const combined = Object.values(submissions)
                .concat(Object.values(studentSubmissions))
                .filter((v, i, a) => v && a.findIndex(t => t.id === v.id) === i);
            allList = utils && typeof utils.filterSubmissions === 'function'
                ? utils.filterSubmissions(combined, { filterMode: 'all', searchId })
                : combined.filter(s => [s.accountId, s.studentId, s.teacherId, s.teacherAccountId, s.studentUid]
                    .some(v => String(v || '').toUpperCase().includes(searchId)));
        } else {
            allList = Object.values(studentSubmissions)
                .concat(Object.values(submissions).filter(s => s.studentUid === u || (curSid && (s.studentId === curSid || s.accountId === curSid))))
                .filter((v, i, a) => a.findIndex(t => t.id === v.id) === i)
                .sort((a, b) => (b.submittedAt || b.timestamp || 0) - (a.submittedAt || a.timestamp || 0));
        }

        if (!allList.length && (searchId || !Object.keys(attempted).length)) {
            if (searchId) {
                box.innerHTML = `<div class="ex-empty" style="text-align:center; padding:32px 16px;">
                    <div style="font-size:38px; margin-bottom:10px;">🔎</div>
                    <div style="font-weight:800; font-size:15px; margin-bottom:6px; color:var(--c-text);">لا توجد سجلات للمعرّف #${esc(searchId)}</div>
                    <div style="font-size:13px; color:var(--c-muted); margin-bottom:14px;">تحقق من كتابة المعرّف (6 رموز) أو امسح البحث لعرض سجلّك الكامل.</div>
                    <button type="button" class="word-tool-btn" onclick="clearExPersonId()">↺ عرض سجلّي الكامل</button>
                </div>`;
                return 0;
            }
            box.innerHTML = `<div class="ex-empty" style="text-align:center; padding:36px 16px;">
                <div style="font-size:42px; margin-bottom:12px;">📋</div>
                <div style="font-weight:800; font-size:16px; margin-bottom:6px; color:#0f172a;">سجل حلولك فارغ حالياً</div>
                <div style="font-size:13px; color:var(--c-muted); margin-bottom:16px; max-width:440px; margin-inline:auto; line-height:1.6;">
                    لم تقم بإرسال أي ورقة إجابة للتصحيح بعد. اختر تمريناً وصوّر حلّك بخط يدك أو اكتبه، وسيتم تصحيحه واعتماده من الأستاذ فوراً.
                </div>
                <button type="button" class="vc-btn vc-btn-primary" onclick="exSetView('list')" style="font-size:13px; font-weight:700; padding:10px 18px;">🎯 تصفح التمارين وابدأ الحل</button>
            </div>`;
            return 0;
        }

        const gradedSubs = allList.filter(s => s.status === 'graded' && s.grade !== null);
        const avg = gradedSubs.length
            ? (gradedSubs.reduce((acc, c) => acc + Number(c.grade), 0) / gradedSubs.length).toFixed(1)
            : '—';

        const summaryHtml = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 14px; background:var(--c-surface); border:1px solid var(--c-border); border-radius:12px; margin-bottom:14px;">
                <div>
                    <span style="font-weight:700; font-size:14px; color:#0f172a;">${searchId ? `سجل #${esc(searchId)}` : 'ملخص أدائك الدراسي'}</span>
                    <div style="font-size:12px; color:var(--c-muted); margin-top:2px;">${allList.length} حلول · ${gradedSubs.length} مصححة</div>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    ${searchId ? '<button type="button" class="word-tool-btn" onclick="clearExPersonId()">↺ عرض سجلّي</button>' : ''}
                    <div style="font-size:13.5px; font-weight:800; color:var(--c-accent); background:rgba(37,99,235,0.1); padding:6px 12px; border-radius:8px;">
                        المعدل: ${avg} / 20
                    </div>
                </div>
            </div>
        `;

        const cardsHtml = allList.map(item => {
            const isGraded = item.status === 'graded' && item.grade !== null;
            const statusBadge = isGraded
                ? `<span class="ex-tag ok">✅ تم التصحيح: <b>${item.grade} / 20</b></span>`
                : `<span class="ex-tag warn">⏳ بانتظار مراجعة وتصحيح الأستاذ</span>`;

            const imgList = (item.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const thumbsHtml = imgList.length
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.map(src => `<div class="ex-thumb" style="cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="ورقة الحل" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
                : '';

            const annotatedHtml = item.annotatedImageUrl
                ? `<div class="ex-annotated-paper-box" style="margin-top:8px;">
                    <div class="ex-annotated-paper-head">
                        <span>📌 ورقة الإجابة المصححة والمؤشرة</span>
                        <span style="opacity:0.8;">انقر للتكبير</span>
                    </div>
                    <img class="ex-annotated-paper-img" src="${esc(safeImgUrl(item.annotatedImageUrl))}" alt="الورقة المؤشرة" onclick="openExImageLightbox('${esc(safeImgUrl(item.annotatedImageUrl))}')" onerror="window.exHandleImgError(this)">
                </div>`
                : '';

            const feedbackHtml = item.teacherFeedback
                ? `<div class="ex-feedback-box">
                    <b>💬 ملاحظات الأستاذ${item.teacherAccountId || item.teacherId ? ` (#${esc(item.teacherAccountId || item.teacherId)})` : ''}:</b> ${esc(item.teacherFeedback)}
                </div>`
                : '';

            const acctDisplay = item.accountId || item.studentId;
            const timeStr = item.submittedAt ? formatRelativeTime(item.submittedAt) : 'مؤخراً';

            return `<div class="ex-sub-card">
                <div class="ex-card-head">
                    <div class="ex-meta-line">
                        <span>${esc(item.year || '')}</span>
                        <span class="ex-meta-sep">·</span>
                        <span>${esc(item.major || '')}</span>
                        <span class="ex-meta-sep">·</span>
                        <span>${esc(item.subject || '')}</span>
                        ${acctDisplay ? `<span class="ex-meta-sep">·</span><span class="ex-comment-id-badge">#${esc(acctDisplay)}</span>` : ''}
                    </div>
                    ${statusBadge}
                </div>
                <div class="ex-title" style="font-size:15px; margin-bottom:4px;">${esc(item.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                ${annotatedHtml}
                ${feedbackHtml}
                <div style="font-size:11.5px; color:var(--c-muted); margin-top:8px; font-variant-numeric:tabular-nums;">🕒 أُرسل ${timeStr}</div>
            </div>`;
        }).join('');

        box.innerHTML = summaryHtml + cardsHtml;
        return allList.length;
    }

    // Teacher View & Real-time Inbox + Direct AI Grading
    window.exTeacherSetFilter = function (mode) {
        tchFilterMode = mode;
        const map = {
            mine: 'tchFilterMineBtn',
            all_pending: 'tchFilterPendingBtn',
            current_subject: 'tchFilterCurrentBtn',
            graded: 'tchFilterGradedBtn',
            all: 'tchFilterAllBtn'
        };
        document.querySelectorAll('.ex-sub-pill').forEach(btn => {
            btn.classList.toggle('active', btn.id === map[mode]);
        });
        renderTeacher();
    };

    window.onTchDirectPhotoPicked = async function (files) {
        const f = files && files[0];
        const previewEl = $('tchDirectPhotoPreview');
        const submitBtn = $('tchDirectAiSubmitBtn');
        const statusEl = $('tchDirectUploadStatus');
        if (!f || !/^image\//.test(f.type)) {
            tchDirectPhoto = null;
            if (previewEl) previewEl.innerHTML = '';
            if (statusEl) statusEl.textContent = '';
            if (submitBtn) submitBtn.disabled = true;
            return;
        }
        if (statusEl) statusEl.textContent = '⏳ جارٍ تجهيز صورة الورقة...';
        try {
            const shot = await toJpeg(f);
            tchDirectPhoto = shot;
            if (previewEl) {
                previewEl.innerHTML = `<div class="ex-annotated-paper-box"><img class="ex-annotated-paper-img" src="${esc(shot.url)}" alt="ورقة الامتحان" style="max-height:240px;" onerror="window.exHandleImgError(this)"></div>`;
            }
            if (statusEl) statusEl.textContent = '✅ الورقة جاهزة للتحليل والتصحيح';
            if (submitBtn) submitBtn.disabled = false;
        } catch (_) {
            if (statusEl) statusEl.textContent = '';
            msg('تعذرت قراءة صورة الورقة', true);
        }
    };

    window.submitTchDirectAiGrading = async function () {
        const d = db();
        const u = uid();
        if (!tchDirectPhoto) { msg('اختر صورة ورقة الامتحان أولاً', true); return; }

        const teacherId = getTeacherAccountId();
        const studentName = String($('tchDirectStudentName')?.value || 'طالب').trim() || 'طالب';
        const examTitle = String($('tchDirectExamTitle')?.value || 'فرض / اختبار مصحح').trim() || 'فرض / اختبار مصحح';
        const cur = current();
        const utils = U();
        const btn = $('tchDirectAiSubmitBtn');

        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ التحليل والتأشير...'; }
        try {
            const res = await fetch('/api/ai-grade-paper', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image: { mime: tchDirectPhoto.mime, data: tchDirectPhoto.data },
                    studentName,
                    examTitle,
                    year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
                    major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
                    subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));

            const normalizedAi = utils ? utils.normalizeAiGradingResult(data) : data;
            let annotatedUrl = '';
            if (window.ExamsCanvasAnnotator && typeof window.ExamsCanvasAnnotator.renderAnnotatedPaperImage === 'function') {
                const canvasRes = await window.ExamsCanvasAnnotator.renderAnnotatedPaperImage(
                    'data:' + tchDirectPhoto.mime + ';base64,' + tchDirectPhoto.data,
                    normalizedAi,
                    { teacherId, teacherName: getDisplayName() }
                );
                annotatedUrl = await window.ExamsCanvasAnnotator.uploadAnnotatedImage(canvasRes.dataUrl, 'graded_' + Date.now() + '.jpg');
            }

            const subKey = (d && d.ref('submissions').push().key) || ('sub_' + Date.now());
            const origUrl = 'data:' + tchDirectPhoto.mime + ';base64,' + tchDirectPhoto.data;
            const subRecord = {
                id: subKey,
                exerciseId: 'direct_paper',
                exerciseTitle: examTitle,
                exercisePrompt: '',
                referenceSolution: '',
                year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
                major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
                subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub,
                yearKey: cur.y,
                majorKey: cur.s,
                subjectKey: cur.sub,
                studentId: '—',
                studentUid: '',
                studentName,
                teacherId,
                teacherAccountId: teacherId,
                teacherName: getDisplayName(),
                images: [origUrl],
                submittedAt: ts(),
                status: 'graded',
                grade: normalizedAi.grade,
                teacherFeedback: normalizedAi.summary || '',
                gradedAt: ts(),
                gradedBy: u,
                mistakes: normalizedAi.mistakes || [],
                annotations: normalizedAi.annotations || [],
                annotatedImageUrl: annotatedUrl || ''
            };

            if (d) {
                await Promise.allSettled([
                    d.ref('submissions/' + subKey).set(subRecord),
                    d.ref('examSubmissions/' + subKey).set(subRecord)
                ]);
            }

            submissions[subKey] = utils ? utils.normalizeSubmission(subKey, subRecord) : subRecord;
            tchDirectPhoto = null;
            if ($('tchDirectPhotoPreview')) $('tchDirectPhotoPreview').innerHTML = '';
            if ($('tchDirectStudentName')) $('tchDirectStudentName').value = '';
            if ($('tchDirectExamTitle')) $('tchDirectExamTitle').value = '';

            renderTeacher();
            openExGradingModal(subKey);
            msg(`تم تصحيح وتأشير الورقة (${normalizedAi.grade}/20) بمعرّف الأستاذ #${teacherId || '—'} ✅`);
        } catch (err) {
            msg('تعذر التصحيح بالذكاء الاصطناعي: ' + (err && err.message || ''), true);
        } finally {
            if (btn) {
                btn.textContent = '🚀 فحص وتصحيح الورقة بالذكاء الاصطناعي';
                btn.disabled = !tchDirectPhoto;
            }
        }
    };

    function renderTeacher() {
        syncAccountIdInputs();
        const box = $('exTeacherList');
        if (!box) return 0;

        const utils = U();
        const cur = current();
        const allSubs = Object.values(submissions);
        const myTchId = getTeacherAccountId();
        const searchId = getPersonSearchQuery();

        const pendingCount = allSubs.filter(s => s.status === 'pending_teacher' || s.grade === null).length;
        const countBadge = $('tchSubCountBadge');
        if (countBadge) {
            countBadge.textContent = pendingCount ? `${pendingCount} معلقة` : 'لا توجد معلقة';
        }

        const filtered = utils
            ? utils.filterSubmissions(allSubs, {
                filterMode: (tchFilterMode === 'mine' && !searchId) ? 'all' : (searchId ? 'all' : tchFilterMode),
                filterTeacherId: (tchFilterMode === 'mine' && !searchId) ? 'mine' : 'all',
                myTeacherId: myTchId,
                searchId,
                currentYear: cur.y,
                currentMajor: cur.s,
                currentSubject: cur.sub
            })
            : allSubs;

        if (!filtered.length) {
            box.innerHTML = `<div class="ex-empty" style="text-align:center; padding:28px 14px;">
                <div style="font-size:36px; margin-bottom:8px;">📥</div>
                <div style="font-weight:700; color:#0f172a; margin-bottom:4px;">${searchId ? `لا توجد أوراق مطابقة للمعرّف #${esc(searchId)}` : 'لا توجد حلول مطابقة للفلتر المحدد'}</div>
                <div style="font-size:12px; color:var(--c-muted); margin-bottom:8px;">عندما يُرسل الطلاب حلولهم ستظهر هنا للتصحيح.</div>
                ${searchId ? '<button type="button" class="word-tool-btn" onclick="clearExPersonId()">↺ عرض جميع الأوراق</button>' : ''}
            </div>`;
            return 0;
        }

        box.innerHTML = filtered.map(sub => {
            const imgList = (sub.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const isGraded = sub.status === 'graded' && sub.grade !== null;
            const statusBadge = isGraded
                ? `<span class="ex-tag ok">✅ تم التصحيح: <b>${sub.grade} / 20</b></span>`
                : `<span class="ex-tag warn">⏳ بانتظار التصحيح</span>`;

            const thumbsHtml = imgList.length
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.slice(0, 3).map(src => `<div class="ex-thumb" style="cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="ورقة الإجابة" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
                : (sub.exercisePrompt ? `<div style="font-size:12.5px; color:var(--c-muted); margin:6px 0; background:var(--c-surface); padding:8px 10px; border-radius:8px; max-width:65ch;">📝 ${esc(sub.exercisePrompt.slice(0, 120))}${sub.exercisePrompt.length > 120 ? '...' : ''}</div>` : '<div style="font-size:12px; color:var(--c-muted); margin:4px 0;">لا توجد صور مرفقة</div>');

            const timeStr = sub.submittedAt ? formatRelativeTime(sub.submittedAt) : 'مؤخراً';
            const studentAcct = sub.accountId || sub.studentId || '1001';
            const teacherAcct = sub.teacherAccountId || sub.teacherId;

            return `<div class="ex-sub-card">
                <div class="ex-card-head">
                    <div class="ex-meta-line">
                        <strong style="color:var(--c-text); font-size:14px;">👤 ${esc(sub.studentName || 'طالب')}</strong>
                        <span class="ex-meta-sep">·</span>
                        <span class="ex-comment-id-badge">#${esc(studentAcct)}</span>
                        ${teacherAcct ? `<span class="ex-meta-sep">·</span><span class="ex-comment-id-badge">أستاذ #${esc(teacherAcct)}</span>` : ''}
                        <span class="ex-meta-sep">·</span>
                        <span>${esc(sub.subject || sub.major || '')}</span>
                    </div>
                    ${statusBadge}
                </div>
                <div class="ex-title" style="font-size:14.5px; margin-bottom:6px;">📖 ${esc(sub.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px; flex-wrap:wrap; gap:8px;">
                    <span style="font-size:11.5px; color:var(--c-muted); font-variant-numeric:tabular-nums;">🕒 أُرسل ${timeStr} · ${imgList.length} صور</span>
                    <button type="button" class="vc-btn vc-btn-primary" onclick="openExGradingModal('${esc(sub.id)}')" style="min-height:40px; color:#fff; font-size:12.5px; padding:7px 14px;">
                        ${isGraded ? '👁️ عرض وتعديل التصحيح' : '📝 تصحيح ورقة الإجابة'}
                    </button>
                </div>
            </div>`;
        }).join('');
        return filtered.length;
    }

    // Modal Paper Grading Dialog
    window.openExGradingModal = function (subId) {
        const sub = submissions[subId];
        if (!sub) return;

        const modal = $('exGradingModal');
        const titleEl = $('gradingModalTitle');
        const bodyEl = $('gradingModalBody');
        const submitBtn = $('gradingModalSubmitBtn');
        if (!modal || !bodyEl) return;

        const acctDisplay = sub.accountId || sub.studentId || '1001';
        if (titleEl) {
            titleEl.textContent = `تصحيح ورقة إجابة: ${sub.studentName} (#${acctDisplay})`;
        }

        const imgList = (sub.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
        const imagesHtml = imgList.length
            ? `<div style="margin-bottom:14px;">
                <label style="font-size:13px; font-weight:700; display:block; margin-bottom:6px;">صور ورقة الحل (انقر لتكبير أي صورة وفحص الخطوات):</label>
                <div style="display:flex; gap:10px; overflow-x:auto; padding-bottom:6px;">
                    ${imgList.map(src => `<div style="flex-shrink:0; width:140px; height:180px; border-radius:8px; overflow:hidden; border:2px solid #e2e8f0; cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="ورقة الحل" style="width:100%; height:100%; object-fit:contain; background:#000;"></div>`).join('')}
                </div>
            </div>`
            : '';

        const annotatedHtml = sub.annotatedImageUrl
            ? `<div class="ex-annotated-paper-box">
                <div class="ex-annotated-paper-head">
                    <span>📌 الورقة المؤشرة بختم الأستاذ</span>
                    <button type="button" class="word-tool-btn" style="padding:2px 8px; font-size:11px;" onclick="window.ExamsCanvasAnnotator && window.ExamsCanvasAnnotator.downloadAnnotatedImage('${esc(safeImgUrl(sub.annotatedImageUrl))}')">⬇️ تحميل</button>
                </div>
                <img class="ex-annotated-paper-img" src="${esc(safeImgUrl(sub.annotatedImageUrl))}" alt="الورقة المؤشرة" onclick="openExImageLightbox('${esc(safeImgUrl(sub.annotatedImageUrl))}')">
            </div>`
            : '';

        const mistakesHtml = Array.isArray(sub.mistakes) && sub.mistakes.length
            ? `<div class="ex-mistakes-container">${sub.mistakes.map(m => `
                <div class="ex-mistake-card">
                    <div class="ex-mistake-head">
                        <span>❌ ${esc(m.title)}</span>
                        ${m.penalty ? `<span class="ex-mistake-penalty">-${m.penalty}</span>` : ''}
                    </div>
                    ${m.mistake ? `<div>${esc(m.mistake)}</div>` : ''}
                    ${m.correction ? `<div class="ex-mistake-fix">✅ التصحيح: ${esc(m.correction)}</div>` : ''}
                </div>
            `).join('')}</div>`
            : '';

        const promptHtml = sub.exercisePrompt
            ? `<div style="background:var(--c-surface); border:1px solid var(--c-border); padding:10px 12px; border-radius:10px; font-size:13px; line-height:1.7; margin-bottom:12px;">
                <b style="color:#2563eb;">نص التمرين / الحل المرسل:</b><br>${esc(sub.exercisePrompt).replace(/\n/g, '<br>')}
            </div>`
            : '';

        const refSolHtml = sub.referenceSolution
            ? `<details style="background:var(--c-surface); border:1px solid var(--c-border); padding:8px 12px; border-radius:10px; font-size:13px; margin-bottom:12px;">
                <summary style="cursor:pointer; font-weight:700; color:#059669;">💡 عرض الحل المرجعي للأستاذ</summary>
                <div style="margin-top:6px; line-height:1.7; color:#334155;">${esc(sub.referenceSolution).replace(/\n/g, '<br>')}</div>
            </details>`
            : '';

        const currentScore = sub.grade !== null && sub.grade !== undefined ? sub.grade : '';
        const currentFeedback = sub.teacherFeedback || '';

        bodyEl.innerHTML = `
            <div style="font-size:13px; color:var(--c-muted); margin-bottom:10px;">
                <b>المادة:</b> ${esc(sub.year || '')} • ${esc(sub.major || '')} • ${esc(sub.subject || '')} | <b>التمرين:</b> ${esc(sub.exerciseTitle || 'تمرين')}
            </div>
            ${promptHtml}
            ${refSolHtml}
            ${annotatedHtml}
            ${mistakesHtml}
            ${imagesHtml}
            <div style="background:var(--c-card); border:1px solid var(--c-border); padding:14px; border-radius:12px; margin-top:10px;">
                <div style="font-weight:800; font-size:14px; margin-bottom:10px; color:#2563eb;">📝 تقييم وملاحظات الأستاذ:</div>
                <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin-bottom:10px;">
                    <label style="font-weight:700; font-size:13px;">العلامة المستحقة من 20:</label>
                    <input type="number" id="gradingModalScore" min="0" max="20" step="0.25" placeholder="العلامة /20" value="${currentScore}" style="width:120px; padding:8px 10px; border-radius:8px; border:1px solid var(--c-border); font-size:14px; font-weight:bold;">
                </div>
                <label style="font-weight:700; font-size:13px; display:block; margin-bottom:6px;">الملاحظات والتوجيهات للطالب:</label>
                <textarea id="gradingModalFeedback" rows="3" placeholder="اكتب الملاحظات والتصحيح المفصل للطالب هنا..." style="width:100%; box-sizing:border-box; padding:8px 10px; border-radius:8px; border:1px solid var(--c-border); font-size:13px; resize:vertical;">${esc(currentFeedback)}</textarea>
            </div>
        `;

        if (submitBtn) {
            submitBtn.onclick = () => saveTeacherGrade(subId);
        }

        modal.classList.remove('hidden');
    };

    window.closeExGradingModal = function () {
        const modal = $('exGradingModal');
        if (modal) modal.classList.add('hidden');
    };

    // Save and commit grade (strictly linked to teacher's 6-char account ID)
    window.saveTeacherGrade = async function (subId) {
        const lockKey = 'grade:' + subId;
        if (inFlightOps.has(lockKey)) return;
        const sub = submissions[subId];
        if (!sub) return;

        const scoreInput = $('gradingModalScore');
        const feedbackInput = $('gradingModalFeedback');
        const submitBtn = $('gradingModalSubmitBtn');
        const utils = U();

        const gradeValidation = utils
            ? utils.validateGrade(scoreInput?.value)
            : { valid: !isNaN(Number(scoreInput?.value)), grade: Number(scoreInput?.value) };

        if (!gradeValidation.valid) {
            msg(gradeValidation.error || 'أدخل علامة صحيحة بين 0 و 20', true);
            if (scoreInput) scoreInput.focus();
            return;
        }

        const scoreVal = gradeValidation.grade;
        const feedbackVal = String(feedbackInput?.value || '').trim();
        const d = db();
        const myUid = uid();
        const teacherId = getTeacherAccountId();

        inFlightOps.add(lockKey);
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '⏳ جارٍ الحفظ...'; }

        const patch = {
            status: 'graded',
            grade: scoreVal,
            teacherFeedback: feedbackVal,
            teacherId,
            teacherAccountId: teacherId,
            teacherName: getDisplayName(),
            gradedAt: ts(),
            gradedBy: myUid
        };

        try {
            if (d) {
                const writes = [
                    d.ref('submissions/' + subId).update(patch),
                    d.ref('examSubmissions/' + subId).update(patch)
                ];
                if (sub.studentUid) {
                    writes.push(d.ref('studentSubmissions/' + sub.studentUid + '/' + subId).update(patch));
                    writes.push(d.ref('userExamResults/' + sub.studentUid + '/' + sub.exerciseId).set({
                        score: scoreVal,
                        feedback: feedbackVal,
                        exercise: sub.exerciseTitle || 'تمرين',
                        subject: sub.subjectKey || sub.subject,
                        gradedByTeacher: true,
                        teacherId,
                        createdAt: ts()
                    }));
                }
                await Promise.allSettled(writes);

                if (sub.studentUid && window.BellNotifications && typeof window.BellNotifications.pushNotification === 'function') {
                    const notifyPreview = `👑 صحّح الأستاذ ورقة إجابتك في «${sub.exerciseTitle}» وحصلت على ${scoreVal}/20. ${feedbackVal ? 'ملاحظة: ' + feedbackVal : ''}`;
                    await window.BellNotifications.pushNotification(sub.studentUid, {
                        type: 'message',
                        preview: notifyPreview.slice(0, 110),
                        chatId: '',
                        status: ''
                    }).catch(() => {});
                }
            }

            Object.assign(sub, patch);
            if (studentSubmissions[subId]) Object.assign(studentSubmissions[subId], patch);

            closeExGradingModal();
            renderTeacher();
            renderHistory();

            if (typeof showToast === 'function') {
                showToast(`تم اعتماد التصحيح (${scoreVal}/20) وإرجاعه لسجل الطالب بنجاح ✅`);
            }
        } catch (err) {
            msg('تعذر حفظ العلامة: ' + ((err && err.code) || 'تحقق من الشبكة'), true);
        } finally {
            inFlightOps.delete(lockKey);
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '💾 تم — حفظ وإرجاع للطالب ✅'; }
        }
    };

    window.openExImageLightbox = function (src) {
        const box = $('exImageLightbox');
        const img = $('exLightboxImg');
        if (!box || !img) return;
        img.src = src;
        box.classList.remove('hidden');
    };
    window.closeExImageLightbox = function () {
        const box = $('exImageLightbox');
        if (box) box.classList.add('hidden');
    };

    function toObj(arr) {
        const o = {};
        arr.forEach((x, i) => {
            if (x && x.id) {
                o[i] = { mime: x.mime || 'image/jpeg', id: x.id, url: x.url || ('/api/images/' + x.id) };
            } else if (x) {
                o[i] = { mime: x.mime || 'image/jpeg', data: x.data || '' };
            }
        });
        return o;
    }

    function drawShareImgs() {
        ['statement', 'solution'].forEach(kind => {
            const box = $(kind === 'statement' ? 'exShStThumbs' : 'exShSoThumbs');
            if (!box) return;
            box.innerHTML = shareImgs[kind].map((x, i) => `<div class="ex-thumb"><img src="${esc(safeImgUrl(x.previewUrl || x.url || imgSrc(x)))}" alt=""><button type="button" class="ex-rm" onclick="exPublishRm('${kind}',${i})">✕</button></div>`).join('');
        });
    }
    window.exShareRm = function (kind, i) { shareImgs[kind].splice(i, 1); drawShareImgs(); };

    function smallJpeg(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, 1000 / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                const data = c.toDataURL('image/jpeg', 0.7).split(',')[1];
                URL.revokeObjectURL(url);
                resolve({ mime: 'image/jpeg', data, url: c.toDataURL('image/jpeg', 0.5) });
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
            img.src = url;
        });
    }

    window.exShareAddImgs = async function (kind, files) {
        for (const f of Array.from(files || [])) {
            if (shareImgs[kind].length >= MAX_SHARE_IMGS) { msg('الحد ' + MAX_SHARE_IMGS + ' صور لكل قسم', true); break; }
            if (!/^image\//.test(f.type)) continue;
            try {
                if (window.ImageServer && typeof window.ImageServer.uploadFile === 'function') {
                    const up = await window.ImageServer.uploadFile(f, { scope: 'exams', maxDim: 1100, quality: 0.78, allowFallbackDataUrl: true });
                    if (up.fromServer && up.id) {
                        shareImgs[kind].push({ mime: up.mime, id: up.id, url: up.url, previewUrl: up.fullUrl });
                        continue;
                    }
                    if (up.dataBase64 && up.dataBase64.length <= MAX_B64) {
                        shareImgs[kind].push({ mime: up.mime, data: up.dataBase64, url: up.dataUrl, previewUrl: up.previewSrc });
                        continue;
                    }
                }
                const x = await smallJpeg(f);
                if (x.data.length > MAX_B64) { msg('الصورة كبيرة جداً', true); continue; }
                shareImgs[kind].push(x);
            } catch (_) { msg('تعذرت قراءة الصورة', true); }
        }
        drawShareImgs();
    };

    window.openExPublishModal = function () {
        const modal = $('exPublishModal');
        if (modal) modal.classList.remove('hidden');
    };

    window.closeExPublishModal = function () {
        const modal = $('exPublishModal');
        if (modal) modal.classList.add('hidden');
    };

    window.drawPublishThumbs = function () {
        drawShareImgs();
    };

    window.exPublishRm = function (kind, i) {
        shareImgs[kind].splice(i, 1);
        drawShareImgs();
    };

    window.submitExPublishModal = async function () {
        if (inFlightOps.has('publishEx')) return;
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const { y, s, sub } = current();
        const title = String($('exModalNewTitle')?.value || '').trim();
        const statement = String($('exModalNewStatement')?.value || '').trim();
        const solution = String($('exModalNewSolution')?.value || '').trim();

        if (title.length < 3 || title === 'تمرين' || /^[.\s]+$/.test(title)) {
            const errText = 'أدخل عنواناً واضحاً ومفيداً للتمرين';
            if (typeof showToast === 'function') showToast(errText);
            else msg(errText, true);
            $('exModalNewTitle')?.focus();
            return;
        }
        if (statement.length < 10 && !shareImgs.statement.length) {
            const errText = 'اكتب نص التمرين كاملاً أو أرفق صورة للتمرين';
            if (typeof showToast === 'function') showToast(errText);
            else msg(errText, true);
            $('exModalNewStatement')?.focus();
            return;
        }

        const btn = $('exPublishSubmitBtn');
        inFlightOps.add('publishEx');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ النشر...'; }

        try {
            const authorName = getDisplayName();
            const acctId = isTeacherMode ? getTeacherAccountId() : getDefaultAccountId();
            const payload = {
                title: title.slice(0, 120),
                statement: statement.slice(0, 4000),
                solution: solution.slice(0, 4000),
                verified: isTeacherMode,
                source: isTeacherMode ? 'teacher' : 'student',
                createdBy: u,
                teacherId: isTeacherMode ? acctId : '',
                authorId: acctId,
                studentName: authorName,
                createdAt: ts()
            };
            if (shareImgs.statement.length) payload.statementImages = toObj(shareImgs.statement);
            if (shareImgs.solution.length) payload.solutionImages = toObj(shareImgs.solution);

            await d.ref('exercises/' + y + '/' + s + '/' + sub).push().set(payload);

            ['exModalNewTitle', 'exModalNewStatement', 'exModalNewSolution'].forEach(id => { const el = $(id); if (el) el.value = ''; });
            shareImgs = { statement: [], solution: [] };
            drawShareImgs();
            closeExPublishModal();

            const msgText = isTeacherMode ? 'تم نشر التمرين رسمياً بنجاح ✅' : 'تم نشر التمرين بنجاح ✅ (بانتظار اعتماد الأستاذ)';
            msg(msgText);
            if (typeof showToast === 'function') showToast(msgText);
            load();
        } catch (err) {
            msg('تعذر نشر التمرين: ' + ((err && err.code) || 'تحقق من الشبكة'), true);
        } finally {
            inFlightOps.delete('publishEx');
            if (btn) { btn.disabled = false; btn.textContent = 'نشر التمرين الآن 🚀'; }
        }
    };

    window.exShare = async function () {
        return submitExPublishModal();
    };

    function drawShots() {
        const box = $('exThumbs');
        if (!box) return;
        box.innerHTML = shots.map((s, i) => `<div class="ex-thumb"><img src="${esc(safeImgUrl(s.url || s.serverUrl))}" alt="صورة الحل" onerror="window.exHandleImgError(this)"><button type="button" class="ex-rm" aria-label="حذف الصورة" data-i="${i}">✕</button></div>`).join('');
        box.querySelectorAll('.ex-rm').forEach(b => b.onclick = () => { shots.splice(Number(b.dataset.i), 1); transcript = ''; drawShots(); renderTranscript(); });
        updateCorrectButtons();
    }

    function toJpeg(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                const data = c.toDataURL('image/jpeg', 0.82).split(',')[1];
                URL.revokeObjectURL(url);
                resolve({ mime: 'image/jpeg', data, url: c.toDataURL('image/jpeg', 0.5) });
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
            img.src = url;
        });
    }

    window.exAddPhotos = async function (fileList) {
        const list = Array.from(fileList || []);
        if (!list.length) return;
        const statusEl = $('exUploadStatus');
        if (statusEl) statusEl.textContent = '⏳ جارٍ تجهيز وضغط الصور...';
        for (const f of list) {
            if (shots.length >= MAX_IMAGES) { msg('الحد الأقصى ' + MAX_IMAGES + ' صور', true); break; }
            if (!/^image\//.test(f.type)) continue;
            try {
                const shot = await toJpeg(f);
                shots.push(shot);
                if (window.ImageServer && typeof window.ImageServer.uploadBase64 === 'function' && !window.ImageServer.isStaticHostWithoutBackend()) {
                    window.ImageServer.uploadBase64(shot.mime, shot.data, { scope: 'exams-solution', name: f.name || 'solution.jpg' })
                        .then((up) => { if (up && up.id) { shot.serverId = up.id; shot.serverUrl = up.fullUrl; } })
                        .catch(() => {});
                }
            } catch (_) { msg('تعذرت قراءة الصورة', true); }
        }
        if (statusEl) statusEl.textContent = shots.length ? `✅ تم تجهيز ${shots.length} من أصل ${MAX_IMAGES} صور` : '';
        transcript = '';
        drawShots();
        renderTranscript();
    };

    window.confirmAiConsentAndRead = function () {
        try { localStorage.setItem('ssp_exam_consent', '1'); } catch (_) {}
        $('exAiConsentBox')?.classList.add('hidden');
        window.exRead();
    };

    window.cancelAiConsent = function () {
        $('exAiConsentBox')?.classList.add('hidden');
    };

    function hasAiConsent() {
        if (localStorage.getItem('ssp_exam_consent') === '1') return true;
        $('exAiConsentBox')?.classList.remove('hidden');
        return false;
    }

    async function callAi(prompt, withImages) {
        const res = await fetch(window.Platform.AI_PROXY_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt, images: withImages ? shots.map(s => ({ mime: s.mime, data: s.data })) : [] })
        });
        if (!res.ok) throw new Error('proxy ' + res.status);
        const data = await res.json();
        return JSON.parse(String(data.text || '').replace(/```json|```/g, '').trim());
    }

    window.exRead = async function () {
        if (inFlightOps.has('read')) return;
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم', true); return; }
        if (!shots.length) { msg('أضف صور حلّك أولاً', true); return; }
        if (!hasAiConsent()) return;

        const box = $('exReading');
        const readBtn = $('exReadBtn');
        inFlightOps.add('read');
        if (readBtn) { readBtn.disabled = true; readBtn.textContent = '⏳ جارٍ قراءة الخط...'; }
        if (box) box.innerHTML = '<div class="ex-block">⏳ يقرأ المساعد صور الحل بدقة...</div>';

        try {
            const r = await callAi('اقرأ الحل المكتوب بخط اليد في الصور بدقة، سطراً سطراً، تماماً كما كتبه الطالب. إن كانت الصور فارغة فاجعل "empty" = true. أجب بـ JSON فقط: {"empty": true أو false, "transcript": "النص المقروء"}', true);
            transcript = r.empty === true ? '' : String(r.transcript || '').trim();
            renderTranscript();
            if (!transcript && box) {
                box.innerHTML = '<div class="ex-block warn">لم أتمكن من قراءة نص واضح في الصورة. تأكد من الإضاءة والوضوح أو أعد التقاطها.</div>';
            }
        } catch (err) {
            console.error(err);
            if (box) box.innerHTML = '<div class="ex-block warn">تعذرت قراءة الصور الآن. تحقق من الشبكة وحاول مجدداً. <button type="button" class="ai-retry-inline" onclick="exRead()">↻ إعادة المحاولة</button></div>';
        } finally {
            inFlightOps.delete('read');
            if (readBtn) readBtn.textContent = '🤖 تصحيح فوري بالذكاء الاصطناعي';
            updateCorrectButtons();
        }
    };

    function renderTranscript() {
        const box = $('exReading');
        const gradeBtn = $('exGradeBtn');
        if (!box) return;
        if (!transcript) {
            box.innerHTML = '';
            if (gradeBtn) gradeBtn.disabled = true;
            updateCorrectStepper();
            return;
        }
        box.innerHTML = `<div class="ex-block"><b>ما قرأه المساعد من خط يدك:</b><div class="ex-read">${esc(transcript).replace(/\n/g, '<br>')}</div></div>`;
        if (gradeBtn) gradeBtn.disabled = false;
        updateCorrectStepper();
    }

    function buildGradePrompt(ex) {
        return 'أنت أستاذ جامعي تصحّح حلاً مكتوباً لطالب. الحل مرفق بالصور، والنص المقروء منه:\n' + transcript + '\n\n'
            + 'نص التمرين:\n' + ex.statement + '\n'
            + (ex.solution ? 'الحل المرجعي:\n' + ex.solution + '\n' : '')
            + 'قسّم التمرين إلى خطوات، وامنح درجات مجموعها 20. أجب بـ JSON فقط:\n'
            + '{"empty": false, "steps": [{"label": "الخطوة", "max": رقم, "points": رقم, "comment": "تعليق"}], "tip": "نصيحة"}';
    }

    window.exGrade = async function () {
        if (inFlightOps.has('grade')) return;
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        let ex = items.find(i => i.id === $('exPickEx')?.value);
        if (typed.length >= 10) ex = { id: 'typed', title: 'تمرين حر', statement: typed, solution: '' };
        if (!ex) { msg('اختر تمريناً', true); return; }
        if (!transcript) { msg('اقرأ الصور أولاً', true); return; }

        const out = $('exResult');
        const gradeBtn = $('exGradeBtn');
        inFlightOps.add('grade');
        if (gradeBtn) { gradeBtn.disabled = true; gradeBtn.textContent = '⏳ جارٍ التصحيح...'; }
        if (out) out.innerHTML = '<div class="ex-block">⏳ جارٍ التصحيح وحساب العلامة...</div>';
        try {
            const r = await callAi(buildGradePrompt(ex), true);
            if (r.empty === true) {
                if (out) out.innerHTML = '<div class="ex-block warn">لم أجد حلاً، العلامة 0.</div>';
                await d.ref('userExamResults/' + u + '/' + ex.id).set({ score: 0, exercise: ex.title, subject: current().sub, createdAt: ts() });
                return;
            }
            const steps = Array.isArray(r.steps) ? r.steps.slice(0, 12) : [];
            let total = 0;
            const rows = steps.map(st => {
                const max = Math.max(0, Number(st.max) || 0);
                const pts = Math.max(0, Math.min(max, Number(st.points) || 0));
                total += pts;
                return `<tr><td>${esc(st.label || '')}</td><td>${pts} / ${max}</td><td>${esc(st.comment || '')}</td></tr>`;
            }).join('');
            const score = Math.round(Math.min(20, total) * 10) / 10;
            if (out) out.innerHTML = `<div class="ex-score">العلامة: <b>${score} / 20</b></div>`
                + (rows ? `<table class="ex-steps"><tr><th>الخطوة</th><th>النقاط</th><th>ملاحظة</th></tr>${rows}</table>` : '')
                + `<div class="ex-block"><b>نصيحة:</b> ${esc(r.tip || '')}</div>`;

            const cur = current();
            const utils = U();
            const studentName = getDisplayName();
            const accountId = getSubmitAccountId();
            if (accountId) {
                try { localStorage.setItem(LS_SUBMIT_ACCT_ID, accountId); } catch (_) {}
            }
            const studentId = accountId || getDefaultAccountId() || '1001';

            const resultPayload = {
                score,
                exercise: ex.title,
                subject: cur.sub,
                gradedByTeacher: false,
                createdAt: ts()
            };
            await d.ref('userExamResults/' + u + '/' + ex.id).set(resultPayload);
            attempted[ex.id] = resultPayload;

            const imgList = shots.map(s => safeImgUrl(s.serverUrl || s.url) || (s.mime && s.data ? 'data:' + s.mime + ';base64,' + s.data : '')).filter(Boolean);
            const subKey = d.ref('submissions').push().key || ('sub_' + Date.now());
            const subRecord = {
                id: subKey,
                exerciseId: ex.id,
                exerciseTitle: ex.title,
                exercisePrompt: ex.statement || '',
                referenceSolution: ex.solution || '',
                year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
                major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
                subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub,
                yearKey: cur.y,
                majorKey: cur.s,
                subjectKey: cur.sub,
                accountId,
                studentId,
                studentUid: u,
                studentName,
                images: imgList,
                submittedAt: ts(),
                status: 'pending_teacher',
                grade: null,
                teacherFeedback: '',
                gradedAt: null
            };

            await Promise.allSettled([
                d.ref('submissions/' + subKey).set(subRecord),
                d.ref('studentSubmissions/' + u + '/' + subKey).set(subRecord),
                d.ref('examSubmissions/' + subKey).set(subRecord)
            ]);

            studentSubmissions[subKey] = subRecord;
            submissions[subKey] = subRecord;
            msg('تم التصحيح الفوري وإرسال ورقة الحل لمراجعة وتأكيد الأستاذ بنجاح ✅');
            updateCorrectStepper();
        } catch (err) {
            console.error(err);
            if (out) out.innerHTML = '<div class="ex-block warn">تعذر التصحيح الآن. تحقق من الشبكة وحاول مجدداً. <button type="button" class="ai-retry-inline" onclick="exGrade()">↻ إعادة المحاولة</button></div>';
        } finally {
            inFlightOps.delete('grade');
            const gradeBtn = $('exGradeBtn');
            if (gradeBtn) {
                gradeBtn.textContent = '3) اعتماد الحل والتصحيح الآلي الفوري';
                gradeBtn.disabled = !transcript;
            }
        }
    };

    window.exSetView = function (v) { view = v; render(); };
    window.exLoad = function () { load(); };
    window.exFilterChanged = function () { render(); };

    window.openExams = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('exams', btn || $('navExams'));
        fill('exYear', YEARS); fill('exSpec', SPECS); fill('exSubject', SUBJECTS);
        syncAccountIdInputs();
        load();
    };

    window.addEventListener('online', () => updateNetworkBanner());
    window.addEventListener('offline', () => updateNetworkBanner());

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeExGradingModal();
            closeExPublishModal();
            closeExImageLightbox();
        }
    });
})();
