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
    let shots = [];
    let view = 'list';
    let attempted = {};     // exId -> best score
    let transcript = '';    // read from the photos, confirmed by the student
    let pendingEx = null;
    let shareImgs = { statement: [], solution: [] };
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
        if (i.id) return safeImgUrl(i.id);
        if (i.url) return safeImgUrl(i.url);
        if (i.mime && i.data) return safeImgUrl('data:' + i.mime + ';base64,' + i.data);
        return '';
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
                                 verified: !!v.verified, source: v.source || 'platform', createdBy: v.createdBy || '',
                                 statementImages: toArr(v.statementImages), solutionImages: toArr(v.solutionImages) });
                });
            } catch (err) { msg('تعذر تحميل التمارين: ' + ((err && err.code) || ''), true); }
        }
        await loadResults();
        render();
    }

    async function loadResults() {
        attempted = {};
        const d = db(), u = uid();
        if (!d || !u) return;
        try {
            const snap = await d.ref('userExamResults/' + u).get();
            snap.forEach(c => { attempted[c.key] = c.val(); });
        } catch (_) {}
    }

    function visibleItems() {
        const q = String(($('exSearch') && $('exSearch').value) || '').trim().toLowerCase();
        const f = ($('exFilter') && $('exFilter').value) || 'all';
        return items.filter(it => {
            const text = (it.title + ' ' + it.statement).toLowerCase();
            if (q && !text.includes(q)) return false;
            const done = !!attempted[it.id];
            if (f === 'todo' && done) return false;
            if (f === 'done' && !done) return false;
            if (f === 'mine' && it.createdBy !== uid()) return false;
            return true;
        });
    }

    function render() {
        document.querySelectorAll('.ex-tab').forEach(b => b.classList.toggle('active', b.dataset.view === view));
        $('exViewList').classList.toggle('hidden', view !== 'list');
        $('exViewCorrect').classList.toggle('hidden', view !== 'correct');
        $('exViewHistory').classList.toggle('hidden', view !== 'history');
        if (view === 'list') renderList();
        if (view === 'correct') renderCorrectPicker();
        if (view === 'history') renderHistory();
    }

    function renderList() {
        const box = $('exList');
        box.innerHTML = '';
        const shown = visibleItems();
        if (!items.length) { box.innerHTML = '<div class="ex-empty">لا توجد تمارين في هذا القسم بعد. شارك أول تمرين من الأسفل.</div>'; return; }
        if (!shown.length) { box.innerHTML = '<div class="ex-empty">لا توجد تمارين تطابق البحث أو الفلتر.</div>'; return; }
        shown.forEach(it => {
            const card = document.createElement('div');
            card.className = 'ex-card';
            const tag = it.verified ? '<span class="ex-tag ok">✅ من المنصة</span>' : '<span class="ex-tag warn">👤 من طالب، لم يُراجع</span>';
            const done = attempted[it.id] ? `<span class="ex-tag done">آخر علامة: ${attempted[it.id].score} / 20</span>` : '';
            const imgs = (it.statementImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean).map(src => `<img class="ex-pic" src="${esc(src)}" alt="" loading="lazy">`).join('');
            const solPics = (it.solutionImages || []).map(i => safeImgUrl(imgSrc(i))).filter(Boolean);
            const sol = solPics.length
                ? `<details class="ex-solpics"><summary>🖼️ صور الحل</summary>${solPics.map(src => `<img class="ex-pic" src="${esc(src)}" alt="" loading="lazy">`).join('')}</details>` : '';
            const mineTag = it.createdBy && it.createdBy === uid() ? '<span class="ex-tag mine">شاركتَها أنت</span>' : '';
            card.innerHTML = `${tag} ${done} ${mineTag}<div class="ex-title">${esc(it.title)}</div>`
                + `<div class="ex-statement">${esc(it.statement).replace(/\n/g, '<br>')}</div>${imgs}${sol}`
                + `<button type="button" class="ex-go" onclick="exPick('${esc(it.id)}')">📷 أرسل حلي لهذا التمرين</button>`;
            box.appendChild(card);
        });
    }

    window.exPick = function (id) { pendingEx = id; view = 'correct'; render(); const sel = $('exPickEx'); if (sel) sel.value = id; };

    function renderCorrectPicker() {
        const sel = $('exPickEx');
        if (!sel) return;
        sel.innerHTML = '';
        if (!items.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'لا توجد تمارين بعد'; sel.appendChild(o); }
        items.forEach(it => { const o = document.createElement('option'); o.value = it.id; o.textContent = it.title; sel.appendChild(o); });
        if (pendingEx && items.some(i => i.id === pendingEx)) sel.value = pendingEx;
        drawShots();
        renderTranscript();
    }

    function renderHistory() {
        const box = $('exHistory');
        const rows = Object.keys(attempted).map(k => ({ id: k, ...attempted[k] }))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        if (!rows.length) { box.innerHTML = '<div class="ex-empty">لم تصحح أي تمرين بعد.</div>'; return; }
        const bySub = {};
        rows.forEach(r => { const k = r.subject || '—'; (bySub[k] = bySub[k] || []).push(r.score || 0); });
        const avg = Object.keys(bySub).map(k => {
            const a = bySub[k].reduce((x, y) => x + y, 0) / bySub[k].length;
            return `<div class="ex-avg"><b>${esc(SUBJECTS[k] || k)}</b>: معدل ${a.toFixed(1)} / 20 (${bySub[k].length} تمرين)</div>`;
        }).join('');
        box.innerHTML = avg + rows.map(r => `<div class="ex-hrow"><span>${esc(r.exercise || 'تمرين')}</span><b>${r.score} / 20</b></div>`).join('');
    }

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

    // Smaller images for sharing (uploaded to instant image server when available, else compact DB fallback).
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
                    const up = await window.ImageServer.uploadFile(f, {
                        scope: 'exams',
                        maxDim: 1100,
                        quality: 0.78,
                        allowFallbackDataUrl: true
                    });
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
                if (x.data.length > MAX_B64) { msg('إحدى الصور كبيرة جداً، جرّب لقطة أوضح بحجم أصغر', true); continue; }
                shareImgs[kind].push(x);
            } catch (_) { msg('تعذرت قراءة إحدى الصور', true); }
        }
        drawShareImgs();
    };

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
            const payload = {
                title: title.slice(0, 120), statement: statement.slice(0, 4000), solution: solution.slice(0, 4000),
                verified: false, source: 'student', createdBy: u, createdAt: ts()
            };
            if (shareImgs.statement.length) payload.statementImages = toObj(shareImgs.statement);
            if (shareImgs.solution.length) payload.solutionImages = toObj(shareImgs.solution);
            await d.ref('exercises/' + y + '/' + s + '/' + sub).push().set(payload);
            ['exNewTitle', 'exNewStatement', 'exNewSolution'].forEach(id => { $(id).value = ''; });
            shareImgs = { statement: [], solution: [] };
            drawShareImgs();
            msg('تمت مشاركة التمرين ✅ (يظهر بعبارة "لم يُراجع")');
            load();
        } catch (err) { msg('تعذرت المشاركة: ' + ((err && err.code) || 'خطأ'), true); }
    };

    function drawShots() {
        const box = $('exThumbs'); if (!box) return;
        box.innerHTML = shots.map((s, i) => `<div class="ex-thumb"><img src="${esc(safeImgUrl(s.url || s.serverUrl))}" alt=""><button type="button" class="ex-rm" data-i="${i}">✕</button></div>`).join('');
        box.querySelectorAll('.ex-rm').forEach(b => b.onclick = () => { shots.splice(Number(b.dataset.i), 1); transcript = ''; drawShots(); renderTranscript(); });
        $('exReadBtn').disabled = shots.length === 0;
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
                        .then((up) => {
                            if (up && up.id) {
                                shot.serverId = up.id;
                                shot.serverUrl = up.fullUrl;
                            }
                        })
                        .catch(() => {});
                }
            } catch (_) { msg('تعذرت قراءة إحدى الصور', true); }
        }
        transcript = '';
        drawShots();
        renderTranscript();
    };

    function consent() {
        if (localStorage.getItem('ssp_exam_consent') === '1') return true;
        const ok = confirm('ستُرسل صور حلّك إلى خدمة الذكاء الاصطناعي للقراءة والتصحيح فقط. هل توافق؟');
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

    // Step 1: read the photos and show the reading to the student before grading.
    window.exRead = async function () {
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم بعد', true); return; }
        if (!shots.length) { msg('أضف صور حلّك أولاً', true); return; }
        if (!consent()) return;
        const box = $('exReading');
        box.innerHTML = '⏳ يقرأ المساعد الصور...';
        try {
            const r = await callAi('اقرأ الحل المكتوب بخط اليد في الصور بدقة، سطراً سطراً، كما هو مكتوب بالضبط، دون تصحيح. '
                + 'إن كانت الصور فارغة أو لا تحتوي حلاً مكتوباً فاجعل "empty" = true وأعد "transcript" فارغاً. '
                + 'أجب بـ JSON فقط: {"empty": true أو false, "transcript": "النص المقروء"}', true);
            transcript = r.empty === true ? '' : String(r.transcript || '').trim();
            renderTranscript();
        } catch (err) {
            console.error('[exams read]', err);
            box.textContent = 'تعذرت قراءة الصور. حاول بصور أوضح.';
        }
    };

    function renderTranscript() {
        const box = $('exReading');
        if (!box) return;
        if (!transcript) { box.innerHTML = ''; $('exGradeBtn').disabled = true; return; }
        box.innerHTML = `<div class="ex-block"><b>هذا ما قرأته من حلّك:</b><div class="ex-read">${esc(transcript).replace(/\n/g, '<br>')}</div>`
            + `<div class="ex-hint">هل هذا ما كتبته؟ إن كانت القراءة خاطئة، صوّر الصفحة بوضوح أكثر.</div></div>`;
        $('exGradeBtn').disabled = false;
    }

    function buildGradePrompt(ex) {
        return 'أنت أستاذ جامعي تصحّح حلاً مكتوباً لطالب. الحل مرفق بالصور، والنص المقروء منه:\n' + transcript + '\n\n'
            + 'نص التمرين:\n' + ex.statement + '\n'
            + (ex.solution ? 'الحل المرجعي (للمصحِّح فقط):\n' + ex.solution + '\n' : 'لا يوجد حل مرجعي، احكم بالصحة المنطقية.\n')
            + 'قسّم التمرين إلى خطوات معقولة، ومنح كل خطوة نقاطاً من مجموع 20 (مجموع النقاط لكل الخطوات = 20).\n'
            + 'لا تعطِ نقاطاً لشيء غير مكتوب. تحقّق من الأرقام والنتائج الحسابية بنفسك.\n'
            + 'أجب بـ JSON فقط:\n'
            + '{"empty": false, "steps": [{"label": "الخطوة", "max": رقم, "points": رقم, "comment": "تعليق قصير"}], "tip": "نصيحة قصيرة"}';
    }

    // Step 2: grade, with the points summed by the code (not by the model's total).
    window.exGrade = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const typed = String(($('exTypedStatement') && $('exTypedStatement').value) || '').trim();
        let ex = items.find(i => i.id === $('exPickEx').value);
        if (typed.length >= 10) ex = { id: 'typed', title: 'تمرين مكتوب', statement: typed, solution: '' };
        if (!ex) { msg('اختر تمريناً أو اكتب نصه', true); return; }
        if (!transcript) { msg('اقرأ الصور أولاً وأكّد القراءة', true); return; }
        const out = $('exResult');
        out.innerHTML = '⏳ يصحّح المساعد الحل...';
        try {
            const r = await callAi(buildGradePrompt(ex), true);
            if (r.empty === true) {
                out.innerHTML = '<div class="ex-block warn">لم أجد حلاً للتمرين، لذلك العلامة 0.</div>';
                await d.ref('userExamResults/' + u + '/' + ex.id).set({ score: 0, exercise: ex.title, subject: $('exSubject').value, createdAt: ts() });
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
            out.innerHTML = `<div class="ex-score">العلامة: <b>${score} / 20</b></div>`
                + (rows ? `<table class="ex-steps"><tr><th>الخطوة</th><th>النقاط</th><th>ملاحظة</th></tr>${rows}</table>` : '')
                + `<div class="ex-block"><b>نصيحة:</b> ${esc(r.tip || '')}</div>`
                + `<div class="ex-note">⚠️ التصحيح من الذكاء الاصطناعي وقد يخطئ. راجع الحل المرجعي.</div>`;
            await d.ref('userExamResults/' + u + '/' + ex.id).set({ score, exercise: ex.title, subject: $('exSubject').value, createdAt: ts() });
            attempted[ex.id] = { score, exercise: ex.title, subject: $('exSubject').value };
        } catch (err) {
            console.error('[exams]', err);
            out.textContent = 'تعذر التصحيح الآن. حاول لاحقاً.';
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
})();
