let activeChatFriendId = '';

/* ==================== مشاركة المشاريع ==================== */
function resolveLocalProjectVideoUrl(idOrPath) {
    if (window.ImageServer && typeof window.ImageServer.resolveVideoUrl === 'function') {
        return window.ImageServer.resolveVideoUrl(idOrPath);
    }
    const str = String(idOrPath || '').trim();
    if (!str) return '';
    if (/^vid_[a-zA-Z0-9_-]{8,40}$/.test(str)) {
        return '/api/videos/' + str;
    }
    if (/^\/api\/videos\/(vid_[a-zA-Z0-9_-]{8,40})$/.test(str) || /^https?:\/\//i.test(str) || /^data:video\/(webm|mp4|ogg)/i.test(str)) {
        return str;
    }
    return '';
}

function resolveLocalProjectVideo(proj) {
    if (!proj || typeof proj !== 'object') return null;
    const raw = proj.video || {
        id: proj.videoId || '',
        url: proj.videoUrl || '',
        mime: proj.videoMime || ''
    };
    if (window.ShareProjectUtils && typeof window.ShareProjectUtils.normalizeShareVideoMeta === 'function') {
        return window.ShareProjectUtils.normalizeShareVideoMeta(raw, {
            allowDataUrl: true,
            resolveById: resolveLocalProjectVideoUrl
        });
    }
    const vid = String((raw && (raw.id || raw.videoId)) || '').trim();
    const mime = String((raw && (raw.mime || raw.videoMime)) || 'video/webm').toLowerCase().split(';')[0].trim();
    if (/^vid_[a-zA-Z0-9_-]{8,40}$/.test(vid)) {
        return { kind: 'id', id: vid, src: resolveLocalProjectVideoUrl(vid), mime };
    }
    const u = String((raw && (raw.src || raw.url || raw.videoUrl)) || '').trim();
    if (!u || /^blob:/i.test(u)) return null;
    if (/^\/api\/videos\/[a-zA-Z0-9_-]{8,40}$/.test(u) || /^https:\/\//i.test(u) || /^data:video\/(webm|mp4|ogg)/i.test(u)) {
        return { kind: /^data:/i.test(u) ? 'data' : 'url', id: '', src: u, mime };
    }
    return null;
}

function resolveLocalProjectImages(proj) {
    if (!proj || !Array.isArray(proj.images)) return [];
    const list = [];
    proj.images.slice(0, 4).forEach((item) => {
        if (!item) return;
        const rawId = String(item.id || '').trim();
        const isValidId = (window.ImageServer && typeof window.ImageServer.isValidImageId === 'function')
            ? window.ImageServer.isValidImageId(rawId)
            : /^(im|img)_[a-zA-Z0-9_-]{8,40}$/.test(rawId);
        if (item.kind === 'id' && isValidId) {
            const src = (window.ImageServer && typeof window.ImageServer.resolveUrl === 'function')
                ? window.ImageServer.resolveUrl(rawId)
                : ('/api/images/' + rawId);
            if (src) list.push({ kind: 'id', id: rawId, src });
        } else if (item.url || item.src) {
            const raw = String(item.url || item.src || '').trim();
            if (/^https:\/\//i.test(raw)) list.push({ kind: 'url', src: raw });
        }
    });
    return list;
}

function sanitizeStoredProjectEntry(proj) {
    if (!proj || typeof proj !== 'object') return proj;
    const copy = Object.assign({}, proj);
    const cleanVid = resolveLocalProjectVideo(copy);
    if (cleanVid) {
        copy.video = cleanVid;
        copy.videoId = cleanVid.id || '';
        copy.videoUrl = cleanVid.src || '';
        copy.videoMime = cleanVid.mime || '';
        copy.mediaType = 'video';
    } else {
        if (copy.video && typeof copy.video === 'object' && /^blob:/i.test(String(copy.video.url || copy.video.src || ''))) {
            copy.video = null;
        }
        if (/^blob:/i.test(String(copy.videoUrl || ''))) {
            copy.videoUrl = '';
        }
    }
    return copy;
}

function initSharedProjects() {
    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem('smartStudentSharedProjects') || 'null');
    } catch (_) {
        saved = null;
    }
    sharedProjects = Array.isArray(saved)
        ? saved.map(sanitizeStoredProjectEntry)
        : [{ id: 101, author: 'سارة منصور', authorId: '#2045', title: 'حاسبة مصفوفات متقدمة بلغة Python', domain: 'الرياضيات والعلوم', content: 'import numpy as np\nA = np.array([[2, 4], [1, 3]])\nprint("Determinant:", np.linalg.det(A))', likes: 5, dislikes: 0, userReactions: {}, comments: [{ author: 'أمين', text: 'شرح واضح ومفيد جداً!' }] }];
    saveSharedProjects(false);
}

function saveSharedProjects(pushRemote = true) {
    try {
        localStorage.setItem('smartStudentSharedProjects', JSON.stringify(sharedProjects));
    } catch (err) {
        // Handle QuotaExceededError gracefully by stripping inline base64 videos first
        const stripped = sharedProjects.map((p) => {
            if (!p || typeof p !== 'object') return p;
            const c = Object.assign({}, p);
            if (c.video && /^data:/i.test(String(c.video.src || c.video.url || ''))) c.video = null;
            if (/^data:/i.test(String(c.videoUrl || ''))) c.videoUrl = '';
            return c;
        });
        try {
            localStorage.setItem('smartStudentSharedProjects', JSON.stringify(stripped));
            if (typeof showToast === 'function') showToast('مساحة التخزين المحلي ممتلئة — تم حفظ المشروع بدون فيديو مضمّن', true);
        } catch (_) {}
    }
    if (syncChannel) syncChannel.postMessage({ type: 'shared_projects_updated', projects: sharedProjects });
    if (pushRemote && freeDbUrl && firebaseAuthToken) syncSharedProjectsWithFreeDb(true);
}

