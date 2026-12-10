(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.PdfProcessorUtils = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function formatFileSize(bytes) {
        const n = Number(bytes);
        if (Number.isNaN(n) || n <= 0) return '0 B';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
        return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }

    function estimatePagesFromText(text) {
        if (!text || typeof text !== 'string') return 1;
        const pageMatches = text.match(/\/Type\s*\/Page\b/g);
        if (pageMatches && pageMatches.length > 0) {
            return pageMatches.length;
        }
        const countMatch = text.match(/\/Count\s+(\d+)/);
        if (countMatch && countMatch[1]) {
            const count = parseInt(countMatch[1], 10);
            if (count > 0 && count < 10000) return count;
        }
        return 1;
    }

    function parsePageRanges(rangeStr, maxPages) {
        const raw = String(rangeStr || '').trim();
        if (!raw) return [];
        const limit = Number(maxPages) > 0 ? Number(maxPages) : Infinity;

        // Support both Arabic comma '،' and English comma ','
        const parts = raw.split(/[,،]+/).map(s => s.trim()).filter(Boolean);
        const set = new Set();

        for (const part of parts) {
            if (/^\d+$/.test(part)) {
                const p = parseInt(part, 10);
                if (p >= 1 && p <= limit) {
                    set.add(p);
                }
            } else if (/^\d+\s*-\s*\d+$/.test(part)) {
                const [startStr, endStr] = part.split('-').map(s => s.trim());
                let start = parseInt(startStr, 10);
                let end = parseInt(endStr, 10);
                if (start > end) {
                    const temp = start;
                    start = end;
                    end = temp;
                }
                for (let i = start; i <= end; i++) {
                    if (i >= 1 && i <= limit) {
                        set.add(i);
                    }
                }
            }
        }

        return Array.from(set).sort((a, b) => a - b);
    }

    function validatePageRangeInput(rangeStr, maxPages) {
        const pages = parsePageRanges(rangeStr, maxPages);
        const raw = String(rangeStr || '').trim();
        if (!raw) {
            return {
                isValid: false,
                pages: [],
                count: 0,
                error: 'أدخل نطاق الصفحات (مثال: 1-3 أو 2،4)'
            };
        }
        if (pages.length === 0) {
            return {
                isValid: false,
                pages: [],
                count: 0,
                error: maxPages > 0 ? `النطاق غير صالح أو يتجاوز ${maxPages} صفحة` : 'النطاق غير صالح'
            };
        }
        return {
            isValid: true,
            pages,
            count: pages.length,
            error: null
        };
    }

    function reorderArray(arr, fromIdx, toIdx) {
        if (!Array.isArray(arr)) return [];
        const copy = arr.slice();
        if (fromIdx < 0 || fromIdx >= copy.length || toIdx < 0 || toIdx >= copy.length || fromIdx === toIdx) {
            return copy;
        }
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        return copy;
    }

    function formatSummaryBadge(fileCount, totalPages, totalBytes) {
        const count = Math.max(0, parseInt(fileCount, 10) || 0);
        const pages = Math.max(0, parseInt(totalPages, 10) || 0);
        const bytes = Math.max(0, parseInt(totalBytes, 10) || 0);
        return {
            fileCountText: count === 1 ? 'ملف واحد' : count === 2 ? 'ملفان' : `${count} ملفات`,
            pageCountText: pages > 0 ? `~${pages} صفحة` : 'غير محدد',
            sizeText: formatFileSize(bytes),
            fullSummary: `${count} ملفات · ${pages > 0 ? `~${pages} صفحة` : ''} · ${formatFileSize(bytes)}`
        };
    }

    function generatePdfReportText(opType, details) {
        const d = details || {};
        const timestamp = new Date().toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });

        if (opType === 'merge') {
            const files = Array.isArray(d.files) ? d.files : [];
            const lines = files.map((f, i) => `${i + 1}) ${f.name} (${formatFileSize(f.size)} — ~${f.pages || 1} صفحة)`);
            return `[تقرير دمج PDF · ${timestamp}]\nتم تجهيز ${files.length} ملفات بنجاح:\n${lines.join('\n')}\nالحجم الإجمالي: ${formatFileSize(d.totalBytes || 0)} · الصفحات المقدرة: ~${d.totalPages || 0}`;
        }

        if (opType === 'split') {
            return `[تقرير استخراج صفحات PDF · ${timestamp}]\nالملف: ${d.fileName || 'غير محدد'}\nالنطاق المستخرج: [${d.range || ''}] (${d.selectedPagesCount || 0} صفحة من إجمالي ${d.totalPages || 1})\nالحجم: ${formatFileSize(d.fileSize || 0)}`;
        }

        if (opType === 'images') {
            const count = d.imageCount || 0;
            return `[تقرير تجميع صور PDF · ${timestamp}]\nتم تجميع ${count} صورة في وثيقة واحدة جاهزة للطباعة والتصدير كـ PDF.\nالحجم الإجمالي: ${formatFileSize(d.totalBytes || 0)}`;
        }

        return `[تقرير معالجات PDF · ${timestamp}]\n${d.customMessage || 'جاهز للعمل'}`;
    }

    return {
        formatFileSize,
        estimatePagesFromText,
        parsePageRanges,
        validatePageRangeInput,
        reorderArray,
        formatSummaryBadge,
        generatePdfReportText
    };
}));
