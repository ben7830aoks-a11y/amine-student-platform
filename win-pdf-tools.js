/**
 * win-pdf-tools.js
 * Enhanced PDF Processor for "منصة الطالب الذكية - بناء مشاريع"
 * Supports Merge, Inspect, Split, Images-to-PDF, Reordering, Page Summaries, and Notes/Tasks dispatch.
 */
(function () {
    'use strict';

    const U = () => window.PdfProcessorUtils;

    // Internal State
    let mergeFiles = []; // Array of { id, file, name, size, pages, included }
    let splitFile = null; // { file, name, size, pages }
    let splitSelectedPages = [];
    let imageFiles = []; // Array of { id, file, name, size, dataUrl, included }
    let lastMergedBlobUrl = null;
    let lastSplitBlobUrl = null;
    let lastImagesPdfBlobUrl = null;

    const $ = (id) => document.getElementById(id);

    function setStatus(msg, badgeType) {
        window.__lastPdfProcessorReport = msg;
        const box = $('pdfToolsStatusBox');
        if (box) {
            const timeStr = new Date().toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });
            box.innerHTML = `
                <div class="pdf-status-head">
                    <span class="pdf-status-icon">⚡</span>
                    <span class="pdf-status-title">تقرير العمليات</span>
                    <span class="pdf-status-badge ${badgeType || ''}">${timeStr}</span>
                </div>
                <div class="pdf-status-body">${escapeHtml(msg).replace(/\n/g, '<br>')}</div>
            `;
        }
        const ovStats = $('pdfOverviewStats');
        if (ovStats) {
            const totalActiveFiles = mergeFiles.length + (splitFile ? 1 : 0) + imageFiles.length;
            ovStats.textContent = `📁 ${totalActiveFiles} ملفات نشطة`;
        }
    }

    function escapeHtml(str) {
        return String(str || '').replace(/[&<>"']/g, (s) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[s]));
    }

    function toast(msg, isErr) {
        if (typeof showToast === 'function') {
            showToast(msg, !!isErr);
        }
    }

    /* ==================== 1. Merge & Inspect PDFs ==================== */

    async function inspectPdfFile(file) {
        let pages = 1;
        // Try PDFLib first if available
        if (window.PDFLib && window.PDFLib.PDFDocument) {
            try {
                const arrayBuf = await file.arrayBuffer();
                const doc = await window.PDFLib.PDFDocument.load(arrayBuf, { ignoreEncryption: true });
                pages = doc.getPageCount() || 1;
                return pages;
            } catch (_) {}
        }
        // Fallback to text scan
        try {
            const text = await file.text();
            if (U()) pages = U().estimatePagesFromText(text);
        } catch (_) {}
        return pages;
    }

    async function addMergeFiles(fileList) {
        const files = Array.from(fileList || []).filter(f => f.name && f.name.toLowerCase().endsWith('.pdf'));
        if (!files.length) return;

        for (const f of files) {
            const pages = await inspectPdfFile(f);
            mergeFiles.push({
                id: 'm_' + Math.random().toString(36).slice(2, 9),
                file: f,
                name: f.name,
                size: f.size,
                pages,
                included: true
            });
        }
        renderMergeFilesList();
        updateMergeSummary();
    }

    function renderMergeFilesList() {
        const listEl = $('pdfMergeFileList');
        const badgeEl = $('pdfMergeBadge');
        if (badgeEl) {
            badgeEl.textContent = `${mergeFiles.length} ملفات`;
            badgeEl.classList.toggle('active', mergeFiles.length > 0);
        }

        if (!listEl) return;
        if (!mergeFiles.length) {
            listEl.innerHTML = '';
            listEl.classList.add('hidden');
            return;
        }

        listEl.classList.remove('hidden');
        listEl.innerHTML = '';

        mergeFiles.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = `pdf-item-row ${item.included ? '' : 'is-excluded'}`;

            const sizeStr = U() ? U().formatFileSize(item.size) : `${(item.size / 1024).toFixed(1)} KB`;

            row.innerHTML = `
                <div class="pdf-item-start">
                    <span class="pdf-item-idx">${idx + 1}</span>
                    <input type="checkbox" class="pdf-item-chk" ${item.included ? 'checked' : ''} title="تضمين في الدمج">
                    <span class="pdf-item-icon">📄</span>
                    <div class="pdf-item-meta">
                        <span class="pdf-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
                        <div class="pdf-item-chips">
                            <span class="pdf-compact-chip">${sizeStr}</span>
                            <span class="pdf-compact-chip">~${item.pages} صفحة</span>
                        </div>
                    </div>
                </div>
                <div class="pdf-item-actions">
                    <button type="button" class="pdf-icon-action-btn pdf-btn-up" title="تحريك لأعلى" ${idx === 0 ? 'disabled' : ''}>▲</button>
                    <button type="button" class="pdf-icon-action-btn pdf-btn-down" title="تحريك لأسفل" ${idx === mergeFiles.length - 1 ? 'disabled' : ''}>▼</button>
                    <button type="button" class="pdf-icon-action-btn pdf-btn-del" title="إزالة الملف">✕</button>
                </div>
            `;

            // Wire events
            const chk = row.querySelector('.pdf-item-chk');
            if (chk) {
                chk.onchange = () => {
                    item.included = chk.checked;
                    row.classList.toggle('is-excluded', !item.included);
                    updateMergeSummary();
                };
            }

            const btnUp = row.querySelector('.pdf-btn-up');
            if (btnUp) {
                btnUp.onclick = () => {
                    if (idx > 0) {
                        if (U()) mergeFiles = U().reorderArray(mergeFiles, idx, idx - 1);
                        else {
                            const [m] = mergeFiles.splice(idx, 1);
                            mergeFiles.splice(idx - 1, 0, m);
                        }
                        renderMergeFilesList();
                        updateMergeSummary();
                    }
                };
            }

            const btnDown = row.querySelector('.pdf-btn-down');
            if (btnDown) {
                btnDown.onclick = () => {
                    if (idx < mergeFiles.length - 1) {
                        if (U()) mergeFiles = U().reorderArray(mergeFiles, idx, idx + 1);
                        else {
                            const [m] = mergeFiles.splice(idx, 1);
                            mergeFiles.splice(idx + 1, 0, m);
                        }
                        renderMergeFilesList();
                        updateMergeSummary();
                    }
                };
            }

            const btnDel = row.querySelector('.pdf-btn-del');
            if (btnDel) {
                btnDel.onclick = () => {
                    mergeFiles.splice(idx, 1);
                    renderMergeFilesList();
                    updateMergeSummary();
                };
            }

            listEl.appendChild(row);
        });
    }

    function updateMergeSummary() {
        const sumBar = $('pdfMergeSummaryBar');
        const countBadge = $('pdfMergeCountChip');
        const pagesBadge = $('pdfMergePagesChip');
        const sizeBadge = $('pdfMergeSizeChip');

        const included = mergeFiles.filter(f => f.included);
        if (!included.length) {
            if (sumBar) sumBar.classList.add('hidden');
            return;
        }

        const totalPages = included.reduce((acc, f) => acc + (f.pages || 1), 0);
        const totalBytes = included.reduce((acc, f) => acc + (f.size || 0), 0);
        const sizeStr = U() ? U().formatFileSize(totalBytes) : `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;

        if (sumBar) sumBar.classList.remove('hidden');
        if (countBadge) countBadge.textContent = `${included.length} ملفات محددة`;
        if (pagesBadge) pagesBadge.textContent = `~${totalPages} صفحة إجمالية`;
        if (sizeBadge) sizeBadge.textContent = sizeStr;
    }

    window.inspectSelectedPdfs = async function () {
        const input = $('pdfMergeFilesInput');
        if (input && input.files && input.files.length) {
            await addMergeFiles(input.files);
            input.value = ''; // Reset file input so picking same file again triggers change
        }

        const activeFiles = mergeFiles.filter(f => f.included);
        if (!activeFiles.length) {
            setStatus('يرجى اختيار ملف PDF واحد أو أكثر أولاً عبر الزر أو بالسحب.', 'warn');
            toast('اختر ملفات PDF أولاً', true);
            return;
        }

        const totalPages = activeFiles.reduce((acc, f) => acc + (f.pages || 1), 0);
        const totalBytes = activeFiles.reduce((acc, f) => acc + (f.size || 0), 0);

        // Client-side real PDF merge if PDFLib is available
        let mergedSuccessfully = false;
        if (window.PDFLib && window.PDFLib.PDFDocument) {
            try {
                const mergedDoc = await window.PDFLib.PDFDocument.create();
                for (const item of activeFiles) {
                    const bytes = await item.file.arrayBuffer();
                    const srcDoc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
                    const copiedPages = await mergedDoc.copyPages(srcDoc, srcDoc.getPageIndices());
                    copiedPages.forEach(p => mergedDoc.addPage(p));
                }
                const mergedBytes = await mergedDoc.save();
                const blob = new Blob([mergedBytes], { type: 'application/pdf' });
                if (lastMergedBlobUrl) URL.revokeObjectURL(lastMergedBlobUrl);
                lastMergedBlobUrl = URL.createObjectURL(blob);
                mergedSuccessfully = true;

                const dlBtn = $('pdfDownloadMergedBtn');
                if (dlBtn) {
                    dlBtn.classList.remove('hidden');
                    dlBtn.onclick = () => {
                        const a = document.createElement('a');
                        a.href = lastMergedBlobUrl;
                        a.download = `دمج_${activeFiles.length}_ملفات_${Date.now().toString(36)}.pdf`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        toast('بدأ تحميل ملف PDF المدمج 📥');
                    };
                }
            } catch (err) {
                console.warn('PDFLib merge failed, falling back to inspection report', err);
            }
        }

        const report = U()
            ? U().generatePdfReportText('merge', { files: activeFiles, totalBytes, totalPages })
            : `تم تجهيز ${activeFiles.length} ملفات PDF (${(totalBytes / 1024).toFixed(1)} KB — ~${totalPages} صفحة).`;

        setStatus(report + (mergedSuccessfully ? '\n✨ تم دمج المستندات فعلياً! يمكنك تحميل المستند المدمج الآن.' : ''), 'success');
        toast('تم فحص وتجهيز الملفات بنجاح ✅');
    };

    window.clearMergeFiles = function () {
        mergeFiles = [];
        renderMergeFilesList();
        updateMergeSummary();
        const dlBtn = $('pdfDownloadMergedBtn');
        if (dlBtn) dlBtn.classList.add('hidden');
        if (lastMergedBlobUrl) {
            URL.revokeObjectURL(lastMergedBlobUrl);
            lastMergedBlobUrl = null;
        }
        setStatus('تم مسح قائمة ملفات الدمج.');
    };

    /* ==================== 2. Split / Extract Page Ranges ==================== */

    async function handleSplitFile(file) {
        if (!file) return;
        const pages = await inspectPdfFile(file);
        splitFile = {
            file,
            name: file.name,
            size: file.size,
            pages
        };

        const badgeEl = $('pdfSplitBadge');
        if (badgeEl) {
            badgeEl.textContent = `${pages} صفحة`;
            badgeEl.classList.add('active');
        }

        const infoEl = $('pdfSplitFileInfo');
        if (infoEl) {
            const sizeStr = U() ? U().formatFileSize(file.size) : `${(file.size / 1024).toFixed(1)} KB`;
            infoEl.innerHTML = `
                <div class="pdf-file-chip-card">
                    <span class="pdf-chip-icon">📄</span>
                    <div class="pdf-chip-text">
                        <strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong>
                        <span>${sizeStr} · ${pages} صفحة إجمالية</span>
                    </div>
                </div>
            `;
            infoEl.classList.remove('hidden');
        }

        const rangeInput = $('pdfPageRangeInput');
        if (rangeInput && !rangeInput.value) {
            rangeInput.value = pages >= 3 ? '1-3' : '1';
        }
        updateSplitPreviewCount();
    }

    function updateSplitPreviewCount() {
        const rangeInput = $('pdfPageRangeInput');
        const badge = $('pdfSplitSelectionBadge');
        if (!badge || !rangeInput) return;

        const max = splitFile ? splitFile.pages : 999;
        const val = rangeInput.value.trim();
        if (!val) {
            badge.textContent = 'لم تحدد نطاقاً بعد';
            badge.className = 'pdf-compact-chip';
            return;
        }

        if (U()) {
            const res = U().validatePageRangeInput(val, max);
            if (res.isValid) {
                splitSelectedPages = res.pages;
                badge.textContent = `محدد: ${res.count} صفحة (${res.pages.join(', ')})`;
                badge.className = 'pdf-compact-chip is-valid';
            } else {
                splitSelectedPages = [];
                badge.textContent = res.error || 'نطاق غير صالح';
                badge.className = 'pdf-compact-chip is-invalid';
            }
        }
    }

    window.setSplitRangePreset = function (preset) {
        const rangeInput = $('pdfPageRangeInput');
        if (!rangeInput) return;
        const total = splitFile ? splitFile.pages : 5;

        if (preset === 'p1') rangeInput.value = '1';
        else if (preset === 'p1-3') rangeInput.value = `1-${Math.min(3, total)}`;
        else if (preset === 'p1-5') rangeInput.value = `1-${Math.min(5, total)}`;
        else if (preset === 'half') rangeInput.value = `1-${Math.max(1, Math.floor(total / 2))}`;
        else if (preset === 'all') rangeInput.value = `1-${total}`;

        updateSplitPreviewCount();
    };

    window.preparePdfSplitRange = async function () {
        const fileInput = $('pdfSplitFileInput');
        const rangeInput = $('pdfPageRangeInput');
        const file = splitFile ? splitFile.file : (fileInput && fileInput.files && fileInput.files[0]);
        const range = String(rangeInput && rangeInput.value ? rangeInput.value : '').trim();

        if (!file) {
            setStatus('اختر ملف PDF المراد تحديد صفحاته أولاً.', 'warn');
            toast('اختر ملف PDF أولاً', true);
            return;
        }
        if (!range) {
            setStatus('أدخل نطاق الصفحات (مثال: 1-3 أو 2،5).', 'warn');
            toast('أدخل نطاق الصفحات المطلوب', true);
            return;
        }

        if (!splitFile) {
            await handleSplitFile(file);
        }

        const maxPages = splitFile ? splitFile.pages : 1;
        const validation = U() ? U().validatePageRangeInput(range, maxPages) : { isValid: true, pages: [1], count: 1 };
        if (!validation.isValid) {
            setStatus(validation.error || 'نطاق الصفحات غير صالح.', 'warn');
            toast(validation.error || 'نطاق الصفحات غير صالح', true);
            return;
        }

        let splitSuccessfully = false;
        if (window.PDFLib && window.PDFLib.PDFDocument) {
            try {
                const srcDoc = await window.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
                const splitDoc = await window.PDFLib.PDFDocument.create();
                const totalDocPages = srcDoc.getPageCount();
                const indicesToExtract = validation.pages
                    .map(p => p - 1)
                    .filter(i => i >= 0 && i < totalDocPages);

                if (indicesToExtract.length > 0) {
                    const copiedPages = await splitDoc.copyPages(srcDoc, indicesToExtract);
                    copiedPages.forEach(p => splitDoc.addPage(p));
                    const splitBytes = await splitDoc.save();
                    const blob = new Blob([splitBytes], { type: 'application/pdf' });
                    if (lastSplitBlobUrl) URL.revokeObjectURL(lastSplitBlobUrl);
                    lastSplitBlobUrl = URL.createObjectURL(blob);
                    splitSuccessfully = true;

                    const dlBtn = $('pdfDownloadSplitBtn');
                    if (dlBtn) {
                        dlBtn.classList.remove('hidden');
                        dlBtn.onclick = () => {
                            const a = document.createElement('a');
                            a.href = lastSplitBlobUrl;
                            a.download = `صفحات_${range.replace(/[^\w-]/g, '_')}_${file.name}`;
                            document.body.appendChild(a);
                            a.click();
                            a.remove();
                            toast('بدأ تحميل الصفحات المستخرجة 📥');
                        };
                    }
                }
            } catch (err) {
                console.warn('PDFLib split failed', err);
            }
        }

        const report = U()
            ? U().generatePdfReportText('split', {
                fileName: file.name,
                range,
                selectedPagesCount: validation.count,
                totalPages: maxPages,
                fileSize: file.size
            })
            : `تم استخراج الصفحات [${range}] من الملف: ${file.name}.`;

        setStatus(report + (splitSuccessfully ? '\n✨ تم استخراج الصفحات فعلياً! يمكنك تحميل الملف المستخرج الآن.' : ''), 'success');
        toast(`تم تحديد ${validation.count} صفحات بنجاح ✅`);
    };

    /* ==================== 3. Convert Images to PDF / Sheet ==================== */

    async function addImageFiles(fileList) {
        const files = Array.from(fileList || []).filter(f => f.type && f.type.startsWith('image/'));
        if (!files.length) return;

        for (const file of files) {
            const dataUrl = await new Promise((resolve) => {
                const r = new FileReader();
                r.onload = () => resolve(r.result);
                r.onerror = () => resolve('');
                r.readAsDataURL(file);
            });
            if (dataUrl) {
                imageFiles.push({
                    id: 'img_' + Math.random().toString(36).slice(2, 9),
                    file,
                    name: file.name,
                    size: file.size,
                    dataUrl,
                    included: true
                });
            }
        }
        renderImagesList();
    }

    function renderImagesList() {
        const listEl = $('pdfImagesThumbList');
        const badgeEl = $('pdfImagesBadge');
        const wrapEl = $('pdfImagesThumbWrap');
        const sumChip = $('pdfImagesSummaryChip');

        if (badgeEl) {
            badgeEl.textContent = `${imageFiles.length} صور`;
            badgeEl.classList.toggle('active', imageFiles.length > 0);
        }

        if (!listEl) return;
        if (!imageFiles.length) {
            listEl.innerHTML = '';
            if (wrapEl) wrapEl.classList.add('hidden');
            return;
        }

        if (wrapEl) wrapEl.classList.remove('hidden');
        const totalBytes = imageFiles.reduce((acc, f) => acc + (f.size || 0), 0);
        const sizeStr = U() ? U().formatFileSize(totalBytes) : `${(totalBytes / 1024).toFixed(1)} KB`;
        if (sumChip) sumChip.textContent = `${imageFiles.length} صور محددة · ${sizeStr}`;

        listEl.innerHTML = '';
        imageFiles.forEach((item, idx) => {
            const card = document.createElement('div');
            card.className = 'pdf-thumb-card';
            card.innerHTML = `
                <div class="pdf-thumb-box">
                    <img src="${item.dataUrl}" alt="${escapeHtml(item.name)}">
                    <span class="pdf-thumb-badge">${idx + 1}</span>
                </div>
                <div class="pdf-thumb-meta" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
                <div class="pdf-thumb-actions">
                    <button type="button" class="pdf-icon-action-btn pdf-btn-left" title="تحريك للخلف" ${idx === 0 ? 'disabled' : ''}>←</button>
                    <button type="button" class="pdf-icon-action-btn pdf-btn-del" title="إزالة الصورة">✕</button>
                    <button type="button" class="pdf-icon-action-btn pdf-btn-right" title="تحريك للأمام" ${idx === imageFiles.length - 1 ? 'disabled' : ''}>→</button>
                </div>
            `;

            const btnLeft = card.querySelector('.pdf-btn-left');
            if (btnLeft) {
                btnLeft.onclick = () => {
                    if (idx > 0) {
                        if (U()) imageFiles = U().reorderArray(imageFiles, idx, idx - 1);
                        else {
                            const [m] = imageFiles.splice(idx, 1);
                            imageFiles.splice(idx - 1, 0, m);
                        }
                        renderImagesList();
                    }
                };
            }

            const btnRight = card.querySelector('.pdf-btn-right');
            if (btnRight) {
                btnRight.onclick = () => {
                    if (idx < imageFiles.length - 1) {
                        if (U()) imageFiles = U().reorderArray(imageFiles, idx, idx + 1);
                        else {
                            const [m] = imageFiles.splice(idx, 1);
                            imageFiles.splice(idx + 1, 0, m);
                        }
                        renderImagesList();
                    }
                };
            }

            const btnDel = card.querySelector('.pdf-btn-del');
            if (btnDel) {
                btnDel.onclick = () => {
                    imageFiles.splice(idx, 1);
                    renderImagesList();
                };
            }

            listEl.appendChild(card);
        });
    }

    window.buildPrintableImagesPdfView = async function () {
        const input = $('pdfImagesToSheetInput');
        if (input && input.files && input.files.length) {
            await addImageFiles(input.files);
            input.value = '';
        }

        const valid = imageFiles.filter(i => i.dataUrl);
        if (!valid.length) {
            setStatus('اختر صورة واحدة أو أكثر أولاً عبر الزر أو بالسحب.', 'warn');
            toast('اختر صوراً أولاً', true);
            return;
        }

        // Generate printable preview page (compatible with existing behaviour)
        const printWin = window.open('', '_blank');
        const imgsHtml = valid.map(item => `
            <div style="page-break-inside:avoid; margin-bottom:20px; text-align:center;">
                <img src="${item.dataUrl}" style="max-width:100%; max-height:85vh; border:1px solid #cbd5e1; border-radius:8px; box-shadow:0 2px 8px rgba(0,0,0,0.06);">
                <div style="font-size:12.5px; color:#475569; margin-top:8px; font-weight:bold;">${escapeHtml(item.name)}</div>
            </div>
        `).join('');

        if (printWin) {
            printWin.document.write(`
                <!DOCTYPE html>
                <html lang="ar" dir="rtl">
                <head>
                    <meta charset="UTF-8">
                    <title>معالجات PDF - طباعة الصور</title>
                    <style>
                        body { font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; padding: 24px; background: #fff; }
                        h3 { color: #0f172a; border-bottom: 2px solid #2563eb; padding-bottom: 8px; margin-bottom: 20px; }
                        @media print { .no-print { display: none; } body { padding: 0; } }
                    </style>
                </head>
                <body>
                    <div class="no-print" style="margin-bottom:16px; padding:10px 14px; background:#eff6ff; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
                        <span style="color:#1d4ed8; font-weight:bold;">📄 صفحة جاهزة للحفظ كـ PDF عبر خيار الطباعة</span>
                        <button onclick="window.print()" style="background:#2563eb; color:#fff; border:none; padding:8px 16px; border-radius:6px; cursor:pointer; font-weight:bold;">🖨️ طباعة الآن</button>
                    </div>
                    <h3>🖼️ صور المشروع المستخرجة (${valid.length} صور)</h3>
                    ${imgsHtml}
                    <script>window.onload = function() { setTimeout(function(){ window.print(); }, 300); };</script>
                </body>
                </html>
            `);
            printWin.document.close();
        }

        // Also prepare direct downloadable PDF if PDFLib is available
        prepareImagesPdfDownload(valid);

        const totalBytes = valid.reduce((acc, f) => acc + (f.size || 0), 0);
        const report = U()
            ? U().generatePdfReportText('images', { imageCount: valid.length, totalBytes })
            : `تم تجهيز ${valid.length} صورة للطباعة وتصدير PDF.`;

        setStatus(report + (printWin ? '\n🖨️ تم فتح نافذة الطباعة التلقائية للحفظ كـ PDF.' : '\nيرجى السماح بالنوافذ المنبثقة لفتح صفحة الحفظ.'), 'success');
        toast(`تم تجهيز ${valid.length} صورة للطباعة ✅`);
    };

    async function prepareImagesPdfDownload(items) {
        if (!window.PDFLib || !window.PDFLib.PDFDocument) return;
        try {
            const pdfDoc = await window.PDFLib.PDFDocument.create();
            for (const item of items) {
                let img;
                const bytes = await item.file.arrayBuffer();
                if (item.file.type === 'image/png') {
                    img = await pdfDoc.embedPng(bytes);
                } else {
                    img = await pdfDoc.embedJpg(bytes);
                }
                const page = pdfDoc.addPage([595.28, 841.89]); // A4
                const { width, height } = img.scaleToFit(535.28, 781.89);
                page.drawImage(img, {
                    x: (595.28 - width) / 2,
                    y: (841.89 - height) / 2,
                    width,
                    height
                });
            }
            const pdfBytes = await pdfDoc.save();
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });
            if (lastImagesPdfBlobUrl) URL.revokeObjectURL(lastImagesPdfBlobUrl);
            lastImagesPdfBlobUrl = URL.createObjectURL(blob);

            const dlBtn = $('pdfDownloadImagesPdfBtn');
            if (dlBtn) {
                dlBtn.classList.remove('hidden');
                dlBtn.onclick = () => {
                    const a = document.createElement('a');
                    a.href = lastImagesPdfBlobUrl;
                    a.download = `صور_مشروع_${Date.now().toString(36)}.pdf`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    toast('بدأ تحميل ملف PDF المباشر 📥');
                };
            }
        } catch (err) {
            console.warn('PDFLib image embed failed', err);
        }
    }

    /* ==================== 4. Post Actions: Notes & Workshop ==================== */

    window.sendPdfSummaryToNote = function () {
        const editor = $('wordRichEditor');
        const report = window.__lastPdfProcessorReport || 'لا يوجد تقرير متاح بعد.';
        if (editor) {
            const wrap = document.createElement('div');
            wrap.className = 'pdf-exported-note-block';
            wrap.style.cssText = 'padding:12px 14px; margin:10px 0; border:1px solid #bfdbfe; border-radius:10px; background:#eff6ff; font-size:13.5px; line-height:1.7; color:#1e293b;';
            wrap.innerHTML = `<strong>📄 تقرير معالجة PDF:</strong><br>${escapeHtml(report).replace(/\n/g, '<br>')}`;
            editor.appendChild(wrap);
            if (typeof updateCurrentNoteContent === 'function') updateCurrentNoteContent();
            toast('تم إدراج تقرير PDF في دفتر الملاحظات 📝');
        } else {
            toast('افتح دفتر الملاحظات لإدراج التقرير', true);
        }
    };

    window.sendPdfSummaryToWorkshop = function () {
        const taskInput = $('taskInput');
        const report = window.__lastPdfProcessorReport || 'معالجة ملفات PDF';
        const titleLine = report.split('\n')[0].replace(/^\[|\]$/g, '').slice(0, 80);
        if (taskInput && typeof addTask === 'function') {
            taskInput.value = `مهمة PDF: ${titleLine}`;
            addTask();
            toast('تمت إضافة المهمة إلى ورشة العمل 🛠️');
        } else {
            toast('تعذر إضافة المهمة تلقائياً', true);
        }
    };

    window.copyPdfSummaryReport = function () {
        const text = window.__lastPdfProcessorReport || '';
        if (!text) {
            toast('لا يوجد تقرير لنسخه', true);
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                toast('تم نسخ تقرير PDF إلى الحافظة 📋');
            }).catch(() => {
                toast('تعذر النسخ', true);
            });
        }
    };

    window.resetAllPdfTools = function () {
        mergeFiles = [];
        splitFile = null;
        splitSelectedPages = [];
        imageFiles = [];
        if (lastMergedBlobUrl) URL.revokeObjectURL(lastMergedBlobUrl);
        if (lastSplitBlobUrl) URL.revokeObjectURL(lastSplitBlobUrl);
        if (lastImagesPdfBlobUrl) URL.revokeObjectURL(lastImagesPdfBlobUrl);
        lastMergedBlobUrl = null;
        lastSplitBlobUrl = null;
        lastImagesPdfBlobUrl = null;

        renderMergeFilesList();
        updateMergeSummary();
        renderImagesList();

        const splitInfo = $('pdfSplitFileInfo');
        if (splitInfo) {
            splitInfo.innerHTML = '';
            splitInfo.classList.add('hidden');
        }
        const splitBadge = $('pdfSplitBadge');
        if (splitBadge) {
            splitBadge.textContent = 'لم يُحدد ملف';
            splitBadge.classList.remove('active');
        }
        const rangeInp = $('pdfPageRangeInput');
        if (rangeInp) rangeInp.value = '';
        const rangeBadge = $('pdfSplitSelectionBadge');
        if (rangeBadge) {
            rangeBadge.textContent = 'نطاق الصفحات';
            rangeBadge.className = 'pdf-compact-chip';
        }

        ['pdfDownloadMergedBtn', 'pdfDownloadSplitBtn', 'pdfDownloadImagesPdfBtn'].forEach(id => {
            const btn = $(id);
            if (btn) btn.classList.add('hidden');
        });

        setStatus('تمت إعادة تعيين معالجات PDF بنجاح.');
        toast('تم تفريغ معالجات PDF 🔄');
    };

    /* ==================== 5. Drag & Drop and Event Binding ==================== */

    function bindDropzone(dropzoneId, inputId, onFiles) {
        const dz = $(dropzoneId);
        const inp = $(inputId);
        if (!dz || !inp) return;

        dz.onclick = () => inp.click();

        inp.onchange = (e) => {
            if (e.target.files && e.target.files.length) {
                onFiles(e.target.files);
            }
        };

        ['dragenter', 'dragover'].forEach(evName => {
            dz.addEventListener(evName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                dz.classList.add('is-dragover');
            });
        });

        ['dragleave', 'drop'].forEach(evName => {
            dz.addEventListener(evName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                dz.classList.remove('is-dragover');
            });
        });

        dz.addEventListener('drop', (e) => {
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
                onFiles(e.dataTransfer.files);
            }
        });
    }

    function initPdfToolsUi() {
        bindDropzone('pdfMergeDropzone', 'pdfMergeFilesInput', addMergeFiles);
        bindDropzone('pdfSplitDropzone', 'pdfSplitFileInput', (files) => {
            if (files && files[0]) handleSplitFile(files[0]);
        });
        bindDropzone('pdfImagesDropzone', 'pdfImagesToSheetInput', addImageFiles);

        const rangeInp = $('pdfPageRangeInput');
        if (rangeInp) {
            rangeInp.addEventListener('input', updateSplitPreviewCount);
        }

        renderMergeFilesList();
        renderImagesList();
        setStatus('جاهز لمعالجة ملفات PDF. اختر أداة من البطاقات أعلاه.');
    }

    // Expose API for external scripts & testing
    window.PdfTools = {
        addMergeFiles,
        handleSplitFile,
        addImageFiles,
        inspectSelectedPdfs: window.inspectSelectedPdfs,
        preparePdfSplitRange: window.preparePdfSplitRange,
        buildPrintableImagesPdfView: window.buildPrintableImagesPdfView,
        sendPdfSummaryToNote: window.sendPdfSummaryToNote,
        sendPdfSummaryToWorkshop: window.sendPdfSummaryToWorkshop,
        resetAllPdfTools: window.resetAllPdfTools
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPdfToolsUi);
    } else {
        initPdfToolsUi();
    }
})();
