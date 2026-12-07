/* ==========================================================================
   image-upload.js
   Unified instant image upload client used across ALL platform sections:
   - Private Messages, Groups & Study Room
   - Project Sharing & Image-to-Video
   - Smart Notes (toolbar upload, drag/drop, clipboard paste)
   - Exams & Exercises sharing / grading
   - AI Handwriting OCR
   ========================================================================== */
(function () {
    const BACKEND_STORAGE_KEY = 'ssp_backend_url';
    const DEFAULT_BACKEND = 'https://amine-student-platform.onrender.com';
    const DEFAULT_MAX_DIM = 1440;
    const DEFAULT_QUALITY = 0.85;

    function sanitizeBaseUrl(raw) {
        const s = String(raw || '').trim().replace(/\/+$/, '');
        if (!s) return '';
        try {
            const u = new URL(s);
            if (u.protocol === 'https:' || u.protocol === 'http:') {
                return u.origin;
            }
        } catch (_) {}
        return '';
    }

    function isStaticHost() {
        const h = (typeof location !== 'undefined' && location.hostname || '').toLowerCase();
        const p = (typeof location !== 'undefined' && location.protocol) || '';
        return h.endsWith('.github.io') || p === 'file:';
    }

    function getBackendUrl() {
        const winVal = sanitizeBaseUrl(window.APP_IMAGE_SERVER_URL || window.APP_BACKEND_URL || '');
        if (winVal) return winVal;
        try {
            const saved = sanitizeBaseUrl(localStorage.getItem(BACKEND_STORAGE_KEY) || '');
            if (saved) return saved;
        } catch (_) {}
        // On static hosts (GitHub Pages / file://), fall back to the remote platform server.
        // When served by our own Node/Express server (e.g. AI Studio or localhost), use same-origin.
        return isStaticHost() ? DEFAULT_BACKEND : '';
    }

    function setBackendUrl(rawUrl) {
        const clean = sanitizeBaseUrl(rawUrl);
        try {
            if (clean) localStorage.setItem(BACKEND_STORAGE_KEY, clean);
            else localStorage.removeItem(BACKEND_STORAGE_KEY);
        } catch (_) {}
        return clean;
    }

    function isStaticHostWithoutBackend() {
        if (getBackendUrl()) return false;
        return isStaticHost();
    }

    function apiUrl(path) {
        const p = String(path || '');
        if (/^https?:\/\//i.test(p)) return p;
        const base = getBackendUrl();
        return base ? (base + p) : p;
    }

    function resolveUrl(idOrPath) {
        const raw = String(idOrPath || '').trim();
        if (!raw) return '';
        if (/^(im|img)_[a-zA-Z0-9_-]{8,40}$/.test(raw)) {
            return apiUrl('/api/images/' + raw);
        }
        if (raw.startsWith('/api/')) {
            return apiUrl(raw);
        }
        return raw;
    }

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const res = String(reader.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
            reader.readAsDataURL(blob);
        });
    }

    function compressImage(file, opts) {
        const options = opts || {};
        const maxDim = Number(options.maxDim) || DEFAULT_MAX_DIM;
        const quality = Number(options.quality) || DEFAULT_QUALITY;
        return new Promise((resolve, reject) => {
            if (!file) {
                reject(new Error('لم يتم اختيار ملف صورة'));
                return;
            }
            const type = (file.type || '').toLowerCase();
            if (type === 'image/gif' && file.size <= 2.4 * 1024 * 1024) {
                blobToBase64(file)
                    .then((dataBase64) => resolve({
                        mime: 'image/gif',
                        dataBase64,
                        dataUrl: 'data:image/gif;base64,' + dataBase64,
                        width: 0,
                        height: 0
                    }))
                    .catch(reject);
                return;
            }

            const objUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onerror = () => {
                URL.revokeObjectURL(objUrl);
                reject(new Error('ملف الصورة غير صالح أو تالف'));
            };
            img.onload = () => {
                let w = img.naturalWidth || img.width || 800;
                let h = img.naturalHeight || img.height || 600;
                if (w > maxDim || h > maxDim) {
                    const scale = Math.min(maxDim / w, maxDim / h);
                    w = Math.max(1, Math.round(w * scale));
                    h = Math.max(1, Math.round(h * scale));
                }
                const cvs = document.createElement('canvas');
                cvs.width = w;
                cvs.height = h;
                const ctx = cvs.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                URL.revokeObjectURL(objUrl);

                const keepPng = (type === 'image/png' && file.size < 600 * 1024) || options.preferPng;
                const outMime = keepPng ? 'image/png' : 'image/jpeg';
                const dataUrl = cvs.toDataURL(outMime, quality);
                const dataBase64 = dataUrl.split(',')[1] || '';
                resolve({ mime: outMime, dataBase64, dataUrl, width: w, height: h });
            };
            img.src = objUrl;
        });
    }

    async function uploadBase64(mime, dataBase64, opts) {
        const options = opts || {};
        if (isStaticHostWithoutBackend()) {
            throw new Error('اربط رابط خادم رفع الصور من إعدادات الربط لاستخدام الرفع الفوري على هذه الاستضافة');
        }
        const cleanBase64 = String(dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
        const res = await fetch(apiUrl('/api/images'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                mime: String(mime || 'image/jpeg').toLowerCase(),
                dataBase64: cleanBase64,
                scope: String(options.scope || 'general').slice(0, 32),
                name: String(options.name || '').slice(0, 80)
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.id) {
            throw new Error(data.error || 'تعذر رفع الصورة إلى الخادم');
        }
        const relUrl = data.url || ('/api/images/' + data.id);
        return {
            ok: true,
            id: data.id,
            url: relUrl,
            fullUrl: apiUrl(relUrl),
            mime: data.mime || mime,
            size: data.size || 0
        };
    }

    async function uploadFile(file, opts) {
        const options = opts || {};
        const compressed = await compressImage(file, options);
        try {
            const uploaded = await uploadBase64(compressed.mime, compressed.dataBase64, {
                scope: options.scope || 'general',
                name: (file && file.name) || ''
            });
            return {
                ...uploaded,
                dataBase64: compressed.dataBase64,
                dataUrl: compressed.dataUrl,
                previewSrc: uploaded.fullUrl,
                width: compressed.width,
                height: compressed.height,
                fromServer: true
            };
        } catch (err) {
            if (options.allowFallbackDataUrl) {
                return {
                    ok: true,
                    id: '',
                    url: compressed.dataUrl,
                    fullUrl: compressed.dataUrl,
                    mime: compressed.mime,
                    dataBase64: compressed.dataBase64,
                    dataUrl: compressed.dataUrl,
                    previewSrc: compressed.dataUrl,
                    width: compressed.width,
                    height: compressed.height,
                    fromServer: false,
                    fallbackReason: err && err.message ? err.message : 'offline'
                };
            }
            throw err;
        }
    }

    async function checkHealth() {
        if (isStaticHostWithoutBackend()) {
            return { ok: false, reason: 'static-host' };
        }
        try {
            const res = await fetch(apiUrl('/api/images/health'), { method: 'GET' });
            const json = await res.json().catch(() => ({}));
            return { ok: !!(res.ok && json.ok), ...json };
        } catch (err) {
            return { ok: false, reason: (err && err.message) || 'unreachable' };
        }
    }

    function resolveVideoUrl(idOrPath) {
        const raw = String(idOrPath || '').trim();
        if (!raw) return '';
        if (/^vid_[a-zA-Z0-9_-]{8,40}$/.test(raw)) {
            return apiUrl('/api/videos/' + raw);
        }
        if (raw.startsWith('/api/')) {
            return apiUrl(raw);
        }
        return raw;
    }

    async function uploadVideoBlob(blob, opts) {
        const options = opts || {};
        if (!blob || typeof blob.size !== 'number' || blob.size <= 0) {
            throw new Error('ملف الفيديو فارغ أو غير صالح');
        }
        if (isStaticHostWithoutBackend()) {
            throw new Error('لا يوجد خادم وسائط متصل لرفع الفيديو سحابياً');
        }
        const rawMime = String(blob.type || 'video/webm').toLowerCase().split(';')[0].trim();
        const mime = (rawMime === 'video/mp4' || rawMime === 'video/ogg' || rawMime === 'video/webm')
            ? rawMime
            : 'video/webm';
        const scope = encodeURIComponent(String(options.scope || 'projects').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'projects');
        const res = await fetch(apiUrl('/api/videos?scope=' + scope), {
            method: 'POST',
            headers: { 'Content-Type': mime },
            body: blob
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.id) {
            throw new Error(data.error || 'تعذر رفع الفيديو إلى الخادم');
        }
        const relUrl = data.url || ('/api/videos/' + data.id);
        return {
            ok: true,
            id: data.id,
            url: relUrl,
            fullUrl: apiUrl(relUrl),
            mime: data.mime || mime,
            size: data.size || blob.size,
            fromServer: true
        };
    }

    window.ImageServer = {
        getBackendUrl,
        setBackendUrl,
        isStaticHostWithoutBackend,
        apiUrl,
        resolveUrl,
        resolveVideoUrl,
        compressImage,
        uploadBase64,
        uploadFile,
        uploadVideoBlob,
        checkHealth
    };
})();
