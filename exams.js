/* ==========================================================================
   exams.js  (الاختبارات: تمارين كاملة تُصحَّح من صورة الحل المكتوب)
   - Filters: year, specialty, subject.
   - Each exercise has a statement and a teacher's solution (the correction key).
   - The student photographs the handwritten work (up to 3 images).
   - The AI reads the work, compares it with the key, and grades it out of 20.
   Data: exercises/{year}/{spec}/{subject}/{id} and userExamResults/{uid}/{id}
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
    let openId = null;
    let shots = {};   // exId -> [{ mime, data, url }]

    function fill(sel, map) {
        const el = $(sel); if (!el) return;
        el.innerHTML = '';
        Object.keys(map).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = map[k]; el.appendChild(o); });
    }

    async function load() {
        const y = $('exYear').value, s = $('exSpec').value, sub = $('exSubject').value;
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        items = seed.map(x => Object.assign({}, x, { verified: true }));
        const d = db();
        if (d) {
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get();
                snap.forEach(c => {
                    const v = c.val() || {};
                    items.push({ id: c.key, title: v.title || 'تمرين', statement: v.statement || '', solution: v.solution || '', verified: !!v.verified });
                });
            } catch (err) { msg('تعذر تحميل التمارين: ' + ((err && err.code) || ''), true); }
        }
        render();
    }

    function render() {
        const list = $('exList');
        list.innerHTML = '';
        if (!items.length) { list.innerHTML = '<div class="ex-empty">لا توجد تمارين في هذا القسم بعد.</div>'; return; }
        items.forEach(it => {
            const card = document.createElement('div');
            card.className = 'ex-card';
            card.innerHTML = `<div class="ex-title">${esc(it.title)}</div>`
                + `<div class="ex-statement">${esc(it.statement).replace(/\n/g, '<br>')}</div>`
                + `<button type="button" class="ex-go" data-id="${esc(it.id)}">📷 أرسل حلي المكتوب للتصحيح</button>`
                + (openId === it.id ? panelHtml(it.id) : '');
            list.appendChild(card);
        });
        list.querySelectorAll('.ex-go').forEach(b => b.onclick = () => { openId = openId === b.dataset.id ? null : b.dataset.id; render(); });
        list.querySelectorAll('.ex-file').forEach(f => f.onchange = (e) => addFiles(f.dataset.id, e.target.files));
        list.querySelectorAll('.ex-grade').forEach(b => b.onclick = () => grade(b.dataset.id));
        list.querySelectorAll('.ex-rm').forEach(b => b.onclick = () => { const [id, i] = b.dataset.key.split('|'); shots[id].splice(Number(i), 1); render(); });
    }

    function panelHtml(id) {
        const list = (shots[id] || []).map((s, i) => `<div class="ex-thumb"><img src="${s.url}" alt=""><button type="button" class="ex-rm" data-key="${esc(id)}|${i}">✕</button></div>`).join('');
        return `<div class="ex-panel">
            <div class="ex-hint">صوّر حلّك بخط واضح، وفي إضاءة جيدة، ولقطة لكل صفحة (حتى ${MAX_IMAGES} صور).</div>
            <label class="ex-pick">📷 اختر الصور أو التقطها
                <input type="file" class="ex-file" data-id="${esc(id)}" accept="image/*" capture="environment" multiple hidden>
            </label>
            <div class="ex-thumbs">${list}</div>
            <button type="button" class="ex-grade" data-id="${esc(id)}" ${(shots[id] || []).length ? '' : 'disabled'}>✔ صحّح بالذكاء الاصطناعي</button>
            <div id="exGrade_${esc(id)}" class="ex-grade-out"></div>
        </div>`;
    }

    // Resize and re-encode a photo to JPEG, so it is small and the phone does not run out of memory.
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

    async function addFiles(id, fileList) {
        const picked = Array.from(fileList || []);
        shots[id] = shots[id] || [];
        for (const f of picked) {
            if (shots[id].length >= MAX_IMAGES) { msg('الحد الأقصى ' + MAX_IMAGES + ' صور لكل تمرين', true); break; }
            if (!/^image\//.test(f.type)) continue;
            try { shots[id].push(await toJpeg(f)); }
            catch (_) { msg('تعذرت قراءة إحدى الصور', true); }
        }
        render();
    }

    function consent() {
        if (localStorage.getItem('ssp_exam_consent') === '1') return true;
        const ok = confirm('ستُرسل صور حلّك إلى خدمة الذكاء الاصطناعي للتصحيح فقط. هل توافق؟');
        if (ok) localStorage.setItem('ssp_exam_consent', '1');
        return ok;
    }

    function buildPrompt(ex) {
        return 'أنت أستاذ جامعي تصحّح عمل طالب مكتوباً بخط اليد في الصور المرفقة.\n'
            + 'نص التمرين:\n' + ex.statement + '\n\n'
            + 'الحل المرجعي (للمصحِّح فقط، لا تذكره للطالب كنص منسوخ):\n' + (ex.solution || 'غير متوفر، احكم بالصحة المنطقية') + '\n\n'
            + 'قيّم الحل من 20 نقطة حسب: صحة الخطوات (12)، تبرير الخطوات (4)، النتيجة النهائية (4).\n'
            + 'أجب بـ JSON فقط دون أي نص آخر، بالشكل:\n'
            + '{"score": رقم من 0 إلى 20, "steps": "ما صحّ وما أخطأ الطالب فيه بإيجاز", "errors": "أهم الأخطاء وتصحيحها", "tip": "نصيحة قصيرة للتحسين"}';
    }

    async function grade(id) {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم بعد', true); return; }
        const ex = items.find(x => x.id === id);
        if (!ex || !(shots[id] || []).length) return;
        if (!consent()) return;
        const out = $('exGrade_' + id);
        out.textContent = '⏳ يقرأ المساعد الحل ويصحّحه...';
        try {
            const res = await fetch(window.Platform.AI_PROXY_URL, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: buildPrompt(ex), images: shots[id].map(s => ({ mime: s.mime, data: s.data })) })
            });
            if (!res.ok) throw new Error('proxy ' + res.status);
            const data = await res.json();
            const clean = String(data.text || '').replace(/```json|```/g, '').trim();
            const r = JSON.parse(clean);
            const score = Number(r.score);
            if (!Number.isFinite(score) || score < 0 || score > 20) throw new Error('bad score');
            const s20 = Math.round(score * 10) / 10;
            out.innerHTML = `<div class="ex-score">العلامة: <b>${s20} / 20</b></div>`
                + `<div class="ex-block"><b>ما صحّ وما لم يصح:</b> ${esc(r.steps || '')}</div>`
                + `<div class="ex-block"><b>الأخطاء والتصحيح:</b> ${esc(r.errors || '')}</div>`
                + `<div class="ex-block"><b>نصيحة:</b> ${esc(r.tip || '')}</div>`
                + `<div class="ex-note">⚠️ التصحيح من الذكاء الاصطناعي وقد يخطئ. راجع الحل المرجعي.</div>`;
            await d.ref('userExamResults/' + u + '/' + id).set({ score: s20, exercise: ex.title, subject: $('exSubject').value, createdAt: ts() });
            msg('تم حفظ النتيجة في حسابك ✅');
        } catch (err) {
            console.error('[exams]', err);
            out.textContent = 'تعذر التصحيح الآن. تأكد من الصور وحاول لاحقاً.';
        }
    }

    window.openExams = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('exams', btn || $('navExams'));
        fill('exYear', YEARS); fill('exSpec', SPECS); fill('exSubject', SUBJECTS);
        load();
    };
    window.exLoad = function () { openId = null; load(); };
})();