window.addLocalSharedProject = function addLocalSharedProject(proj) {
    if (!Array.isArray(sharedProjects)) sharedProjects = [];
    const clean = sanitizeStoredProjectEntry(proj);
    sharedProjects.unshift(clean);
    saveSharedProjects(true);
    if (typeof window.renderSharedProjects === 'function') {
        window.renderSharedProjects();
    } else {
        renderSharedProjects();
    }
    return clean;
};

let __shareModalViewportCleanup = null;

function syncShareModalViewport() {
    const overlay = document.getElementById('shareProjectModal');
    if (!overlay || overlay.classList.contains('hidden')) return;
    const box = overlay.querySelector('.sp-modal-box');
    if (!box) return;

    const vv = window.visualViewport;
    const vvHeight = vv && Number(vv.height) > 0 ? vv.height : window.innerHeight;
    const vvOffsetTop = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
    const isNarrow = window.innerWidth <= 640;

    let layout;
    if (window.ShareProjectUtils && typeof window.ShareProjectUtils.computeShareModalViewportLayout === 'function') {
        layout = window.ShareProjectUtils.computeShareModalViewportLayout({
            innerHeight: window.innerHeight,
            vvHeight,
            vvOffsetTop,
            paddingY: isNarrow ? 16 : 32,
            capHeight: 780
        });
    } else {
        const h = Math.max(240, Math.round(vvHeight));
        layout = {
            overlayTop: Math.max(0, Math.round(vvOffsetTop)),
            overlayHeight: h,
            modalMaxHeight: Math.min(780, Math.max(220, h - (isNarrow ? 16 : 32))),
            isKeyboardOpen: vvHeight < window.innerHeight - 80
        };
    }

    overlay.style.top = layout.overlayTop + 'px';
    overlay.style.height = layout.overlayHeight + 'px';
    overlay.style.bottom = 'auto';
    box.style.maxHeight = layout.modalMaxHeight + 'px';
}

function bindShareModalViewportListeners() {
    if (__shareModalViewportCleanup) return;
    const overlay = document.getElementById('shareProjectModal');
    const bodyEl = document.getElementById('shareProjModalBody');

    const onResize = () => syncShareModalViewport();
    const onKeyDown = (e) => {
        if (e.key === 'Escape') closeShareModal();
    };
    const onFocusIn = (e) => {
        syncShareModalViewport();
        const target = e.target;
        if (target && bodyEl && bodyEl.contains(target) && typeof target.scrollIntoView === 'function') {
            setTimeout(() => {
                try { target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
            }, 90);
        }
    };

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', onResize);
        window.visualViewport.addEventListener('scroll', onResize);
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKeyDown);
    if (overlay) overlay.addEventListener('focusin', onFocusIn);

    __shareModalViewportCleanup = () => {
        if (window.visualViewport) {
            window.visualViewport.removeEventListener('resize', onResize);
            window.visualViewport.removeEventListener('scroll', onResize);
        }
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onKeyDown);
        if (overlay) overlay.removeEventListener('focusin', onFocusIn);
        __shareModalViewportCleanup = null;
    };
}

