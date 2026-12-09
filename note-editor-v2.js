/* ==========================================================================
   note-editor-v2.js  (rewritten)
   Images and tables are placed as blocks in the note:
   - Insert: at the cursor's block (or the end). Never depends on execCommand.
   - Move: images by long-press; tables by their grip. A ghost follows the pointer,
     and the element is dropped between blocks under the pointer.
   - Resize: four corner handles for images and tables (aspect ratio kept).
   - Table size picker and table line colour (black by default).
   ========================================================================== */
(function () {
    const MAX_IMG_WIDTH = 1600;
    const LONG_PRESS_MS = 450;

    const ed = () => document.getElementById('wordRichEditor');
    const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const syncNote = () => { if (typeof updateCurrentNoteContent === 'function') updateCurrentNoteContent(); };

    // ---------- selection tracking (the toolbar takes focus away from the editor) ----------
    let lastRange = null;
    document.addEventListener('selectionchange', () => {
        const sel = window.getSelection();
        const e = ed();
        if (sel && sel.rangeCount && e && e.contains(sel.getRangeAt(0).commonAncestorContainer)) {
            lastRange = sel.getRangeAt(0).cloneRange();
        }
    });

    // The direct child of the editor that contains a node (the block to insert next to).
    function topBlock(node) {
        const e = ed();
        let cur = node.nodeType === 1 ? node : node.parentElement;
        while (cur && cur.parentElement && cur.parentElement !== e) cur = cur.parentElement;
        return cur && cur.parentElement === e ? cur : null;
    }

    function spacerAfter(node) {
        const next = node.nextElementSibling;
        if (next && next.tagName === 'P' && !next.textContent.trim()) return next;
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        node.after(p);
        return p;
    }

    // Insert a block at the cursor (or at the end), then put the cursor after it.
    function insertBlock(node) {
        const e = ed();
        if (!e) return;
        const block = lastRange && e.contains(lastRange.startContainer) ? topBlock(lastRange.startContainer) : null;
        if (block) block.after(node); else e.appendChild(node);
        const sp = spacerAfter(node);
        lastRange = document.createRange();
        lastRange.setStart(sp, 0);
        lastRange.collapse(true);
        syncNote();
    }

    // ---------- table size picker ----------
    let picker = null;
    let pickerAnchor = null;
    const closePicker = () => {
        if (picker) { picker.remove(); picker = null; }
        pickerAnchor = null;
    };

    function positionTablePicker(anchor) {
        if (!picker) return;
        const margin = 12;
        const vw = document.documentElement.clientWidth || window.innerWidth || 360;
        const vh = document.documentElement.clientHeight || window.innerHeight || 640;
        const rect = (anchor && anchor.getBoundingClientRect)
            ? anchor.getBoundingClientRect()
            : { top: 64, bottom: 64, left: vw / 2, right: vw / 2 };

        picker.style.position = 'fixed';
        picker.style.maxWidth = `calc(100vw - ${margin * 2}px)`;

        const pr = picker.getBoundingClientRect();
        const isMobile = vw <= 640;
        const isRtl = (document.documentElement.dir || getComputedStyle(picker).direction) === 'rtl';

        let left;
        if (isMobile) {
            left = Math.round((vw - pr.width) / 2);
        } else {
            left = isRtl ? (rect.right - pr.width) : rect.left;
        }
        left = Math.max(margin, Math.min(vw - pr.width - margin, left));

        let top = rect.bottom + 8;
        if (top + pr.height > vh - margin && rect.top - pr.height - 8 >= margin) {
            top = rect.top - pr.height - 8;
        }
        top = Math.max(margin, Math.min(Math.max(margin, vh - pr.height - margin), top));

        picker.style.left = Math.round(left) + 'px';
        picker.style.top = Math.round(top) + 'px';
        picker.style.right = 'auto';
    }

    function tableWrapHtml(rows, cols) {
        const head = '<tr>' + Array.from({ length: cols }, (_, c) => `<th>عمود ${c + 1}</th>`).join('') + '</tr>';
        const body = Array.from({ length: rows - 1 }, () =>
            '<tr>' + Array.from({ length: cols }, () => '<td><br></td>').join('') + '</tr>').join('');
        return `<div class="note-table-wrap" data-w="100" style="width:100%;max-width:100%;box-sizing:border-box">`
            + `<span class="nt-grip" contenteditable="false" title="اسحب لنقل الجدول">⠿ نقل</span>`
            + `<table class="note-table" style="--tbl-line:#000000;width:100%;max-width:100%;table-layout:fixed"><thead>${head}</thead><tbody>${body}</tbody></table>`
            + ['tl', 'tr', 'bl', 'br'].map(c => `<span class="ni-h ni-${c}" contenteditable="false" data-corner="${c}"></span>`).join('')
            + `</div>`;
    }

    function insertTable(rows, cols) {
        const wrap = document.createElement('div');
        wrap.innerHTML = tableWrapHtml(rows, cols);
        insertBlock(wrap.firstElementChild);
    }

    function openTablePicker(anchor) {
        closePicker();
        pickerAnchor = anchor;
        picker = document.createElement('div');
        picker.className = 'note-table-picker';
        const label = document.createElement('div');
        label.className = 'ntp-label';
        label.textContent = 'اختر الحجم: 1 × 1';
        const grid = document.createElement('div');
        grid.className = 'ntp-grid';
        const N = 8;
        for (let r = 1; r <= N; r++) for (let c = 1; c <= N; c++) {
            const cell = document.createElement('span');
            cell.className = 'ntp-cell';
            cell.onmouseenter = () => {
                grid.querySelectorAll('.ntp-cell').forEach(x => x.classList.toggle('on', +x.dataset.r <= r && +x.dataset.c <= c));
                label.textContent = `اختر الحجم: ${r} × ${c}`;
            };
            cell.dataset.r = r; cell.dataset.c = c;
            cell.onclick = () => { closePicker(); insertTable(r, c); };
            grid.appendChild(cell);
        }
        const custom = document.createElement('div');
        custom.className = 'ntp-custom';
        custom.innerHTML = '<label>صفوف <input type="number" min="1" max="30" value="3"></label>'
            + '<label>أعمدة <input type="number" min="1" max="12" value="3"></label><button type="button">إدراج</button>';
        custom.querySelector('button').onclick = () => {
            const [rIn, cIn] = custom.querySelectorAll('input');
            const r = Math.min(30, Math.max(1, parseInt(rIn.value, 10) || 3));
            const c = Math.min(12, Math.max(1, parseInt(cIn.value, 10) || 3));
            closePicker();
            insertTable(r, c);
        };
        picker.append(label, grid, custom);
        document.body.appendChild(picker);
        positionTablePicker(anchor);
    }

    window.insertWordTable = function () {
        openTablePicker(document.querySelector('[onclick*="insertWordTable"]') || document.body);
    };
    window.addEventListener('resize', () => {
        if (picker) positionTablePicker(pickerAnchor);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && picker) closePicker();
    });
    document.addEventListener('pointerdown', (e) => {
        if (picker && !picker.contains(e.target) && !(e.target.closest && e.target.closest('[onclick*="insertWordTable"]'))) closePicker();
    });

    // ---------- images ----------
    function safeNoteImgSrc(raw) {
        const val = String(raw || '').trim();
        if (!val) return '';
        if (window.ImageServer && typeof window.ImageServer.resolveUrl === 'function') {
            return window.ImageServer.resolveUrl(val);
        }
        if (/^(im|img)_[a-zA-Z0-9_-]{8,40}$/.test(val)) return '/api/images/' + val;
        if (/^(im|img|vid)_/i.test(val)) return '';
        if (val.startsWith('/api/') || /^https?:\/\//i.test(val)) return val;
        if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val)) return val;
        return '';
    }

    function makeFigure(src, alt) {
        const fig = document.createElement('figure');
        fig.className = 'note-img';
        fig.contentEditable = 'false';
        fig.dataset.w = '50';
        fig.style.width = '50%';
        const img = document.createElement('img');
        const safe = safeNoteImgSrc(src);
        img.alt = String(alt || '');
        img.draggable = false;
        img.loading = 'lazy';
        const markMissing = () => {
            fig.classList.add('is-broken');
            img.removeAttribute('src');
            if (!img.alt) img.alt = 'الصورة غير متوفرة حالياً';
        };
        if (safe) {
            if (window.ImageServer && typeof window.ImageServer.attachSafeImage === 'function') {
                window.ImageServer.attachSafeImage(img, safe, markMissing);
            } else {
                img.onerror = markMissing;
                img.src = safe;
            }
        } else {
            markMissing();
        }
        fig.appendChild(img);
        ['tl', 'tr', 'bl', 'br'].forEach((c) => {
            const h = document.createElement('span');
            h.className = 'ni-h ni-' + c;
            h.dataset.corner = c;
            fig.appendChild(h);
        });
        return fig;
    }

    async function fileToDataUrl(file) {
        const img = await new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const i = new Image();
            i.onload = () => { URL.revokeObjectURL(url); resolve(i); };
            i.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
            i.src = url;
        });
        const scale = Math.min(1, MAX_IMG_WIDTH / img.naturalWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
    }

    async function uploadAndInsertNoteImage(file) {
        if (!ed() || !file) return false;
        if (window.ImageServer && typeof window.ImageServer.uploadFile === 'function') {
            const up = await window.ImageServer.uploadFile(file, {
                scope: 'notes',
                maxDim: MAX_IMG_WIDTH,
                quality: 0.86,
                allowFallbackDataUrl: true
            });
            const src = up.fullUrl || up.url || up.previewSrc || '';
            if (!src) return false;
            insertBlock(makeFigure(src, file.name));
            return up.fromServer;
        }
        const dataUrl = await fileToDataUrl(file);
        insertBlock(makeFigure(dataUrl, file.name));
        return false;
    }

    window.handleNoteImageFilesSelected = async function (event) {
        const files = Array.from((event && event.target && event.target.files) || []).filter(f => f && f.type && f.type.startsWith('image/'));
        if (event && event.target) event.target.value = '';
        if (!ed() || !files.length) return;
        let uploadedCount = 0;
        let serverCount = 0;
        for (const f of files) {
            try {
                const onServer = await uploadAndInsertNoteImage(f);
                uploadedCount++;
                if (onServer) serverCount++;
            } catch (_) {}
        }
        if (uploadedCount && typeof showToast === 'function') {
            showToast(serverCount
                ? (uploadedCount === 1 ? 'تم رفع الصورة على الخادم وإدراجها في الملاحظة 🖼️' : `تم رفع وإدراج ${uploadedCount} صور على الخادم 🖼️`)
                : 'تمت إضافة الصورة في الملاحظة 🖼️');
        }
    };

    document.addEventListener('paste', async (e) => {
        const target = e.target;
        const editor = ed();
        if (!editor || !target || !editor.contains(target)) return;
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        const imgFiles = [];
        for (let i = 0; i < items.length; i++) {
            if (items[i].type && items[i].type.startsWith('image/')) {
                const f = items[i].getAsFile();
                if (f) imgFiles.push(f);
            }
        }
        if (!imgFiles.length) return;
        e.preventDefault();
        for (const f of imgFiles) {
            try { await uploadAndInsertNoteImage(f); } catch (_) {}
        }
    });

    document.addEventListener('drop', async (e) => {
        const editor = ed();
        if (!editor || !e.target || !editor.contains(e.target)) return;
        const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter(f => f && f.type && f.type.startsWith('image/'));
        if (!files.length) return;
        e.preventDefault();
        for (const f of files) {
            try { await uploadAndInsertNoteImage(f); } catch (_) {}
        }
    });

    // ---------- table line colour (black by default) ----------
    function tableAtSelection() {
        const n = lastRange && lastRange.commonAncestorContainer;
        const el = n && (n.nodeType === 1 ? n : n.parentElement);
        return el ? el.closest('table.note-table') : null;
    }
    function applyTableLineColor(color, all) {
        const e = ed();
        if (!e) return;
        const targets = all ? e.querySelectorAll('table.note-table') : [tableAtSelection()].filter(Boolean);
        if (!targets.length) {
            if (typeof showToast === 'function') showToast('ضع المؤشر داخل الجدول، أو اختر "كل الجداول"');
            return;
        }
        targets.forEach(t => t.style.setProperty('--tbl-line', color));
        syncNote();
    }
    function addTableColorControl() {
        const tableBtn = document.querySelector('[onclick*="insertWordTable"]');
        if (!tableBtn || document.getElementById('tableLineColorWrap')) return;
        const wrap = document.createElement('span');
        wrap.id = 'tableLineColorWrap';
        wrap.className = 'table-line-color-wrap';
        wrap.innerHTML = '<label title="لون خطوط الجدول">🎨 لون الجدول <input type="color" value="#000000"></label>'
            + '<button type="button" class="word-tool-btn">كل الجداول</button>';
        tableBtn.after(wrap);
        const input = wrap.querySelector('input[type="color"]');
        input.addEventListener('input', () => applyTableLineColor(input.value, false));
        wrap.querySelector('button').addEventListener('click', () => applyTableLineColor(input.value, true));
    }

    // ---------- resize from a corner (images and tables) ----------
    let resizing = null;
    function beginResize(e, box, corner) {
        const edEl = ed();
        const edW = (edEl && (edEl.clientWidth || edEl.getBoundingClientRect().width)) || 300;
        const isFree = box.classList.contains('is-free');
        const leftPct = isFree ? Math.max(0, parseFloat(box.style.left) || 0) : 0;
        const maxPct = isFree ? Math.max(20, 100 - leftPct) : 100;
        const cols = box.classList.contains('note-table-wrap')
            ? Math.max(1, box.querySelectorAll('tr:first-child th, tr:first-child td').length || 1)
            : 1;
        const minPct = box.classList.contains('note-table-wrap')
            ? Math.min(maxPct, Math.max(20, (cols * 26 / edW) * 100))
            : 15;
        resizing = {
            box,
            corner,
            startX: e.clientX,
            startW: box.getBoundingClientRect().width,
            edW,
            minPct,
            maxPct
        };
        e.preventDefault();
    }

    // ---------- moving: ghost follows the pointer, drop between blocks ----------
    let drag = null, pressTimer = null, pressEl = null, pressX = 0, pressY = 0;

    function startDrag(e, el) {
        const r = el.getBoundingClientRect();
        const ghost = el.cloneNode(true);
        ghost.classList.add('drag-ghost');
        ghost.style.width = r.width + 'px';
        ghost.style.left = r.left + 'px';
        ghost.style.top = r.top + 'px';
        document.body.appendChild(ghost);
        el.classList.add('drag-source');
        drag = { el, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top };
        e.preventDefault();
    }

    // Side-by-side placement: the element and a block share a row (flex).
    const isRow = (n) => n && n.classList && n.classList.contains('note-row');

    function placeBeside(el, target, side) {
        const e = ed();
        let row = isRow(target.parentElement) ? target.parentElement : null;
        if (!row) {
            row = document.createElement('div');
            row.className = 'note-row';
            target.before(row);
            row.appendChild(target);
        }
        el.style.width = '42%';
        el.dataset.w = '42';
        if (side === 'left') row.insertBefore(el, target); else row.appendChild(el);
        if (side === 'left' && el.nextElementSibling !== target) row.insertBefore(el, target);
        return row;
    }

    function tidyRow(row) {
        if (!row || !row.isConnected) return;
        const kids = [...row.children];
        if (kids.length === 1) row.replaceWith(kids[0]);
        else if (kids.length === 0) row.remove();
    }

    // Free placement: an image or table can be dropped anywhere inside the page.
    // It is positioned absolutely: left in % of the page width, top in px.
    function finishDrag(x, y) {
        const { el, ghost, dx, dy } = drag;
        drag = null;
        ghost.remove();
        el.classList.remove('drag-source');
        const e = ed();
        const er = e.getBoundingClientRect();
        if (x < er.left - 60 || x > er.right + 60 || y < er.top - 40 || y > er.bottom + 200) return; // outside: stay

        // Where the ghost was released (the ghost is not scaled, so this is exact).
        // Absolute children are measured from the editor's padding box, scrolled.
        const originX = er.left + e.clientLeft;
        const originY = er.top + e.clientTop;
        const pageW = e.clientWidth || er.width;
        const leftPx = x - dx - originX;
        const topPx = y - dy - originY + e.scrollTop;

        const oldParent = el.parentElement;
        el.remove();
        if (oldParent && isRow(oldParent)) tidyRow(oldParent);

        if (el.classList.contains('note-table-wrap') && parseFloat(el.style.width) >= 99) {
            el.style.width = '42%';
            el.dataset.w = '42';
        }
        const widthPct = Math.max(15, Math.min(100, parseFloat(el.style.width) || 40));
        el.style.width = widthPct.toFixed(1) + '%';
        el.style.maxWidth = '100%';
        const maxLeft = Math.max(0, 100 - widthPct);
        const leftPct = Math.max(0, Math.min(maxLeft, leftPx / pageW * 100));
        const minTop = el.classList.contains('note-table-wrap') ? 14 : 0;

        el.classList.add('is-free');
        el.style.position = 'absolute';
        el.style.left = leftPct.toFixed(2) + '%';
        el.style.top = Math.max(minTop, Math.round(topPx)) + 'px';
        el.style.margin = '0';
        e.appendChild(el);
        syncNote();
    }

    // Double-click a free object to return it into the text flow (above or below a block).
    function toFlow(el) {
        const e = ed();
        const top = el.getBoundingClientRect().top;
        el.remove();
        el.classList.remove('is-free');
        el.style.position = '';
        el.style.left = '';
        el.style.top = '';
        el.style.margin = '';
        const before = [...e.children].find(k => {
            const kr = k.getBoundingClientRect();
            return top < kr.top + kr.height / 2;
        });
        if (before) before.before(el); else e.appendChild(el);
        spacerAfter(el);
        syncNote();
    }

    document.addEventListener('dblclick', (e) => {
        const el = e.target.closest && e.target.closest('.is-free');
        if (el && ed() && ed().contains(el)) toFlow(el);
    });

    // ---------- events (delegated, so saved notes keep working after a reload) ----------
    document.addEventListener('pointerdown', (e) => {
        const e0 = ed();
        if (!e0 || !e0.contains(e.target)) return;
        const handle = e.target.closest && e.target.closest('.ni-h');
        if (handle) {
            const box = handle.closest('.note-img, .note-table-wrap');
            if (box) beginResize(e, box, handle.dataset.corner);
            return;
        }
        const grip = e.target.closest && e.target.closest('.nt-grip');
        if (grip) { startDrag(e, grip.closest('.note-table-wrap')); return; }
        const fig = e.target.closest && e.target.closest('.note-img');
        if (fig) {
            pressEl = fig; pressX = e.clientX; pressY = e.clientY;
            clearTimeout(pressTimer);
            pressTimer = setTimeout(() => { if (pressEl === fig) startDrag(e, fig); pressEl = null; }, LONG_PRESS_MS);
        }
    });

    document.addEventListener('pointermove', (e) => {
        if (resizing) {
            const { box, corner, startX, startW, edW, minPct, maxPct } = resizing;
            const sign = corner.endsWith('r') ? 1 : -1;
            const pct = Math.max(minPct, Math.min(maxPct, ((startW + sign * (e.clientX - startX)) / edW) * 100));
            box.style.width = pct.toFixed(1) + '%';
            box.style.maxWidth = '100%';
            box.dataset.w = Math.round(pct);
            return;
        }
        if (drag) {
            drag.ghost.style.left = (e.clientX - drag.dx) + 'px';
            drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
            return;
        }
        if (pressEl && Math.hypot(e.clientX - pressX, e.clientY - pressY) > 8) {
            clearTimeout(pressTimer);
            pressEl = null;
        }
    });

    document.addEventListener('pointerup', (e) => {
        clearTimeout(pressTimer);
        pressEl = null;
        if (resizing) { resizing = null; syncNote(); return; }
        if (drag) finishDrag(e.clientX, e.clientY);
    });

    document.addEventListener('contextmenu', (e) => {
        if (e.target.closest && e.target.closest('.note-img, .nt-grip')) e.preventDefault();
    });

    // Remove stray handles left by older versions of the editor.
    new MutationObserver(() => {
        document.querySelectorAll('.img-side-resize-handle').forEach(h => h.remove());
    }).observe(document.body, { childList: true, subtree: true });

    addTableColorControl();
})();
