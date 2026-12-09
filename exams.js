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
    let aiGradeServerUnavailableMsg = '';

    function hasFirebaseAuthSession() {
        try {
            return Boolean(typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser && uid());
        } catch (_) {
            return Boolean(uid());
        }
    }

    function isRealAdminTeacher() {
        const curUser = window.currentUser || {};
        return curUser.email === 'ben7830aoks@gmail.com' && hasFirebaseAuthSession();
    }

    // Track expanded discussion threads, reference solutions, likes & duplicate-submit locks
    const openCommentThreads = new Set();
    const openRefSolutions = new Set();
    const inFlightOps = new Set();
    const likesData = {};        // exId -> { count: number, liked: boolean }
    const LS_EX_LIKES = 'ssp_ex_local_likes_v1';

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

    function getRawSearchInput() {
        const unified = $('exSearch');
        const legacy = $('exPersonIdInput');
        return String((unified && unified.value) || (legacy && legacy.value) || '').trim();
    }

    function isLikelyIdQuery(raw) {
        const s = String(raw || '').trim();
        if (!s) return false;
        if (/^#[a-zA-Z0-9]{2,6}$/.test(s)) return true;
        if (/^[0-9]{4,6}$/.test(s)) return true;
        if (/^[a-zA-Z0-9]{6}$/.test(s)) return true;
        return false;
    }

    function getPersonSearchQuery() {
        const legacy = $('exPersonIdInput');
        if (legacy && legacy.value) return sanitizeAcctId(legacy.value);
        const raw = String(($('exSearch') && $('exSearch').value) || '').trim();
        if (isLikelyIdQuery(raw)) return sanitizeAcctId(raw);
        return '';
    }

    function renderPersonSummary() {
        const bar = $('exPersonSummaryBar');
        const rawSearch = getRawSearchInput();
        const q = getPersonSearchQuery();
        $('exPersonIdClearBtn')?.classList.toggle('hidden', !rawSearch.length);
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

    window.onExUnifiedSearchInput = function (val) {
        const raw = String(val || '');
        if ($('exPersonIdInput')) {
            $('exPersonIdInput').value = isLikelyIdQuery(raw.trim()) ? sanitizeAcctId(raw) : '';
        }
        refreshAllPersonFilteredViews();
    };

    window.triggerExUnifiedSearch = function () {
        const raw = getRawSearchInput();
        if (!raw) {
            refreshAllPersonFilteredViews();
            return;
        }
        if (isLikelyIdQuery(raw)) {
            window.searchExPersonById();
        } else {
            refreshAllPersonFilteredViews();
        }
    };

    window.onExPersonIdInput = function (val) {
        const cleaned = sanitizeAcctId(val);
        const el = $('exPersonIdInput');
        if (el && el.value !== cleaned) el.value = cleaned;
        refreshAllPersonFilteredViews();
    };

    window.searchExPersonById = function () {
        const q = getPersonSearchQuery();
        if (!q) {
            msg('أدخل معرّف الشخص (6 رموز) للبحث', true);
            $('exSearch')?.focus();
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
        if ($('exSearch')) $('exSearch').value = '';
        if ($('exPersonIdInput')) $('exPersonIdInput').value = '';
        refreshAllPersonFilteredViews();
        $('exSearch')?.focus();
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
        const utils = U();
        if (utils && typeof utils.sanitizeMediaUrl === 'function') {
            return utils.sanitizeMediaUrl(val, 'image');
        }
        const resolved = (window.ImageServer && typeof window.ImageServer.resolveUrl === 'function')
            ? window.ImageServer.resolveUrl(val)
            : val;
        if (/^(im|img|vid)_/i.test(resolved)) return '';
        if (resolved.startsWith('/api/') || /^https?:\/\//i.test(resolved)) return resolved;
        if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(resolved)) return resolved;
        return '';
    }
    function imgSrc(i) {
        if (!i) return '';
        if (typeof i === 'string') return safeImgUrl(i);
        if (i.url) {
            const u = safeImgUrl(i.url);
            if (u) return u;
        }
        if (i.serverUrl) {
            const u = safeImgUrl(i.serverUrl);
            if (u) return u;
        }
        if (i.previewUrl) {
            const u = safeImgUrl(i.previewUrl);
            if (u) return u;
        }
        if (i.id) return safeImgUrl(i.id);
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

    function renderSafeImgAttr(src) {
        const clean = safeImgUrl(src);
        if (!clean) return '';
        if (window.ImageServer && typeof window.ImageServer.extractMediaIdFromUrl === 'function' && window.ImageServer.extractMediaIdFromUrl(clean)) {
            return `data-safe-src="${esc(clean)}"`;
        }
        return `src="${esc(clean)}"`;
    }

    function hydrateSafeExamImages(rootEl) {
        if (!rootEl) return;
        const imgs = rootEl.querySelectorAll('img[data-safe-src]');
        if (!imgs.length) return;
        imgs.forEach((imgEl) => {
            const targetSrc = imgEl.getAttribute('data-safe-src');
            imgEl.removeAttribute('data-safe-src');
            if (!targetSrc) {
                window.exHandleImgError(imgEl);
                return;
            }
            if (window.ImageServer && typeof window.ImageServer.attachSafeImage === 'function') {
                window.ImageServer.attachSafeImage(imgEl, targetSrc, () => window.exHandleImgError(imgEl));
            } else {
                imgEl.src = targetSrc;
            }
        });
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

    function loadLocalLikes() {
        try {
            const raw = localStorage.getItem(LS_EX_LIKES);
            return raw ? JSON.parse(raw) : {};
        } catch (_) {
            return {};
        }
    }

    function saveLocalLike(exId, liked) {
        try {
            const map = loadLocalLikes();
            if (liked) map[exId] = true;
            else delete map[exId];
            localStorage.setItem(LS_EX_LIKES, JSON.stringify(map));
        } catch (_) {}
    }

    function getLikeState(exId) {
        const entry = likesData[exId];
        if (entry) return entry;
        const local = loadLocalLikes();
        const liked = Boolean(local && local[exId]);
        return { count: liked ? 1 : 0, liked };
    }

    // Load exercises list and permanently delete bot/junk exercises from Firebase
    async function load() {
        const { y, s, sub } = current();
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        items = seed.map(x => Object.assign({}, x, { source: 'platform' }));
        detachCommentListeners();
        lastLoadFailed = false;

        const d = db();
        const u = uid();
        if (d) {
            isLoadingList = true;
            if (view === 'list' && $('exList')) {
                $('exList').innerHTML = skeletonCardsHtml(3);
            }
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get();
                if (snap && snap.forEach) {
                    const canCleanupJunk = isRealAdminTeacher();
                    snap.forEach(c => {
                        const v = c.val() || {};
                        if (!v.verified && isJunkExerciseRecord(v)) {
                            // Avoid firing unauthorized .remove() writes for students/guests (prevents Firebase permission_denied warnings)
                            if (canCleanupJunk) {
                                d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + c.key).remove().catch(() => {});
                            }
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
                            createdAt: Number(v.createdAt || v.timestamp || 0),
                            statementImages: toArr(v.statementImages),
                            solutionImages: toArr(v.solutionImages)
                        });
                    });
                }
            } catch (err) {
                const utils = U();
                const isPermDenied = utils && typeof utils.isPermissionDeniedError === 'function'
                    ? utils.isPermissionDeniedError(err)
                    : (err && /PERMISSION_DENIED|permission/i.test(String(err.code || err.message || '')));
                if (!isPermDenied || u) {
                    lastLoadFailed = true;
                }
            } finally {
                isLoadingList = false;
            }

            // Bind real-time comment & like listeners once per loaded exercise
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

                const likeRef = d.ref('exerciseLikes/' + y + '/' + s + '/' + sub + '/' + it.id);
                const likeCb = (snap) => {
                    const val = (snap && snap.val && snap.val()) || {};
                    const keys = Object.keys(val).filter(k => Boolean(val[k]));
                    likesData[it.id] = {
                        count: keys.length,
                        liked: Boolean(u && val[u])
                    };
                    if (view === 'list') updateLikeDom(it.id);
                };
                likeRef.on('value', likeCb, () => {});
                activeCommentRefs.push({ ref: likeRef, cb: likeCb });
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
        const rawQ = String(($('exSearch') && $('exSearch').value) || '').trim();
        const q = rawQ.toLowerCase();
        const qNorm = rawQ.replace(/^#/, '').toUpperCase();
        const qId = getPersonSearchQuery();
        const f = ($('exFilter') && $('exFilter').value) || 'all';
        const utils = U();
        return items.filter(it => {
            if (q) {
                const hay = [it.title, it.statement, it.studentName, it.id, it.teacherId, it.authorId, it.createdBy]
                    .map(v => String(v || '').toLowerCase())
                    .join(' ');
                const comms = commentsData[it.id] || [];
                const textMatch = hay.includes(q) || (qNorm && String(it.id || '').toUpperCase().includes(qNorm));
                const idMatch = qId && utils && typeof utils.matchesExerciseIdQuery === 'function'
                    ? utils.matchesExerciseIdQuery(it, comms, qId)
                    : false;
                if (!textMatch && !idMatch) return false;
            } else if (qId) {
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
            teacherBadge.textContent = isTeacherMode ? 'وضع الأستاذ ✓' : 'وضع الأستاذ';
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
        return `<div class="ex-comment-thumbs">${draft.images.map((img, idx) => {
            const src = safeImgUrl(img.previewUrl || img.url || imgSrc(img));
            if (!src) return '';
            return `
            <div class="ex-comment-thumb">
                <img src="${esc(src)}" alt="معاينة" onerror="window.exHandleImgError(this)">
                <button type="button" class="ex-rm" onclick="exCommentRmImg('${esc(exId)}', ${idx})" aria-label="حذف الصورة">✕</button>
            </div>
        `;
        }).join('')}</div>`;
    }

    function renderReplyPreviewHtml(exId, commentId) {
        const draft = getReplyDraft(exId, commentId);
        if (!draft.images.length) return '';
        return `<div class="ex-comment-thumbs">${draft.images.map((img, idx) => {
            const src = safeImgUrl(img.previewUrl || img.url || imgSrc(img));
            if (!src) return '';
            return `
            <div class="ex-comment-thumb">
                <img src="${esc(src)}" alt="معاينة الرد" onerror="window.exHandleImgError(this)">
                <button type="button" class="ex-rm" onclick="exReplyRmImg('${esc(exId)}', '${esc(commentId)}', ${idx})" aria-label="حذف الصورة">✕</button>
            </div>
        `;
        }).join('')}</div>`;
    }

    function renderSingleCommentHtml(exId, c) {
        const cImgs = (c.images ? Object.values(c.images) : []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
        const cImgsHtml = cImgs.length
            ? `<div class="ex-comment-media-grid">${cImgs.map(src => `<div class="ex-comment-img-card" onclick="openExImageLightbox('${esc(src)}')"><img ${renderSafeImgAttr(src)} alt="صورة تعليق" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
            : '';

        const initial = String(c.authorName || 'ط').charAt(0);
        const acctBadge = c.authorId ? `<span class="ex-comment-id-badge">#${esc(c.authorId)}</span>` : '';
        const replyDraft = getReplyDraft(exId, c.id);
        const replies = Array.isArray(c.replies) ? c.replies : [];

        const repliesHtml = replies.length
            ? `<div class="ex-comment-replies">${replies.map(r => {
                const rImgs = (r.images ? Object.values(r.images) : []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
                const rImgsHtml = rImgs.length
                    ? `<div class="ex-comment-media-grid">${rImgs.map(src => `<div class="ex-comment-img-card" onclick="openExImageLightbox('${esc(src)}')"><img ${renderSafeImgAttr(src)} alt="صورة رد" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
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
            return '<div class="ex-comments-empty">لا توجد تعليقات بعد. كن أول من يشارك حله أو يسأل هنا.</div>';
        }
        return exComms.map(c => renderSingleCommentHtml(exId, c)).join('');
    }

    window.exToggleCommentsThread = function (exId) {
        if (openCommentThreads.has(exId)) openCommentThreads.delete(exId);
        else openCommentThreads.add(exId);
        const bodyEl = $('ex-comments-body-' + exId);
        const toggleEl = $('ex-comments-toggle-' + exId);
        const isOpen = openCommentThreads.has(exId);
        if (bodyEl) {
            bodyEl.classList.toggle('hidden', !isOpen);
            if (isOpen) {
                setTimeout(() => $('ex-comment-input-' + exId)?.focus(), 40);
            }
        }
        if (toggleEl) {
            toggleEl.classList.toggle('is-active', isOpen);
            toggleEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
    };

    window.exToggleRefSolution = function (exId) {
        if (openRefSolutions.has(exId)) openRefSolutions.delete(exId);
        else openRefSolutions.add(exId);
        const box = $('ex-refsol-' + exId);
        const btn = $('ex-refsol-btn-' + exId);
        const isOpen = openRefSolutions.has(exId);
        if (box) box.classList.toggle('hidden', !isOpen);
        if (btn) {
            btn.classList.toggle('is-active', isOpen);
            btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
    };

    function updateLikeDom(exId) {
        const btn = $('ex-like-btn-' + exId);
        const countEl = $('ex-like-count-' + exId);
        const state = getLikeState(exId);
        if (btn) {
            btn.classList.toggle('is-liked', Boolean(state.liked));
            btn.setAttribute('aria-pressed', state.liked ? 'true' : 'false');
        }
        if (countEl) {
            countEl.textContent = state.count > 0 ? String(state.count) : '';
            countEl.classList.toggle('hidden', state.count <= 0);
        }
    }

    window.exToggleLike = async function (exId) {
        const prev = getLikeState(exId);
        const nextLiked = !prev.liked;
        const nextCount = Math.max(0, prev.count + (nextLiked ? 1 : -1));
        likesData[exId] = { count: nextCount, liked: nextLiked };
        saveLocalLike(exId, nextLiked);
        updateLikeDom(exId);

        const d = db();
        const u = uid();
        if (d && u && hasFirebaseAuthSession()) {
            const { y, s, sub } = current();
            try {
                await d.ref('exerciseLikes/' + y + '/' + s + '/' + sub + '/' + exId + '/' + u).set(nextLiked ? true : null);
            } catch (_) {}
        }
    };

    window.exShareExercise = async function (exId) {
        const it = items.find(x => x.id === exId);
        if (!it) return;
        const cur = current();
        const shareText = `📚 ${it.title} (#${String(it.teacherId || it.authorId || it.id).toUpperCase()})\n${YEARS[cur.y] || ''} · ${SPECS[cur.s] || ''} · ${SUBJECTS[cur.sub] || ''}\n\n${it.statement}`;
        try {
            if (typeof copyTextToClipboard === 'function') {
                copyTextToClipboard(shareText, 'تم نسخ التمرين للمشاركة ✅');
            } else if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(shareText);
                msg('تم نسخ التمرين للمشاركة ✅');
                if (typeof showToast === 'function') showToast('تم نسخ التمرين للمشاركة ✅');
            } else {
                msg('التمرين جاهز للمشاركة ✅');
            }
        } catch (_) {
            msg('تم نسخ التمرين للمشاركة ✅');
        }
    };

    function updateCommentsThreadDom(exId) {
        const listEl = $('ex-comments-list-' + exId);
        const countEl = $('ex-comments-count-' + exId);
        const exComms = commentsData[exId] || [];
        if (countEl) {
            countEl.textContent = exComms.length > 0 ? String(exComms.length) : '';
            countEl.classList.toggle('hidden', exComms.length <= 0);
        }
        if (listEl) {
            listEl.innerHTML = buildCommentsListHtml(exId);
            hydrateSafeExamImages(listEl);
        }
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
        if (!d || !hasFirebaseAuthSession() || !u) {
            const authErr = 'سجّل الدخول أولاً بحساب مفعل لإضافة تعليق 🔒';
            msg(authErr, true);
            if (typeof showToast === 'function') showToast(authErr, true);
            return;
        }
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
            if (!hasFirebaseAuthSession()) throw Object.assign(new Error('auth required'), { code: 'AUTH_REQUIRED' });
            await d.ref('exerciseComments/' + y + '/' + s + '/' + sub + '/' + exId + '/' + commentKey).set(commentRecord);
            commentDrafts[exId] = { text: '', images: [] };
            openCommentThreads.add(exId);
            if (inputEl) inputEl.value = '';
            updateCommentPreviewDom(exId);
            msg('تم نشر التعليق بنجاح ✅');
        } catch (err) {
            const utils = U();
            const errTxt = err && err.code === 'AUTH_REQUIRED'
                ? 'سجّل الدخول أولاً لإضافة تعليق'
                : (utils && typeof utils.formatFirebaseErrorAr === 'function'
                    ? utils.formatFirebaseErrorAr(err, 'تعذر نشر التعليق')
                    : ('تعذر نشر التعليق: ' + ((err && err.code) || 'تحقق من الشبكة')));
            msg(errTxt, true);
        } finally {
            inFlightOps.delete(lockKey);
            if (btn) { btn.disabled = false; btn.textContent = 'إرسال'; }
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
        if (!d || !hasFirebaseAuthSession() || !u) {
            const authErr = 'سجّل الدخول أولاً بحساب مفعل لإضافة رد 🔒';
            msg(authErr, true);
            if (typeof showToast === 'function') showToast(authErr, true);
            return;
        }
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
            if (!hasFirebaseAuthSession()) throw Object.assign(new Error('auth required'), { code: 'AUTH_REQUIRED' });
            await repliesRef.child(replyKey).set(replyRecord);
            replyDrafts[`${exId}::${commentId}`] = { open: false, text: '', images: [] };
            if (inputEl) inputEl.value = '';
            updateReplyPreviewDom(exId, commentId);
            msg('تم نشر الرد بنجاح ✅');
        } catch (err) {
            const utils = U();
            const errTxt = err && err.code === 'AUTH_REQUIRED'
                ? 'سجّل الدخول أولاً لإضافة رد'
                : (utils && typeof utils.formatFirebaseErrorAr === 'function'
                    ? utils.formatFirebaseErrorAr(err, 'تعذر نشر الرد')
                    : ('تعذر نشر الرد: ' + ((err && err.code) || 'تحقق من الشبكة')));
            msg(errTxt, true);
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

    function formatExMathText(raw) {
        const mathTokenRe = /([A-Za-z0-9][A-Za-z0-9\s()[\]{}.,/:+\-*^·•=<>−×÷→∫ˣ³²¹⁰]*[=+\-*^·÷→∫ˣ³²¹⁰/()][A-Za-z0-9\s()[\]{}.,/:+\-*^·•=<>−×÷→∫ˣ³²¹⁰]*)/g;
        const lines = String(raw || '').split('\n');
        return lines.map(line => {
            let html = '';
            let lastIdx = 0;
            let m;
            mathTokenRe.lastIndex = 0;
            while ((m = mathTokenRe.exec(line)) !== null) {
                if (m.index > lastIdx) {
                    html += esc(line.slice(lastIdx, m.index));
                }
                const trimmedEnd = m[0].replace(/\s+$/, '');
                const trailingWs = m[0].slice(trimmedEnd.length);
                html += '<bdi dir="ltr" class="ex-math-bdi">' + esc(trimmedEnd) + '</bdi>' + esc(trailingWs);
                lastIdx = mathTokenRe.lastIndex;
            }
            if (lastIdx < line.length) {
                html += esc(line.slice(lastIdx));
            }
            return `<div class="ex-rtl-line">${html}</div>`;
        }).join('');
    }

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
                <div class="ex-empty-title">لا توجد تمارين في هذا القسم بعد</div>
                <div class="ex-empty-sub">يمكنك مشاركة تمرين جديد مع زملائك باستخدام زر «+ نشر تمرين» بالأعلى.</div>
            </div>`;
            return;
        }
        if (!shown.length) {
            box.innerHTML = `<div class="ex-empty">
                <div class="ex-empty-title">لا توجد تمارين تطابق البحث أو الفلتر المحدد</div>
                <button type="button" class="ex-btn-ghost ex-btn-sm" onclick="if(document.getElementById('exFilter'))document.getElementById('exFilter').value='all'; clearExPersonId();">↺ إعادة ضبط البحث والفلتر</button>
            </div>`;
            return;
        }

        const cur = current();
        const levelLabel = YEARS[cur.y] || 'السنة الأولى';
        const specLabel = SPECS[cur.s] || 'إعلام آلي';
        const subjectLabel = SUBJECTS[cur.sub] || 'جبر';
        const myInitial = getDisplayName().charAt(0) || 'ط';

        shown.forEach(it => {
            const card = document.createElement('article');
            card.className = 'ex-card ex-post-card';

            const authorName = it.studentName
                ? it.studentName
                : (it.verified ? 'منصة طلاب الأمين' : 'طالب');
            const avatarChar = String(authorName || 'م').charAt(0);
            const verifiedIcon = it.verified
                ? '<span class="ex-verified-tick" title="تمرين معتمد" aria-label="معتمد">✓</span>'
                : '<span class="ex-pending-dot">بانتظار الاعتماد</span>';
            const timeLabel = it.createdAt ? formatRelativeTime(it.createdAt) : 'منشور تعليمي';
            const shortId = String(it.teacherId || it.authorId || it.id || '').replace(/^#/, '').toUpperCase().slice(0, 8);

            const metaItems = [timeLabel, `${levelLabel} · ${specLabel}`];
            if (it.createdBy && it.createdBy === uid()) metaItems.push('مشاركتي');

            const res = attempted[it.id];
            const scoreBadge = res && res.score !== undefined
                ? `<span class="ex-score-chip">${res.score} / 20</span>`
                : '';

            const imgs = (it.statementImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean)
                .map(src => `<img class="ex-pic" ${renderSafeImgAttr(src)} alt="صورة نص التمرين" loading="lazy" onclick="openExImageLightbox('${esc(src)}')" style="cursor:zoom-in;" onerror="window.exHandleImgError(this)">`).join('');

            const solPics = (it.solutionImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const hasRefSol = Boolean(solPics.length || it.solution);
            const isRefOpen = openRefSolutions.has(it.id);

            const refSolDrawer = hasRefSol
                ? `<div id="ex-refsol-${esc(it.id)}" class="ex-refsol-drawer ${isRefOpen ? '' : 'hidden'}">
                    <div class="ex-refsol-head">
                        <span>الحل المرجعي</span>
                        <button type="button" class="ex-refsol-solve-link" onclick="exStartSolving('${esc(it.id)}')">أرسل حلك للتصحيح ←</button>
                    </div>
                    ${it.solution ? `<div class="ex-refsol-text">${formatExMathText(it.solution)}</div>` : ''}
                    ${solPics.length ? `<div class="ex-refsol-pics">${solPics.map(src => `<img class="ex-pic" ${renderSafeImgAttr(src)} alt="صورة الحل المرجعي" loading="lazy" onclick="openExImageLightbox('${esc(src)}')" style="cursor:zoom-in;" onerror="window.exHandleImgError(this)">`).join('')}</div>` : ''}
                </div>`
                : '';

            let teacherActions = '';
            if (isTeacherMode && !it.verified) {
                const isConfirmDel = pendingDeleteId === it.id;
                teacherActions = `<div class="ex-mod-actions">
                    <button type="button" class="ex-btn-primary ex-btn-sm" onclick="exTeacherApprove('${esc(it.id)}')">اعتماد ونشر التمرين</button>
                    ${isConfirmDel
                        ? `<button type="button" class="ex-btn-danger ex-btn-sm" onclick="exTeacherDelete('${esc(it.id)}', true)">تأكيد الحذف</button>
                           <button type="button" class="ex-btn-ghost ex-btn-sm" onclick="exTeacherCancelDelete()">إلغاء</button>`
                        : `<button type="button" class="ex-btn-ghost ex-btn-sm" onclick="exTeacherDelete('${esc(it.id)}')">حذف</button>`}
                </div>`;
            }

            const exComms = commentsData[it.id] || [];
            const commDraft = getCommentDraft(it.id);
            const hasDraft = Boolean((commDraft.text && commDraft.text.trim()) || (commDraft.images && commDraft.images.length));
            const isOpen = openCommentThreads.has(it.id) || hasDraft;
            const likeState = getLikeState(it.id);

            const actionBarHtml = `
                <div class="ex-post-actions">
                    <button type="button" id="ex-like-btn-${esc(it.id)}" class="ex-post-action-btn ${likeState.liked ? 'is-liked' : ''}" aria-pressed="${likeState.liked ? 'true' : 'false'}" onclick="exToggleLike('${esc(it.id)}')">
                        <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                        <span>إعجاب</span>
                        <span id="ex-like-count-${esc(it.id)}" class="ex-action-count ${likeState.count > 0 ? '' : 'hidden'}">${likeState.count > 0 ? likeState.count : ''}</span>
                    </button>
                    <button type="button" id="ex-comments-toggle-${esc(it.id)}" class="ex-post-action-btn ${isOpen ? 'is-active' : ''}" aria-expanded="${isOpen ? 'true' : 'false'}" onclick="exToggleCommentsThread('${esc(it.id)}')">
                        <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
                        <span>تعليقات</span>
                        <span id="ex-comments-count-${esc(it.id)}" class="ex-action-count ${exComms.length > 0 ? '' : 'hidden'}">${exComms.length > 0 ? exComms.length : ''}</span>
                    </button>
                    <button type="button" class="ex-post-action-btn" onclick="exShareExercise('${esc(it.id)}')">
                        <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                        <span>مشاركة</span>
                    </button>
                    ${hasRefSol
                        ? `<button type="button" id="ex-refsol-btn-${esc(it.id)}" class="ex-post-action-btn ${isRefOpen ? 'is-active' : ''}" aria-expanded="${isRefOpen ? 'true' : 'false'}" onclick="exToggleRefSolution('${esc(it.id)}')">
                            <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2h6c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/></svg>
                            <span>الحل المرجعي</span>
                        </button>`
                        : `<button type="button" class="ex-post-action-btn" onclick="exStartSolving('${esc(it.id)}')">
                            <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                            <span>إرسال حل</span>
                        </button>`}
                </div>
            `;

            const commentsDrawerHtml = `
                <div id="ex-comments-body-${esc(it.id)}" class="ex-comments-drawer ${isOpen ? '' : 'hidden'}">
                    <div id="ex-comments-list-${esc(it.id)}" class="ex-comments-scroll">
                        ${buildCommentsListHtml(it.id)}
                    </div>
                    <div class="ex-fb-composer">
                        <div class="ex-comment-avatar ex-composer-avatar" aria-hidden="true">${esc(myInitial)}</div>
                        <input type="text" id="ex-comment-input-${esc(it.id)}" class="ex-comment-input" placeholder="اكتب تعليقاً أو أرفق حلك..." value="${esc(commDraft.text || '')}" oninput="exCommentTextChanged('${esc(exId_safe(it.id))}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();exSubmitComment('${esc(exId_safe(it.id))}');}">
                        <label class="ex-composer-photo-btn" title="إرفاق صورة">
                            <svg class="ex-action-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/></svg>
                            <input type="file" accept="image/*" multiple hidden onchange="exCommentAddImgs('${esc(it.id)}', this.files); this.value='';">
                        </label>
                        <button type="button" id="ex-comment-submit-${esc(it.id)}" class="ex-btn-primary ex-btn-sm" onclick="exSubmitComment('${esc(it.id)}')">إرسال</button>
                    </div>
                    <div id="ex-comment-preview-${esc(it.id)}">${renderCommentPreviewHtml(it.id)}</div>
                </div>
            `;

            card.innerHTML = `
                <div class="ex-post-head">
                    <div class="ex-post-author-wrap">
                        <div class="ex-post-avatar" aria-hidden="true">${esc(avatarChar)}</div>
                        <div class="ex-post-author-info">
                            <div class="ex-post-author-line">
                                <span class="ex-post-author">${esc(authorName)}</span>
                                ${verifiedIcon}
                            </div>
                            <div class="ex-meta-line">${metaItems.join('<span class="ex-meta-sep">·</span>')}</div>
                        </div>
                    </div>
                    <div class="ex-post-head-end">
                        <span class="ex-subject-badge">${esc(subjectLabel)}</span>
                        ${shortId ? `<span class="ex-id-chip">#${esc(shortId)}</span>` : ''}
                        ${scoreBadge}
                    </div>
                </div>
                <div class="ex-post-body">
                    <h4 class="ex-title">${esc(it.title)}</h4>
                    <div class="ex-statement">${formatExMathText(it.statement)}</div>
                    ${imgs}
                    ${teacherActions}
                </div>
                ${actionBarHtml}
                ${refSolDrawer}
                ${commentsDrawerHtml}
            `;
            box.appendChild(card);
        });
        hydrateSafeExamImages(box);
    }

    function exId_safe(id) {
        return String(id || '').replace(/['"\\]/g, '');
    }

    window.exTeacherApprove = async function (id) {
        const d = db();
        const utils = U();
        if (!d || !hasFirebaseAuthSession()) {
            msg('سجّل الدخول بحساب مخوّل أولاً للاعتماد', true);
            return;
        }
        const { y, s, sub } = current();
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + id).update({ verified: true });
            msg('تم اعتماد ونشر التمرين رسمياً ✅');
            load();
        } catch (err) {
            const errTxt = utils && typeof utils.formatFirebaseErrorAr === 'function'
                ? utils.formatFirebaseErrorAr(err, 'تعذر اعتماد التمرين')
                : ('تعذر الاعتماد: ' + (err && err.code || 'تحقق من الصلاحيات'));
            msg(errTxt, true);
            if (typeof showToast === 'function') showToast(errTxt, true);
        }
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
        const utils = U();
        if (!d || !hasFirebaseAuthSession()) {
            msg('سجّل الدخول بحساب مخوّل أولاً للحذف', true);
            return;
        }
        const { y, s, sub } = current();
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + id).remove();
            msg('تم حذف التمرين نهائياً');
            load();
        } catch (err) {
            const errTxt = utils && typeof utils.formatFirebaseErrorAr === 'function'
                ? utils.formatFirebaseErrorAr(err, 'تعذر حذف التمرين')
                : ('تعذر الحذف: ' + (err && err.code || 'تحقق من الصلاحيات'));
            msg(errTxt, true);
            if (typeof showToast === 'function') showToast(errTxt, true);
        }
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
            if (!hasFirebaseAuthSession()) {
                throw Object.assign(new Error('auth required'), { code: 'AUTH_REQUIRED' });
            }
            const writeResults = await Promise.allSettled([
                d.ref('submissions/' + subKey).set(subRecord),
                d.ref('studentSubmissions/' + u + '/' + subKey).set(subRecord),
                d.ref('examSubmissions/' + subKey).set(subRecord)
            ]);
            if (writeResults.every(r => r.status === 'rejected')) {
                const firstErr = writeResults.find(r => r.status === 'rejected');
                throw (firstErr && firstErr.reason) || new Error('PERMISSION_DENIED');
            }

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
            const errTxt = err && err.code === 'AUTH_REQUIRED'
                ? 'سجّل الدخول أولاً لإرسال الحل'
                : (utils && typeof utils.formatFirebaseErrorAr === 'function'
                    ? utils.formatFirebaseErrorAr(err, 'تعذر إرسال الحل')
                    : ('تعذر الإرسال: ' + ((err && err.code) || 'تحقق من الشبكة')));
            msg(errTxt, true);
            if (typeof showToast === 'function') showToast(errTxt, true);
        } finally {
            inFlightOps.delete('submitDirect');
            if (btn) btn.textContent = 'إرسال الحل للأستاذ';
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

        const gradedSubs = allList.filter(s => s.status === 'graded' && s.grade !== null);
        const avg = gradedSubs.length
            ? (gradedSubs.reduce((acc, c) => acc + Number(c.grade), 0) / gradedSubs.length).toFixed(1)
            : '-';

        const summaryHtml = `
            <div class="ex-card ex-history-summary-card">
                <div class="ex-history-summary-info">
                    <div class="ex-history-summary-title">${searchId ? `سجل #${esc(searchId)}` : 'ملخص أدائك الدراسي'}</div>
                    <div class="ex-history-summary-meta">${allList.length} حلول · ${gradedSubs.length} مصححة</div>
                </div>
                <div class="ex-history-summary-end">
                    ${searchId ? '<button type="button" class="ex-btn-ghost ex-btn-sm" onclick="clearExPersonId()">↺ عرض سجلّي</button>' : ''}
                    <div class="ex-avg-chip">المعدل: ${avg} / 20</div>
                </div>
            </div>
        `;

        if (!allList.length && (searchId || !Object.keys(attempted).length)) {
            if (searchId) {
                box.innerHTML = summaryHtml + `<div class="ex-empty">
                    <div class="ex-empty-title">لا توجد سجلات للمعرّف #${esc(searchId)}</div>
                    <div class="ex-empty-sub">تحقق من كتابة المعرّف (6 رموز) أو امسح البحث لعرض سجلّك الكامل.</div>
                    <button type="button" class="ex-btn-ghost ex-btn-sm" onclick="clearExPersonId()">↺ عرض سجلّي الكامل</button>
                </div>`;
                return 0;
            }
            box.innerHTML = summaryHtml + `<div class="ex-empty">
                <div class="ex-empty-title">سجل حلولك فارغ حالياً</div>
                <div class="ex-empty-sub">لم تقم بإرسال أي ورقة إجابة للتصحيح بعد. اختر تمريناً وصوّر حلّك بخط يدك أو اكتبه، وسيتم تصحيحه واعتماده من الأستاذ.</div>
                <button type="button" class="ex-btn-primary ex-btn-sm" onclick="exSetView('list')">تصفح التمارين وابدأ الحل</button>
            </div>`;
            return 0;
        }

        const cardsHtml = allList.map(item => {
            const isGraded = item.status === 'graded' && item.grade !== null;
            const statusBadge = isGraded
                ? `<span class="ex-tag ok">تم التصحيح: ${item.grade} / 20</span>`
                : `<span class="ex-tag warn">بانتظار التصحيح</span>`;

            const imgList = (item.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const thumbsHtml = imgList.length
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.map(src => `<div class="ex-thumb" style="cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img ${renderSafeImgAttr(src)} alt="ورقة الحل" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
                : '';

            const annotatedHtml = item.annotatedImageUrl && safeImgUrl(item.annotatedImageUrl)
                ? `<div class="ex-annotated-paper-box" style="margin-top:8px;">
                    <div class="ex-annotated-paper-head">
                        <span>ورقة الإجابة المصححة والمؤشرة</span>
                        <span style="opacity:0.8;">انقر للتكبير</span>
                    </div>
                    <img class="ex-annotated-paper-img" ${renderSafeImgAttr(safeImgUrl(item.annotatedImageUrl))} alt="الورقة المؤشرة" onclick="openExImageLightbox('${esc(safeImgUrl(item.annotatedImageUrl))}')" onerror="window.exHandleImgError(this)">
                </div>`
                : '';

            const feedbackHtml = item.teacherFeedback
                ? `<div class="ex-feedback-box">
                    <strong>ملاحظات الأستاذ${item.teacherAccountId || item.teacherId ? ` (#${esc(item.teacherAccountId || item.teacherId)})` : ''}:</strong> ${esc(item.teacherFeedback)}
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
                        ${acctDisplay ? `<span class="ex-meta-sep">·</span><span class="ex-id-chip">#${esc(acctDisplay)}</span>` : ''}
                    </div>
                    ${statusBadge}
                </div>
                <div class="ex-title" style="font-size:15px; margin-bottom:4px;">${esc(item.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                ${annotatedHtml}
                ${feedbackHtml}
                <div class="ex-sub-time">أُرسل ${timeStr}</div>
            </div>`;
        }).join('');

        box.innerHTML = summaryHtml + cardsHtml;
        hydrateSafeExamImages(box);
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
        let timeoutId = null;
        try {
            const d = db();
            const u = uid();
            if (!tchDirectPhoto) { msg('اختر صورة ورقة الامتحان أولاً', true); return; }

        const teacherId = getTeacherAccountId();
        const studentName = String($('tchDirectStudentName')?.value || 'طالب').trim() || 'طالب';
        const examTitle = String($('tchDirectExamTitle')?.value || 'فرض / اختبار مصحح').trim() || 'فرض / اختبار مصحح';
        const cur = current();
        const utils = U();
        const btn = $('tchDirectAiSubmitBtn');
        const statusEl = $('tchDirectUploadStatus');

        const showUnavailable = (arabicText) => {
            if (statusEl) {
                statusEl.textContent = '⚠️ ' + arabicText;
                statusEl.classList.add('is-error');
            }
            msg(arabicText, true);
            if (typeof showToast === 'function') showToast(arabicText, true);
        };

        if (statusEl) statusEl.classList.remove('is-error');

        let storedBackendUrl = '';
        try { storedBackendUrl = localStorage.getItem('ssp_backend_url') || ''; } catch (_) {}

        const endpointInfo = utils && typeof utils.resolveAiGradeEndpoint === 'function'
            ? utils.resolveAiGradeEndpoint({
                location: typeof location !== 'undefined' ? location : null,
                appAiGradeUrl: window.APP_AI_GRADE_URL,
                appBackendUrl: window.APP_BACKEND_URL,
                appImageServerUrl: window.APP_IMAGE_SERVER_URL,
                storedBackendUrl,
                platformApiBase: window.Platform && window.Platform.API_BASE,
                imageServerBackendUrl: window.ImageServer && typeof window.ImageServer.getBackendUrl === 'function'
                    ? window.ImageServer.getBackendUrl()
                    : ''
            })
            : { url: '/api/ai-grade-paper', canCallServer: true, isStaticHost: false };

        if (!endpointInfo.canCallServer) {
            showUnavailable('خدمة التصحيح الآلي عبر الخادم غير متاحة على الاستضافة الثابتة (مثل GitHub Pages) بدون ربط خادم خلفي (Backend API). اربط رابط الخادم من الإعدادات أو شغّل المنصة على الخادم.');
            return;
        }

        if (aiGradeServerUnavailableMsg) {
            showUnavailable(aiGradeServerUnavailableMsg);
            return;
        }

        // On static hosts using a fallback external backend URL, verify backend capability with GET /api/images/health before posting
        if (endpointInfo.isStaticHost && !window.APP_AI_GRADE_URL && window.ImageServer && typeof window.ImageServer.probeBackendCapabilities === 'function') {
            const caps = await window.ImageServer.probeBackendCapabilities();
            if (!caps.ok || caps.unreachable || caps.aiGradePaper === false) {
                const unavail = 'تعذر الوصول إلى خادم التصحيح الآلي (/api/ai-grade-paper) من هذه الاستضافة. يرجى التحقق من رابط الخادم الخارجي أو استخدام التقييم اليدوي.';
                aiGradeServerUnavailableMsg = unavail;
                showUnavailable(unavail);
                return;
            }
        }

        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ التحليل والتأشير...'; }
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        timeoutId = controller ? setTimeout(() => controller.abort(), 45000) : null;

        let data = null;
        try {
            const headers = { 'Content-Type': 'application/json' };
            const clientApiKey = window.AiService && typeof window.AiService.resolveClientApiKey === 'function' ? window.AiService.resolveClientApiKey() : '';
            if (clientApiKey) headers['x-nvidia-api-key'] = clientApiKey;

            const res = await fetch(endpointInfo.url, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    image: { mime: tchDirectPhoto.mime, data: tchDirectPhoto.data },
                    studentName,
                    examTitle,
                    year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
                    major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
                    subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub
                }),
                signal: controller ? controller.signal : undefined
            });
            if (timeoutId) clearTimeout(timeoutId);

            if (res.status === 405 || res.status === 404 || res.status === 501) {
                throw new Error('SERVER_ENDPOINT_UNAVAILABLE');
            }

            const contentType = res.headers && typeof res.headers.get === 'function'
                ? String(res.headers.get('content-type') || '')
                : '';
            const rawText = await res.text();
            let parsedOutcome;
            if (utils && typeof utils.parseGradingServerResponse === 'function') {
                parsedOutcome = utils.parseGradingServerResponse({
                    ok: res.ok,
                    status: res.status,
                    contentType,
                    rawText
                });
            } else {
                let fallbackData = {};
                try { fallbackData = rawText ? JSON.parse(rawText) : {}; } catch (_) { fallbackData = null; }
                if (!res.ok) {
                    parsedOutcome = {
                        ok: false,
                        error: (fallbackData && fallbackData.error) || ('خطأ من خادم التصحيح (' + res.status + ')')
                    };
                } else if (!fallbackData || typeof fallbackData !== 'object') {
                    parsedOutcome = { ok: false, error: 'استجابة غير صالحة من خادم التصحيح' };
                } else {
                    parsedOutcome = { ok: true, data: fallbackData };
                }
            }

            if (!parsedOutcome.ok) {
                throw new Error(parsedOutcome.error || 'تعذرت قراءة نتيجة التصحيح من الخادم.');
            }
            data = parsedOutcome.data;
        } catch (serverErr) {
            // Seamless client-side AI grading fallback when server API is static, unreachable, or returns HTML fallback
            if (window.AiService && typeof window.AiService.gradeExercise === 'function') {
                const aiPrompt = `أنت أستاذ أكاديمي خبير ومصحح دقيق لأوراق الامتحانات والتمارين (مدعوم بنموذج الذكاء الاصطناعي).
قم بتصحيح وتقييم ورقة إجابة الطالب "${studentName}" في اختبار/تمرين: "${examTitle}" (المادة: ${utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub}).
حلل خطوات الحل والحلول المكتوبة في الصورة المرفقة بعناية.
امنح علامة دقيقة من 20 (grade).
اكتب ملخصاً توجيهياً وملاحظات تشجيعية مفصلة للطالب بالعربية الفصحى (summary).
حدد إن وجد أخطاء مع تفاصيلها ونقاط الخصم (mistakes) وتأشيرات التصحيح (annotations).
أجب حصراً بصيغة JSON صالحة كالتالي بدون أي نصوص خارجية:
{"grade": رقم بين 0 و 20, "summary": "الملاحظات مفصلة بالعربية", "mistakes": [{"title": "خطأ", "mistake": "وصف الخطأ", "correction": "التصحيح", "penalty": 1}], "annotations": [{"type": "wrong", "label": "❌ -1", "comment": "تعليق"}]}`;

                const rawAiReply = await window.AiService.gradeExercise(
                    aiPrompt,
                    [{ mime: tchDirectPhoto.mime, data: tchDirectPhoto.data }],
                    '',
                    { taskProfile: 'grading' }
                );
                const cleanedAi = String(rawAiReply || '')
                    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
                    .replace(/```(?:json)?|```/gi, '')
                    .trim();
                const jsonMatch = cleanedAi.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    data = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error('تعذر قراءة نتيجة التصحيح من نموذج الذكاء الاصطناعي.');
                }
            } else {
                throw serverErr;
            }
        }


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

            if (d && hasFirebaseAuthSession()) {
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
            if (timeoutId) clearTimeout(timeoutId);
            const isAbort = err && err.name === 'AbortError';
            const friendly = isAbort
                ? 'استغرق الاتصال بخادم التصحيح وقتاً طويلاً. يرجى المحاولة لاحقاً.'
                : ('تعذر التصحيح بالذكاء الاصطناعي: ' + (err && err.message || 'الخادم غير متاح'));
            showUnavailable(friendly);
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
            if (btn) {
                btn.textContent = 'فحص وتصحيح الورقة';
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
            box.innerHTML = `<div class="ex-empty">
                <div class="ex-empty-title">${searchId ? `لا توجد أوراق مطابقة للمعرّف #${esc(searchId)}` : 'لا توجد حلول مطابقة للفلتر المحدد'}</div>
                <div class="ex-empty-sub">عندما يُرسل الطلاب حلولهم ستظهر هنا للتصحيح.</div>
                ${searchId ? '<button type="button" class="ex-btn-ghost ex-btn-sm" onclick="clearExPersonId()">↺ عرض جميع الأوراق</button>' : ''}
            </div>`;
            return 0;
        }

        box.innerHTML = filtered.map(sub => {
            const imgList = (sub.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const isGraded = sub.status === 'graded' && sub.grade !== null;
            const statusBadge = isGraded
                ? `<span class="ex-tag ok">تم التصحيح: ${sub.grade} / 20</span>`
                : `<span class="ex-tag warn">بانتظار التصحيح</span>`;

            const thumbsHtml = imgList.length
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.slice(0, 3).map(src => `<div class="ex-thumb" style="cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img ${renderSafeImgAttr(src)} alt="ورقة الإجابة" loading="lazy" onerror="window.exHandleImgError(this)"></div>`).join('')}</div>`
                : (sub.exercisePrompt ? `<div class="ex-sub-prompt-snippet">${esc(sub.exercisePrompt.slice(0, 120))}${sub.exercisePrompt.length > 120 ? '...' : ''}</div>` : '<div class="ex-sub-empty-pics">لا توجد صور مرفقة</div>');

            const timeStr = sub.submittedAt ? formatRelativeTime(sub.submittedAt) : 'مؤخراً';
            const studentAcct = sub.accountId || sub.studentId || '1001';
            const teacherAcct = sub.teacherAccountId || sub.teacherId;

            return `<div class="ex-sub-card">
                <div class="ex-card-head">
                    <div class="ex-meta-line">
                        <strong class="ex-sub-student">${esc(sub.studentName || 'طالب')}</strong>
                        <span class="ex-meta-sep">·</span>
                        <span class="ex-id-chip">#${esc(studentAcct)}</span>
                        ${teacherAcct ? `<span class="ex-meta-sep">·</span><span class="ex-id-chip">أستاذ #${esc(teacherAcct)}</span>` : ''}
                        <span class="ex-meta-sep">·</span>
                        <span>${esc(sub.subject || sub.major || '')}</span>
                    </div>
                    ${statusBadge}
                </div>
                <div class="ex-title" style="font-size:15px; margin-bottom:6px;">${esc(sub.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                <div class="ex-sub-card-foot">
                    <span class="ex-sub-time">أُرسل ${timeStr} · ${imgList.length} صور</span>
                    <button type="button" class="ex-btn-primary ex-btn-sm" onclick="openExGradingModal('${esc(sub.id)}')">
                        ${isGraded ? 'عرض وتعديل التصحيح' : 'تصحيح ورقة الإجابة'}
                    </button>
                </div>
            </div>`;
        }).join('');
        hydrateSafeExamImages(box);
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
                    ${imgList.map(src => `<div style="flex-shrink:0; width:140px; height:180px; border-radius:8px; overflow:hidden; border:2px solid #e2e8f0; cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img ${renderSafeImgAttr(src)} alt="ورقة الحل" style="width:100%; height:100%; object-fit:contain; background:#000;" onerror="window.exHandleImgError(this)"></div>`).join('')}
                </div>
            </div>`
            : '';

        const annotatedHtml = sub.annotatedImageUrl && safeImgUrl(sub.annotatedImageUrl)
            ? `<div class="ex-annotated-paper-box">
                <div class="ex-annotated-paper-head">
                    <span>📌 الورقة المؤشرة بختم الأستاذ</span>
                    <button type="button" class="word-tool-btn" style="padding:2px 8px; font-size:11px;" onclick="window.ExamsCanvasAnnotator && window.ExamsCanvasAnnotator.downloadAnnotatedImage('${esc(safeImgUrl(sub.annotatedImageUrl))}')">⬇️ تحميل</button>
                </div>
                <img class="ex-annotated-paper-img" ${renderSafeImgAttr(safeImgUrl(sub.annotatedImageUrl))} alt="الورقة المؤشرة" onclick="openExImageLightbox('${esc(safeImgUrl(sub.annotatedImageUrl))}')" onerror="window.exHandleImgError(this)">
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
        const currentStudentId = sub.studentId || sub.accountId || sub.studentUid || '';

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
                    <div style="flex:1; min-width:160px;">
                        <label style="font-weight:700; font-size:13px; display:block; margin-bottom:4px;">معرّف الطالب (Student ID):</label>
                        <input type="text" id="gradingModalStudentId" placeholder="معرّف الطالب / ID" value="${esc(currentStudentId)}" style="width:100%; box-sizing:border-box; padding:8px 10px; border-radius:8px; border:1px solid var(--c-border); font-size:13px; font-weight:bold;">
                    </div>
                    <div style="flex:1; min-width:140px;">
                        <label style="font-weight:700; font-size:13px; display:block; margin-bottom:4px;">العلامة المستحقة من 20:</label>
                        <input type="number" id="gradingModalScore" min="0" max="20" step="0.25" placeholder="العلامة /20" value="${currentScore}" style="width:100%; box-sizing:border-box; padding:8px 10px; border-radius:8px; border:1px solid var(--c-border); font-size:14px; font-weight:bold;">
                    </div>
                </div>
                <label style="font-weight:700; font-size:13px; display:block; margin-bottom:6px;">الملاحظات والتوجيهات للطالب:</label>
                <textarea id="gradingModalFeedback" rows="3" placeholder="اكتب الملاحظات والتصحيح المفصل للطالب هنا..." style="width:100%; box-sizing:border-box; padding:8px 10px; border-radius:8px; border:1px solid var(--c-border); font-size:13px; resize:vertical;">${esc(currentFeedback)}</textarea>
            </div>
        `;

        hydrateSafeExamImages(bodyEl);

        if (submitBtn) {
            submitBtn.onclick = () => saveTeacherGrade(subId);
        }

        modal.classList.remove('hidden');
    };

    window.closeExGradingModal = function () {
        const modal = $('exGradingModal');
        if (modal) modal.classList.add('hidden');
    };

    // Save and commit grade (strictly linked to studentId and teacher's 6-char account ID)
    window.saveTeacherGrade = async function (subId) {
        const lockKey = 'grade:' + subId;
        if (inFlightOps.has(lockKey)) return;
        const sub = submissions[subId];
        if (!sub) return;

        const scoreInput = $('gradingModalScore');
        const feedbackInput = $('gradingModalFeedback');
        const studentIdInput = $('gradingModalStudentId');
        const submitBtn = $('gradingModalSubmitBtn');
        const utils = U();

        const studentIdVal = String(studentIdInput?.value || '').trim();
        const studentIdValidation = utils && typeof utils.validateStudentId === 'function'
            ? utils.validateStudentId(studentIdVal)
            : { valid: Boolean(studentIdVal), studentId: studentIdVal, error: 'يرجى إدخال معرّف الطالب (Student ID)' };

        if (!studentIdValidation.valid) {
            msg(studentIdValidation.error || 'يرجى إدخال معرّف الطالب (Student ID)', true);
            if (studentIdInput) studentIdInput.focus();
            return;
        }

        const targetStudentId = studentIdValidation.studentId;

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
            studentId: targetStudentId,
            accountId: targetStudentId,
            teacherId,
            teacherAccountId: teacherId,
            teacherName: getDisplayName(),
            gradedAt: ts(),
            gradedBy: myUid
        };

        try {
            if (d && hasFirebaseAuthSession()) {
                const targetUid = sub.studentUid || targetStudentId;
                const writes = [
                    d.ref('submissions/' + subId).update(patch),
                    d.ref('examSubmissions/' + subId).update(patch)
                ];
                if (targetUid) {
                    writes.push(d.ref('studentSubmissions/' + targetUid + '/' + subId).update(patch));
                    writes.push(d.ref('userExamResults/' + targetUid + '/' + sub.exerciseId).set({
                        score: scoreVal,
                        feedback: feedbackVal,
                        exercise: sub.exerciseTitle || 'تمرين',
                        subject: sub.subjectKey || sub.subject,
                        gradedByTeacher: true,
                        teacherId,
                        studentId: targetStudentId,
                        createdAt: ts()
                    }));
                }
                const writeResults = await Promise.allSettled(writes);
                if (writeResults.every(r => r.status === 'rejected')) {
                    const firstErr = writeResults.find(r => r.status === 'rejected');
                    throw (firstErr && firstErr.reason) || new Error('PERMISSION_DENIED');
                }

                if (targetUid && window.BellNotifications && typeof window.BellNotifications.pushNotification === 'function') {
                    const notifyPreview = `👑 صحّح الأستاذ ورقة إجابتك في «${sub.exerciseTitle}» بمعرّف (${targetStudentId}) وحصلت على ${scoreVal}/20. ${feedbackVal ? 'ملاحظة: ' + feedbackVal : ''}`;
                    await window.BellNotifications.pushNotification(targetUid, {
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
                showToast(`تم حفظ وإرجاع الورقة للطالب بمعرّف (${targetStudentId}) بنجاح ✅`);
            }
        } catch (err) {
            const errTxt = utils && typeof utils.formatFirebaseErrorAr === 'function'
                ? utils.formatFirebaseErrorAr(err, 'تعذر حفظ العلامة')
                : ('تعذر حفظ العلامة: ' + ((err && err.code) || 'تحقق من الشبكة'));
            msg(errTxt, true);
            if (typeof showToast === 'function') showToast(errTxt, true);
        } finally {
            inFlightOps.delete(lockKey);
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '💾 تم — حفظ وإرجاع للطالب ✅'; }
        }
    };

    window.openExImageLightbox = function (src) {
        const clean = safeImgUrl(src);
        if (!clean) {
            msg('الصورة غير متوفرة للمعاينة', true);
            return;
        }
        const box = $('exImageLightbox');
        const img = $('exLightboxImg');
        if (!box || !img) return;
        if (window.ImageServer && typeof window.ImageServer.attachSafeImage === 'function') {
            window.ImageServer.attachSafeImage(img, clean, () => {
                window.closeExImageLightbox();
                msg('تعذر عرض الصورة — الملف غير متوفر حالياً', true);
            });
        } else {
            img.src = clean;
        }
        box.classList.remove('hidden');
    };
    window.closeExImageLightbox = function () {
        const box = $('exImageLightbox');
        const img = $('exLightboxImg');
        if (img) img.removeAttribute('src');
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
            box.innerHTML = shareImgs[kind].map((x, i) => {
                const src = safeImgUrl(x.previewUrl || x.url || imgSrc(x));
                if (!src) return '';
                return `<div class="ex-thumb"><img src="${esc(src)}" alt="" onerror="window.exHandleImgError(this)"><button type="button" class="ex-rm" onclick="exPublishRm('${kind}',${i})">✕</button></div>`;
            }).join('');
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

    function setPublishModalError(text) {
        const errBox = $('exPublishModalError');
        if (!errBox) return;
        if (text) {
            errBox.textContent = text;
            errBox.classList.remove('hidden');
        } else {
            errBox.textContent = '';
            errBox.classList.add('hidden');
        }
    }

    window.openExPublishModal = function () {
        setPublishModalError('');
        const modal = $('exPublishModal');
        if (modal) modal.classList.remove('hidden');
    };

    window.closeExPublishModal = function () {
        setPublishModalError('');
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
        setPublishModalError('');
        const d = db(); const u = uid();
        const utils = U();
        if (!d || !hasFirebaseAuthSession()) {
            const authErr = 'سجّل الدخول أولاً بحساب مفعل لنشر تمرين';
            setPublishModalError(authErr);
            msg(authErr, true);
            return;
        }
        const { y, s, sub } = current();
        const title = String($('exModalNewTitle')?.value || '').trim();
        const statement = String($('exModalNewStatement')?.value || '').trim();
        const solution = String($('exModalNewSolution')?.value || '').trim();

        if (title.length < 3 || title === 'تمرين' || /^[.\s]+$/.test(title)) {
            const errText = 'أدخل عنواناً واضحاً ومفيداً للتمرين';
            setPublishModalError(errText);
            if (typeof showToast === 'function') showToast(errText);
            else msg(errText, true);
            $('exModalNewTitle')?.focus();
            return;
        }
        if (statement.length < 10 && !shareImgs.statement.length) {
            const errText = 'اكتب نص التمرين كاملاً أو أرفق صورة للتمرين';
            setPublishModalError(errText);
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
            const friendlyErr = utils && typeof utils.formatFirebaseErrorAr === 'function'
                ? utils.formatFirebaseErrorAr(err, 'تعذر نشر التمرين')
                : ('تعذر نشر التمرين: ' + ((err && err.code) || 'تحقق من الشبكة'));
            setPublishModalError(friendlyErr);
            msg(friendlyErr, true);
            if (typeof showToast === 'function') showToast(friendlyErr, true);
        } finally {
            inFlightOps.delete('publishEx');
            if (btn) { btn.disabled = false; btn.textContent = 'نشر التمرين الآن'; }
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
        const utils = U();
        const images = withImages ? shots.map(s => ({ mime: s.mime, data: s.data })) : [];
        let reply = '';
        if (window.AiService && typeof window.AiService.ask === 'function') {
            reply = await window.AiService.ask(prompt, {
                taskProfile: 'grading',
                images
            });
        } else if (window.Platform && typeof window.Platform.askAi === 'function') {
            reply = await window.Platform.askAi(prompt, {
                taskProfile: 'grading',
                images
            });
        } else {
            const res = await fetch(window.Platform.AI_PROXY_URL, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt, taskProfile: 'grading', images })
            });
            const rawText = await res.text().catch(() => '');
            let data = null;
            try { data = rawText ? JSON.parse(rawText) : {}; } catch (_) { data = null; }
            if (!res.ok) {
                throw new Error((data && data.error) || ('خطأ من خادم الذكاء الاصطناعي (' + res.status + ')'));
            }
            if (!data || typeof data !== 'object') {
                throw new Error('استجابة غير صالحة من خادم الذكاء الاصطناعي.');
            }
            reply = data.text || '';
        }
        if (utils && typeof utils.parseSafeJsonReply === 'function') {
            const parsed = utils.parseSafeJsonReply(reply);
            if (!parsed || typeof parsed !== 'object') {
                throw new Error('أعاد محرك الذكاء الاصطناعي تنسيقاً غير مكتمل. يرجى إعادة المحاولة.');
            }
            return parsed;
        }
        const cleaned = String(reply || '')
            .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
            .replace(/```(?:json)?|```/gi, '')
            .trim();
        return JSON.parse(cleaned);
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
            console.warn('[exams:read]', err && err.message ? err.message : err);
            const reason = (err && err.message) ? esc(err.message) : 'تعذرت قراءة الصور الآن. تحقق من الشبكة وحاول مجدداً.';
            if (box) box.innerHTML = `<div class="ex-block warn">${reason} <button type="button" class="ai-retry-inline" onclick="exRead()">↻ إعادة المحاولة</button></div>`;
        } finally {
            inFlightOps.delete('read');
            if (readBtn) readBtn.textContent = 'تصحيح بالذكاء الاصطناعي';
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
            console.warn('[exams:grade]', err && err.message ? err.message : err);
            const reason = (err && err.message) ? esc(err.message) : 'تعذر التصحيح الآن. تحقق من الشبكة وحاول مجدداً.';
            if (out) out.innerHTML = `<div class="ex-block warn">${reason} <button type="button" class="ai-retry-inline" onclick="exGrade()">↻ إعادة المحاولة</button></div>`;
        } finally {
            inFlightOps.delete('grade');
            const gradeBtn = $('exGradeBtn');
            if (gradeBtn) {
                gradeBtn.textContent = 'اعتماد الحل والتصحيح الآلي الفوري';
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
