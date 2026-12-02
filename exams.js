/* ==========================================================================
   exams.js  (الاختبارات)
   - Filter: year, specialty, subject. Exercises: seed (checked by us) + student questions.
   - "أنهيت" scores the exercise and reveals the answers and explanations.
   - Student questions are solved by the AI (proxy) and marked as NOT verified.
   Data: exercises/{year}/{spec}/{subject}/{id}
   ========================================================================== */
(function () {
    const SPECS = { info: 'إعلام آلي', math: 'رياضيات' };
    const SUBJECTS = { algebra: 'جبر', analysis: 'تحليل' };
    const YEARS = { y1: 'السنة الأولى', y2: 'السنة الثانية', y3: 'السنة الثالثة' };

    // Seed questions (checked). Options are 4; answer is the index.
    const SEED = {
        y1: {
            math: {
                algebra: [
                    { q: 'ما بُعد الفضاء الشعاعي R³ على الحقل R؟', o: ['2', '3', '4', '6'], a: 1, e: 'أساس R³ يتكون من 3 متجهات مستقلة خطياً.' },
                    { q: 'ما رتبة المصفوفة [[1, 2], [2, 4]]؟', o: ['1', '2', '0', '4'], a: 0, e: 'الصف الثاني ضعف الأول، فالرتبة 1.' },
                    { q: 'كم عنصراً في الزمرة Z/6Z؟', o: ['4', '5', '6', '12'], a: 2, e: 'العناصر هي 0, 1, 2, 3, 4, 5.' },
                    { q: 'حل النظام: x + y = 3 و x − y = 1', o: ['(2, 1)', '(1, 2)', '(3, 0)', '(0, 3)'], a: 0, e: 'بجمع المعادلتين: 2x = 4 إذن x = 2 و y = 1.' },
                    { q: 'أي مجموعة ليست زمرة بعملية الجمع؟', o: ['Z', 'Q', 'N', 'R'], a: 2, e: 'في N لا يوجد معكوس جمعي للعدد 1.' }
                ],
                analysis: [
                    { q: 'ما قيمة lim(x→0) sin(x)/x ؟', o: ['0', '1', '∞', '−1'], a: 1, e: 'هذه نهاية أساسية تساوي 1.' },
                    { q: 'ما مشتقة x³؟', o: ['3x', 'x²', '3x²', 'x³/3'], a: 2, e: 'd/dx (x^n) = n·x^(n−1).' },
                    { q: 'ما قيمة ∫ من 0 إلى 1 للدالة 2x dx ؟', o: ['0', '1', '2', '1/2'], a: 1, e: '[x²] من 0 إلى 1 = 1.' },
                    { q: 'ما قيمة lim(x→∞) 1/x ؟', o: ['0', '1', '∞', '−∞'], a: 0, e: 'كلما كبر x اقترب الكسر من الصفر.' },
                    { q: 'ما قيمة f′(2) للدالة f(x) = x² ؟', o: ['2', '4', '6', '8'], a: 1, e: 'f′(x) = 2x، إذن f′(2) = 4.' }
                ]
            },
            info: {
                algebra: [
                    { q: 'كم عدد دوال البول على متغيرين؟', o: ['4', '8', '16', '32'], a: 2, e: 'عدد الدوال = 2^(2^2) = 16.' },
                    { q: 'كم سطراً في جدول الحقيقة لثلاثة متغيرات منطقية؟', o: ['3', '6', '8', '9'], a: 2, e: 'عدد الصفوف = 2^3 = 8.' },
                    { q: 'ما محدد المصفوفة [[2, 1], [1, 1]] ؟', o: ['1', '2', '3', '−1'], a: 0, e: '2·1 − 1·1 = 1.' },
                    { q: 'ما بُعد Z₂³ كفضاء شعاعي على Z₂؟', o: ['2', '3', '6', '8'], a: 1, e: 'عدد عناصره 2³ = 8، فالبعد 3.' },
                    { q: 'ما المعكوس الجمعي للعدد 3 في Z₅ ؟', o: ['1', '2', '3', '4'], a: 1, e: '3 + 2 = 5 ≡ 0 (mod 5).' }
                ],
                analysis: [
                    { q: 'ما مجموع المتسلسلة 1 + 1/2 + 1/4 + ... ؟', o: ['1', '2', '3', '∞'], a: 1, e: 'مجموع متسلسلة هندسية أساسها 1/2 يساوي 1 / (1 − 1/2) = 2.' },
                    { q: 'ما قيمة lim(n→∞) (1 + 1/n)^n ؟', o: ['1', 'e', '0', '∞'], a: 1, e: 'هذه النهاية تعريف للعدد e.' },
                    { q: 'ما مشتقة ln(x) ؟', o: ['1/x', 'x', 'ln x', 'e^x'], a: 0, e: 'd/dx ln(x) = 1/x.' },
                    { q: 'ما قيمة ∫ من 1 إلى e للدالة 1/x dx ؟', o: ['0', '1', 'e', 'ln e'], a: 1, e: '[ln x] من 1 إلى e = ln e − ln 1 = 1.' },
                    { q: 'ما قيمة lim(x→0) (1 − cos x)/x² ؟', o: ['0', '1/2', '1', '∞'], a: 1, e: 'نهاية أساسية تساوي 1/2.' }
                ]
            }
        }
    };

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const msg = (t, bad) => { const el = $('exStatus'); if (el) { el.textContent = t || ''; el.style.color = bad ? '#f87171' : '#34d399'; } };
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    let current = [];   // items shown: { id, q, o, a, e, verified, aiSolved }

    function fill(sel, map) {
        const el = $(sel); if (!el) return;
        el.innerHTML = '';
        Object.keys(map).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = map[k]; el.appendChild(o); });
    }

    async function loadExercises() {
        const y = $('exYear').value, s = $('exSpec').value, sub = $('exSubject').value;
        const seed = (SEED[y] && SEED[y][s] && SEED[y][s][sub]) || [];
        const items = seed.map((x, i) => ({ id: 'seed' + i, q: x.q, o: x.o, a: x.a, e: x.e, verified: true }));
        const d = db();
        if (d) {
            try {
                const snap = await d.ref('exercises/' + y + '/' + s + '/' + sub).get();
                snap.forEach(c => {
                    const v = c.val() || {};
                    items.push({ id: c.key, q: v.question, o: Object.values(v.options || {}), a: v.answer, e: v.explanation || '', verified: !!v.verified, aiSolved: v.source === 'student' });
                });
            } catch (err) { msg('تعذر تحميل الأسئلة الإضافية: ' + ((err && err.code) || ''), true); }
        }
        current = items;
        render();
    }

    function render() {
        const list = $('exList');
        list.innerHTML = '';
        $('exResult').innerHTML = '';
        if (!current.length) { list.innerHTML = '<div class="ex-empty">لا توجد أسئلة في هذا القسم بعد. أضف سؤالك أدناه.</div>'; $('exFinish').classList.add('hidden'); return; }
        current.forEach((it, idx) => {
            const card = document.createElement('div');
            card.className = 'ex-card';
            card.innerHTML = `<div class="ex-q">${idx + 1}. ${esc(it.q)}</div>`;
            it.o.forEach((opt, oi) => {
                const row = document.createElement('label');
                row.className = 'ex-opt';
                row.innerHTML = `<input type="radio" name="ex_${idx}" value="${oi}"> ${esc(opt)}`;
                card.appendChild(row);
            });
            list.appendChild(card);
        });
        $('exFinish').classList.remove('hidden');
    }

    // "أنهيت": score and reveal the answers.
    window.exFinish = function () {
        if (!current.length) return;
        let score = 0;
        const out = [];
        current.forEach((it, idx) => {
            const chosen = document.querySelector(`input[name="ex_${idx}"]:checked`);
            const pick = chosen ? Number(chosen.value) : -1;
            const ok = pick === it.a;
            if (ok) score++;
            const note = it.verified ? '' : ' <span class="ex-unverified">⚠️ حل مقترح بالذكاء الاصطناعي، لم يُراجع بعد</span>';
            out.push(`<div class="ex-res ${ok ? 'ok' : 'bad'}"><div><b>${idx + 1}.</b> ${esc(it.q)}</div>`
                + `<div>إجابتك: ${pick < 0 ? 'لم تُجب' : esc(it.o[pick])} — الصحيحة: <b>${esc(it.o[it.a])}</b>${note}</div>`
                + (it.e ? `<div class="ex-expl">💡 ${esc(it.e)}</div>` : '') + '</div>');
        });
        $('exResult').innerHTML = `<div class="ex-score">نتيجتك: ${score} من ${current.length}</div>` + out.join('');
        $('exResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    // Student question: the AI solves it; it is stored as unverified.
    window.exAddQuestion = async function () {
        const d = db(); const u = uid();
        if (!d || !u) { msg('سجّل الدخول أولاً', true); return; }
        const y = $('exYear').value, s = $('exSpec').value, sub = $('exSubject').value;
        const q = String($('exNewQ').value || '').trim();
        const opts = [1, 2, 3, 4].map(i => String($('exNewO' + i).value || '').trim());
        if (q.length < 6) { msg('اكتب نص السؤال بوضوح', true); return; }
        if (opts.some(o => !o)) { msg('أدخل الخيارات الأربعة', true); return; }
        if (!window.Platform || !window.Platform.AI_PROXY_URL) { msg('المساعد غير مربوط بالخادم بعد', true); return; }
        msg('⏳ يحلّ المساعد السؤال...');
        const prompt = 'حل سؤال اختيار من متعدد التالي. أجب بـ JSON فقط بالشكل {"answer": رقم من 0 إلى 3, "explanation": "شرح قصير بالعربية"} دون أي نص آخر.\n'
            + 'السؤال: ' + q + '\nالخيارات: 0) ' + opts[0] + ' 1) ' + opts[1] + ' 2) ' + opts[2] + ' 3) ' + opts[3];
        try {
            const reply = await window.Platform.askAi(prompt);
            const clean = String(reply).replace(/```json|```/g, '').trim();
            const obj = JSON.parse(clean);
            const a = Number(obj.answer);
            if (!Number.isInteger(a) || a < 0 || a > 3) throw new Error('bad answer');
            await d.ref('exercises/' + y + '/' + s + '/' + sub).push().set({
                question: q, options: opts, answer: a, explanation: String(obj.explanation || '').slice(0, 800),
                verified: false, source: 'student', createdBy: u, createdAt: ts()
            });
            ['exNewQ', 'exNewO1', 'exNewO2', 'exNewO3', 'exNewO4'].forEach(id => { $(id).value = ''; });
            msg('تمت إضافة السؤال ✅ (الحل من المساعد، ويُراجع لاحقاً)');
            loadExercises();
        } catch (err) {
            console.error('[exams]', err);
            msg('تعذر حل السؤال الآن. حاول لاحقاً', true);
        }
    };

    window.openExams = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('exams', btn || $('navExams'));
        fill('exYear', YEARS); fill('exSpec', SPECS); fill('exSubject', SUBJECTS);
        loadExercises();
    };

    window.exLoad = loadExercises;
})();
