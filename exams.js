/* ==========================================================================
   exams.js  (الاختبارات)
   Two windows inside the section:
   1) التمارين: exercises from the platform and shared by students (add your own).
   2) تصحيح بالصور: pick an exercise, upload photos of your handwritten work, get a grade /20.
   Grading rule: a blank or unrelated photo gets 0 (the model must say so explicitly).
   Data: exercises/{year}/{spec}/{subject}/{id}, userExamResults/{uid}/{id}
   ========================================================================== */
(function () {
    const SPECS = { info: 'إعلام آلي', math: 'رياضيات' };
    const SUBJECTS = { algebra: 'جبر', analysis: 'تحليل' };
    const YEARS = { y1: 'السنة الأولى', y2: 'السنة الثانية', y3: 'السنة الثالثة' };
    const MAX_IMAGES = 3;
    const MAX_SIDE = 1400;

    // Seed exercises (written and checked by us). The key is used for grading.
    const SEED = {
        y1: {
            math: {
                algebra: [{
                    id: 'm1a1', title: 'استقلال المتجهات',
                    statement: 'في الفضاء R³ نعتبر المتجهات u = (1, 0, 1)، v = (0, 1, 1)، w = (1, 1, 2).\n1) أثبت أن المتجهات u و v و w مرتبطة خطياً.\n2) أوجد علاقة خطية غير تافهة بينها.',
                    solution: 'w = u + v، إذن 1·u + 1·v − 1·w = 0 مع معاملات غير معدومة، فالمتجهات مرتبطة خطياً. العلاقة: u + v − w = 0.'
                }],
                analysis: [{
                    id: 'm1n1', title: 'نهاية أساسية',
                    statement: 'احسب النهاية: lim(x→0) sin(3x) / x، مع تبرير الخطوات.',
                    solution: 'sin(3x)/x = 3 · sin(3x)/(3x)، وعندما x→0 يكون sin(3x)/(3x)→1، فالنهاية = 3.'
                }]
            },
            info: {
                algebra: [{
                    id: 'i1a1', title: 'حساب في Z/5Z',
                    statement: 'في الحلقة Z/5Z، حُلّ المعادلة 2x + 1 = 0 وبيّن خطوات الحل.',
                    solution: '2x = −1 = 4 (mod 5)، وبما أن 2·2 = 4 فإن x = 2 (mod 5).'
                }],
                analysis: [{
                    id: 'i1n1', title: 'تكامل بالتجزئة',
                    statement: 'احسب التكامل: ∫ من 0 إلى 1 للدالة x·eˣ dx، باستعمال التجزئة.',
                    solution: 'نضع u = x و dv = eˣ dx، فيكون التكامل = [x·eˣ − eˣ] من 0 إلى 1 = (e − e) − (0 − 1) = 1.'
                }]
            }
        }
    };

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const msg = (t, bad) => { const el = $('exStatus'); if (el) { el.textContent = t || ''; el.style.color = bad ? '#f87171' : '#34d399'; } };

    let items = [];
    let shots = [];          // photos for the correction window
    let view = 'list';       // 'list' | 'correct'

    function fill(sel, map) {
        const el = $(sel); if (!el) return;
        el.innerHTML = '';
        Object.keys(map).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = map[k]; el.appendChild(o); });
    }

    function current() { return { y: $('exYear').value, s: $('exSpec').value, sub: $('exSubject').value }; }

    async function load() {
        const { y, s, sub } = current();
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        items = seed.map(x => Object.assign({}, x, { verified: true, source: 'platform' }));
        const d = db();
        if (d) {
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get();
                snap.forEach(c => {
                    const v = c.val() || {};
                    items.push({ id: c.key, title: v.title || 'تمرين', statement: v.statement || '', solution: v.solution || '',
                                 verified: !!v.verified, source: v.source || 'platform', createdBy: v.createdBy || '' });
                });
            } catch (err) { msg('تعذر تحميل التمارين: ' + ((err && err.code) || ''), true); }
        }
        render();
    }

    function render() {
        document.querySelectorAll('.ex-tab').forEach(b => b.classList.toggle('active', b.dataset.view === view));
        $('exViewList').classList.toggle('hidden', view !== 'list');
        $('exViewCorrect').classList.toggle('hidden', view !== 'correct');
        renderList();
        renderCorrectPicker();
    }

    function renderList() {
        const box = $('exList');
        box.innerHTML = '';
        if (!items.length) { box.innerHTML = '<div class="ex-empty">لا توجد تمارين في هذا القسم بعد. شارك أول تمرين من الأسفل.</div>'; return; }
        items.forEach(it => {
            const card = document.createElement('div');
            card.className = 'ex-card';
            const tag = it.verified ? '<span class="ex-tag ok">✅ من المنصة</span>' : '<span class="ex-tag warn">👤 من طالب، لم يُراجع</span>';
            card.innerHTML = `${tag}<div class="ex-title">${esc(it.title)}</div>`
                + `<div class="ex-statement">${esc(it.statement).replace(/\n/g, '<br>')}</div>`;
            box.appendChild(card);
        });
    }

    function renderCorrectPicker() {
        const sel = $('exPickEx');
        if (!sel) return;
        const prev = sel.value;
        sel.innerHTML = '';
        if (!items.length) { const o = document.createElement('option'); o.textContent = 'لا توجد تمارين بعد'; o.value = ''; sel.appendChild(o); }
        items.forEach(it => { const o = document.createElement('option'); o.value = it.id; o.textContent = it.title; sel.appendChild(o); });
        if (prev && items.some(i => i.id === prev)) sel.value = prev;
        drawShots();
    }

    // ---- window 1: share an exercise ----
    window.exShare = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const { y, s, sub } = current();
        const title = String($('exNewTitle').value || '').trim();
        const statement = String($('exNewStatement').value || '').trim();
        const solution = String($('exNewSolution').value || '').trim();
        if (title.length < 3) { msg('اكتب عنواناً للتمرين', true); return; }
        if (statement.length < 15) { msg('اكتب نص التمرين كاملاً', true); return; }
        try {
            await d.ref('exercises/' + y + '/' + s + '/' + sub).push().set({
                title: title.slice(0, 120), statement: statement.slice(0, 4000), solution: solution.slice(0, 4000),
                verified: false, source: 'student', createdBy: u, createdAt: ts()
            });
            ['exNewTitle', 'exNewStatement', 'exNewSolution'].forEach(id => { $(id).value = ''; });
            msg('تمت مشاركة التمرين ✅ (يظهر بعبارة "لم يُراجع")');
            load();
        } catch (err) { msg('تعذرت المشاركة: ' + ((err && err.code) || 'خطأ'), true); }
    };

    // ---- window 2: correction from photos ----
    function drawShots() {
        const box = $('exThumbs'); if (!box) return;
        box.innerHTML = shots.map((s, i) => `<div class="ex-thumb"><img src="${s.url}" alt=""><button type="button" class="ex-rm" data-i="${i}">✕</button></div>`).join('');
        box.querySelectorAll('.ex-rm').forEach(b => b.onclick = () => { shots.splice(Number(b.dataset.i), 1); drawShots(); });
        $('exGradeBtn').disabled = shots.length === 0;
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
            try { shots.push(await toJpeg(f)); } catch (_) { msg('تعذرت قراءة إحدى الصور', true); }
        }
        drawShots();
    };

    function consent() {
        if (localStorage.getItem('ssp_exam_consent') === '1') return true;
        const ok = confirm('ستُرسل صور حلّك إلى خدمة الذكاء الاصطناعي للتصحيح فقط. هل توافق؟');
        if (ok) localStorage.setItem('ssp_exam_consent', '1');
        return ok;
    }

    function buildPrompt(ex) {
        return 'أنت أستاذ جامعي تصحّح عمل طالب مكتوباً بخط اليد في الصور المرفقة.\n'
            + 'الخطوة 1: انظر إلى الصور. إن كانت فارغة، أو لا تحتوي حلاً مكتوباً، أو تحتوي شيئاً لا علاقة له بالتمرين، فاجعل "empty" = true والعلامة 0.\n'
            + 'الخطوة 2 (إن وُجد حل): قارنه بنص التمرين التالي، وبالحل المرجعي إن وُجد.\n'
            + 'نص التمرين:\n' + ex.statement + '\n'
            + (ex.solution ? 'الحل المرجعي (للمصحِّح فقط):\n' + ex.solution + '\n' : 'لا يوجد حل مرجعي، احكم بالصحة المنطقية.\n')
            + 'قيّم من 20: صحة الخطوات (12)، تبرير الخطوات (4)، النتيجة النهائية (4). لا تعطِ علامة إلا لما هو مكتوب فعلاً.\n'
            + 'أجب بـ JSON فقط دون أي نص آخر:\n'
            + '{"empty": true أو false, "score": رقم من 0 إلى 20, "steps": "ما صحّ وما لم يصح بإيجاز", "errors": "الأخطاء وتصحيحها", "tip": "نصيحة قصيرة"}';
    }

    window.exGrade = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم بعد', true); return; }
        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        let ex = items.find(i => i.id === $('exPickEx').value);
        if (typed.length >= 10) ex = { id: 'typed', title: 'تمرين مكتوب', statement: typed, solution: '' };
        if (!ex) { msg('اختر تمريناً أو اكتب نصه', true); return; }
        if (!shots.length) { msg('أضف صور حلّك أولاً', true); return; }
        if (!consent()) return;
        const out = $('exResult');
        out.innerHTML = '⏳ يقرأ المساعد الحل ويصحّحه...';
        try {
            const res = await fetch(window.Platform.AI_PROXY_URL, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: buildPrompt(ex), images: shots.map(s => ({ mime: s.mime, data: s.data })) })
            });
            if (!res.ok) throw new Error('proxy ' + res.status);
            const data = await res.json();
            const r = JSON.parse(String(data.text || '').replace(/```json|```/g, '').trim());
            let score = Number(r.score);
            if (!Number.isFinite(score)) throw new Error('bad score');
            // A blank or unrelated photo never gets points.
            if (r.empty === true) score = 0;
            score = Math.max(0, Math.min(20, Math.round(score * 10) / 10));
            const note = r.empty === true ? '<div class="ex-block warn">لم أجد حلاً مكتوباً للتمرين في الصور، لذلك العلامة 0.</div>' : '';
            out.innerHTML = `<div class="ex-score">العلامة: <b>${score} / 20</b></div>${note}`
                + `<div class="ex-block"><b>ما صحّ وما لم يصح:</b> ${esc(r.steps || '')}</div>`
                + `<div class="ex-block"><b>الأخطاء والتصحيح:</b> ${esc(r.errors || '')}</div>`
                + `<div class="ex-block"><b>نصيحة:</b> ${esc(r.tip || '')}</div>`
                + `<div class="ex-note">⚠️ التصحيح من الذكاء الاصطناعي وقد يخطئ. راجع الحل المرجعي.</div>`;
            await d.ref('userExamResults/' + u + '/' + ex.id).set({ score, exercise: ex.title, subject: $('exSubject').value, createdAt: ts() });
        } catch (err) {
            console.error('[exams]', err);
            out.textContent = 'تعذر التصحيح الآن. تأكد من الصور وحاول لاحقاً.';
        }
    };

    window.exSetView = function (v) { view = v; render(); };
    window.exLoad = function () { load(); };
    window.openExams = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('exams', btn || $('navExams'));
        fill('exYear', YEARS); fill('exSpec', SPECS); fill('exSubject', SUBJECTS);
        load();
    };
})();
