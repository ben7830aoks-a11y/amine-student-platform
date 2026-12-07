/* ==========================================================================
   contextual-ai-editor.js
   - Collapsible navigation sidebar & document list panel
   - Distraction-free Focus Writing Mode (Ctrl+Shift+F)
   - Minimalist document header controls (More menu, Ribbon toggle, PDF & Math toggles)
   - Floating Selection Toolbar (Formatting + Contextual AI on highlighted text)
   - "/" Slash-Command Palette inside #wordRichEditor
   - Extended Ctrl+K Quick-Action Menu commands
   ========================================================================== */
(function () {
    const STORAGE_SIDEBAR = 'ssp_sidebar_collapsed';
    const STORAGE_RIBBON = 'ssp_ribbon_collapsed';

    let savedEditorRange = null;
    let slashState = null; // { range, startOffset, query }
    let slashSelectedIdx = 0;

    const $ = (id) => document.getElementById(id);
    const getEditor = () => $('wordRichEditor');

    /* ---------- 1. Collapsible Main Sidebar ---------- */
    function updateSidebarToggleUi() {
        const collapsed = document.body.classList.contains('sidebar-collapsed');
        const btn = $('toggleSidebarBtn');
        if (btn) {
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            btn.title = collapsed ? 'إظهار القائمة الجانبية' : 'إخفاء القائمة الجانبية';
        }
        if (typeof mathChartInstance !== 'undefined' && mathChartInstance) {
            setTimeout(() => { try { mathChartInstance.resize(); } catch (_) {} }, 240);
        }
    }

    window.toggleMainSidebar = function (forceCollapsed) {
        const next = typeof forceCollapsed === 'boolean'
            ? forceCollapsed
            : !document.body.classList.contains('sidebar-collapsed');
        document.body.classList.toggle('sidebar-collapsed', next);
        try { localStorage.setItem(STORAGE_SIDEBAR, next ? '1' : '0'); } catch (_) {}
        updateSidebarToggleUi();
    };

    /* ---------- 2. Distraction-Free Focus Mode ---------- */
    function syncFocusBarMeta() {
        const stats = $('noteStatsCounter')?.textContent || 'الكلمات: 0';
        const save = $('wordAutoSaveIndicator')?.textContent || 'محفوظ تلقائياً';
        const fStats = $('focusModeStatsText');
        const fSave = $('focusModeSaveText');
        if (fStats) fStats.textContent = stats;
        if (fSave) fSave.textContent = save;
    }

    window.toggleFocusWritingMode = function (forceState) {
        const next = typeof forceState === 'boolean'
            ? forceState
            : !document.body.classList.contains('focus-writing-mode');

        if (next) {
            if (typeof jumpToSection === 'function') {
                jumpToSection('projects', 'notes');
            }
            const hub = $('appCategoryHub');
            if (hub) hub.classList.add('hidden');
            const proj = $('section-projects');
            if (proj) proj.classList.remove('hidden');
            if (typeof showSubTab === 'function') {
                showSubTab('notes', $('subBtnNotes'));
            }
        }

        document.body.classList.toggle('focus-writing-mode', next);
        ['workspaceFocusBtn', 'docFocusModeBtn'].forEach((id) => {
            const b = $(id);
            if (b) b.classList.toggle('is-active', next);
        });
        syncFocusBarMeta();

        if (next) {
            setTimeout(() => { getEditor()?.focus(); }, 50);
        }
    };

    /* ---------- 3. Minimal Document Header Panels & Menus ---------- */
    window.toggleNoteRibbon = function (forceVisible) {
        const shell = $('docRibbonShell');
        const btn = $('toggleRibbonBtn');
        if (!shell) return;
        const shouldShow = typeof forceVisible === 'boolean'
            ? forceVisible
            : shell.classList.contains('is-collapsed');
        shell.classList.toggle('is-collapsed', !shouldShow);
        if (btn) btn.classList.toggle('is-active', shouldShow);
        try { localStorage.setItem(STORAGE_RIBBON, shouldShow ? '0' : '1'); } catch (_) {}
    };

    window.toggleDocMoreMenu = function (forceOpen) {
        const menu = $('docMoreMenu');
        if (!menu) return;
        const open = typeof forceOpen === 'boolean'
            ? forceOpen
            : menu.classList.contains('hidden');
        menu.classList.toggle('hidden', !open);
    };

    window.toggleMathSymbolsStrip = function (forceOpen) {
        const strip = document.querySelector('#subtab-notes .top-symbols-strip');
        if (!strip) return;
        const open = typeof forceOpen === 'boolean'
            ? forceOpen
            : strip.classList.contains('hidden');
        strip.classList.toggle('hidden', !open);
        window.toggleDocMoreMenu(false);
    };

    window.toggleNotePdfPanel = function (forceOpen) {
        const panel = $('notePdfPanel');
        if (!panel) return;
        const open = typeof forceOpen === 'boolean'
            ? forceOpen
            : panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !open);
        window.toggleDocMoreMenu(false);
        if (open) {
            panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    };

    function syncPdfAttachmentBadge() {
        const badge = $('docMorePdfCount');
        if (!badge) return;
        let count = 0;
        try {
            if (typeof notesList !== 'undefined' && typeof activeNoteId !== 'undefined') {
                const n = notesList.find((x) => x.id === activeNoteId);
                count = (n && Array.isArray(n.attachments)) ? n.attachments.length : 0;
            }
        } catch (_) {}
        badge.textContent = count > 0 ? String(count) : '';
    }

    /* ---------- 4. Floating Selection Toolbar ---------- */
    function hideSelectionToolbar() {
        const tb = $('editorSelectionToolbar');
        if (!tb) return;
        tb.classList.remove('is-visible', 'est-flip-up');
        tb.removeAttribute('data-placement');
        const sub = $('estTranslateMenu');
        if (sub) sub.classList.add('hidden');
    }

    function restoreSavedRange() {
        if (!savedEditorRange) return false;
        const editor = getEditor();
        if (!editor || !editor.contains(savedEditorRange.commonAncestorContainer)) return false;
        const sel = window.getSelection();
        if (!sel) return false;
        sel.removeAllRanges();
        sel.addRange(savedEditorRange);
        return true;
    }

    function isMobileSelectionViewport() {
        if (window.innerWidth <= 768) return true;
        try {
            return Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        } catch (_) {
            return false;
        }
    }

    function positionSelectionToolbar(rect) {
        const tb = $('editorSelectionToolbar');
        if (!tb || !rect) return;
        tb.classList.add('is-visible');
        const tbWidth = tb.offsetWidth || tb.getBoundingClientRect().width || 280;
        const tbHeight = tb.offsetHeight || tb.getBoundingClientRect().height || 44;
        const vv = window.visualViewport;
        const vpMeta = {
            width: window.innerWidth,
            height: window.innerHeight,
            vvTop: vv ? vv.offsetTop : 0,
            vvHeight: vv ? vv.height : window.innerHeight,
            isMobile: isMobileSelectionViewport()
        };

        let pos;
        if (window.SelectionToolbarLayout && typeof window.SelectionToolbarLayout.computeSelectionToolbarPosition === 'function') {
            pos = window.SelectionToolbarLayout.computeSelectionToolbarPosition({
                rect,
                toolbar: { width: tbWidth, height: tbHeight },
                viewport: vpMeta
            });
        } else {
            const pad = 8;
            const rawTop = vpMeta.isMobile ? (rect.bottom + 18) : (rect.top - tbHeight - 10 < 10 ? rect.bottom + 10 : rect.top - tbHeight - 10);
            const maxTop = Math.max(pad, vpMeta.vvTop + vpMeta.vvHeight - tbHeight - pad);
            pos = {
                top: Math.round(Math.max(pad, Math.min(maxTop, rawTop))),
                left: Math.round(Math.max(pad, Math.min(vpMeta.width - tbWidth - pad, rect.left + (rect.width / 2) - (tbWidth / 2)))),
                placement: vpMeta.isMobile ? 'below' : 'above',
                flipTranslateMenuUp: false
            };
        }

        tb.style.top = pos.top + 'px';
        tb.style.left = pos.left + 'px';
        tb.dataset.placement = pos.placement || '';
        tb.classList.toggle('est-flip-up', Boolean(pos.flipTranslateMenuUp));
    }

    function checkSelectionToolbar() {
        const editor = getEditor();
        const tb = $('editorSelectionToolbar');
        if (!editor || !tb) return;

        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
            hideSelectionToolbar();
            return;
        }

        const range = sel.getRangeAt(0);
        if (!editor.contains(range.commonAncestorContainer)) {
            hideSelectionToolbar();
            return;
        }

        const text = sel.toString().trim();
        if (!text) {
            hideSelectionToolbar();
            return;
        }

        savedEditorRange = range.cloneRange();
        const rect = range.getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) {
            hideSelectionToolbar();
            return;
        }
        positionSelectionToolbar(rect);
    }

    window.execSelectionFormat = function (cmd, val) {
        restoreSavedRange();
        if (cmd === 'code') {
            const sel = window.getSelection();
            const txt = sel ? sel.toString() : '';
            if (txt && typeof execWordCmd === 'function') {
                execWordCmd('insertHTML', `<code style="background:rgba(37,99,235,0.1);padding:1px 6px;border-radius:4px;font-family:monospace;">${txt.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</code>`);
            }
        } else if (typeof execWordCmd === 'function') {
            execWordCmd(cmd, val || null);
        }
        setTimeout(checkSelectionToolbar, 30);
    };

    window.runSelectionAi = function (mode) {
        restoreSavedRange();
        hideSelectionToolbar();
        if (typeof runNoteAiAssistant === 'function') {
            runNoteAiAssistant(mode);
        }
    };

    window.toggleEstTranslateMenu = function () {
        const sub = $('estTranslateMenu');
        if (sub) sub.classList.toggle('hidden');
    };

    window.runSelectionTranslate = function (lang) {
        restoreSavedRange();
        hideSelectionToolbar();
        if (typeof translateSelectedText === 'function') {
            translateSelectedText(lang);
        }
    };

    window.runSelectionSpeak = function () {
        restoreSavedRange();
        hideSelectionToolbar();
        if (typeof speakActiveNoteWithTts === 'function') {
            speakActiveNoteWithTts();
        }
    };

    /* ---------- 5. "/" Slash-Command Palette ---------- */
    const SLASH_COMMANDS = [
        {
            id: 'ai-improve',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'تحسين الصياغة بالـ AI',
            desc: 'تدقيق لغوي وإعادة صياغة أكاديمية للنص',
            keywords: 'تحسين صياغة تدقيق ai improve',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M12 3l1.9 5.8L20 10.7l-5.2 3.7L16.7 20 12 16.5 7.3 20l1.9-5.6L4 10.7l6.1-1.9z"/></svg>',
            run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('improve')
        },
        {
            id: 'ai-summarize',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'تلخيص في نقاط',
            desc: 'استخلاص الأفكار الأساسية للمستند',
            keywords: 'تلخيص ملخص نقاط ai summary',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h14"/></svg>',
            run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('summarize')
        },
        {
            id: 'ai-expand',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'شرح وتوسيع الفكرة',
            desc: 'تبسيط المفهوم مع مثال توضيحي',
            keywords: 'شرح توسيع مثال ai expand',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
            run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('expand')
        },
        {
            id: 'ai-quiz',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'أسئلة مراجعة من الملاحظة',
            desc: 'توليد 4 أسئلة اختبار مع الإجابات',
            keywords: 'اسئلة مراجعة اختبار quiz ai',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4M12 17h.01"/></svg>',
            run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('quiz')
        },
        {
            id: 'ai-flashcards',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'بطاقات مراجعة تفاعلية',
            desc: 'تحويل الملاحظة إلى بطاقات سؤال وجواب',
            keywords: 'بطاقات فلاش مراجعة flashcards',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/></svg>',
            run: () => typeof openNoteFlashcardsModal === 'function' && openNoteFlashcardsModal()
        },
        {
            id: 'ai-tts',
            group: 'أوامر الذكاء الاصطناعي',
            title: 'قراءة صوتية للملاحظة',
            desc: 'الاستماع إلى النص بصوت واضح',
            keywords: 'صوت استماع قراءة tts speak',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
            run: () => typeof speakActiveNoteWithTts === 'function' && speakActiveNoteWithTts()
        },
        {
            id: 'blk-h1',
            group: 'إدراج عناصر',
            title: 'عنوان رئيسي (H1)',
            desc: 'عنوان كبير لقسم جديد',
            keywords: 'عنوان رئيسي h1 heading',
            icon: '<span style="font-weight:800;font-size:12px;">H1</span>',
            run: () => typeof applyWordBlockFormat === 'function' && applyWordBlockFormat('H1')
        },
        {
            id: 'blk-h2',
            group: 'إدراج عناصر',
            title: 'عنوان فرعي (H2)',
            desc: 'عنوان متوسط للفقرات',
            keywords: 'عنوان فرعي h2 heading',
            icon: '<span style="font-weight:700;font-size:12px;">H2</span>',
            run: () => typeof applyWordBlockFormat === 'function' && applyWordBlockFormat('H2')
        },
        {
            id: 'blk-checklist',
            group: 'إدراج عناصر',
            title: 'قائمة مهام (Checklist)',
            desc: 'مربعات اختيار قابلة للتأشير',
            keywords: 'مهام قائمة checklist todo',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
            run: () => typeof insertWordChecklist === 'function' && insertWordChecklist()
        },
        {
            id: 'blk-table',
            group: 'إدراج عناصر',
            title: 'جدول منسق',
            desc: 'اختيار عدد الصفوف والأعمدة',
            keywords: 'جدول صفوف اعمدة table',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>',
            run: () => typeof insertWordTable === 'function' && insertWordTable()
        },
        {
            id: 'blk-code',
            group: 'إدراج عناصر',
            title: 'مربع كود برمجي',
            desc: 'كتلة كود بخط أحادي المسافة',
            keywords: 'كود برمجة code snippet',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
            run: () => typeof insertCodeSnippet === 'function' && insertCodeSnippet()
        },
        {
            id: 'blk-math',
            group: 'إدراج عناصر',
            title: 'معادلة رياضية (LaTeX)',
            desc: 'كتابة رموز ومعادلات KaTeX',
            keywords: 'معادلة رياضيات latex math',
            icon: '<span style="font-weight:700;font-size:13px;">∑</span>',
            run: () => typeof insertMathFormulaBlock === 'function' && insertMathFormulaBlock()
        },
        {
            id: 'blk-callout',
            group: 'إدراج عناصر',
            title: 'مربع معلومة أو تنبيه',
            desc: 'إبراز قاعدة أو ملاحظة مهمة',
            keywords: 'معلومة تنبيه قاعدة callout',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>',
            run: () => typeof insertNoteCalloutBlock === 'function' && insertNoteCalloutBlock('info')
        },
        {
            id: 'blk-toggle',
            group: 'إدراج عناصر',
            title: 'قسم قابل للطي',
            desc: 'تفاصيل أو برهان يمكن فتحه وإغلاقه',
            keywords: 'طي قسم برهان toggle details',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>',
            run: () => typeof insertNoteToggleBlock === 'function' && insertNoteToggleBlock()
        },
        {
            id: 'blk-img',
            group: 'إدراج عناصر',
            title: 'إدراج صورة',
            desc: 'رفع صورة من جهازك داخل المستند',
            keywords: 'صورة رفع image photo',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
            run: () => typeof triggerInsertImageIntoNote === 'function' && triggerInsertImageIntoNote()
        },
        {
            id: 'blk-pdf',
            group: 'إدراج عناصر',
            title: 'مرفقات وشرح PDF',
            desc: 'فتح لوحة رفع وشرح ملفات PDF',
            keywords: 'pdf ملف مرفق شرح',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
            run: () => window.toggleNotePdfPanel(true)
        },
        {
            id: 'blk-tpl-research',
            group: 'إدراج عناصر',
            title: 'قالب بحث جامعي',
            desc: 'مقدمة ومنهجية وخاتمة جاهزة',
            keywords: 'قالب بحث جامعي template',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
            run: () => typeof insertNoteTemplate === 'function' && insertNoteTemplate('research')
        },
        {
            id: 'ws-focus',
            group: 'التحكم والتركيز',
            title: 'تبديل وضع التركيز',
            desc: 'إخفاء القوائم للكتابة دون تشتيت',
            keywords: 'تركيز اخفاء focus',
            icon: '<svg class="ds-svg-icon" viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
            run: () => window.toggleFocusWritingMode()
        }
    ];

    function getFilteredSlashCommands() {
        const q = (slashState && slashState.query ? slashState.query : '').trim().toLowerCase();
        if (!q) return SLASH_COMMANDS;
        return SLASH_COMMANDS.filter((c) =>
            c.title.toLowerCase().includes(q) ||
            c.desc.toLowerCase().includes(q) ||
            c.keywords.toLowerCase().includes(q)
        );
    }

    function hideSlashMenu() {
        const menu = $('slashCommandMenu');
        if (menu) menu.classList.add('hidden');
        slashState = null;
        slashSelectedIdx = 0;
    }

    function executeSlashCommand(cmd) {
        const editor = getEditor();
        if (!cmd) return;
        if (slashState && slashState.node && editor && editor.contains(slashState.node)) {
            try {
                const node = slashState.node;
                const txt = node.nodeValue || '';
                const endIdx = Math.min(txt.length, slashState.slashOffset + 1 + (slashState.query ? slashState.query.length : 0));
                const r = document.createRange();
                r.setStart(node, slashState.slashOffset);
                r.setEnd(node, endIdx);
                r.deleteContents();
                const sel = window.getSelection();
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(r);
                }
                if (typeof updateCurrentNoteContent === 'function') updateCurrentNoteContent();
            } catch (_) {}
        }
        hideSlashMenu();
        editor?.focus();
        setTimeout(() => cmd.run(), 10);
    }

    function renderSlashMenu() {
        const menu = $('slashCommandMenu');
        if (!menu || !slashState) return;
        const items = getFilteredSlashCommands();
        if (slashSelectedIdx >= items.length) slashSelectedIdx = 0;
        if (slashSelectedIdx < 0) slashSelectedIdx = Math.max(0, items.length - 1);

        menu.innerHTML = '';
        const hdr = document.createElement('div');
        hdr.className = 'slash-menu-header';
        hdr.innerHTML = `<span>أوامر سريعة</span><span>${slashState.query ? '/' + slashState.query : '/'}</span>`;
        menu.appendChild(hdr);

        if (!items.length) {
            const empty = document.createElement('div');
            empty.style.cssText = 'padding:12px;font-size:12px;color:var(--ds-muted);text-align:center;';
            empty.textContent = 'لا توجد أوامر مطابقة';
            menu.appendChild(empty);
            return;
        }

        let lastGroup = '';
        items.forEach((item, idx) => {
            if (item.group !== lastGroup) {
                lastGroup = item.group;
                const gl = document.createElement('div');
                gl.className = 'slash-group-label';
                gl.textContent = item.group;
                menu.appendChild(gl);
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'slash-item-btn' + (idx === slashSelectedIdx ? ' is-active' : '');
            btn.onmousedown = (e) => e.preventDefault();
            btn.onclick = () => executeSlashCommand(item);

            const main = document.createElement('div');
            main.className = 'slash-item-main';
            const icon = document.createElement('span');
            icon.className = 'slash-item-icon';
            icon.innerHTML = item.icon;
            const txtWrap = document.createElement('span');
            txtWrap.className = 'slash-item-text';
            const title = document.createElement('span');
            title.className = 'slash-item-title';
            title.textContent = item.title;
            const desc = document.createElement('span');
            desc.className = 'slash-item-desc';
            desc.textContent = item.desc;
            txtWrap.append(title, desc);
            main.append(icon, txtWrap);
            btn.appendChild(main);
            menu.appendChild(btn);

            if (idx === slashSelectedIdx) {
                setTimeout(() => btn.scrollIntoView({ block: 'nearest' }), 0);
            }
        });
    }

    function positionSlashMenu(range) {
        const menu = $('slashCommandMenu');
        if (!menu || !range) return;
        menu.classList.remove('hidden');
        const rect = range.getBoundingClientRect();
        const fallback = getEditor()?.getBoundingClientRect();
        const anchor = (rect && (rect.width || rect.height || rect.top)) ? rect : fallback;
        if (!anchor) return;

        const mRect = menu.getBoundingClientRect();
        const pad = 12;
        let top = anchor.bottom + 8;
        if (top + mRect.height > window.innerHeight - pad) {
            top = Math.max(pad, anchor.top - mRect.height - 8);
        }
        let left = anchor.left;
        if (document.documentElement.dir === 'rtl') {
            left = anchor.right - mRect.width;
        }
        left = Math.max(pad, Math.min(window.innerWidth - mRect.width - pad, left));
        menu.style.top = Math.round(top) + 'px';
        menu.style.left = Math.round(left) + 'px';
    }

    function detectSlashTrigger() {
        const editor = getEditor();
        if (!editor) return;
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !sel.isCollapsed) {
            hideSlashMenu();
            return;
        }
        const range = sel.getRangeAt(0);
        if (!editor.contains(range.startContainer) || range.startContainer.nodeType !== Node.TEXT_NODE) {
            hideSlashMenu();
            return;
        }

        const node = range.startContainer;
        const offset = range.startOffset;
        const before = (node.nodeValue || '').slice(0, offset);
        const match = before.match(/(?:^|\s)\/([^\s/]{0,24})$/);
        if (!match) {
            hideSlashMenu();
            return;
        }

        const slashOffset = before.lastIndexOf('/');
        slashState = {
            node,
            slashOffset,
            query: match[1] || ''
        };
        renderSlashMenu();
        positionSlashMenu(range);
    }

    /* ---------- 6. Extend Ctrl+K Quick-Action Menu & Workspace Title Sync ---------- */
    function extendQuickCommands() {
        try {
            if (typeof commandActions !== 'undefined' && Array.isArray(commandActions)) {
                const extras = [
                    { title: '🎯 تبديل وضع التركيز الخالي من التشتيت', tag: 'Ctrl+Shift+F', keywords: 'تركيز كتابة focus mode', run: () => window.toggleFocusWritingMode() },
                    { title: '🧭 إظهار / إخفاء القائمة الجانبية', tag: 'تخطيط', keywords: 'قائمة جانبية sidebar collapse', run: () => window.toggleMainSidebar() },
                    { title: '📚 فتح قائمة المستندات والتبديل بينها', tag: 'الملاحظات', keywords: 'مستندات قائمة تبديل docs', run: () => { if (typeof jumpToSection === 'function') jumpToSection('projects', 'notes'); if (typeof openDocSwitcherModal === 'function') openDocSwitcherModal(); } },
                    { title: '➕ إنشاء مستند جديد', tag: 'الملاحظات', keywords: 'جديد مستند ملاحظة new note', run: () => { if (typeof jumpToSection === 'function') jumpToSection('projects', 'notes'); if (typeof createNewNote === 'function') createNewNote(); } },
                    { title: '✨ تحسين النص بالذكاء الاصطناعي', tag: 'AI', keywords: 'تحسين صياغة ذكاء اصطناعي', run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('improve') },
                    { title: '📝 تلخيص الملاحظة بالذكاء الاصطناعي', tag: 'AI', keywords: 'تلخيص ملخص ذكاء اصطناعي', run: () => typeof runNoteAiAssistant === 'function' && runNoteAiAssistant('summarize') },
                    { title: '🃏 توليد بطاقات مراجعة من الملاحظة', tag: 'AI', keywords: 'بطاقات فلاش مراجعة', run: () => typeof openNoteFlashcardsModal === 'function' && openNoteFlashcardsModal() },
                    { title: '📄 إرفاق وشرح ملف PDF', tag: 'PDF', keywords: 'pdf مرفق شرح ملف', run: () => { if (typeof jumpToSection === 'function') jumpToSection('projects', 'notes'); window.toggleNotePdfPanel(true); } },
                    { title: '📑 فهرس عناوين المستند', tag: 'الملاحظات', keywords: 'فهرس عناوين outline', run: () => typeof toggleNoteOutlineDrawer === 'function' && toggleNoteOutlineDrawer() },
                    { title: '📥 تصدير المستند بصيغة PDF', tag: 'تصدير', keywords: 'تصدير pdf طباعة', run: () => typeof exportNoteAsPDF === 'function' && exportNoteAsPDF() },
                    { title: '📘 تصدير المستند بصيغة Word (.doc)', tag: 'تصدير', keywords: 'تصدير word doc', run: () => typeof exportNoteAsWordDoc === 'function' && exportNoteAsWordDoc() }
                ];
                extras.forEach((ex) => {
                    if (!commandActions.some((c) => c.title === ex.title)) {
                        commandActions.push(ex);
                    }
                });
            }
        } catch (_) {}
    }

    function syncWorkspaceTitle() {
        const el = $('workspaceActiveTitle');
        if (!el) return;
        const map = {
            projects: 'بناء مشاريع',
            exams: 'الاختبارات',
            aiAssistant: 'المساعد الذكي',
            studyRoom: 'غرفة المذاكرة',
            sharing: 'مشاركة المشاريع',
            battleArena: 'ساحة المعارك',
            messages: 'الرسائل الخاصة',
            groups: 'الغروبات',
            profile: 'الملف الشخصي'
        };
        const sec = (typeof activeSectionId !== 'undefined' && activeSectionId) ? activeSectionId : 'projects';
        if (sec === 'projects' && typeof activeSubTabId !== 'undefined') {
            const subMap = {
                calcGraph: 'الآلة الحاسبة والرسوم',
                notes: 'محرر المستندات',
                workshop: 'ورشة المهام',
                img2vid: 'تحويل الصور إلى فيديو',
                pdfTools: 'معالجات PDF'
            };
            el.textContent = subMap[activeSubTabId] || 'بناء مشاريع';
        } else {
            el.textContent = map[sec] || 'منصة الطالب';
        }
    }

    function ensureWorkspaceTopBarOrder() {
        const area = document.querySelector('.main-area');
        const topBar = $('workspaceTopBar');
        if (area && topBar && area.firstElementChild !== topBar) {
            area.prepend(topBar);
        }
    }

    /* ---------- 7. Wiring & Lifecycle ---------- */
    function init() {
        ensureWorkspaceTopBarOrder();
        const mainArea = document.querySelector('.main-area');
        if (mainArea) {
            new MutationObserver(ensureWorkspaceTopBarOrder).observe(mainArea, { childList: true });
        }

        // Restore persisted sidebar & ribbon preferences
        try {
            if (localStorage.getItem(STORAGE_SIDEBAR) === '1') {
                document.body.classList.add('sidebar-collapsed');
            }
            if (localStorage.getItem(STORAGE_RIBBON) === '1') {
                $('docRibbonShell')?.classList.add('is-collapsed');
            } else {
                $('toggleRibbonBtn')?.classList.add('is-active');
            }
        } catch (_) {}

        updateSidebarToggleUi();
        extendQuickCommands();
        syncWorkspaceTitle();

        // Ensure clicking a ribbon tab expands the ribbon if collapsed
        if (typeof window.switchWordRibbonTab === 'function') {
            const origSwitch = window.switchWordRibbonTab;
            window.switchWordRibbonTab = function (tabName) {
                window.toggleNoteRibbon(true);
                return origSwitch(tabName);
            };
        }

        // Hook renderNoteAttachments to update PDF count badge
        if (typeof window.renderNoteAttachments === 'function') {
            const origRenderAtt = window.renderNoteAttachments;
            window.renderNoteAttachments = function () {
                const res = origRenderAtt.apply(this, arguments);
                syncPdfAttachmentBadge();
                return res;
            };
            syncPdfAttachmentBadge();
        }

        // Hook section/tab switching for top bar title sync
        if (typeof window.showMainSection === 'function') {
            const origMain = window.showMainSection;
            window.showMainSection = function () {
                const res = origMain.apply(this, arguments);
                syncWorkspaceTitle();
                return res;
            };
        }
        if (typeof window.showSubTab === 'function') {
            const origSub = window.showSubTab;
            window.showSubTab = function () {
                const res = origSub.apply(this, arguments);
                syncWorkspaceTitle();
                return res;
            };
        }

        // Editor selection & slash command listeners
        document.addEventListener('selectionchange', () => {
            setTimeout(checkSelectionToolbar, 10);
        });
        const repositionVisibleToolbar = () => {
            const tb = $('editorSelectionToolbar');
            if (!tb || !tb.classList.contains('is-visible')) return;
            checkSelectionToolbar();
        };
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', repositionVisibleToolbar);
            window.visualViewport.addEventListener('scroll', repositionVisibleToolbar);
        }
        window.addEventListener('resize', repositionVisibleToolbar, { passive: true });
        window.addEventListener('scroll', repositionVisibleToolbar, { passive: true });

        const editor = getEditor();
        if (editor) {
            editor.addEventListener('input', () => {
                detectSlashTrigger();
                syncFocusBarMeta();
            });
            editor.addEventListener('keyup', (e) => {
                if (['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(e.key)) return;
                checkSelectionToolbar();
                detectSlashTrigger();
            });
            editor.addEventListener('keydown', (e) => {
                const menu = $('slashCommandMenu');
                const menuOpen = menu && !menu.classList.contains('hidden');
                if (menuOpen) {
                    const items = getFilteredSlashCommands();
                    if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        slashSelectedIdx = (slashSelectedIdx + 1) % Math.max(1, items.length);
                        renderSlashMenu();
                        return;
                    }
                    if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        slashSelectedIdx = (slashSelectedIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length);
                        renderSlashMenu();
                        return;
                    }
                    if (e.key === 'Enter') {
                        if (items[slashSelectedIdx]) {
                            e.preventDefault();
                            executeSlashCommand(items[slashSelectedIdx]);
                            return;
                        }
                    }
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        hideSlashMenu();
                        return;
                    }
                }
            });
        }

        // Global shortcuts & outside click handling
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
                const app = $('appScreen');
                if (app && !app.classList.contains('hidden')) {
                    e.preventDefault();
                    window.toggleFocusWritingMode();
                }
            } else if (e.key === 'Escape') {
                window.toggleDocMoreMenu(false);
                hideSlashMenu();
                hideSelectionToolbar();
                if (document.body.classList.contains('focus-writing-mode')) {
                    const cmdOpen = !$('commandPaletteModal')?.classList.contains('hidden');
                    if (!cmdOpen) window.toggleFocusWritingMode(false);
                }
            }
        });

        document.addEventListener('pointerdown', (e) => {
            const moreWrap = e.target.closest && e.target.closest('.doc-more-wrap');
            if (!moreWrap) window.toggleDocMoreMenu(false);

            const slashMenu = $('slashCommandMenu');
            if (slashMenu && !slashMenu.classList.contains('hidden') && !slashMenu.contains(e.target)) {
                hideSlashMenu();
            }

            const selTb = $('editorSelectionToolbar');
            const ed = getEditor();
            if (selTb && !selTb.contains(e.target) && (!ed || !ed.contains(e.target))) {
                hideSelectionToolbar();
            }
        });

        // Keep focus bar metadata fresh when save indicator changes
        const saveInd = $('wordAutoSaveIndicator');
        if (saveInd) {
            new MutationObserver(syncFocusBarMeta).observe(saveInd, { childList: true, characterData: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        setTimeout(init, 0);
    }
})();