function openShareModal() {
    const activeNote = (Array.isArray(notesList) && (notesList.find(n => n.id === activeNoteId) || notesList[0])) || null;
    const titleEl = document.getElementById('shareProjTitle');
    const contentEl = document.getElementById('shareProjContent');
    if (titleEl && !titleEl.value.trim()) titleEl.value = activeNote ? (activeNote.title || '') : '';
    if (contentEl && !contentEl.value.trim()) {
        const plain = typeof getEditorPlainText === 'function' ? getEditorPlainText() : '';
        contentEl.value = plain || (activeNote ? (activeNote.content || '') : '');
    }
    const overlay = document.getElementById('shareProjectModal');
    if (overlay) {
        overlay.classList.remove('hidden');
        const bodyEl = document.getElementById('shareProjModalBody');
        if (bodyEl) bodyEl.scrollTop = 0;
        bindShareModalViewportListeners();
        syncShareModalViewport();
    }
}
function closeShareModal() {
    const overlay = document.getElementById('shareProjectModal');
    if (overlay) {
        overlay.classList.add('hidden');
        overlay.style.top = '';
        overlay.style.height = '';
        overlay.style.bottom = '';
        const box = overlay.querySelector('.sp-modal-box');
        if (box) box.style.maxHeight = '';
    }
    if (typeof __shareModalViewportCleanup === 'function') {
        __shareModalViewportCleanup();
    }
}
function submitSharedProject() {
    const title = document.getElementById('shareProjTitle').value.trim(), domain = document.getElementById('shareProjDomain').value, content = document.getElementById('shareProjContent').value.trim();
    if (!title || !content) { showToast('يرجى إدخال عنوان المشروع ومحتواه', true); return; }
    sharedProjects.unshift({ id: Date.now(), author: currentUser ? currentUser.username : 'طالب', authorId: currentUser ? currentUser.id : '#1001', title, domain, content, likes: 0, dislikes: 0, userReactions: {}, comments: [] });
    saveSharedProjects(true); closeShareModal(); renderSharedProjects(); showToast('تم نشر مشروعك بنجاح 🚀');
}
function toggleProjectReaction(projectId, reactionType) {
    const proj = sharedProjects.find(p => String(p.id) === String(projectId)); if (!proj) return;
    const actorKey = (currentUser && currentUser.id) ? currentUser.id : 'guest_user';
    if (!proj.userReactions || typeof proj.userReactions !== 'object') proj.userReactions = {};
    const prev = proj.userReactions[actorKey] || null;
    if (prev === 'like') proj.likes = Math.max(0, (proj.likes || 0) - 1);
    if (prev === 'dislike') proj.dislikes = Math.max(0, (proj.dislikes || 0) - 1);
    if (prev === reactionType) { delete proj.userReactions[actorKey]; showToast('تم إلغاء التفاعل'); }
    else { proj.userReactions[actorKey] = reactionType; if (reactionType === 'like') { proj.likes = (proj.likes || 0) + 1; showToast('أعجبك المشروع 👍'); } else { proj.dislikes = (proj.dislikes || 0) + 1; showToast('تم تسجيل ديسلايك 👎'); } }
    saveSharedProjects(true); renderSharedProjects();
}
function toggleCommentsDrawer(projectId) { if (openCommentsDrawerIds.has(projectId)) openCommentsDrawerIds.delete(projectId); else openCommentsDrawerIds.add(projectId); renderSharedProjects(); }
function addProjectComment(projectId) {
    const inp = document.getElementById(`commentInput-${projectId}`), text = inp ? inp.value.trim() : ''; if (!text) { showToast('اكتب تعليقاً أولاً', true); return; }
    const proj = sharedProjects.find(p => String(p.id) === String(projectId)); if (!proj) return;
    if (!Array.isArray(proj.comments)) proj.comments = [];
    proj.comments.push({ author: currentUser ? currentUser.username : 'طالب', text }); openCommentsDrawerIds.add(projectId);
    saveSharedProjects(true); renderSharedProjects(); showToast('تم إضافة تعليقك 💬');
}

