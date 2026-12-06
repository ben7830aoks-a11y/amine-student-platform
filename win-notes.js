        /* ==================== دفتر الملاحظات (Word Studio Engine) ==================== */
        let wordZoomPercent = 100;
        let isWordFullscreen = false;
        let wordAutoSaveTimer = null;

        function getEditorElement() {
            return document.getElementById('wordRichEditor');
        }

        function getEditorPlainText() {
            const el = getEditorElement();
            if (!el) return '';
            return (el.innerText || el.textContent || '').replace(/\u00A0/g, ' ').trim();
        }

        function getEditorHtmlContent() {
            const el = getEditorElement();
            return el ? el.innerHTML : '';
        }

        const NOTE_SNAP_KEY = 'ssp_note_snapshots_v1';

        function syncCheckboxDomState(rootEl) {
            if (!rootEl) return;
            rootEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
                if (cb.checked) cb.setAttribute('checked', 'checked');
                else cb.removeAttribute('checked');
                const row = cb.closest('.note-check-row, label');
                if (row) row.classList.toggle('note-check-done', !!cb.checked);
            });
        }

        function bindEditorInteractiveListeners() {
            const el = getEditorElement();
            if (!el || el.dataset.notesV2Bound === '1') return;
            el.dataset.notesV2Bound = '1';
            el.addEventListener('change', (ev) => {
                if (ev.target && ev.target.type === 'checkbox') {
                    syncCheckboxDomState(el);
                    updateCurrentNoteContent();
                }
            });
        }

        function setEditorContentFromNote(note) {
            const el = getEditorElement();
            if (!el) return;
            bindEditorInteractiveListeners();
            if (note.htmlContent && note.htmlContent.trim()) {
                el.innerHTML = note.htmlContent;
            } else if (note.content && note.content.trim()) {
                el.innerHTML = note.content
                    .split('\n')
                    .map(line => line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>')
                    .join('');
            } else {
                el.innerHTML = '';
            }
            el.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
                cb.checked = cb.hasAttribute('checked');
            });
            syncCheckboxDomState(el);
        }

        function initNotes() {
            const saved = JSON.parse(localStorage.getItem('smartStudentNotes') || 'null');
            if (Array.isArray(saved) && saved.length > 0) {
                notesList = saved.map(n => ({
                    ...n,
                    tag: n.tag || '📌 عام',
                    htmlContent: n.htmlContent || '',
                    pinned: Boolean(n.pinned),
                    updatedAt: n.updatedAt || n.id || Date.now()
                }));
            } else {
                notesList = [{
                    id: Date.now(),
                    title: 'ملاحظة البحث الأولى',
                    tag: '🧠 بحث معركة',
                    pinned: false,
                    updatedAt: Date.now(),
                    content: 'أفضل هيكلة مشروع ويب تعليمي تعتمد على تقسيم الواجهة إلى وحدات واضحة وسهلة الاختبار.\nيمكنني توسيع هذا التحليل أثناء مناظرة الذكاء الاصطناعي.',
                    htmlContent: '<h2>ملاحظة البحث الأولى</h2><p>أفضل هيكلة مشروع ويب تعليمي تعتمد على تقسيم الواجهة إلى وحدات واضحة وسهلة الاختبار.</p><p>يمكنني توسيع هذا التحليل أثناء مناظرة الذكاء الاصطناعي.</p>'
                }];
                saveNotesToStorage();
            }
            activeNoteId = notesList[0].id;
            const savedTheme = localStorage.getItem('smartStudentNotePaperTheme');
            if (savedTheme) notePaperTheme = savedTheme;
            applyNotePaperTheme();
            renderNotesSidebar();
            loadNoteIntoEditor(notesList[0]);
            if (noteViewMode === 'preview') renderFormattedNotePreview();
            updateNoteStats();
        }

        function saveNotesToStorage() {
            localStorage.setItem('smartStudentNotes', JSON.stringify(notesList));
            const badge = document.getElementById('wordAutoSaveIndicator');
            if (badge) {
                const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                badge.textContent = `✓ محفوظ تلقائياً (${nowTime})`;
            }
        }

        function renderNotesSidebar() {
            const container = document.getElementById('notesListContainer');
            if (!container) return;
            const query = (document.getElementById('noteSearchInput')?.value || '').trim().toLowerCase();
            container.innerHTML = '';

            const filtered = notesList
                .filter(note => {
                    if (!query) return true;
                    return (note.title || '').toLowerCase().includes(query) ||
                        (note.content || '').toLowerCase().includes(query) ||
                        (note.tag || '').toLowerCase().includes(query);
                })
                .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

            if (!filtered.length) {
                container.innerHTML = `<div style="font-size:12px; color:#64748b; text-align:center; padding:12px;">لا توجد مستندات مطابقة</div>`;
                return;
            }

            filtered.forEach((note) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'note-item-btn ' + (note.id === activeNoteId ? 'active-note' : '');
                btn.onclick = () => selectNote(note.id);

                const titleSpan = document.createElement('span');
                titleSpan.style.overflow = 'hidden';
                titleSpan.style.textOverflow = 'ellipsis';
                titleSpan.style.whiteSpace = 'nowrap';
                titleSpan.textContent = `${note.pinned ? '📌 ' : ''}${note.tag || '📝'} ${note.title || 'بدون عنوان'}`;
                btn.appendChild(titleSpan);

                if (notesList.length > 1) {
                    const delBtn = document.createElement('span');
                    delBtn.textContent = '🗑️';
                    delBtn.style.fontSize = '12px';
                    delBtn.style.opacity = '0.75';
                    delBtn.title = 'حذف المستند';
                    delBtn.onclick = (e) => {
                        e.stopPropagation();
                        deleteNote(note.id);
                    };
                    btn.appendChild(delBtn);
                }
                container.appendChild(btn);
            });
        }

        function selectNote(id) {
            const note = notesList.find(n => n.id === id);
            if (!note) return;
            activeNoteId = note.id;
            renderNotesSidebar();
            loadNoteIntoEditor(note);
            if (noteViewMode === 'preview') renderFormattedNotePreview();
            updateNoteStats();
        }

        function loadNoteIntoEditor(note) {
            const titleInput = document.getElementById('activeNoteTitle');
            const tagSelect = document.getElementById('activeNoteTag');
            const headerTitle = document.getElementById('wordDocHeaderTitle');
            const pinBtn = document.getElementById('notePinBtn');
            if (titleInput) titleInput.value = note.title || '';
            if (tagSelect) tagSelect.value = note.tag || '📌 عام';
            if (headerTitle) headerTitle.textContent = note.title || 'مستند الطالب الذكي';
            if (pinBtn) pinBtn.textContent = note.pinned ? '📌 مثبّت' : '📌 تثبيت';
            setEditorContentFromNote(note);
            updateNoteStats();
            if (typeof window.renderNoteAttachments === 'function') window.renderNoteAttachments();
            const outlineDrawer = document.getElementById('noteOutlineDrawer');
            if (outlineDrawer && !outlineDrawer.classList.contains('hidden')) renderNoteOutlineList();
        }

        function togglePinActiveNote() {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            note.pinned = !note.pinned;
            const pinBtn = document.getElementById('notePinBtn');
            if (pinBtn) pinBtn.textContent = note.pinned ? '📌 مثبّت' : '📌 تثبيت';
            saveNotesToStorage();
            renderNotesSidebar();
            showToast(note.pinned ? 'تم تثبيت المستند في أعلى القائمة 📌' : 'تم إلغاء تثبيت المستند');
        }

        function createNewNote() {
            const newNote = {
                id: Date.now(),
                title: `مستند جديد ${notesList.length + 1}`,
                tag: '📚 درس',
                pinned: false,
                updatedAt: Date.now(),
                content: '',
                htmlContent: ''
            };
            notesList.unshift(newNote);
            activeNoteId = newNote.id;
            saveNotesToStorage();
            renderNotesSidebar();
            loadNoteIntoEditor(newNote);
            if (noteViewMode === 'preview') renderFormattedNotePreview();
            const el = getEditorElement();
            if (el) el.focus();
            showToast('تم إنشاء مستند جديد 📄');
        }

        function deleteNote(id) {
            if (notesList.length <= 1) return;
            notesList = notesList.filter(n => n.id !== id);
            if (activeNoteId === id) activeNoteId = notesList[0].id;
            saveNotesToStorage();
            renderNotesSidebar();
            loadNoteIntoEditor(notesList.find(n => n.id === activeNoteId));
            if (noteViewMode === 'preview') renderFormattedNotePreview();
        }

        function scheduleWordAutoSave() {
            const badge = document.getElementById('wordAutoSaveIndicator');
            if (badge) badge.textContent = '⏳ جاري الحفظ...';
            clearTimeout(wordAutoSaveTimer);
            wordAutoSaveTimer = setTimeout(() => {
                saveNotesToStorage();
            }, 350);
        }

        function updateCurrentNoteTitle() {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            const titleVal = document.getElementById('activeNoteTitle').value;
            note.title = titleVal;
            const headerTitle = document.getElementById('wordDocHeaderTitle');
            if (headerTitle) headerTitle.textContent = titleVal.trim() || 'مستند الطالب الذكي';
            renderNotesSidebar();
            scheduleWordAutoSave();
        }

        function updateCurrentNoteTag() {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            note.tag = document.getElementById('activeNoteTag').value;
            renderNotesSidebar();
            scheduleWordAutoSave();
        }

        function saveActiveNoteTitle() {
            updateCurrentNoteContent();
            saveNotesToStorage();
            showToast('تم حفظ المستند بنجاح 💾');
        }

        function updateCurrentNoteContent() {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            const el = getEditorElement();
            syncCheckboxDomState(el);
            note.content = getEditorPlainText();
            note.htmlContent = getEditorHtmlContent();
            note.updatedAt = Date.now();
            updateNoteStats();
            scheduleWordAutoSave();
        }

        function updateNoteStats() {
            const text = getEditorPlainText();
            const words = text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
            const chars = text.length;
            const readMins = Math.max(1, Math.ceil(words / 180));
            const counterEl = document.getElementById('noteStatsCounter');
            if (counterEl) {
                counterEl.textContent = words
                    ? `الكلمات: ${words} | الحروف: ${chars} | ⏱️ قراءة ~${readMins} د`
                    : `الكلمات: 0 | الحروف: 0`;
            }
        }

        function switchWordRibbonTab(tabName) {
            ['home', 'insert', 'layout', 'ai'].forEach(t => {
                const panel = document.getElementById(`wordRibbon-${t}`);
                const btn = document.getElementById(`wordTab${t.charAt(0).toUpperCase() + t.slice(1)}Btn`);
                if (panel) panel.classList.toggle('hidden', t !== tabName);
                if (btn) btn.classList.toggle('active', t === tabName);
            });
        }

        function execWordCmd(cmd, value = null) {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            try {
                if (cmd === 'hiliteColor' && !document.queryCommandSupported('hiliteColor')) {
                    document.execCommand('backColor', false, value);
                } else {
                    document.execCommand(cmd, false, value);
                }
            } catch (e) {}
            updateCurrentNoteContent();
        }

        function applyWordBlockFormat(tagName) {
            if (!tagName) return;
            execWordCmd('formatBlock', tagName);
        }

        function setWordDocDirection(dir) {
            const el = getEditorElement();
            if (!el) return;
            el.setAttribute('dir', dir);
            el.style.textAlign = dir === 'ltr' ? 'left' : 'right';
            updateCurrentNoteContent();
        }

        function insertWordTable() {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            const tableHtml = `<table><thead><tr><th>العمود 1</th><th>العمود 2</th><th>العمود 3</th></tr></thead><tbody><tr><td>بيانات 1</td><td>بيانات 2</td><td>بيانات 3</td></tr><tr><td>بيانات 4</td><td>بيانات 5</td><td>بيانات 6</td></tr></tbody></table><p><br></p>`;
            document.execCommand('insertHTML', false, tableHtml);
            updateCurrentNoteContent();
        }

        function insertCodeSnippet() {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            const codeHtml = `<pre><code>// اكتب الكود هنا\nfunction solve() {\n  return true;\n}</code></pre><p><br></p>`;
            document.execCommand('insertHTML', false, codeHtml);
            updateCurrentNoteContent();
        }

        function insertWordHorizontalRule() {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            document.execCommand('insertHTML', false, '<hr style="margin:14px 0; border:none; border-top:2px solid var(--sheet-border);"><p><br></p>');
            updateCurrentNoteContent();
        }

        function insertWordChecklist() {
            const el = getEditorElement();
            if (!el) return;
            bindEditorInteractiveListeners();
            el.focus();
            const checkHtml = `<div class="note-check-row" style="margin:6px 0;"><label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox"> <span>مهمة دراسية جديدة</span></label></div><p><br></p>`;
            document.execCommand('insertHTML', false, checkHtml);
            updateCurrentNoteContent();
        }

        function insertNoteCalloutBlock(kind) {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            const isWarn = kind === 'warn';
            const cls = isWarn ? 'note-callout note-callout-warn' : 'note-callout note-callout-info';
            const icon = isWarn ? '⚠️ تنبيه امتحان مهم:' : '💡 معلومة أو قاعدة أساسية:';
            const html = `<div class="${cls}"><strong>${icon}</strong><p>اكتب هنا الملاحظة المميزة أو القانون الذي تريد مراجعته...</p></div><p><br></p>`;
            document.execCommand('insertHTML', false, html);
            updateCurrentNoteContent();
        }

        function insertNoteToggleBlock() {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            const html = `<details class="note-toggle-block" open><summary>▸ اضغط للطي أو الفتح — عنوان الفكرة</summary><div class="note-toggle-body"><p>اكتب الشرح التفصيلي أو البرهان هنا...</p></div></details><p><br></p>`;
            document.execCommand('insertHTML', false, html);
            updateCurrentNoteContent();
        }

        function insertNoteTemplate(type) {
            const el = getEditorElement();
            if (!el) return;
            el.focus();
            let tpl = '';
            if (type === 'research') {
                tpl = `<h1>عنوان البحث الجامعي</h1><h2>1. المقدمة والإشكالية</h2><p>اكتب هنا مقدمة البحث والسؤال الإشكالي...</p><h2>2. المنهجية والتحليل</h2><p>استعرض الأدلة والمقارنات الأساسية...</p><h2>3. الخاتمة والتوصيات</h2><p>لخص أهم النتائج...</p>`;
            } else {
                tpl = `<h1>ملخص المحاضرة</h1><h2>📌 الأفكار الأساسية</h2><ul><li>الفكرة الأولى</li><li>الفكرة الثانية</li></ul><h2>💡 أمثلة وتطبيقات</h2><blockquote>مثال توضيحي أو قاعدة مهمة للمراجعة.</blockquote>`;
            }
            document.execCommand('insertHTML', false, tpl);
            updateCurrentNoteContent();
            showToast('تم إدراج القالب في الصفحة ✅');
        }

        function setNotePaperTheme(themeName) {
            notePaperTheme = themeName;
            localStorage.setItem('smartStudentNotePaperTheme', themeName);
            applyNotePaperTheme();
        }

        function applyNotePaperTheme() {
            const sheet = document.getElementById('notePageSheet');
            if (!sheet) return;
            sheet.classList.remove('paper-white', 'paper-cream', 'paper-dark');
            if (notePaperTheme === 'cream') sheet.classList.add('paper-cream');
            else if (notePaperTheme === 'dark') sheet.classList.add('paper-dark');
            else sheet.classList.add('paper-white');
        }

        function adjustWordZoom(delta) {
            wordZoomPercent = Math.min(140, Math.max(70, wordZoomPercent + delta));
            applyWordZoom();
        }

        function resetNotePageSize() {
            wordZoomPercent = 100;
            applyWordZoom();
        }

        function applyWordZoom() {
            const sheet = document.getElementById('notePageSheet');
            const label = document.getElementById('notePageSizeLabel');
            if (sheet) sheet.style.transform = `scale(${wordZoomPercent / 100})`;
            if (label) label.textContent = `التكبير: ${wordZoomPercent}%`;
        }

        function updateNotePageSizeLabel() {
            const label = document.getElementById('notePageSizeLabel');
            if (label) label.textContent = `التكبير: ${wordZoomPercent}%`;
        }

        function toggleWordFullscreen(forceState = null) {
            const shell = document.querySelector('#subtab-notes .word-workspace-shell');
            if (!shell) return;
            const nextState = typeof forceState === 'boolean' ? forceState : !isWordFullscreen;
            isWordFullscreen = nextState;
            shell.classList.toggle('word-fullscreen-mode', isWordFullscreen);
            document.body.style.overflow = isWordFullscreen ? 'hidden' : '';

            const topBtn = document.getElementById('wordFullscreenBtn');
            const statusBtn = document.getElementById('wordStatusFullscreenBtn');
            const labelText = isWordFullscreen ? '🗗 تصغير الشاشة' : '⛶ ملء الشاشة';
            if (topBtn) topBtn.textContent = labelText;
            if (statusBtn) statusBtn.textContent = labelText;

            const editorEl = getEditorElement();
            if (editorEl) setTimeout(() => editorEl.focus(), 40);
        }

        function renderFormattedNotePreview() {
            const note = notesList.find(n => n.id === activeNoteId);
            if (note) setEditorContentFromNote(note);
        }

        function toggleNoteTranslateMenu() {
            const menu = document.getElementById('noteTranslateMenu');
            if (!menu) return;
            menu.style.display = (menu.style.display === 'block') ? 'none' : 'block';
        }

        async function translateSelectedText(targetLang) {
            const menu = document.getElementById('noteTranslateMenu');
            if (menu) menu.style.display = 'none';
            const statusMsg = document.getElementById('translationStatusMsg');
            const editorEl = getEditorElement();
            if (!editorEl) return;

            const sel = window.getSelection();
            const selectedText = sel ? sel.toString().trim() : '';
            if (!selectedText) {
                showToast('ظلل نصاً داخل المستند أولاً ثم اختر لغة الترجمة', true);
                return;
            }

            if (statusMsg) statusMsg.textContent = '⏳ جاري الترجمة...';
            const langPairMap = { ar: 'en|ar', fr: 'en|fr', en: 'ar|en' };
            const pair = langPairMap[targetLang] || 'en|ar';

            try {
                const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(selectedText)}&langpair=${encodeURIComponent(pair)}`);
                const data = await res.json();
                const translated = data && data.responseData && data.responseData.translatedText ? data.responseData.translatedText : '';
                if (!translated) throw new Error('EMPTY_TRANS');

                if (sel && sel.rangeCount > 0 && editorEl.contains(sel.anchorNode)) {
                    const range = sel.getRangeAt(0);
                    range.deleteContents();
                    range.insertNode(document.createTextNode(translated));
                    sel.removeAllRanges();
                }
                updateCurrentNoteContent();
                if (statusMsg) statusMsg.textContent = '✓ تم استبدال النص المحدد بالترجمة';
                setTimeout(() => { if (statusMsg) statusMsg.textContent = ''; }, 3000);
                showToast('تمت ترجمة النص المحدد 🌐');
            } catch (err) {
                if (statusMsg) statusMsg.textContent = '⚠️ تعذر الاتصال بخدمة الترجمة';
                showToast('تعذر إتمام الترجمة حالياً', true);
            }
        }

        function exportNoteAsWordDoc() {
            const note = notesList.find(n => n.id === activeNoteId) || notesList[0];
            const title = (document.getElementById('activeNoteTitle')?.value || note?.title || 'مستند').trim();
            const bodyHtml = getEditorHtmlContent() || `<p>${escapeHtml(getEditorPlainText())}</p>`;
            const docHtml = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>${escapeHtml(title)}</title><style>body{font-family:Tahoma,Arial,sans-serif;line-height:1.8;color:#1e293b;padding:24px;}table{border-collapse:collapse;width:100%;}td,th{border:1px solid #94a3b8;padding:8px;}</style></head><body><h1>${escapeHtml(title)}</h1>${bodyHtml}</body></html>`;
            const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${title.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.doc`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('تم تصدير المستند بصيغة Word (.doc) 📘');
        }

        function exportNoteAsFile() {
            const note = notesList.find(n => n.id === activeNoteId) || notesList[0];
            const title = (document.getElementById('activeNoteTitle')?.value || note?.title || 'مستند').trim();
            const text = getEditorPlainText();
            const blob = new Blob([`${title}\n${'='.repeat(24)}\n\n${text}`], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${title.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.txt`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('تم تصدير المستند كملف نصي (.txt) 📥');
        }

        async function exportNoteAsPDF() {
            const note = notesList.find(n => n.id === activeNoteId) || notesList[0];
            const title = (document.getElementById('activeNoteTitle')?.value || note?.title || 'مستند').trim();
            const safeName = `${title.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.pdf`;
            const bodyHtml = getEditorHtmlContent() || `<p>${escapeHtml(getEditorPlainText()).replace(/\n/g, '<br>')}</p>`;

            if (typeof window.html2pdf === 'function') {
                const holder = document.createElement('div');
                holder.setAttribute('dir', 'rtl');
                holder.style.cssText = 'font-family:Tahoma,Arial,sans-serif;line-height:1.8;color:#0f172a;background:#fff;padding:28px;max-width:760px;';
                holder.innerHTML = `<h1 style="border-bottom:2px solid #2563eb;padding-bottom:8px;margin-bottom:16px;">${escapeHtml(title)}</h1>${bodyHtml}`;
                try {
                    showToast('جاري تجهيز ملف PDF...');
                    await window.html2pdf().set({
                        margin: 10,
                        filename: safeName,
                        image: { type: 'jpeg', quality: 0.95 },
                        html2canvas: { scale: 2, useCORS: true },
                        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
                    }).from(holder).save();
                    showToast('تم تحميل المستند بصيغة PDF 📄');
                    return;
                } catch (_) {}
            }
            window.print();
        }

        /* ==================== Find & Replace, Outline, Snapshots, AI & Flashcards ==================== */
        function toggleNoteFindReplaceBar(forceState) {
            const bar = document.getElementById('noteFindReplaceBar');
            if (!bar) return;
            const show = typeof forceState === 'boolean' ? forceState : bar.classList.contains('hidden');
            bar.classList.toggle('hidden', !show);
            if (show) document.getElementById('noteFindInput')?.focus();
        }

        function findInActiveNote() {
            const term = (document.getElementById('noteFindInput')?.value || '').trim();
            const editor = getEditorElement();
            if (!term || !editor) return;
            const text = getEditorPlainText();
            const matches = text.toLowerCase().split(term.toLowerCase()).length - 1;
            if (!matches) {
                showToast(`لم يتم العثور على "${term}"`, true);
                return;
            }
            if (typeof window.find === 'function') {
                editor.focus();
                window.find(term, false, false, true);
            }
            showToast(`تم العثور على ${matches} تطابق لـ "${term}"`);
        }

        function replaceAllInActiveNote() {
            const findTerm = document.getElementById('noteFindInput')?.value || '';
            const repTerm = document.getElementById('noteReplaceInput')?.value || '';
            const editor = getEditorElement();
            if (!findTerm || !editor) { showToast('أدخل الكلمة المراد البحث عنها', true); return; }

            let replaced = 0;
            const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
            const nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);
            const re = new RegExp(findTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            nodes.forEach((n) => {
                const matches = n.nodeValue.match(re);
                if (matches && matches.length) {
                    replaced += matches.length;
                    n.nodeValue = n.nodeValue.replace(re, repTerm);
                }
            });
            updateCurrentNoteContent();
            showToast(replaced ? `تم استبدال ${replaced} موضع بنجاح 🔄` : `لا توجد نتائج لـ "${findTerm}"`, !replaced);
        }

        function renderNoteOutlineList() {
            const drawer = document.getElementById('noteOutlineDrawer');
            const editor = getEditorElement();
            if (!drawer || !editor) return;
            drawer.innerHTML = '';

            const head = document.createElement('div');
            head.className = 'note-drawer-head';
            head.innerHTML = '<strong>📑 فهرس عناوين المستند</strong>';
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'word-tool-btn';
            close.textContent = '✕';
            close.onclick = () => drawer.classList.add('hidden');
            head.appendChild(close);
            drawer.appendChild(head);

            const headings = Array.from(editor.querySelectorAll('h1, h2, h3'));
            if (!headings.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'font-size:12px;color:#64748b;padding:6px 2px;';
                empty.textContent = 'لا توجد عناوين (H1/H2/H3) بعد — حوّل فقرة إلى عنوان من الشريط الرئيسي.';
                drawer.appendChild(empty);
                return;
            }
            const list = document.createElement('div');
            list.className = 'note-outline-items';
            headings.forEach((h) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'note-outline-item level-' + h.tagName.toLowerCase();
                btn.textContent = (h.innerText || h.textContent || 'عنوان').trim();
                btn.onclick = () => {
                    h.scrollIntoView({ behavior: 'smooth', block: 'center' });
                };
                list.appendChild(btn);
            });
            drawer.appendChild(list);
        }

        function toggleNoteOutlineDrawer() {
            const drawer = document.getElementById('noteOutlineDrawer');
            if (!drawer) return;
            const show = drawer.classList.contains('hidden');
            drawer.classList.toggle('hidden', !show);
            if (show) renderNoteOutlineList();
        }

        function getNoteSnapshotsMap() {
            try { return JSON.parse(localStorage.getItem(NOTE_SNAP_KEY) || '{}') || {}; } catch (_) { return {}; }
        }

        function saveNoteSnapshot(manual) {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            updateCurrentNoteContent();
            const map = getNoteSnapshotsMap();
            const key = String(note.id);
            const list = Array.isArray(map[key]) ? map[key] : [];
            const html = note.htmlContent || '';
            if (list.length && list[0].html === html) {
                if (manual) showToast('النسخة الحالية محفوظة مسبقاً دون تغيير');
                return;
            }
            list.unshift({
                ts: Date.now(),
                title: note.title || 'مستند',
                words: (note.content || '').trim().split(/\s+/).filter(Boolean).length,
                html
            });
            map[key] = list.slice(0, 10);
            try { localStorage.setItem(NOTE_SNAP_KEY, JSON.stringify(map)); } catch (_) {}
            if (manual) showToast('تم حفظ نسخة احتياطية من المستند 📸');
            const hd = document.getElementById('noteHistoryDrawer');
            if (hd && !hd.classList.contains('hidden')) openNoteHistoryModal(true);
        }

        function restoreNoteSnapshot(idx) {
            const note = notesList.find(n => n.id === activeNoteId);
            if (!note) return;
            const list = getNoteSnapshotsMap()[String(note.id)] || [];
            const snap = list[idx];
            if (!snap) return;
            note.htmlContent = snap.html;
            setEditorContentFromNote(note);
            updateCurrentNoteContent();
            saveNotesToStorage();
            document.getElementById('noteHistoryDrawer')?.classList.add('hidden');
            showToast('تمت استعادة النسخة المختارة بنجاح 🕒');
        }

        function openNoteHistoryModal(forceKeepOpen) {
            const drawer = document.getElementById('noteHistoryDrawer');
            if (!drawer) return;
            if (!forceKeepOpen && !drawer.classList.contains('hidden')) {
                drawer.classList.add('hidden');
                return;
            }
            drawer.classList.remove('hidden');
            drawer.innerHTML = '';

            const head = document.createElement('div');
            head.className = 'note-drawer-head';
            head.innerHTML = '<strong>🕒 سجل النسخ المحفوظة لهذا المستند</strong>';
            const acts = document.createElement('div');
            acts.style.cssText = 'display:flex;gap:6px;';
            const saveNowBtn = document.createElement('button');
            saveNowBtn.type = 'button';
            saveNowBtn.className = 'word-tool-btn';
            saveNowBtn.textContent = '+ حفظ نسخة الآن';
            saveNowBtn.onclick = () => saveNoteSnapshot(true);
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'word-tool-btn';
            closeBtn.textContent = '✕';
            closeBtn.onclick = () => drawer.classList.add('hidden');
            acts.append(saveNowBtn, closeBtn);
            head.appendChild(acts);
            drawer.appendChild(head);

            const list = getNoteSnapshotsMap()[String(activeNoteId)] || [];
            if (!list.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'font-size:12px;color:#64748b;padding:6px 2px;';
                empty.textContent = 'لا توجد نسخ محفوظة بعد — اضغط "+ حفظ نسخة الآن" قبل التعديلات الكبيرة.';
                drawer.appendChild(empty);
                return;
            }
            list.forEach((snap, idx) => {
                const row = document.createElement('div');
                row.className = 'note-snap-row';
                const info = document.createElement('span');
                const tStr = new Date(snap.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                info.textContent = `${tStr} — ${snap.words || 0} كلمة`;
                const rBtn = document.createElement('button');
                rBtn.type = 'button';
                rBtn.className = 'word-tool-btn';
                rBtn.textContent = 'استرجاع ↩️';
                rBtn.onclick = () => restoreNoteSnapshot(idx);
                row.append(info, rBtn);
                drawer.appendChild(row);
            });
        }

        async function runNoteAiAssistant(mode) {
            const editor = getEditorElement();
            if (!editor || !window.Platform || !window.Platform.askAi) {
                showToast('خدمة الذكاء الاصطناعي غير متاحة الآن', true);
                return;
            }
            const statusEl = document.getElementById('noteAiInlineStatus');
            const sel = window.getSelection();
            const hasSelection = sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode) && sel.toString().trim().length > 0;
            const selectedTxt = hasSelection ? sel.toString().trim() : '';
            const noteTxt = getEditorPlainText();
            const targetTxt = (selectedTxt || noteTxt).slice(0, 6000);
            if (!targetTxt) {
                showToast('اكتب بعض المحتوى في الملاحظة أولاً', true);
                return;
            }

            const prompts = {
                improve: `أعد صياغة وتحسين النص التالي بلغة أكاديمية واضحة ومنظمة مع تصحيح أي أخطاء إملائية دون تغيير المعنى:\n\n${targetTxt}`,
                summarize: `لخّص الملاحظة التالية في نقاط مركّزة وواضحة:\n\n${targetTxt}`,
                expand: `وسّع واشرح الفكرة التالية بأسلوب طلابي مبسط مع مثال توضيحي:\n\n${targetTxt}`,
                quiz: `أنشئ 4 أسئلة مراجعة قصيرة مع إجاباتها المختصرة استناداً إلى هذا النص:\n\n${targetTxt}`
            };

            if (statusEl) statusEl.textContent = '⏳ الذكاء الاصطناعي يعالج الملاحظة...';
            try {
                saveNoteSnapshot(false);
                const reply = await window.Platform.askAi(prompts[mode] || prompts.summarize, {
                    systemInstruction: 'أنت مساعد دراسي ذكي تساعد الطالب في صياغة وتنظيم ملاحظاته.'
                });
                const htmlOut = window.Platform.markdownToSafeHtml ? window.Platform.markdownToSafeHtml(reply) : `<p>${escapeHtml(reply)}</p>`;
                if (mode === 'improve' && hasSelection && sel.rangeCount > 0) {
                    const range = sel.getRangeAt(0);
                    range.deleteContents();
                    const frag = range.createContextualFragment(htmlOut);
                    range.insertNode(frag);
                } else {
                    const card = document.createElement('div');
                    card.className = 'note-callout note-callout-info';
                    const titles = {
                        improve: '✨ الصياغة المحسّنة بالـ AI:',
                        summarize: '📝 ملخص الملاحظة بالـ AI:',
                        expand: '🪄 شرح وتوسيع الفكرة:',
                        quiz: '❓ أسئلة مراجعة ذاتية:'
                    };
                    card.innerHTML = `<strong>${titles[mode] || '✨ إضافة AI:'}</strong><div>${htmlOut}</div>`;
                    editor.appendChild(card);
                    const p = document.createElement('p');
                    p.innerHTML = '<br>';
                    editor.appendChild(p);
                }
                updateCurrentNoteContent();
                if (statusEl) statusEl.textContent = '✅ تم الإدراج في الملاحظة';
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3000);
                showToast('تم تنفيذ أداة الذكاء الاصطناعي في الملاحظة ✨');
            } catch (err) {
                if (statusEl) statusEl.textContent = '⚠️ ' + (err.message || 'تعذر المعالجة');
                showToast(err.message || 'تعذر الاتصال بالمساعد الذكي', true);
            }
        }

        async function openNoteFlashcardsModal() {
            const drawer = document.getElementById('noteFlashcardsDrawer');
            const noteTxt = getEditorPlainText().slice(0, 6000);
            if (!drawer) return;
            if (!noteTxt || noteTxt.length < 20) {
                showToast('اكتب محتوى دراسياً في الملاحظة أولاً لتوليد بطاقات مراجعة', true);
                return;
            }
            if (!window.Platform || !window.Platform.askAi) return;

            drawer.classList.remove('hidden');
            drawer.innerHTML = '<div style="font-size:13px; color:#2563eb; padding:8px;">⏳ جاري توليد بطاقات المراجعة التفاعلية من ملاحظتك...</div>';

            try {
                const raw = await window.Platform.askAi(
                    `حوّل هذا المحتوى إلى 5 بطاقات مراجعة (سؤال وجواب قصير). أعد النتيجة حصراً بصيغة JSON array صالحة بدون أي نص خارجي هكذا: [{"q":"السؤال","a":"الجواب"}]\n\nالمحتوى:\n${noteTxt}`,
                    { systemInstruction: 'أعد JSON array فقط بصيغة [{"q":"...","a":"..."}].' }
                );
                const match = String(raw || '').match(/\[[\s\S]*\]/);
                const cards = match ? JSON.parse(match[0]) : [];
                if (!Array.isArray(cards) || !cards.length) throw new Error('تعذر استخراج البطاقات');

                let idx = 0;
                let flipped = false;

                function drawCard() {
                    const c = cards[idx] || { q: '', a: '' };
                    drawer.innerHTML = '';
                    const head = document.createElement('div');
                    head.className = 'note-drawer-head';
                    head.innerHTML = `<strong>🃏 بطاقات المراجعة (${idx + 1} / ${cards.length})</strong>`;
                    const close = document.createElement('button');
                    close.type = 'button';
                    close.className = 'word-tool-btn';
                    close.textContent = '✕';
                    close.onclick = () => drawer.classList.add('hidden');
                    head.appendChild(close);

                    const cardBox = document.createElement('div');
                    cardBox.className = 'note-flashcard-box' + (flipped ? ' flipped' : '');
                    const label = document.createElement('div');
                    label.className = 'note-flashcard-label';
                    label.textContent = flipped ? '✅ الإجابة (اضغط للرجوع للسؤال)' : '❓ السؤال (اضغط لإظهار الإجابة)';
                    const body = document.createElement('div');
                    body.className = 'note-flashcard-text';
                    body.textContent = flipped ? (c.a || '') : (c.q || '');
                    cardBox.append(label, body);
                    cardBox.onclick = () => { flipped = !flipped; drawCard(); };

                    const nav = document.createElement('div');
                    nav.style.cssText = 'display:flex; justify-content:space-between; gap:8px; margin-top:8px;';
                    const prev = document.createElement('button');
                    prev.type = 'button';
                    prev.className = 'word-tool-btn';
                    prev.textContent = '➡️ السابق';
                    prev.disabled = idx === 0;
                    prev.onclick = () => { idx = Math.max(0, idx - 1); flipped = false; drawCard(); };

                    const flipBtn = document.createElement('button');
                    flipBtn.type = 'button';
                    flipBtn.className = 'word-tool-btn';
                    flipBtn.textContent = '🔄 قلب البطاقة';
                    flipBtn.onclick = () => { flipped = !flipped; drawCard(); };

                    const next = document.createElement('button');
                    next.type = 'button';
                    next.className = 'word-tool-btn';
                    next.textContent = 'التالي ⬅️';
                    next.disabled = idx === cards.length - 1;
                    next.onclick = () => { idx = Math.min(cards.length - 1, idx + 1); flipped = false; drawCard(); };

                    nav.append(prev, flipBtn, next);
                    drawer.append(head, cardBox, nav);
                }

                drawCard();
            } catch (err) {
                drawer.innerHTML = `<div style="font-size:12px; color:#e30b0b; padding:8px;">⚠️ ${escapeHtml(err.message || 'تعذر توليد البطاقات الآن')}</div>`;
            }
        }

        async function speakActiveNoteWithTts() {
            if (!window.Platform || !window.Platform.speakText) return;
            const sel = window.getSelection();
            const txt = (sel && sel.toString().trim()) || getEditorPlainText();
            if (!txt) { showToast('لا يوجد نص لقراءته صوتياً', true); return; }
            const statusEl = document.getElementById('noteAiInlineStatus');
            if (statusEl) statusEl.textContent = '⏳ جاري تجهيز الصوت...';
            try {
                await window.Platform.speakText(txt.slice(0, 900));
                if (statusEl) statusEl.textContent = '🔊 قيد التشغيل';
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3000);
            } catch (err) {
                if (statusEl) statusEl.textContent = '⚠️ ' + (err.message || 'تعذر التشغيل الصوتي');
            }
        }

        function openDocSwitcherModal() {
            let modal = document.getElementById('docSwitcherModal');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'docSwitcherModal';
                modal.className = 'modal-overlay';
                modal.onclick = (e) => { if (e.target === modal) closeDocSwitcherModal(); };
                modal.innerHTML = `
                    <div class="modal-box" onclick="event.stopPropagation()" style="max-width:440px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                            <h3 style="color:var(--accent); margin:0;">📚 إدارة المستندات</h3>
                            <button type="button" onclick="closeDocSwitcherModal()" class="word-tool-btn">✕</button>
                        </div>
                        <div style="display:flex; gap:8px; margin-bottom:10px;">
                            <button type="button" class="btn" onclick="createNewNote(); closeDocSwitcherModal();" style="flex:1; background:#10b981; font-size:13px;">+ مستند جديد</button>
                        </div>
                        <input type="text" id="docSwitcherSearch" placeholder="ابحث في المستندات..." style="width:100%; padding:9px 12px; background:var(--bg-dark); color:#0f172a; border:1px solid var(--border); border-radius:8px; font-size:13px; margin-bottom:10px;" oninput="renderDocSwitcherList()">
                        <div id="docSwitcherList" style="max-height:300px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;"></div>
                    </div>
                `;
                document.body.appendChild(modal);
            }
            renderDocSwitcherList();
            modal.classList.remove('hidden');
        }

        function closeDocSwitcherModal() {
            const modal = document.getElementById('docSwitcherModal');
            if (modal) modal.classList.add('hidden');
        }

        function renderDocSwitcherList() {
            const container = document.getElementById('docSwitcherList');
            if (!container) return;
            const query = (document.getElementById('docSwitcherSearch')?.value || '').trim().toLowerCase();
            container.innerHTML = '';
            const filtered = (notesList || []).filter(n => !query || (n.title || '').toLowerCase().includes(query) || (n.tag || '').toLowerCase().includes(query));
            if (!filtered.length) {
                container.innerHTML = '<div style="font-size:12px; color:#64748b; text-align:center; padding:12px;">لا توجد مستندات مطابقة</div>';
                return;
            }
            filtered.forEach(note => {
                const item = document.createElement('button');
                item.type = 'button';
                item.style.cssText = `display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:8px; border:1px solid ${note.id === activeNoteId ? 'var(--accent)' : 'var(--border)'}; background:${note.id === activeNoteId ? 'rgba(37,99,235,0.1)' : 'var(--card-bg)'}; cursor:pointer; text-align:right; width:100%; font-size:13px;`;
                item.innerHTML = `<span style="font-weight:700; color:#0f172a;">${note.pinned ? '📌 ' : ''}${escapeHtml(note.tag || '📝')} ${escapeHtml(note.title || 'بدون عنوان')}</span><span style="font-size:11px; color:#64748b;">اختر ↵</span>`;
                item.onclick = () => { selectNote(note.id); closeDocSwitcherModal(); showToast(`تم فتح المستند: ${note.title || ''}`); };
                container.appendChild(item);
            });
        }

        document.addEventListener('click', (e) => {
            const editor = document.getElementById('wordRichEditor');
            if (!editor) return;
            const clickedFig = e.target.closest('.note-inserted-image-block, .note-img');
            editor.querySelectorAll('.note-inserted-image-block, .note-img').forEach(fig => {
                if (fig === clickedFig) {
                    fig.classList.toggle('is-selected');
                    fig.classList.toggle('is-image-selected');
                } else {
                    fig.classList.remove('is-selected');
                    fig.classList.remove('is-image-selected');
                }
            });
        });

        document.addEventListener('input', (e) => {
            const editor = document.getElementById('wordRichEditor');
            if (editor && editor.contains(e.target)) {
                editor.querySelectorAll('.note-inserted-image-block, .note-img').forEach(fig => {
                    fig.classList.remove('is-selected');
                    fig.classList.remove('is-image-selected');
                });
            }
        });

        const wordEditorEl = document.getElementById('wordRichEditor');
        if (wordEditorEl) {
            wordEditorEl.addEventListener('scroll', () => {
                wordEditorEl.querySelectorAll('.note-inserted-image-block, .note-img').forEach(fig => {
                    fig.classList.remove('is-selected');
                    fig.classList.remove('is-image-selected');
                });
            });
        }

        function ensureMobileDocButton() {
            const startDiv = document.querySelector('.doc-header-start');
            if (startDiv && !document.getElementById('mobileAddDocBtn')) {
                const btn = document.createElement('button');
                btn.id = 'mobileAddDocBtn';
                btn.type = 'button';
                btn.className = 'doc-icon-btn';
                btn.onclick = () => openDocSwitcherModal();
                btn.title = 'إدارة المستندات ومستند جديد';
                btn.style.cssText = 'background:var(--primary); color:#fff; padding:6px 10px; font-size:12px; font-weight:bold; border-radius:8px; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; margin-inline-start:6px;';
                btn.textContent = '+ مستند';
                startDiv.insertBefore(btn, startDiv.children[1] || null);
            }
        }
        setTimeout(ensureMobileDocButton, 400);

