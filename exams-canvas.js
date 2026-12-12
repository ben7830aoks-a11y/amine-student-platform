/* ==========================================================================
   exams-canvas.js
   High-resolution HTML5 Canvas overlay engine for student exam paper grading.
   Renders official teacher grading stamps, mistake highlights, and corrections.
   ========================================================================== */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ExamsCanvasAnnotator = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            if (!src) return reject(new Error('Empty image source'));
            const loadWithSrc = (finalSrc) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error('Failed to load image for annotation'));
                img.src = finalSrc;
            };
            if (typeof window !== 'undefined' && window.ImageServer && typeof window.ImageServer.fetchAuthorizedBlobUrl === 'function') {
                window.ImageServer.fetchAuthorizedBlobUrl(src)
                    .then((resolvedSrc) => loadWithSrc(resolvedSrc || src))
                    .catch(reject);
            } else {
                loadWithSrc(src);
            }
        });
    }

    function drawTeacherStamp(ctx, opts) {
        const { width, height, grade, maxGrade, teacherId, teacherName, dateStr } = opts;
        ctx.save();

        // Stamp dimensions scaled to canvas size
        const scale = Math.max(0.7, Math.min(2.0, width / 1000));
        const stampW = 260 * scale;
        const stampH = 115 * scale;
        const marginX = 24 * scale;
        const marginY = 24 * scale;

        // Position in top right corner (RTL preferred)
        const x = width - stampW - marginX;
        const y = marginY;

        // Slight natural rotation (-3 degrees)
        ctx.translate(x + stampW / 2, y + stampH / 2);
        ctx.rotate(-3 * Math.PI / 180);
        ctx.translate(-(x + stampW / 2), -(y + stampH / 2));

        // Background card with subtle drop shadow
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = '#dc2626'; // Red teacher ink
        ctx.lineWidth = 3.5 * scale;
        ctx.shadowColor = 'rgba(220, 38, 38, 0.25)';
        ctx.shadowBlur = 10 * scale;
        ctx.shadowOffsetX = 2 * scale;
        ctx.shadowOffsetY = 3 * scale;

        // Rounded box
        const radius = 12 * scale;
        ctx.beginPath();
        ctx.roundRect(x, y, stampW, stampH, radius);
        ctx.fill();
        ctx.stroke();

        // Inner dashed border
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
        ctx.lineWidth = 1.5 * scale;
        ctx.setLineDash([5 * scale, 3 * scale]);
        ctx.beginPath();
        ctx.roundRect(x + 5 * scale, y + 5 * scale, stampW - 10 * scale, stampH - 10 * scale, radius - 2 * scale);
        ctx.stroke();
        ctx.setLineDash([]);

        // Header text
        ctx.fillStyle = '#b91c1c';
        ctx.font = `bold ${Math.round(11 * scale)}px "Tajawal", "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('مرساة طالب • تصحيح أكاديمي', x + stampW / 2, y + 22 * scale);

        // Grade Score
        const displayGrade = grade != null ? grade : '—';
        ctx.fillStyle = '#dc2626';
        ctx.font = `900 ${Math.round(34 * scale)}px "Tajawal", "Segoe UI", Arial, sans-serif`;
        ctx.fillText(`${displayGrade} / ${maxGrade || 20}`, x + stampW / 2, y + 62 * scale);

        // Teacher signature / ID
        ctx.fillStyle = '#1e293b';
        ctx.font = `600 ${Math.round(11 * scale)}px "Tajawal", "Segoe UI", Arial, sans-serif`;
        const tLabel = teacherId ? `الأستاذ: ${teacherName || ''} (${teacherId})` : 'مصحح معتمد';
        ctx.fillText(tLabel, x + stampW / 2, y + 84 * scale);

        // Date
        ctx.fillStyle = '#64748b';
        ctx.font = `${Math.round(9.5 * scale)}px sans-serif`;
        ctx.fillText(dateStr || new Date().toLocaleDateString('ar-DZ'), x + stampW / 2, y + 102 * scale);

        ctx.restore();
    }

    function drawAnnotationBoxes(ctx, annotations, mistakes, width, height) {
        const scale = Math.max(0.7, Math.min(2.0, width / 1000));
        ctx.save();

        // Merge annotations with mistake boxes
        const items = [];
        if (Array.isArray(annotations)) {
            annotations.forEach(a => {
                if (a && a.box_2d && Array.isArray(a.box_2d) && a.box_2d.length === 4) {
                    items.push({
                        type: a.type || 'wrong',
                        box: a.box_2d,
                        label: a.label || '',
                        comment: a.comment || ''
                    });
                }
            });
        }

        if (Array.isArray(mistakes)) {
            mistakes.forEach((m, idx) => {
                if (m && m.box_2d && Array.isArray(m.box_2d) && m.box_2d.length === 4) {
                    const penaltyText = m.penalty ? ` (-${m.penalty})` : '';
                    items.push({
                        type: 'wrong',
                        box: m.box_2d,
                        label: `❌ ${m.title || 'خطأ'}${penaltyText}`,
                        comment: m.correction || m.mistake || ''
                    });
                }
            });
        }

        // Deduplicate or render each
        items.forEach((item, i) => {
            const [ymin, xmin, ymax, xmax] = item.box;
            const px = Math.max(4, (xmin / 1000) * width);
            const py = Math.max(4, (ymin / 1000) * height);
            const pw = Math.min(width - px - 4, Math.max(60 * scale, ((xmax - xmin) / 1000) * width));
            const ph = Math.min(height - py - 4, Math.max(36 * scale, ((ymax - ymin) / 1000) * height));

            const isWrong = item.type === 'wrong';
            const isCheck = item.type === 'check';

            const strokeColor = isWrong ? '#dc2626' : (isCheck ? '#16a34a' : '#d97706');
            const fillColor = isWrong ? 'rgba(239, 68, 68, 0.16)' : (isCheck ? 'rgba(34, 197, 94, 0.12)' : 'rgba(245, 158, 11, 0.14)');

            // Highlight box
            ctx.fillStyle = fillColor;
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = 2.5 * scale;
            if (isWrong) {
                ctx.setLineDash([6 * scale, 3 * scale]);
            } else {
                ctx.setLineDash([]);
            }

            ctx.beginPath();
            ctx.roundRect(px, py, pw, ph, 8 * scale);
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);

            // Callout pill on top of the box
            const labelText = item.label || (isWrong ? '❌ خطأ هنا' : (isCheck ? '✅ صحيح' : '⚠️ تنبيه'));
            ctx.font = `bold ${Math.round(11 * scale)}px "Tajawal", "Segoe UI", Arial, sans-serif`;
            const textWidth = ctx.measureText(labelText).width;
            const pillW = textWidth + 16 * scale;
            const pillH = 22 * scale;
            const pillX = Math.max(4, Math.min(width - pillW - 4, px + pw - pillW));
            const pillY = Math.max(4, py - pillH - 4);

            ctx.fillStyle = strokeColor;
            ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
            ctx.shadowBlur = 4 * scale;
            ctx.shadowOffsetY = 2 * scale;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY, pillW, pillH, 6 * scale);
            ctx.fill();

            ctx.shadowColor = 'transparent';
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.fillText(labelText, pillX + pillW / 2, pillY + 15 * scale);
        });

        ctx.restore();
    }

    function drawFooterWatermark(ctx, width, height, opts) {
        const scale = Math.max(0.7, Math.min(2.0, width / 1000));
        ctx.save();
        const bannerH = 28 * scale;
        const bannerY = height - bannerH;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(0, bannerY, width, bannerH);

        ctx.fillStyle = '#f8fafc';
        ctx.font = `600 ${Math.round(10.5 * scale)}px "Tajawal", "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'right';
        const teacherText = opts.teacherId ? `الأستاذ المصحح: ${opts.teacherName || ''} (${opts.teacherId})` : 'التصحيح المعتمد';
        ctx.fillText(`👑 ${teacherText} | مرساة طالب`, width - 16 * scale, bannerY + 18 * scale);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `${Math.round(9.5 * scale)}px sans-serif`;
        ctx.fillText(`تاريخ الاعتماد: ${opts.dateStr || new Date().toLocaleString('ar-DZ')}`, 16 * scale, bannerY + 18 * scale);

        ctx.restore();
    }

    async function renderAnnotatedPaperImage(baseImageSrc, gradingData, options = {}) {
        const img = await loadImage(baseImageSrc);
        const naturalW = img.naturalWidth || img.width || 1200;
        const naturalH = img.naturalHeight || img.height || 1600;

        // Maintain high resolution without exploding memory (clamp max dimension to 2200px)
        const maxDim = 2200;
        let targetW = naturalW;
        let targetH = naturalH;
        if (targetW > maxDim || targetH > maxDim) {
            if (targetW > targetH) {
                targetH = Math.round((targetH * maxDim) / targetW);
                targetW = maxDim;
            } else {
                targetW = Math.round((targetW * maxDim) / targetH);
                targetH = maxDim;
            }
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');

        // Draw original paper
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const grade = gradingData && gradingData.grade != null ? Number(gradingData.grade) : null;
        const maxGrade = (gradingData && gradingData.maxGrade) || 20;
        const mistakes = (gradingData && gradingData.mistakes) || [];
        const annotations = (gradingData && gradingData.annotations) || [];

        const teacherId = options.teacherId || '';
        const teacherName = options.teacherName || '';
        const dateStr = options.dateStr || new Date().toLocaleDateString('ar-DZ');

        // 1. Draw mistake bounding boxes & checkmarks
        drawAnnotationBoxes(ctx, annotations, mistakes, targetW, targetH);

        // 2. Draw official teacher grade stamp
        drawTeacherStamp(ctx, {
            width: targetW,
            height: targetH,
            grade,
            maxGrade,
            teacherId,
            teacherName,
            dateStr
        });

        // 3. Draw verification footer
        drawFooterWatermark(ctx, targetW, targetH, {
            teacherId,
            teacherName,
            dateStr
        });

        const dataUrl = canvas.toDataURL('image/jpeg', 0.90);
        return {
            canvas,
            dataUrl,
            width: targetW,
            height: targetH
        };
    }

    async function uploadAnnotatedImage(dataUrl, fileName = 'annotated_paper.jpg') {
        if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
        if (typeof window !== 'undefined' && window.ImageServer && typeof window.ImageServer.uploadBase64 === 'function') {
            if (typeof window.ImageServer.isStaticHostWithoutBackend === 'function' && window.ImageServer.isStaticHostWithoutBackend()) {
                return dataUrl;
            }
            const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
                const res = await window.ImageServer.uploadBase64(match[1], match[2], {
                    scope: 'exam-annotated',
                    name: fileName
                }).catch(() => null);
                if (res && res.url) return res.url;
            }
            return dataUrl;
        }

        if (typeof window !== 'undefined' && window.ExamsUtils && typeof window.ExamsUtils.isStaticHostOrigin === 'function' && window.ExamsUtils.isStaticHostOrigin()) {
            return dataUrl;
        }

        // Direct server API upload fallback (only when hosted with an active backend)
        try {
            const targetUrl = (typeof window !== 'undefined' && window.ImageServer && typeof window.ImageServer.apiUrl === 'function')
                ? window.ImageServer.apiUrl('/api/images?scope=exam-annotated')
                : '/api/images?scope=exam-annotated';
            const headers = (typeof window !== 'undefined' && typeof window.getAuthHeaders === 'function')
                ? await window.getAuthHeaders({ 'Content-Type': 'application/json' })
                : { 'Content-Type': 'application/json' };
            const resp = await fetch(targetUrl, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    dataBase64: dataUrl,
                    mime: 'image/jpeg',
                    scope: 'exam-annotated'
                })
            });
            if (resp.ok) {
                const json = await resp.json().catch(() => ({}));
                if (json && json.url) return json.url;
            }
        } catch (_) {}

        return dataUrl; // fallback to dataUrl
    }

    function downloadAnnotatedImage(dataUrl, filename = 'ورقة_الامتحان_المصححة.jpg') {
        if (!dataUrl) return;
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    return {
        renderAnnotatedPaperImage,
        uploadAnnotatedImage,
        downloadAnnotatedImage
    };
}));