function renderSharedProjects() {
    const feed = document.getElementById('sharedProjectsFeed');
    if (!feed) return;
    feed.innerHTML = '';
    const actorKey = (currentUser && currentUser.id) ? currentUser.id : 'guest_user';

    sharedProjects.forEach(proj => {
        const videoMeta = resolveLocalProjectVideo(proj);
        const images = resolveLocalProjectImages(proj);
        const commentsCount = Array.isArray(proj.comments) ? proj.comments.length : 0;
        const isDrawerOpen = openCommentsDrawerIds.has(proj.id);
        const myReaction = (proj.userReactions && proj.userReactions[actorKey]) || null;

        const card = document.createElement('article');
        card.className = 'sp-card project-feed-card';

        const topRow = document.createElement('div');
        topRow.className = 'sp-card-top';

        const authorWrap = document.createElement('div');
        authorWrap.className = 'sp-author-wrap';
        const authorMeta = document.createElement('div');
        authorMeta.className = 'sp-author-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'sp-card-title-row';
        const titleEl = document.createElement('strong');
        titleEl.className = 'sp-card-title';
        titleEl.style.cursor = 'pointer';
        titleEl.textContent = proj.title || 'مشروع بدون عنوان';
        titleEl.onclick = () => openProjectPreview(proj.id);
        titleRow.appendChild(titleEl);
        const statusWrap = document.createElement('span');
        statusWrap.innerHTML = getProjectStatusBadge(proj);
        if (statusWrap.firstElementChild) titleRow.appendChild(statusWrap.firstElementChild);

        const authorSub = document.createElement('div');
        authorSub.className = 'sp-author-sub';
        authorSub.append('بواسطة: ');
        const authorSpan = document.createElement('span');
        authorSpan.className = 'sensitive-content';
        authorSpan.style.cssText = 'cursor:pointer; color:var(--accent); font-weight:700;';
        authorSpan.textContent = proj.author || 'طالب';
        authorSpan.onclick = () => showStudentProfileModal(proj.author || 'طالب', proj.authorId || '#1001');
        const idPill = document.createElement('span');
        idPill.className = 'player-id-pill';
        idPill.style.cursor = 'pointer';
        idPill.textContent = proj.authorId || '#1001';
        idPill.onclick = () => showStudentProfileModal(proj.author || 'طالب', proj.authorId || '#1001');
        authorSub.append(authorSpan, ' ', idPill);

        authorMeta.append(titleRow, authorSub);
        authorWrap.appendChild(authorMeta);

        const badgesWrap = document.createElement('div');
        badgesWrap.className = 'sp-card-badges';

        if (videoMeta && videoMeta.src) {
            const vBadge = document.createElement('span');
            vBadge.className = 'sp-video-badge';
            vBadge.textContent = '🎬 فيديو';
            badgesWrap.appendChild(vBadge);
        }

        const domBadge = document.createElement('span');
        domBadge.className = 'domain-badge';
        domBadge.textContent = proj.domain || 'أخرى';

        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'copy-mini-btn';
        previewBtn.style.cssText = 'font-size:11px; padding:4px 8px;';
        previewBtn.textContent = '👁️ معاينة مباشرة';
        previewBtn.onclick = () => openProjectPreview(proj.id);

        const noteBtn = document.createElement('button');
        noteBtn.type = 'button';
        noteBtn.className = 'copy-mini-btn';
        noteBtn.style.cssText = 'font-size:11px; padding:4px 8px; background:var(--primary); color:#fff; border:none;';
        noteBtn.textContent = '📝 للمستندات';
        noteBtn.onclick = () => openProjectInNotebook(proj.id);

        badgesWrap.append(domBadge, previewBtn, noteBtn);
        topRow.append(authorWrap, badgesWrap);
        card.appendChild(topRow);

        if (videoMeta && videoMeta.src) {
            const videoWrap = document.createElement('div');
            videoWrap.className = 'sp-video-wrap';
            const videoEl = document.createElement('video');
            videoEl.className = 'sp-video-player';
            videoEl.controls = true;
            videoEl.playsInline = true;
            videoEl.setAttribute('playsinline', '');
            videoEl.preload = 'metadata';
            videoEl.setAttribute('aria-label', proj.title || 'فيديو المشروع');
            const fallbackNote = document.createElement('div');
            fallbackNote.className = 'sp-video-error hidden';
            fallbackNote.textContent = 'تعذر تشغيل ملف الفيديو حالياً — الملف غير متوفر على الخادم.';
            const showVideoFallback = () => {
                videoEl.classList.add('hidden');
                fallbackNote.classList.remove('hidden');
            };
            if (window.ImageServer && typeof window.ImageServer.attachSafeVideo === 'function') {
                window.ImageServer.attachSafeVideo(
                    videoEl,
                    videoMeta.id || videoMeta.src,
                    (images[0] && images[0].src) || '',
                    showVideoFallback
                );
            } else {
                videoEl.addEventListener('error', showVideoFallback);
                videoEl.src = videoMeta.src;
                if (images[0] && images[0].src) videoEl.poster = images[0].src;
            }
            videoWrap.append(videoEl, fallbackNote);
            card.appendChild(videoWrap);
        }

        const extraImages = videoMeta ? images.slice(1) : images;
        if (extraImages.length) {
            const gallery = document.createElement('div');
            gallery.className = 'sp-gallery ' + (extraImages.length === 1 ? 'sp-gallery-single' : 'sp-gallery-grid');
            extraImages.forEach((imgObj, idx) => {
                const fig = document.createElement('div');
                fig.className = 'sp-gallery-item';
                const imgEl = document.createElement('img');
                imgEl.loading = 'lazy';
                imgEl.alt = `${proj.title || 'صورة'} (${idx + 1})`;
                const markBroken = () => {
                    fig.classList.add('is-broken');
                    const errEl = document.createElement('div');
                    errEl.className = 'sp-img-fallback';
                    errEl.textContent = 'الصورة غير متوفرة حالياً';
                    fig.replaceChildren(errEl);
                };
                fig.appendChild(imgEl);
                if (window.ImageServer && typeof window.ImageServer.attachSafeImage === 'function') {
                    window.ImageServer.attachSafeImage(imgEl, imgObj.id || imgObj.src, markBroken);
                } else {
                    imgEl.onerror = markBroken;
                    imgEl.src = imgObj.src;
                }
                gallery.appendChild(fig);
            });
            card.appendChild(gallery);
        }

        const codeBox = document.createElement('div');
        codeBox.className = 'code-preview-box sensitive-content';
        codeBox.style.cssText = 'direction:ltr; unicode-bidi:plaintext; text-align:left; max-height:160px; overflow-y:auto;';
        codeBox.textContent = proj.content || '';
        card.appendChild(codeBox);

        const actionsRow = document.createElement('div');
        actionsRow.className = 'reaction-actions-row sp-actions-split';
        const leftGrp = document.createElement('div');
        leftGrp.className = 'sp-actions-group';

        const likeBtn = document.createElement('button');
        likeBtn.type = 'button';
        likeBtn.className = `reaction-btn ${myReaction === 'like' ? 'active-like' : ''}`;
        likeBtn.textContent = `👍 إعجاب ${proj.likes || 0}`;
        likeBtn.onclick = () => toggleProjectReaction(proj.id, 'like');

        const dislikeBtn = document.createElement('button');
        dislikeBtn.type = 'button';
        dislikeBtn.className = `reaction-btn ${myReaction === 'dislike' ? 'active-dislike' : ''}`;
        dislikeBtn.textContent = `👎 ديسلايك ${proj.dislikes || 0}`;
        dislikeBtn.onclick = () => toggleProjectReaction(proj.id, 'dislike');

        const cmtBtn = document.createElement('button');
        cmtBtn.type = 'button';
        cmtBtn.className = 'reaction-btn';
        cmtBtn.textContent = `💬 تعليقات ${commentsCount}`;
        cmtBtn.onclick = () => toggleCommentsDrawer(proj.id);

        leftGrp.append(likeBtn, dislikeBtn, cmtBtn);

        const rightGrp = document.createElement('div');
        rightGrp.className = 'sp-actions-group';
        const usefulBtn = document.createElement('button');
        usefulBtn.type = 'button';
        usefulBtn.className = 'copy-mini-btn';
        usefulBtn.style.fontSize = '11px';
        usefulBtn.textContent = 'مفيد 👍';
        usefulBtn.onclick = () => markProjectUseful(proj.id);

        const reportBtn = document.createElement('button');
        reportBtn.type = 'button';
        reportBtn.className = 'copy-mini-btn';
        reportBtn.style.cssText = 'font-size:11px; color:#ef4444; border-color:rgba(239,68,68,0.3);';
        reportBtn.textContent = 'إبلاغ ⚠️';
        reportBtn.onclick = () => reportProject(proj.id);

        rightGrp.append(usefulBtn, reportBtn);
        actionsRow.append(leftGrp, rightGrp);
        card.appendChild(actionsRow);

        if (isDrawerOpen) {
            const drawer = document.createElement('div');
            drawer.className = 'comments-drawer';
            if (Array.isArray(proj.comments) && proj.comments.length) {
                proj.comments.forEach(c => {
                    const row = document.createElement('div');
                    row.className = 'comment-item-box sp-comment-row';
                    const body = document.createElement('div');
                    body.className = 'sp-comment-body';
                    const st = document.createElement('strong');
                    st.style.color = 'var(--accent)';
                    st.textContent = `${c.author || 'طالب'}: `;
                    const sp = document.createElement('span');
                    sp.textContent = c.text || '';
                    body.append(st, sp);
                    row.appendChild(body);
                    drawer.appendChild(row);
                });
            } else {
                const emptyC = document.createElement('div');
                emptyC.style.cssText = 'font-size:12px;color:#64748b;margin-bottom:8px;';
                emptyC.textContent = 'لا توجد تعليقات بعد.';
                drawer.appendChild(emptyC);
            }
            const form = document.createElement('div');
            form.className = 'sp-comment-form';
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.id = `commentInput-${proj.id}`;
            inp.className = 'sp-comment-input';
            inp.placeholder = 'اكتب تعليقك...';
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') addProjectComment(proj.id);
            });
            const sendB = document.createElement('button');
            sendB.type = 'button';
            sendB.className = 'sp-comment-submit';
            sendB.textContent = 'إرسال';
            sendB.onclick = () => addProjectComment(proj.id);
            form.append(inp, sendB);
            drawer.appendChild(form);
            card.appendChild(drawer);
        }

        feed.appendChild(card);
    });
}

