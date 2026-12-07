/* ==========================================================================
   exams.js  (الاختبارات - منصة طلاب الأمين)
   Modern global learning platform UX + Real-Time Teacher & Grading Workflow ("أستاذ وتصحيح"):
   - Real-time sync of student photo solution submissions to Firebase Database
   - Real-time inbox & paper grading modal for teachers (with full-size zoomable images, score input & feedback)
   - Real-time sync of status, grade & feedback to Student History ("سجلي")
   - Bell notifications when a submission is graded
   ========================================================================== */
(function () {
    const SPECS = { info: 'إعلام آلي', math: 'رياضيات' };
    const SUBJECTS = { algebra: 'جبر', analysis: 'تحليل' };
    const YEARS = { y1: 'السنة الأولى', y2: 'السنة الثانية', y3: 'السنة الثالثة' };
    const MAX_IMAGES = 3;
    const MAX_SIDE = 1400;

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
    let attempted = {};     // exId -> result object
    let submissions = {};   // subId -> normalized submission object
    let studentSubmissions = {}; // subId -> normalized submission object for current student
    let tchFilterMode = 'mine'; // 'mine' | 'all_pending' | 'current_subject' | 'graded' | 'all'
    let myTeacherId = localStorage.getItem('ssp_active_teacher_id') || 'T-101';
    let tchDirectPhoto = null;
    let tchDirectPhotoData = null;
    let transcript = '';
    let pendingEx = null;
    let shareImgs = { statement: [], solution: [] };
    let isTeacherMode = false;
    let realtimeBound = false;
    let activeGradingSubId = null;

    const MAX_SHARE_IMGS = 2;
    const MAX_B64 = 300000;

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

    // Load exercises list
    async function load() {
        const { y, s, sub } = current();
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        items = seed.map(x => Object.assign({}, x, { source: 'platform' }));
        const d = db();
        if (d) {
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get().catch(() => null);
                if (snap && snap.forEach) {
                    snap.forEach(c => {
                        const v = c.val() || {};
                        items.push({
                            id: c.key,
                            title: v.title || 'تمرين',
                            statement: v.statement || '',
                            solution: v.solution || '',
                            verified: !!v.verified,
                            source: v.source || 'platform',
                            createdBy: v.createdBy || '',
                            studentName: v.studentName || '',
                            statementImages: toArr(v.statementImages),
                            solutionImages: toArr(v.solutionImages)
                        });
                    });
                }
            } catch (_) {}
        }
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

        // 1. Listen to shared teacher submissions queue
        const handleSubSnap = (snap) => {
            if (!snap) return;
            snap.forEach(c => {
                const norm = utils ? utils.normalizeSubmission(c.key, c.val()) : { id: c.key, ...(c.val() || {}) };
                submissions[c.key] = norm;
                if (norm.studentUid === u || norm.studentId === String(window.currentUser?.id || '')) {
                    studentSubmissions[c.key] = norm;
                }
            });
            renderTeacher();
            renderHistory();
        };

        d.ref('submissions').on('value', handleSubSnap, () => {});
        d.ref('examSubmissions').on('value', handleSubSnap, () => {});

        // 2. Listen to student's own submissions
        if (u) {
            d.ref('studentSubmissions/' + u).on('value', (snap) => {
                if (!snap) return;
                snap.forEach(c => {
                    const norm = utils ? utils.normalizeSubmission(c.key, c.val()) : { id: c.key, ...(c.val() || {}) };
                    studentSubmissions[c.key] = norm;
                    submissions[c.key] = norm;
                });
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
        const f = ($('exFilter') && $('exFilter').value) || 'all';
        return items.filter(it => {
            const text = (it.title + ' ' + it.statement).toLowerCase();
            if (q && !text.includes(q)) return false;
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
        // Teacher status
        const curUser = window.currentUser || {};
        const isAuthTeacher = curUser.email === 'ben7830aoks@gmail.com' || localStorage.getItem('ssp_teacher_mode') === '1';
        isTeacherMode = isAuthTeacher;

        const teacherTab = $('exTabTeacher');
        if (teacherTab) teacherTab.classList.toggle('hidden', !isTeacherMode);

        document.querySelectorAll('.ex-tab').forEach(b => {
            b.classList.toggle('active', b.dataset.view === view);
        });

        $('exViewList')?.classList.toggle('hidden', view !== 'list');
        $('exViewCorrect')?.classList.toggle('hidden', view !== 'correct');
        $('exViewHistory')?.classList.toggle('hidden', view !== 'history');
        $('exViewTeacher')?.classList.toggle('hidden', view !== 'teacher');

        const teacherBadge = $('exTeacherToggleBtn');
        if (teacherBadge) {
            teacherBadge.textContent = isTeacherMode ? '👑 وضع الأستاذ (مفعل)' : '🎓 التبديل لوضع الأستاذ';
            teacherBadge.className = isTeacherMode ? 'ex-teacher-toggle active' : 'ex-teacher-toggle';
        }

        if (view === 'list') renderList();
        if (view === 'correct') renderCorrectPicker();
        if (view === 'history') renderHistory();
        if (view === 'teacher' && isTeacherMode) renderTeacher();
    }

    window.toggleTeacherMode = function () {
        const cur = localStorage.getItem('ssp_teacher_mode') === '1';
        localStorage.setItem('ssp_teacher_mode', cur ? '0' : '1');
        msg(cur ? 'تم إلغاء وضع الأستاذ' : 'تم تفعيل وضع الأستاذ وتصحيح التمارين ✅');
        render();
    };

    function renderList() {
        const box = $('exList');
        if (!box) return;
        box.innerHTML = '';
        const shown = visibleItems();
        if (!items.length) {
            box.innerHTML = '<div class="ex-empty">لا توجد تمارين في هذا القسم بعد. يمكنك نشر تمرين جديد عبر زر «شارك تمريناً».</div>';
            return;
        }
        if (!shown.length) {
            box.innerHTML = '<div class="ex-empty">لا توجد تمارين تطابق البحث أو الفلتر المحدد.</div>';
            return;
        }

        shown.forEach(it => {
            const card = document.createElement('div');
            card.className = 'ex-card';
            const tag = it.verified ? '<span class="ex-tag ok">✅ من المنصة الرسمية</span>' : '<span class="ex-tag warn">👤 مشاركة طالب (' + esc(it.studentName || 'طالب') + ')</span>';
            const res = attempted[it.id];
            const done = res && res.score !== undefined ? `<span class="ex-tag done">🏆 مُمحّص/مصحح: ${res.score} / 20</span>` : '';
            const mineTag = it.createdBy && it.createdBy === uid() ? '<span class="ex-tag mine">شاركتَها أنت</span>' : '';

            const imgs = (it.statementImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean)
                .map(src => `<img class="ex-pic" src="${esc(src)}" alt="" loading="lazy">`).join('');
            const solPics = (it.solutionImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const sol = solPics.length
                ? `<details class="ex-solpics"><summary>🖼️ صور الحل المرجعي</summary>${solPics.map(src => `<img class="ex-pic" src="${esc(src)}" alt="" loading="lazy">`).join('')}</details>`
                : (it.solution ? `<details class="ex-solpics"><summary>💡 الحل المرجعي</summary><div class="ex-statement" style="font-size:13px; color:var(--c-muted); margin-top:4px;">${esc(it.solution).replace(/\n/g, '<br>')}</div></details>` : '');

            let teacherActions = '';
            if (isTeacherMode && !it.verified) {
                teacherActions = `<div style="display:flex; gap:8px; margin-top:8px;">
                    <button type="button" class="vc-btn vc-btn-ok" onclick="exTeacherApprove('${esc(it.id)}')">✅ اعتماد ونشر التمرين</button>
                    <button type="button" class="vc-btn vc-btn-danger" onclick="exTeacherDelete('${esc(it.id)}')">🗑️ حذف</button>
                </div>`;
            }

            card.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <div>${tag} ${done} ${mineTag}</div>
            </div>`
                + `<div class="ex-title">${esc(it.title)}</div>`
                + `<div class="ex-statement">${esc(it.statement).replace(/\n/g, '<br>')}</div>${imgs}${sol}${teacherActions}`
                + `<button type="button" class="ex-go" onclick="exPick('${esc(it.id)}')">📷 أرسل حلي بالصور والتصحيح الآلي</button>`;
            box.appendChild(card);
        });
    }

    window.exPick = function (id) {
        pendingEx = id;
        view = 'correct';
        render();
        const sel = $('exPickEx');
        if (sel) sel.value = id;
    };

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

    window.exTeacherDelete = async function (id) {
        if (!confirm('هل تريد حذف هذا التمرين نهائياً؟')) return;
        const d = db();
        if (!d) return;
        const { y, s, sub } = current();
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub + '/' + id).remove();
            msg('تم حذف التمرين');
            load();
        } catch (err) { msg('تعذر الحذف: ' + (err && err.code), true); }
    };

    function renderCorrectPicker() {
        const sel = $('exPickEx');
        if (!sel) return;
        sel.innerHTML = '';
        if (!items.length) {
            const o = document.createElement('option');
            o.value = '';
            o.textContent = 'لا توجد تمارين متاحة';
            sel.appendChild(o);
        } else {
            items.forEach(it => {
                const o = document.createElement('option');
                o.value = it.id;
                o.textContent = it.title + (it.verified ? '' : ' (قيد المراجعة)');
                sel.appendChild(o);
            });
        }
        if (pendingEx && items.some(i => i.id === pendingEx)) {
            sel.value = pendingEx;
        }
        drawShots();
        renderTranscript();
    }

    function getTargetTeacherSelection() {
        const utils = U();
        const sel = $('exTargetTeacherSelect');
        const customInput = $('exCustomTeacherIdInput');
        const picked = sel ? sel.value : '';
        let rawId = picked;
        if (picked === 'custom') {
            rawId = customInput ? customInput.value : '';
        }
        if (utils) {
            const v = utils.validateTeacherId(rawId, true);
            const teacherName = utils.resolveTeacherName(v.teacherId);
            return { teacherId: v.teacherId, teacherName, valid: v.valid, error: v.error, name: v.name };
        }
        const teacherId = String(rawId || '').trim().toUpperCase();
        return { teacherId, teacherName: teacherId ? `الأستاذ #${teacherId}` : '', valid: true };
    }

    window.onExTeacherSelectChanged = function () {
        const sel = $('exTargetTeacherSelect');
        const customInput = $('exCustomTeacherIdInput');
        const badge = $('exTargetTeacherBadge');
        if (!sel) return;
        const isCustom = sel.value === 'custom';
        if (customInput) {
            customInput.classList.toggle('hidden', !isCustom);
            if (isCustom) customInput.focus();
        }
        updateTeacherTargetBadge();
    };

    window.onExCustomTeacherIdInput = function () {
        updateTeacherTargetBadge();
    };

    function updateTeacherTargetBadge() {
        const badge = $('exTargetTeacherBadge');
        if (!badge) return;
        const target = getTargetTeacherSelection();
        if (!target.teacherId) {
            badge.className = 'ex-teacher-badge-ok';
            badge.textContent = '🌐 عام (متاح لجميع الأساتذة)';
        } else if (target.valid) {
            badge.className = 'ex-teacher-badge-ok';
            badge.textContent = `👑 موجه إلى: ${target.teacherName || target.teacherId} ✅`;
        } else {
            badge.className = 'ex-teacher-badge-warn';
            badge.textContent = `⚠️ ${target.error || 'معرّف غير صالح'}`;
        }
    }

    window.setMyTeacherId = function (id) {
        const utils = U();
        const cleaned = utils ? utils.normalizeTeacherId(id) : String(id || '').trim().toUpperCase();
        if (!cleaned) return;
        myTeacherId = cleaned;
        try { localStorage.setItem('ssp_active_teacher_id', cleaned); } catch (_) {}
        updateTeacherProfileBar();
        renderTeacher();
        if (typeof showToast === 'function') {
            const name = utils ? utils.resolveTeacherName(cleaned) : cleaned;
            showToast(`تم تعيين معرّفك كأستاذ: ${name} (${cleaned}) ✅`);
        }
    };

    window.promptCustomTeacherId = function () {
        const currentId = myTeacherId || 'T-101';
        const entered = prompt('أدخل معرّف الأستاذ الخاص بك (مثال: T-205 أو PROF-KARIM):', currentId);
        if (entered != null) {
            setMyTeacherId(entered);
        }
    };

    function updateTeacherProfileBar() {
        const idBadge = $('tchActiveIdBadge');
        const nameLabel = $('tchActiveNameLabel');
        const utils = U();
        if (idBadge) idBadge.textContent = myTeacherId || 'T-101';
        if (nameLabel) {
            const name = utils ? utils.resolveTeacherName(myTeacherId) : '';
            nameLabel.textContent = name ? `(${name})` : '';
        }
    }

    // Save and submit student photo solution directly to teacher queue
    window.exSubmitDirectToTeacher = async function () {
        const d = db();
        const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً لإرسال الحل', true); return; }
        if (!shots.length) { msg('التقط أو اختر صور ورقة الحل أولاً', true); return; }

        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        let ex = items.find(i => i.id === $('exPickEx')?.value);
        if (typed.length >= 10) ex = { id: 'typed', title: 'تمرين حر (' + typed.slice(0, 30) + '...)', statement: typed, solution: '' };
        if (!ex) { msg('اختر تمريناً أو اكتب نصه كاملاً', true); return; }

        const cur = current();
        const utils = U();
        const curUser = window.currentUser || {};
        const studentName = String(curUser.username || $('navUsername')?.textContent || 'طالب').trim();
        const studentId = String(curUser.id || localStorage.getItem('ssp_ff_player_id') || '1001');

        // Teacher Routing Target
        const targetTeacher = getTargetTeacherSelection();

        const imgList = shots.map(s => safeImgUrl(s.serverUrl || s.url) || (s.mime && s.data ? 'data:' + s.mime + ';base64,' + s.data : '')).filter(Boolean);

        const subKey = d.ref('submissions').push().key || ('sub_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        const subRecord = {
            id: subKey,
            exerciseId: ex.id || 'typed',
            exerciseTitle: ex.title || 'تمرين',
            exercisePrompt: ex.statement || '',
            referenceSolution: ex.solution || '',
            year: utils ? utils.resolveYearLabel(cur.y) : cur.y,
            major: utils ? utils.resolveMajorLabel(cur.s) : cur.s,
            subject: utils ? utils.resolveSubjectLabel(cur.sub) : cur.sub,
            yearKey: cur.y,
            majorKey: cur.s,
            subjectKey: cur.sub,
            studentId,
            studentUid: u,
            studentName: studentName || 'طالب',
            teacherId: targetTeacher.teacherId || '',
            teacherName: targetTeacher.teacherName || '',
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
            const writes = [
                d.ref('submissions/' + subKey).set(subRecord),
                d.ref('studentSubmissions/' + u + '/' + subKey).set(subRecord),
                d.ref('examSubmissions/' + subKey).set(subRecord)
            ];

            if (targetTeacher.teacherId) {
                writes.push(d.ref('teacherSubmissions/' + targetTeacher.teacherId + '/' + subKey).set(subRecord));
            }

            await Promise.allSettled(writes);

            // Save to local cache as well
            studentSubmissions[subKey] = subRecord;
            submissions[subKey] = subRecord;

            shots = [];
            transcript = '';
            drawShots();
            renderTranscript();
            if ($('exTypedStatement')) $('exTypedStatement').value = '';

            const confirmMsg = targetTeacher.teacherId
                ? `تم إرسال ورقة الحل إلى ${targetTeacher.teacherName || targetTeacher.teacherId} بنجاح ✅`
                : 'تم إرسال ورقة الحل مباشرة إلى الأستاذ بنجاح ✅';
            msg(confirmMsg);
            if (typeof showToast === 'function') showToast(confirmMsg);

            // Switch to student history tab to see status
            exSetView('history');
        } catch (err) {
            msg('تعذر الإرسال: ' + (err && err.code), true);
        }
    };

    // Render Student History ("سجلي")
    function renderHistory() {
        const box = $('exHistory');
        if (!box) return;

        const u = uid();
        const curUser = window.currentUser || {};
        const curSid = String(curUser.id || localStorage.getItem('ssp_ff_player_id') || '');

        // Gather all student submissions
        const allList = Object.values(studentSubmissions)
            .concat(Object.values(submissions).filter(s => s.studentUid === u || (curSid && s.studentId === curSid)))
            .filter((v, i, a) => a.findIndex(t => t.id === v.id) === i)
            .sort((a, b) => (b.submittedAt || b.timestamp || 0) - (a.submittedAt || a.timestamp || 0));

        if (!allList.length && !Object.keys(attempted).length) {
            box.innerHTML = `<div class="ex-empty" style="text-align:center; padding:36px 16px;">
                <div style="font-size:42px; margin-bottom:12px;">📋</div>
                <div style="font-weight:800; font-size:16px; margin-bottom:6px; color:#0f172a;">سجل حلولك فارغ حالياً</div>
                <div style="font-size:13px; color:var(--c-muted); margin-bottom:16px; max-width:440px; margin-inline:auto; line-height:1.6;">
                    لم تقم بإرسال أي ورقة إجابة للتصحيح بعد. اختر تمريناً وصوّر حلّك بخط يدك، وسيتم تصحيحه واعتماده من الأستاذ فوراً.
                </div>
                <button type="button" class="vc-btn vc-btn-primary" onclick="exSetView('list')" style="font-size:13px; font-weight:700; padding:10px 18px;">🎯 تصفح التمارين وابدأ الحل</button>
            </div>`;
            return;
        }

        // Summary calculations
        const gradedSubs = allList.filter(s => s.status === 'graded' && s.grade !== null);
        const avg = gradedSubs.length
            ? (gradedSubs.reduce((acc, c) => acc + Number(c.grade), 0) / gradedSubs.length).toFixed(1)
            : '—';

        const summaryHtml = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 14px; background:var(--c-surface); border:1px solid var(--c-border); border-radius:12px; margin-bottom:14px;">
                <div>
                    <span style="font-weight:700; font-size:14px; color:#0f172a;">ملخص أدائك الدراسي</span>
                    <div style="font-size:12px; color:var(--c-muted); margin-top:2px;">تم إرسال ${allList.length} حلول (${gradedSubs.length} مصححة)</div>
                </div>
                <div style="font-size:14px; font-weight:800; color:var(--c-accent); background:rgba(37,99,235,0.1); padding:6px 12px; border-radius:8px;">
                    المعدل: ${avg} / 20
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
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.map(src => `<div class="ex-thumb" style="cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="ورقة الحل" loading="lazy"></div>`).join('')}</div>`
                : '';

            const feedbackHtml = item.teacherFeedback
                ? `<div style="background:rgba(37,99,235,0.06); border-inline-start:3px solid #2563eb; padding:8px 10px; border-radius:6px; font-size:12px; color:#1e293b; margin-top:8px;">
                    <b>💬 ملاحظات الأستاذ:</b> ${esc(item.teacherFeedback)}
                </div>`
                : '';

            const timeStr = item.submittedAt ? formatRelativeTime(item.submittedAt) : 'مؤخراً';

            return `<div class="ex-sub-card">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                    <div style="font-size:12px; color:var(--c-muted);">${esc(item.year || '')} • ${esc(item.major || '')} • ${esc(item.subject || '')}</div>
                    ${statusBadge}
                </div>
                <div style="font-weight:800; font-size:15px; margin-bottom:4px; color:var(--c-accent);">${esc(item.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                ${feedbackHtml}
                <div style="font-size:11px; color:var(--c-muted); margin-top:8px;">🕒 أُرسل ${timeStr}</div>
            </div>`;
        }).join('');

        box.innerHTML = summaryHtml + cardsHtml;
    }

    // Teacher View & Real-time Inbox
    window.exTeacherSetFilter = function (mode) {
        tchFilterMode = mode;
        document.querySelectorAll('.ex-sub-pill').forEach(btn => {
            btn.classList.toggle('active', btn.id === (
                mode === 'all_pending' ? 'tchFilterPendingBtn' :
                mode === 'current_subject' ? 'tchFilterCurrentBtn' :
                mode === 'graded' ? 'tchFilterGradedBtn' : 'tchFilterAllBtn'
            ));
        });
        renderTeacher();
    };

    function renderTeacher() {
        const box = $('exTeacherList');
        if (!box) return;

        const utils = U();
        const cur = current();
        const allSubs = Object.values(submissions);

        // Count pending
        const pendingCount = allSubs.filter(s => s.status === 'pending_teacher' || s.grade === null).length;
        const countBadge = $('tchSubCountBadge');
        if (countBadge) {
            countBadge.textContent = pendingCount ? `(${pendingCount} ورقة بانتظار التصحيح)` : 'لا توجد أوراق معلقة';
        }

        const filtered = utils
            ? utils.filterSubmissions(allSubs, {
                filterMode: tchFilterMode,
                currentYear: cur.y,
                currentMajor: cur.s,
                currentSubject: cur.sub
            })
            : allSubs;

        if (!filtered.length) {
            box.innerHTML = `<div class="ex-empty" style="text-align:center; padding:28px 14px;">
                <div style="font-size:36px; margin-bottom:8px;">📥</div>
                <div style="font-weight:700; color:#0f172a; margin-bottom:4px;">لا توجد حلول مطابقة للفلتر المحدد</div>
                <div style="font-size:12px; color:var(--c-muted);">عندما يُرسل الطلاب صور حلولهم ستظهر فوراً في هذه اللوحة للتصحيح.</div>
            </div>`;
            return;
        }

        box.innerHTML = filtered.map(sub => {
            const imgList = (sub.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const isGraded = sub.status === 'graded' && sub.grade !== null;
            const statusBadge = isGraded
                ? `<span class="ex-tag ok">✅ تم التصحيح: <b>${sub.grade} / 20</b></span>`
                : `<span class="ex-tag warn">⏳ بانتظار التصحيح</span>`;

            const thumbsHtml = imgList.length
                ? `<div class="ex-thumbs" style="margin:8px 0 4px;">${imgList.slice(0, 3).map(src => `<div class="ex-thumb"><img src="${esc(src)}" alt="ورقة الإجابة" loading="lazy"></div>`).join('')}</div>`
                : '<div style="font-size:12px; color:var(--c-muted); margin:4px 0;">لا توجد صور مرفقة</div>';

            const timeStr = sub.submittedAt ? formatRelativeTime(sub.submittedAt) : 'مؤخراً';

            return `<div class="ex-sub-card">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                    <div>
                        <strong style="color:#2563eb; font-size:14px;">👤 ${esc(sub.studentName || 'طالب')}</strong>
                        <span style="font-size:11px; color:#64748b; margin-inline-start:6px;">(#${esc(sub.studentId || '1001')})</span>
                    </div>
                    ${statusBadge}
                </div>
                <div style="font-size:12px; color:var(--c-muted); margin-bottom:4px;">${esc(sub.year || '')} • ${esc(sub.major || '')} • ${esc(sub.subject || '')}</div>
                <div style="font-weight:700; font-size:14px; margin-bottom:6px;">📖 ${esc(sub.exerciseTitle || 'تمرين')}</div>
                ${thumbsHtml}
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px; flex-wrap:wrap; gap:8px;">
                    <span style="font-size:11px; color:var(--c-muted);">🕒 أُرسل ${timeStr} • ${imgList.length} صور</span>
                    <button type="button" class="vc-btn vc-btn-primary" onclick="openExGradingModal('${esc(sub.id)}')" style="font-size:12px; padding:6px 14px;">
                        ${isGraded ? '👁️ عرض وتعديل التصحيح' : '📝 تصحيح ورقة الإجابة'}
                    </button>
                </div>
            </div>`;
        }).join('');
    }

    // Modal Paper Grading Dialog
    window.openExGradingModal = function (subId) {
        const sub = submissions[subId];
        if (!sub) return;
        activeGradingSubId = subId;

        const modal = $('exGradingModal');
        const titleEl = $('gradingModalTitle');
        const bodyEl = $('gradingModalBody');
        const submitBtn = $('gradingModalSubmitBtn');
        if (!modal || !bodyEl) return;

        if (titleEl) {
            titleEl.textContent = `تصحيح ورقة إجابة: ${sub.studentName} (#${sub.studentId})`;
        }

        const imgList = (sub.images || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
        const imagesHtml = imgList.length
            ? `<div style="margin-bottom:14px;">
                <label style="font-size:13px; font-weight:700; display:block; margin-bottom:6px;">صور ورقة الحل (انقر لتكبير أي صورة وفحص الخطوات):</label>
                <div style="display:flex; gap:10px; overflow-x:auto; padding-bottom:6px;">
                    ${imgList.map(src => `<div style="flex-shrink:0; width:140px; height:180px; border-radius:8px; overflow:hidden; border:2px solid #e2e8f0; cursor:pointer;" onclick="openExImageLightbox('${esc(src)}')"><img src="${esc(src)}" alt="ورقة الحل" style="width:100%; height:100%; object-fit:contain; background:#000;"></div>`).join('')}
                </div>
            </div>`
            : '<div style="margin-bottom:12px; color:var(--c-muted); font-size:13px;">لا توجد صور مرفقة</div>';

        const promptHtml = sub.exercisePrompt
            ? `<div style="background:var(--c-surface); border:1px solid var(--c-border); padding:10px 12px; border-radius:10px; font-size:13px; line-height:1.7; margin-bottom:12px;">
                <b style="color:#2563eb;">نص التمرين:</b><br>${esc(sub.exercisePrompt).replace(/\n/g, '<br>')}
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
        activeGradingSubId = null;
        const modal = $('exGradingModal');
        if (modal) modal.classList.add('hidden');
    };

    // Save and commit grade
    window.saveTeacherGrade = async function (subId) {
        const sub = submissions[subId];
        if (!sub) return;

        const scoreInput = $('gradingModalScore');
        const feedbackInput = $('gradingModalFeedback');
        const utils = U();

        const gradeValidation = utils
            ? utils.validateGrade(scoreInput?.value)
            : { valid: !isNaN(Number(scoreInput?.value)), grade: Number(scoreInput?.value) };

        if (!gradeValidation.valid) {
            msg(gradeValidation.error || 'أدخل علامة صحيحة بين 0 و 20', true);
            return;
        }

        const scoreVal = gradeValidation.grade;
        const feedbackVal = String(feedbackInput?.value || '').trim();
        const d = db();
        const myUid = uid();

        const patch = {
            status: 'graded',
            grade: scoreVal,
            teacherFeedback: feedbackVal,
            gradedAt: ts(),
            gradedBy: myUid
        };

        try {
            if (d) {
                await Promise.allSettled([
                    d.ref('submissions/' + subId).update(patch),
                    d.ref('studentSubmissions/' + sub.studentUid + '/' + subId).update(patch),
                    d.ref('examSubmissions/' + subId).update(patch),
                    d.ref('userExamResults/' + sub.studentUid + '/' + sub.exerciseId).set({
                        score: scoreVal,
                        feedback: feedbackVal,
                        exercise: sub.exerciseTitle || 'تمرين',
                        subject: sub.subjectKey || sub.subject,
                        gradedByTeacher: true,
                        createdAt: ts()
                    })
                ]);

                // Send bell notification to student
                if (window.BellNotifications && typeof window.BellNotifications.pushNotification === 'function') {
                    const notifyPreview = `👑 صحّح الأستاذ ورقة إجابتك في «${sub.exerciseTitle}» وحصلت على ${scoreVal}/20. ${feedbackVal ? 'ملاحظة: ' + feedbackVal : ''}`;
                    await window.BellNotifications.pushNotification(sub.studentUid, {
                        type: 'message',
                        preview: notifyPreview.slice(0, 110),
                        chatId: '',
                        status: ''
                    }).catch(() => {});
                }
            }

            // Update local memory
            Object.assign(sub, patch);
            if (studentSubmissions[subId]) Object.assign(studentSubmissions[subId], patch);

            closeExGradingModal();
            renderTeacher();
            renderHistory();

            if (typeof showToast === 'function') {
                showToast(`تم اعتماد التصحيح (${scoreVal}/20) وإشعار الطالب بنجاح ✅`);
            }
        } catch (err) {
            msg('تعذر حفظ العلامة: ' + (err && err.code), true);
        }
    };

    // Lightbox image viewer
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
            box.innerHTML = shareImgs[kind].map((x, i) => `<div class="ex-thumb"><img src="${esc(safeImgUrl(x.previewUrl || x.url || imgSrc(x)))}" alt=""><button type="button" class="ex-rm" onclick="exShareRm('${kind}',${i})">✕</button></div>`).join('');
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

    window.exShare = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const { y, s, sub } = current();
        const title = String($('exNewTitle')?.value || '').trim();
        const statement = String($('exNewStatement')?.value || '').trim();
        const solution = String($('exNewSolution')?.value || '').trim();
        if (title.length < 3) { msg('اكتب عنواناً للتمرين', true); return; }
        if (statement.length < 10) { msg('اكتب نص التمرين كاملاً', true); return; }
        try {
            const curUser = window.currentUser || {};
            const studentName = String(curUser.username || $('navUsername')?.textContent || 'طالب').trim();
            const payload = {
                title: title.slice(0, 120),
                statement: statement.slice(0, 4000),
                solution: solution.slice(0, 4000),
                verified: isTeacherMode,
                source: 'student',
                createdBy: u,
                studentName,
                createdAt: ts()
            };
            if (shareImgs.statement.length) payload.statementImages = toObj(shareImgs.statement);
            if (shareImgs.solution.length) payload.solutionImages = toObj(shareImgs.solution);
            await d.ref('exercises/' + y + '/' + s + '/' + sub).push().set(payload);
            ['exNewTitle', 'exNewStatement', 'exNewSolution'].forEach(id => { const el = $(id); if (el) el.value = ''; });
            shareImgs = { statement: [], solution: [] };
            drawShareImgs();
            msg(isTeacherMode ? 'تم نشر التمرين رسمياً بنجاح ✅' : 'تمت مشاركة التمرين ✅ (بانتظار اعتماد الأستاذ)');
            load();
        } catch (err) { msg('تعذرت المشاركة: ' + (err && err.code), true); }
    };

    function drawShots() {
        const box = $('exThumbs');
        if (!box) return;
        box.innerHTML = shots.map((s, i) => `<div class="ex-thumb"><img src="${esc(safeImgUrl(s.url || s.serverUrl))}" alt=""><button type="button" class="ex-rm" data-i="${i}">✕</button></div>`).join('');
        box.querySelectorAll('.ex-rm').forEach(b => b.onclick = () => { shots.splice(Number(b.dataset.i), 1); transcript = ''; drawShots(); renderTranscript(); });
        const hasShots = shots.length > 0;
        const readBtn = $('exReadBtn');
        const submitTeacherBtn = $('exSubmitTeacherBtn');
        if (readBtn) readBtn.disabled = !hasShots;
        if (submitTeacherBtn) submitTeacherBtn.disabled = !hasShots;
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
        for (const f of Array.from(fileList || [])) {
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
        transcript = '';
        drawShots();
        renderTranscript();
    };

    function consent() {
        if (localStorage.getItem('ssp_exam_consent') === '1') return true;
        const ok = confirm('ستُرسل صور حلّك إلى خدمة الذكاء الاصطناعي للقراءة والتصحيح. هل توافق؟');
        if (ok) localStorage.setItem('ssp_exam_consent', '1');
        return ok;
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
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم', true); return; }
        if (!shots.length) { msg('أضف صور حلّك أولاً', true); return; }
        if (!consent()) return;
        const box = $('exReading');
        if (box) box.innerHTML = '⏳ يقرأ المساعد صور الحل...';
        try {
            const r = await callAi('اقرأ الحل المكتوب بخط اليد في الصور بدقة، سطراً سطراً، تماماً كما كتبه الطالب. إن كانت الصور فارغة فاجعل "empty" = true. أجب بـ JSON فقط: {"empty": true أو false, "transcript": "النص المقروء"}', true);
            transcript = r.empty === true ? '' : String(r.transcript || '').trim();
            renderTranscript();
        } catch (err) {
            console.error(err);
            if (box) box.textContent = 'تعذرت قراءة الصور. حاول بصور أوضح.';
        }
    };

    function renderTranscript() {
        const box = $('exReading');
        const gradeBtn = $('exGradeBtn');
        if (!box) return;
        if (!transcript) {
            box.innerHTML = '';
            if (gradeBtn) gradeBtn.disabled = true;
            return;
        }
        box.innerHTML = `<div class="ex-block"><b>ما قرأه المساعد من خط يدك:</b><div class="ex-read">${esc(transcript).replace(/\n/g, '<br>')}</div></div>`;
        if (gradeBtn) gradeBtn.disabled = false;
    }

    function buildGradePrompt(ex) {
        return 'أنت أستاذ جامعي تصحّح حلاً مكتوباً لطالب. الحل مرفق بالصور، والنص المقروء منه:\n' + transcript + '\n\n'
            + 'نص التمرين:\n' + ex.statement + '\n'
            + (ex.solution ? 'الحل المرجعي:\n' + ex.solution + '\n' : '')
            + 'قسّم التمرين إلى خطوات، وامنح درجات مجموعها 20. أجب بـ JSON فقط:\n'
            + '{"empty": false, "steps": [{"label": "الخطوة", "max": رقم, "points": رقم, "comment": "تعليق"}], "tip": "نصيحة"}';
    }

    // AI grading path (also syncs submission to shared queue)
    window.exGrade = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        let ex = items.find(i => i.id === $('exPickEx')?.value);
        if (typed.length >= 10) ex = { id: 'typed', title: 'تمرين حر', statement: typed, solution: '' };
        if (!ex) { msg('اختر تمريناً', true); return; }
        if (!transcript) { msg('اقرأ الصور أولاً', true); return; }

        const out = $('exResult');
        if (out) out.innerHTML = '⏳ جارٍ التصحيح وحساب العلامة...';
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
            const curUser = window.currentUser || {};
            const studentName = String(curUser.username || $('navUsername')?.textContent || 'طالب').trim();
            const studentId = String(curUser.id || localStorage.getItem('ssp_ff_player_id') || '1001');

            const resultPayload = {
                score,
                exercise: ex.title,
                subject: cur.sub,
                gradedByTeacher: false,
                createdAt: ts()
            };
            await d.ref('userExamResults/' + u + '/' + ex.id).set(resultPayload);
            attempted[ex.id] = resultPayload;

            // Submit for teacher review queue in Firebase Database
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
        } catch (err) {
            console.error(err);
            if (out) out.textContent = 'تعذر التصحيح الآن.';
        }
    };

    window.exSetView = function (v) { view = v; render(); };
    window.exLoad = function () { load(); };
    window.exFilterChanged = function () { render(); };

    window.openExams = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('exams', btn || $('navExams'));
        fill('exYear', YEARS); fill('exSpec', SPECS); fill('exSubject', SUBJECTS);
        load();
    };

    // Close modal on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeExGradingModal();
            closeExImageLightbox();
        }
    });
})();
