        /* ==================== الآلة الحاسبة والرسوم البيانية ==================== */
        function toggleAdvancedMenu() {
            const p = document.getElementById('advancedPanel'), b = document.getElementById('toggleAdvBtn'); p.classList.toggle('hidden');
            b.textContent = p.classList.contains('hidden') ? '🔽 الرموز الرياضية والمتغيرات (π, e, x, y, √)' : '🔼 إخفاء الرموز المتقدمة';
        }
        function calcPress(val) { const s = document.getElementById('calcScreen'); s.value = (s.value || '') + val; notifyWatcherActivity('calc'); }
        function calcClear() { document.getElementById('calcScreen').value = ''; }
        function calcBack() { const s = document.getElementById('calcScreen'); s.value = s.value.slice(0, -1); }
        function parseLocaleDecimal(raw) {
            if (window.Img2VidUtils && typeof window.Img2VidUtils.parseLocaleNumber === 'function') {
                return window.Img2VidUtils.parseLocaleNumber(raw, NaN);
            }
            let s = String(raw == null ? '' : raw).trim();
            if (!s) return NaN;
            s = s.replace(/[\u0660-\u0669]/g, ch => String(ch.charCodeAt(0) - 0x0660));
            s = s.replace(/[\u06F0-\u06F9]/g, ch => String(ch.charCodeAt(0) - 0x06F0));
            s = s.replace(/[\u2212\u2013]/g, '-').replace(/[\u066B\u060C,]/g, '.').replace(/\s+/g, '');
            if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
            const n = Number(s);
            return Number.isFinite(n) ? n : NaN;
        }
        function normalizeMathInputString(raw) {
            return String(raw || '')
                .replace(/[\u0660-\u0669]/g, ch => String(ch.charCodeAt(0) - 0x0660))
                .replace(/[\u06F0-\u06F9]/g, ch => String(ch.charCodeAt(0) - 0x06F0))
                .replace(/[\u2212\u2013]/g, '-')
                .replace(/[\u066B\u060C,]/g, '.');
        }
        function calcEval() {
            const s = document.getElementById('calcScreen'); let expr = normalizeMathInputString(s.value); if (!expr.trim()) return;
            expr = expr.replace(/π/g, 'Math.PI').replace(/\be\b/g, 'Math.E').replace(/\^2/g, '**2').replace(/\^/g, '**').replace(/sqrt\(/g, 'Math.sqrt(').replace(/abs\(/g, 'Math.abs(').replace(/sin\(/g, 'Math.sin(').replace(/cos\(/g, 'Math.cos(').replace(/tan\(/g, 'Math.tan(').replace(/ln\(/g, 'Math.log(').replace(/exp\(/g, 'Math.exp(');
            try { const res = Function('"use strict";return (' + expr + ')')(); s.value = (typeof res === 'number' && !Number.isInteger(res)) ? parseFloat(res.toFixed(6)) : res; }
            catch (err) { s.value = 'خطأ رياضي'; }
        }
        function toggleGpaMode() { document.getElementById('gpaPanel').classList.toggle('hidden'); }
        function addGpaItem() {
            const subj = document.getElementById('gpaSubj').value.trim();
            const gradeEl = document.getElementById('gpaGrade');
            const coeffEl = document.getElementById('gpaCoeff');
            const grade = parseLocaleDecimal(gradeEl?.value);
            const coeff = parseLocaleDecimal(coeffEl?.value);
            if (!subj || !Number.isFinite(grade) || grade < 0 || grade > 20 || !Number.isFinite(coeff) || coeff <= 0) { showToast('يرجى إدخال علامة صالحة (0-20) ومعامل صحيح', true); return; }
            gpaItems.push({ subject: subj, grade, coeff }); document.getElementById('gpaSubj').value = ''; if (gradeEl) gradeEl.value = ''; if (coeffEl) coeffEl.value = '1';
            renderGpaList();
        }
        function removeGpaItem(i) { gpaItems.splice(i, 1); renderGpaList(); }
        function renderGpaList() {
            const list = document.getElementById('gpaList'); list.innerHTML = ''; let sumWeighted = 0, sumCoeff = 0;
            gpaItems.forEach((item, idx) => {
                sumWeighted += item.grade * item.coeff; sumCoeff += item.coeff;
                const d = document.createElement('div'); d.className = 'list-item';
                d.innerHTML = `<span>${escapeHtml(item.subject)} — <strong>${item.grade}/20</strong> (معامل ${item.coeff})</span><button class="btn btn-danger" onclick="removeGpaItem(${idx})">حذف</button>`;
                list.appendChild(d);
            });
            const gpa = sumCoeff > 0 ? (sumWeighted / sumCoeff).toFixed(2) : '0.00';
            document.getElementById('gpaResult').textContent = `المعدل التراكمي: ${gpa} / 20`;
        }
        function drawGraph() {
            if (typeof window.Chart === 'undefined') {
                showToast('مكتبة الرسوم البيانية غير متاحة حالياً', true);
                return;
            }
            const exprInput = normalizeMathInputString((document.getElementById('funcInput')?.value || 'x * x').trim());
            const labels = [], dataPoints = [];
            for (let x = -10; x <= 10; x += 0.5) {
                labels.push(x.toFixed(1));
                try {
                    const safeExpr = exprInput
                        .replace(/\^/g, '**')
                        .replace(/π/g, 'Math.PI')
                        .replace(/\be\b/g, 'Math.E')
                        .replace(/sin\(/g, 'Math.sin(')
                        .replace(/cos\(/g, 'Math.cos(')
                        .replace(/tan\(/g, 'Math.tan(')
                        .replace(/sqrt\(/g, 'Math.sqrt(')
                        .replace(/abs\(/g, 'Math.abs(')
                        .replace(/ln\(/g, 'Math.log(')
                        .replace(/exp\(/g, 'Math.exp(');
                    const y = Function('x', '"use strict";return (' + safeExpr + ')')(x);
                    dataPoints.push(Number.isFinite(y) ? y : null);
                } catch (e) { dataPoints.push(null); }
            }
            const ctx = document.getElementById('mathChart').getContext('2d');
            if (mathChartInstance) mathChartInstance.destroy();
            mathChartInstance = new Chart(ctx, {
                type: 'line',
                data: { labels, datasets: [{ label: `f(x) = ${exprInput}`, data: dataPoints, borderColor: selectedGender === 'female' ? '#db2777' : '#2563eb', backgroundColor: selectedGender === 'female' ? 'rgba(244,114,182,0.1)' : 'rgba(37,99,235,0.1)', borderWidth: 3, pointRadius: 1, tension: 0.25 }] },
                options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: '#475569' }, grid: { color: '#e2e8f0' } }, y: { ticks: { color: '#475569' }, grid: { color: '#e2e8f0' } } }, plugins: { legend: { labels: { color: '#0f172a', font: { size: 14 } } } } }
            });
        }