function getProjectStatusBadge(proj) {
    const status = proj.status || 'ready';
    if (status === 'draft') return `<span style="background:rgba(234,179,8,0.15); color:#ca8a04; font-size:11px; padding:2px 8px; border-radius:6px; font-weight:700;">قيد العمل ⏳</span>`;
    return `<span style="background:rgba(16,185,129,0.15); color:#047857; font-size:11px; padding:2px 8px; border-radius:6px; font-weight:700;">مكتمل ✅</span>`;
}

function showStudentProfileModal(author, authorId) {
    let modal = document.getElementById('studentProfileModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'studentProfileModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-box" onclick="event.stopPropagation()" style="max-width:380px; text-align:center;">
            <div style="width:64px; height:64px; border-radius:50%; background:var(--accent); color:#fff; font-size:24px; font-weight:bold; display:flex; align-items:center; justify-content:center; margin:0 auto 12px;">👤</div>
            <h3 style="color:#0f172a; margin-bottom:4px; overflow-wrap:anywhere; word-break:break-word;" class="sensitive-content">${escapeHtml(author || 'طالب')}</h3>
            <div style="font-size:13px; color:var(--accent); font-weight:700; margin-bottom:12px;" class="player-id-pill">${escapeHtml(authorId || '#1001')}</div>
            <p style="font-size:12px; color:#64748b; line-height:1.6; margin-bottom:16px;">طالب نشط في منصة الأستاذ أمين الذكية. يشارك بانتظام في المشاريع البرمجية والمناظرات العلمية.</p>
            <div style="display:flex; gap:8px; justify-content:center;">
                <button type="button" class="btn" onclick="document.getElementById('studentProfileModal').classList.add('hidden')" style="background:#cbd5e1; color:#0f172a; font-size:12px;">إغلاق</button>
            </div>
        </div>
    `;
    modal.classList.remove('hidden');
}

function openProjectPreview(projectId) {
    const proj = sharedProjects.find(p => String(p.id) === String(projectId));
    if (!proj) return;
    const videoMeta = resolveLocalProjectVideo(proj);
    const images = resolveLocalProjectImages(proj);

    let modal = document.getElementById('projectPreviewModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'projectPreviewModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.body.appendChild(modal);
    }
    modal.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'modal-box';
    box.style.cssText = 'max-width:640px; max-height:85vh; overflow-y:auto;';
    box.onclick = (e) => e.stopPropagation();

    const header = document.createElement('div');
    header.style.cssText = 'display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:12px;';
    const h3 = document.createElement('h3');
    h3.className = 'sensitive-content';
    h3.style.cssText = 'color:var(--accent); margin:0; min-width:0; flex:1; overflow-wrap:anywhere; word-break:break-word;';
    h3.textContent = proj.title || '';
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'word-tool-btn';
    closeX.style.flexShrink = '0';
    closeX.textContent = '✕';
    closeX.onclick = () => modal.classList.add('hidden');
    header.append(h3, closeX);

    const metaRow = document.createElement('div');
    metaRow.style.cssText = 'display:flex; gap:10px; align-items:center; margin-bottom:12px; font-size:12px; color:#64748b; flex-wrap:wrap; min-width:0;';
    const bySpan = document.createElement('span');
    bySpan.innerHTML = `بواسطة: <strong class="sensitive-content">${escapeHtml(proj.author || 'طالب')}</strong> (${escapeHtml(proj.authorId || '#1001')})`;
    const domSpan = document.createElement('span');
    domSpan.className = 'domain-badge';
    domSpan.textContent = proj.domain || 'أخرى';
    metaRow.append(bySpan, '•', domSpan);
    if (videoMeta && videoMeta.src) {
        const vb = document.createElement('span');
        vb.className = 'sp-video-badge';
        vb.textContent = '🎬 فيديو';
        metaRow.appendChild(vb);
    }
    const statusHolder = document.createElement('span');
    statusHolder.innerHTML = getProjectStatusBadge(proj);
    if (statusHolder.firstElementChild) metaRow.appendChild(statusHolder.firstElementChild);

    box.append(header, metaRow);

    if (videoMeta && videoMeta.src) {
        const vWrap = document.createElement('div');
        vWrap.className = 'sp-video-wrap';
        vWrap.style.marginBottom = '14px';
        const vEl = document.createElement('video');
        vEl.className = 'sp-video-player';
        vEl.controls = true;
        vEl.playsInline = true;
        vEl.setAttribute('playsinline', '');
        vEl.preload = 'metadata';
        const vFallback = document.createElement('div');
        vFallback.className = 'sp-video-error hidden';
        vFallback.textContent = 'تعذر تشغيل ملف الفيديو حالياً — الملف غير متوفر على الخادم.';
        const onVidFail = () => {
            vEl.classList.add('hidden');
            vFallback.classList.remove('hidden');
        };
        if (window.ImageServer && typeof window.ImageServer.attachSafeVideo === 'function') {
            window.ImageServer.attachSafeVideo(vEl, videoMeta.id || videoMeta.src, (images[0] && images[0].src) || '', onVidFail);
        } else {
            vEl.addEventListener('error', onVidFail);
            vEl.src = videoMeta.src;
            if (images[0] && images[0].src) vEl.poster = images[0].src;
        }
        vWrap.append(vEl, vFallback);
        box.appendChild(vWrap);
    } else if (images.length) {
        const gal = document.createElement('div');
        gal.className = 'sp-gallery ' + (images.length === 1 ? 'sp-gallery-single' : 'sp-gallery-grid');
        gal.style.marginBottom = '14px';
        images.forEach((imgObj) => {
            const fig = document.createElement('div');
            fig.className = 'sp-gallery-item';
            const img = document.createElement('img');
            img.alt = proj.title || 'صورة المشروع';
            const onImgFail = () => {
                fig.classList.add('is-broken');
                const errEl = document.createElement('div');
                errEl.className = 'sp-img-fallback';
                errEl.textContent = 'الصورة غير متوفرة حالياً';
                fig.replaceChildren(errEl);
            };
            fig.appendChild(img);
            if (window.ImageServer && typeof window.ImageServer.attachSafeImage === 'function') {
                window.ImageServer.attachSafeImage(img, imgObj.id || imgObj.src, onImgFail);
            } else {
                img.onerror = onImgFail;
                img.src = imgObj.src;
            }
            gal.appendChild(fig);
        });
        box.appendChild(gal);
    }

    const codeBox = document.createElement('div');
    codeBox.className = 'code-preview-box sensitive-content';
    codeBox.style.cssText = 'max-height:300px; overflow-y:auto; margin-bottom:14px;';
    codeBox.textContent = proj.content || '';
    box.appendChild(codeBox);

    const footer = document.createElement('div');
    footer.style.cssText = 'display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;';
    const openNoteBtn = document.createElement('button');
    openNoteBtn.type = 'button';
    openNoteBtn.className = 'btn';
    openNoteBtn.style.cssText = 'background:var(--primary); font-size:12px;';
    openNoteBtn.textContent = '📝 فتح في المستندات';
    openNoteBtn.onclick = () => {
        openProjectInNotebook(proj.id);
        modal.classList.add('hidden');
    };
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.style.cssText = 'background:#cbd5e1; color:#0f172a; font-size:12px;';
    closeBtn.textContent = 'إغلاق';
    closeBtn.onclick = () => modal.classList.add('hidden');
    footer.append(openNoteBtn, closeBtn);

    box.appendChild(footer);
    modal.appendChild(box);
    modal.classList.remove('hidden');
}

function openProjectInNotebook(projectId) {
    const proj = sharedProjects.find(p => String(p.id) === String(projectId));
    if (!proj) return;
    const videoMeta = resolveLocalProjectVideo(proj);
    if (typeof jumpToSection === 'function') jumpToSection('projects', 'notes');
    if (typeof createNewNote === 'function') createNewNote();
    const titleEl = document.getElementById('activeNoteTitle');
    if (titleEl) {
        titleEl.value = `مشروع: ${proj.title}`;
        if (typeof updateCurrentNoteTitle === 'function') updateCurrentNoteTitle();
    }
    const editor = document.getElementById('wordRichEditor');
    if (editor) {
        const videoSnippet = (videoMeta && videoMeta.src && !/^data:/i.test(videoMeta.src))
            ? `<p><b>رابط الفيديو:</b> ${escapeHtml(videoMeta.src)}</p>`
            : (videoMeta ? `<p><b>نوع المشروع:</b> مشروع فيديو</p>` : '');
        editor.innerHTML = `<h2>${escapeHtml(proj.title)}</h2><p><b>المجال:</b> ${escapeHtml(proj.domain)} | <b>بواسطة:</b> ${escapeHtml(proj.author)} (${escapeHtml(proj.authorId || '#1001')})</p>${videoSnippet}<pre style="background:#f1f5f9; padding:12px; border-radius:8px; direction:ltr; text-align:left;">${escapeHtml(proj.content)}</pre>`;
        if (typeof updateCurrentNoteContent === 'function') updateCurrentNoteContent();
    }
    showToast('تم فتح المشروع في دفتر الملاحظات بنجاح 📝');
}

function markProjectUseful(projectId) {
    showToast('شكراً لتصويتك بأن المشروع مفيد! 👍');
}

function reportProject(projectId) {
    showToast('تم إرسال بلاغ عن المشروع للمراجعة الإدارية ⚠️');
}


/* ==================== غرفة المذاكرة ==================== */
function selectChatFriend(friendId, friendName) {
    activeChatFriendId = String(friendId || '').trim();
    renderStudyRoomMembers();
    if (activeChatFriendId && typeof pollRoomMessagesFromFreeDb === 'function') {
        pollRoomMessagesFromFreeDb();
    }
    if (typeof showToast === 'function' && activeChatFriendId) {
        showToast(`غرفة المحادثة مع ${friendName || activeChatFriendId} (${activeChatFriendId}) 💬`);
    }
}

function initStudyRoom() {
    const savedFriends = JSON.parse(localStorage.getItem('smartStudentStudyFriends') || 'null');
    studyRoomFriends = Array.isArray(savedFriends) ? savedFriends : [];
    updateStudyPomodoroDisplay();
    // When Firebase RTDB is active, bindStudyRoomPublicSync in app.js owns #onlineStudentsList and #studyChatMessages.
    const fbActive = typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0;
    if (!fbActive) {
        renderStudyRoomMembers();
    }
    if (typeof startRoomMessagesPolling === 'function') startRoomMessagesPolling();
}
function saveStudyRoomFriends() { localStorage.setItem('smartStudentStudyFriends', JSON.stringify(studyRoomFriends)); }
function openAddFriendModal() { document.getElementById('friendNameOrIdInput').value = ''; document.getElementById('friendTopicInput').value = ''; document.getElementById('lookupUserResultBox').textContent = ''; document.getElementById('addFriendModal').classList.remove('hidden'); setTimeout(() => document.getElementById('friendNameOrIdInput').focus(), 30); }
function closeAddFriendModal() { document.getElementById('addFriendModal').classList.add('hidden'); }
async function submitAddFriend() {
    const raw = (document.getElementById('friendNameOrIdInput')?.value || '').trim();
    const topic = (document.getElementById('friendTopicInput')?.value || '').trim();
    if (!raw) { showToast('اكتب اسم الصديق أو الـ ID أولاً', true); return; }

    let name = raw;
    let studentId = '';
    const idMatch = raw.match(/#\d{2,6}/);
    if (idMatch) {
        studentId = idMatch[0];
        name = raw.replace(idMatch[0], '').trim();
    } else if (/^\d{3,6}$/.test(raw)) {
        studentId = '#' + raw;
    }

    let matchedUid = '';
    if (typeof lookupRegisteredUserById === 'function') {
        const matchedUser = await lookupRegisteredUserById();
        if (matchedUser) {
            name = matchedUser.username || name || `طالب ${matchedUser.id}`;
            studentId = matchedUser.id || studentId;
            matchedUid = matchedUser.uid || '';
        }
    }

    const cleanSid = studentId.replace(/^#/, '');
    if (!matchedUid && cleanSid && typeof window.resolveUidByStudentId === 'function') {
        matchedUid = await window.resolveUidByStudentId(cleanSid);
    }

    if (!matchedUid) {
        showToast('لم يتم العثور على طالب مسجل بهذا الـ ID. تأكد من الرقم الصحيح.', true);
        return;
    }

    const myUid = window.getCurrentUid ? window.getCurrentUid() : '';
    if (myUid && typeof firebase !== 'undefined' && firebase.apps.length) {
        try {
            await firebase.database().ref(`friends/${myUid}/${matchedUid}`).set({
                uid: matchedUid,
                id: cleanSid,
                name: name || `طالب #${cleanSid}`,
                addedAt: Date.now()
            });
            if (window.BellNotifications && typeof window.BellNotifications.sendFriendRequestNotification === 'function') {
                window.BellNotifications.sendFriendRequestNotification({ recipientUid: matchedUid }).catch(() => {});
            }
        } catch (_) {}
    }

    if (!studyRoomFriends.some(f => f.studentId === '#' + cleanSid)) {
        studyRoomFriends.push({ name: name || `طالب #${cleanSid}`, studentId: '#' + cleanSid, status: topic || 'متصل للمذاكرة 📚' });
        saveStudyRoomFriends();
    }
    activeChatFriendId = '#' + cleanSid;
    closeAddFriendModal();
    showToast(`تمت إضافة ${name} (#${cleanSid}) إلى أصدقائك ✅`);
}
function renderStudyRoomMembers() {
    if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && window.ACTIVE_STUDY_CHANNEL) return;
    const container = document.getElementById('onlineStudentsList'); if (!container) return; container.innerHTML = '';
    const meDiv = document.createElement('div'); meDiv.style.marginBottom = '10px'; meDiv.style.fontSize = '13px';
    meDiv.innerHTML = `🟢 <strong class="sensitive-content">${escapeHtml(currentUser ? currentUser.username : 'أنت')}</strong> <span class="player-id-pill">${escapeHtml(currentUser ? currentUser.id : '#1001')}</span> <span style="color:#64748b;font-size:11px;">(أنت)</span>`;
    container.appendChild(meDiv);
    studyRoomFriends.forEach(f => {
        const isSelected = activeChatFriendId === f.studentId;
        const div = document.createElement('div');
        div.style.marginBottom = '10px';
        div.style.fontSize = '13px';
        div.style.cursor = 'pointer';
        div.style.padding = '6px 8px';
        div.style.borderRadius = '8px';
        div.style.background = isSelected ? 'rgba(56, 189, 248, 0.14)' : 'transparent';
        div.style.border = isSelected ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent';
        div.onclick = () => selectChatFriend(f.studentId, f.name);
        div.innerHTML = `🟢 <strong class="sensitive-content">${escapeHtml(f.name)}</strong> <span class="player-id-pill">${escapeHtml(f.studentId)}</span> ${isSelected ? '<span style="color:#2563eb;font-size:11px;font-weight:bold;">(غرفة المحادثة النشطة)</span>' : ''}<div style="color:#64748b;font-size:11px;padding-right:18px;">${escapeHtml(f.status)}</div>`;
        container.appendChild(div);
    });
    document.getElementById('studyActiveCountBadge').textContent = `🟢 ${1 + studyRoomFriends.length} طلاب نشطون الآن`;
}
function announceStudyStatus() { const st = document.getElementById('myStudyStatus').value; appendStudyChatMessage('النظام', `${currentUser ? currentUser.username : 'أنت'} غيّر حالته إلى: ${st}`, false); }
async function sendStudyMessage() {
    const inp = document.getElementById('studyChatInput');
    const txt = (inp?.value || '').trim();
    if (!txt) return;

    const senderName = currentUser ? currentUser.username : 'أنت';
    const senderId = currentUser ? currentUser.id : '#1001';
    const targetFriendId = activeChatFriendId || (studyRoomFriends[0]?.studentId || '');
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (typeof registerSeenStudyMessage === 'function') {
        registerSeenStudyMessage(msgId);
    }

    appendStudyChatMessage(senderName, txt, true);
    if (inp) inp.value = '';

    if (syncChannel) {
        syncChannel.postMessage({
            type: 'room_chat',
            id: msgId,
            sender: senderName,
            senderId,
            toId: targetFriendId,
            text: txt
        });
    }

    if (typeof sendRoomMessageToFreeDb === 'function' && freeDbUrl && firebaseAuthToken) {
        const sentToPair = targetFriendId
            ? await sendRoomMessageToFreeDb({
                id: msgId,
                sender: senderName,
                senderId,
                toId: targetFriendId,
                roomCode: battleRoomInfo?.code || '#ROOM-101',
                text: txt,
                sentAt: Date.now()
            }, targetFriendId)
            : true;

        const sentToRoom = await sendRoomMessageToFreeDb({
            id: msgId,
            sender: senderName,
            senderId,
            toId: targetFriendId,
            roomCode: battleRoomInfo?.code || '#ROOM-101',
            text: txt,
            sentAt: Date.now()
        }, '');

        if (!sentToPair && !sentToRoom && typeof showToast === 'function') {
            showToast('تعذر إرسال الرسالة عبر الخادم؛ تحقق من الاتصال أو الصلاحيات', true);
        }
    }
}
function appendStudyChatMessage(sender, text, isSelf) {
    const box = document.getElementById('studyChatMessages'), div = document.createElement('div');
    div.className = 'chat-msg ' + (isSelf ? 'chat-msg-user' : 'chat-msg-other');
    div.innerHTML = `<div style="font-size:11px;opacity:0.8;margin-bottom:3px;"><strong>${escapeHtml(sender)}</strong></div><div class="sensitive-content">${escapeHtml(text)}</div>`;
    box.appendChild(div); box.scrollTop = box.scrollHeight;
}
function updateStudyPomodoroDisplay() { const m = String(Math.floor(studyPomoSeconds / 60)).padStart(2, '0'), s = String(studyPomoSeconds % 60).padStart(2, '0'); document.getElementById('studyPomodoroTimer').textContent = `${m}:${s}`; }
function setStudyPomodoroMode(mode) { clearInterval(studyPomoInterval); studyPomoRunning = false; studyPomoMode = mode; studyPomoSeconds = mode === 'focus' ? 25 * 60 : 5 * 60; document.getElementById('studyPomoModeBadge').textContent = mode === 'focus' ? '🎯 وقت التركيز' : '☕ استراحة قصيرة'; document.getElementById('studyPomoToggleBtn').textContent = '▶️ بدء'; updateStudyPomodoroDisplay(); }
function toggleStudyPomodoro() {
    const btn = document.getElementById('studyPomoToggleBtn');
    if (studyPomoRunning) { clearInterval(studyPomoInterval); studyPomoRunning = false; btn.textContent = '▶️ بدء'; }
    else { studyPomoRunning = true; btn.textContent = '⏸️ إيقاف'; studyPomoInterval = setInterval(() => { if (studyPomoSeconds > 0) { studyPomoSeconds--; updateStudyPomodoroDisplay(); } else { clearInterval(studyPomoInterval); studyPomoRunning = false; btn.textContent = '▶️ بدء'; playGentleChime(); showToast(studyPomoMode === 'focus' ? 'انتهى وقت التركيز!' : 'انتهت الاستراحة!'); } }, 1000); }
}
