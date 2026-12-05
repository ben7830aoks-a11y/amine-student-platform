/* ==========================================================================
   groups.js  (group chats)
   - Creator = admin. Creates conversations/{gid} with type 'group'.
   - Invites: admin writes public/groupInvites/{uid}/{gid}. Nobody joins without it.
   - Accept: the invitee writes members/{self}, then removes the invite.
   - Enhanced with real member names, live typing indicators, voice notes,
     note sharing, timestamps, and AI discussion summaries.
   ========================================================================== */
(function () {
    const MAX_LEN = 500;
    const GRP_READ_KEY = 'ssp_grp_read_v1';
    let friends = [];
    let activeGid = null;
    let groupRef = null, msgRef = null, invRef = null, myGroupsRef = null;
    let myGroups = {};
    let unreadGroups = {};
    let watchedGroups = {};
    let activeMeta = null;
    let profileNames = {};
    let typingCtrl = null;
    let uiEnhanced = false;
    let grpWbInst = null;
    let pendingReply = null;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const meName = () => (window.currentUser && window.currentUser.username) || 'طالب';
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const errText = (err) => (err && (err.code || err.message)) || 'خطأ';
    const gmsg = (msg, err) => { const el = $('grpStatus'); if (el) { el.textContent = msg || ''; el.style.color = err ? '#f87171' : '#34d399'; } };

    function getReadMap() {
        try { return JSON.parse(localStorage.getItem(GRP_READ_KEY) || '{}') || {}; } catch (_) { return {}; }
    }
    function markGroupRead(gid) {
        if (!gid) return;
        const map = getReadMap();
        map[gid] = Date.now();
        try { localStorage.setItem(GRP_READ_KEY, JSON.stringify(map)); } catch (_) {}
        unreadGroups[gid] = 0;
        renderGroupList();
    }

    function fmtTime(val) {
        if (!val || typeof val !== 'number') return '';
        try { return new Date(val).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
        catch (_) { return ''; }
    }

    function clearPendingReply() {
        pendingReply = null;
        const bar = $('grpReplyBar');
        if (bar) { bar.classList.add('hidden'); bar.innerHTML = ''; }
    }

    function setPendingReply(who, snippet) {
        pendingReply = { who: String(who || 'عضو'), snippet: String(snippet || '...') };
        const bar = $('grpReplyBar');
        if (!bar) return;
        bar.classList.remove('hidden');
        bar.innerHTML = '';
        const span = document.createElement('span');
        span.textContent = `↩️ الرد على ${pendingReply.who}: ${pendingReply.snippet.slice(0, 50)}`;
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'vc-reply-cancel';
        cancel.textContent = '✕';
        cancel.onclick = clearPendingReply;
        bar.append(span, cancel);
        $('grpInput')?.focus();
    }

    function applyGrpSearchFilter() {
        const box = $('grpMessages');
        const inp = $('grpMsgSearchInput');
        if (!box || !inp) return;
        const q = inp.value.trim().toLowerCase();
        Array.from(box.children).forEach((el) => {
            const txt = (el.innerText || el.textContent || '').toLowerCase();
            el.classList.toggle('hidden', !!q && !txt.includes(q));
        });
    }

    function escapeHtml(str) {
        return String(str || '').replace(/[&<>"']/g, (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
    }

    function renderGrpHeader() {
        const header = $('grpHeader');
        if (!header) return;
        header.innerHTML = '';
        header.classList.add('pm-header-bar');

        const leftBox = document.createElement('div');
        leftBox.style.cssText = 'display:flex; align-items:center; gap:10px; min-width:0;';

        const backBtn = document.createElement('button');
        backBtn.id = 'grpBackBtn';
        backBtn.type = 'button';
        backBtn.className = 'pm-back-btn';
        backBtn.title = 'العودة لقائمة الغروبات';
        backBtn.innerHTML = '←';
        backBtn.onclick = exitGroupToGroupsList;
        leftBox.appendChild(backBtn);

        const info = document.createElement('div');
        info.className = 'pm-header-user-info';
        if (activeGid && activeMeta) {
            const isOwner = activeMeta.createdBy === me();
            info.innerHTML = `
                <div style="font-weight:800; font-size:14px; color:#0f172a; display:flex; align-items:center; gap:6px;">
                    <span>👥 ${escapeHtml(activeMeta.name || 'غروب')}</span>
                    ${isOwner ? '<span style="font-size:11px; background:rgba(37, 99, 235, 0.2); color:#0f172a; padding:2px 6px; border-radius:6px;">مشرف</span>' : ''}
                </div>
                <div style="font-size:11px; color:#64748b;">مجموعة مذاكرة مشتركة</div>
            `;
        } else {
            info.innerHTML = `
                <div style="font-weight:800; font-size:14px; color:#0f172a;">اختر غروباً أو أنشئ واحداً</div>
                <div style="font-size:11px; color:#64748b;">انقر على أي غروب لفتح الدردشة الجماعية</div>
            `;
        }
        leftBox.appendChild(info);

        const acts = document.createElement('div');
        acts.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;';

        const wbBtn = document.createElement('button');
        wbBtn.id = 'grpWbToggleBtn';
        wbBtn.type = 'button';
        wbBtn.className = 'vc-btn vc-btn-ghost' + (activeGid ? '' : ' hidden');
        wbBtn.textContent = '🎨 سبورة';
        wbBtn.onclick = () => {
            const wbMount = $('grpWhiteboardMount');
            if (!grpWbInst && window.StudyWhiteboard && wbMount) {
                grpWbInst = window.StudyWhiteboard.mount(wbMount, { getRoomId: () => activeGid || 'group:default' });
            }
            if (!grpWbInst) return;
            const open = grpWbInst.toggle();
            wbBtn.textContent = open ? '🎨 إخفاء' : '🎨 سبورة';
            wbBtn.className = 'vc-btn ' + (open ? 'vc-btn-primary' : 'vc-btn-ghost');
        };

        const aiBtn = document.createElement('button');
        aiBtn.type = 'button';
        aiBtn.className = 'vc-btn vc-btn-ai';
        aiBtn.textContent = '✨ تلخيص بالـ AI';
        aiBtn.onclick = () => {
            if (window.VoiceComms && window.VoiceComms.summarizeVisibleChat) {
                const gname = (activeMeta && activeMeta.name) || 'الغروب';
                window.VoiceComms.summarizeVisibleChat(gname, 'grpMessages', 'grpAiSummaryBox');
            }
        };
        acts.append(wbBtn, aiBtn);
        header.append(leftBox, acts);
    }

    function exitGroupToGroupsList() {
        activeGid = null;
        activeMeta = null;
        if (msgRef) { msgRef.off(); msgRef = null; }
        if (groupRef) { groupRef.off(); groupRef = null; }
        const wrap = document.querySelector('#section-groups .pm-wrap');
        if (wrap) {
            wrap.classList.remove('view-chat');
            wrap.classList.add('view-list');
        }
        $('section-groups')?.classList.remove('chat-open');
        renderGrpHeader();
        const input = $('grpInput');
        const sendBtn = $('grpSend');
        if (input) { input.disabled = true; input.value = ''; }
        if (sendBtn) sendBtn.disabled = true;
        $('grpAdminBox')?.classList.add('hidden');
        renderGroupList();
    }
    window.exitGroupToGroupsList = exitGroupToGroupsList;

    function ensureEnhancedUi() {
        if (uiEnhanced) return;
        const chatSec = document.querySelector('#section-groups .pm-chat');
        const inputRow = document.querySelector('#section-groups .pm-input-row');
        const header = $('grpHeader');
        if (!chatSec || !inputRow || !header) return;
        uiEnhanced = true;

        renderGrpHeader();

        const wbMount = document.createElement('div');
        wbMount.id = 'grpWhiteboardMount';
        chatSec.insertBefore(wbMount, $('grpMessages'));
        if (window.StudyWhiteboard) {
            grpWbInst = window.StudyWhiteboard.mount(wbMount, {
                getRoomId: () => activeGid || 'group:default'
            });
        }

        const searchInp = document.createElement('input');
        searchInp.id = 'grpMsgSearchInput';
        searchInp.type = 'text';
        searchInp.className = 'vc-chat-search';
        searchInp.placeholder = '🔍 ابحث في رسائل الغروب...';
        searchInp.oninput = applyGrpSearchFilter;
        chatSec.insertBefore(searchInp, $('grpMessages'));

        const sumBox = document.createElement('div');
        sumBox.id = 'grpAiSummaryBox';
        sumBox.className = 'vc-ai-summary hidden';
        chatSec.insertBefore(sumBox, $('grpMessages'));

        const typingEl = document.createElement('div');
        typingEl.id = 'grpTypingIndicator';
        typingEl.className = 'vc-typing-line';
        chatSec.insertBefore(typingEl, inputRow);

        const replyBar = document.createElement('div');
        replyBar.id = 'grpReplyBar';
        replyBar.className = 'vc-reply-bar hidden';
        chatSec.insertBefore(replyBar, inputRow);

        if (window.VoiceComms) {
            typingCtrl = window.VoiceComms.attachTypingIndicator($('grpInput'), () => activeGid, typingEl);

            const tools = document.createElement('div');
            tools.className = 'vc-chat-tools';
            window.VoiceComms.mountVoiceNoteControl(tools, async (marker) => {
                await sendRawGroupText(marker);
            });
            if (typeof window.VoiceComms.mountImageAttachControl === 'function') {
                window.VoiceComms.mountImageAttachControl(tools, async (marker) => {
                    await sendRawGroupText(marker);
                }, {
                    inputEl: $('grpInput'),
                    canSend: () => {
                        if (!activeGid) { gmsg('اختر غروباً أولاً', true); return false; }
                        return true;
                    }
                });
            }
            const noteBtn = document.createElement('button');
            noteBtn.type = 'button';
            noteBtn.className = 'vc-tool-icon-btn';
            noteBtn.title = 'مشاركة ملاحظتك الحالية مع الغروب';
            noteBtn.textContent = '📝';
            noteBtn.onclick = async () => {
                if (!activeGid) { gmsg('اختر غروباً أولاً', true); return; }
                const marker = window.VoiceComms.buildCurrentNoteShareMarker();
                if (!marker) { gmsg('افتح أو اكتب ملاحظة أولاً للمشاركة', true); return; }
                await sendRawGroupText(marker);
            };
            tools.appendChild(noteBtn);
            inputRow.insertBefore(tools, $('grpInput'));
        }
    }

    async function resolveProfileName(uid) {
        if (!uid) return 'عضو';
        if (uid === me()) return meName();
        if (profileNames[uid]) return profileNames[uid];
        const f = friends.find((x) => x.uid === uid);
        if (f && f.name) {
            profileNames[uid] = f.name;
            return f.name;
        }
        const d = db();
        if (!d) return uid.slice(0, 8) + '…';
        try {
            const snap = await d.ref('publicProfiles/' + uid + '/username').get();
            if (snap.exists() && snap.val()) {
                profileNames[uid] = String(snap.val());
                return profileNames[uid];
            }
        } catch (_) {}
        return uid.slice(0, 8) + '…';
    }

    // ---- friends (for choosing who to invite) ----
    function listenFriends() {
        const d = db(); const u = me();
        if (!d || !u || listenFriends.done) return;
        listenFriends.done = true;
        d.ref('friends/' + u).on('value', (snap) => {
            friends = [];
            snap.forEach((c) => {
                if (c.key !== u) {
                    const name = (c.val() || {}).name || 'صديق';
                    profileNames[c.key] = name;
                    friends.push({ uid: c.key, name });
                }
            });
            const sel = $('grpInviteSelect');
            if (sel) {
                sel.innerHTML = '';
                friends.forEach((f) => { const o = document.createElement('option'); o.value = f.uid; o.textContent = f.name; sel.appendChild(o); });
            }
        });
    }

    function watchGroupUnread(gid) {
        const d = db();
        if (!d || !gid || watchedGroups[gid]) return;
        watchedGroups[gid] = true;
        d.ref('messages/' + gid).orderByChild('createdAt').limitToLast(5).on('value', (snap) => {
            if (activeGid === gid) { markGroupRead(gid); return; }
            const readAt = getReadMap()[gid] || 0;
            let cnt = 0;
            snap.forEach((c) => {
                const m = c.val() || {};
                if (m.senderId && m.senderId !== me() && typeof m.createdAt === 'number' && m.createdAt > readAt) {
                    cnt++;
                }
            });
            unreadGroups[gid] = cnt;
            renderGroupList();
        }, () => {});
    }

    // ---- my groups (member of) and invites ----
    function listenMyGroups() {
        const d = db(); const u = me();
        if (!d || !u || myGroupsRef) return;
        myGroupsRef = d.ref('conversations');
        d.ref('userGroups/' + u).on('value', (snap) => {
            myGroups = {};
            snap.forEach((c) => {
                myGroups[c.key] = c.val() || {};
                watchGroupUnread(c.key);
            });
            renderGroupList();
        });
        invRef = d.ref('public/groupInvites/' + u);
        invRef.on('value', (snap) => {
            const box = $('grpInvites'); if (!box) return;
            box.innerHTML = '';
            let any = false;
            snap.forEach((c) => {
                any = true;
                const inv = c.val() || {};
                const row = document.createElement('div'); row.className = 'pm-friend';
                const span = document.createElement('span');
                span.textContent = `${inv.fromName || 'مشرف'} دعاك إلى «${inv.gname || 'غروب'}»`;
                const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'word-tool-btn'; ok.textContent = 'قبول';
                ok.onclick = () => acceptGroupInvite(c.key, inv);
                const no = document.createElement('button'); no.type = 'button'; no.className = 'word-tool-btn'; no.textContent = 'رفض';
                no.onclick = () => d.ref('public/groupInvites/' + u + '/' + c.key).remove().catch((e) => gmsg('تعذر الرفض: ' + errText(e), true));
                row.append(span, ok, no);
                box.appendChild(row);
            });
            if (!any) box.innerHTML = '<span class="pm-empty">لا توجد دعوات غروب</span>';
        });
    }

    function renderGroupList() {
        const box = $('grpList'); if (!box) return;
        box.innerHTML = '';
        const keys = Object.keys(myGroups);
        if (!keys.length) {
            box.innerHTML = `
                <div class="pm-empty-messenger">
                    <div style="font-size:32px; margin-bottom:6px;">👥</div>
                    <div style="font-weight:700; font-size:13px; color:#0f172a;">لست عضواً في أي غروب بعد</div>
                    <div style="font-size:11px; color:var(--c-muted);">أنشئ غروباً من النموذج بالأعلى أو اطلب دعوة من زملائك</div>
                </div>
            `;
            return;
        }
        keys.forEach((gid) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'pm-friend' + (gid === activeGid ? ' active' : '');
            const gname = myGroups[gid].name || 'غروب';
            const unread = unreadGroups[gid] || 0;

            b.innerHTML = `
                <div class="pm-friend-avatar" style="border-color:#10b981; color:#0f172a;">
                    <span>👥</span>
                </div>
                <div class="pm-friend-info">
                    <span class="pm-friend-name">${escapeHtml(gname)}</span>
                    <span class="pm-friend-sub">مجموعة مذاكرة · انقر للدخول</span>
                </div>
                ${unread > 0 ? `<span class="pm-unread-badge">${unread > 9 ? '9+' : unread}</span>` : ''}
            `;
            b.onclick = () => openGroup(gid);
            box.appendChild(b);
        });
    }

    // ---- create (admin) ----
    window.grpCreate = async function () {
        const d = db(); const u = me();
        if (!d || !u) { gmsg('سجّل الدخول أولاً', true); return; }
        const name = String(($('grpName') && $('grpName').value) || '').trim().slice(0, 60);
        if (!name) { gmsg('اكتب اسم الغروب', true); return; }
        const gid = 'g_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        try {
            await d.ref('conversations/' + gid).set({
                type: 'group', name, createdBy: u, createdAt: ts(),
                members: { [u]: true }
            });
            await d.ref('userGroups/' + u + '/' + gid).set({ name });
            $('grpName').value = '';
            gmsg('تم إنشاء الغروب ✅ ادعُ أعضاءك منه');
            openGroup(gid);
        } catch (err) { gmsg('تعذر إنشاء الغروب: ' + errText(err), true); }
    };

    // ---- invite (admin) ----
    window.grpInvite = async function () {
        const d = db();
        if (!activeGid || !activeMeta || activeMeta.createdBy !== me()) { gmsg('المشرف فقط يدعو الأعضاء', true); return; }
        const sel = $('grpInviteSelect');
        const uid = sel && sel.value;
        if (!uid) { gmsg('اختر صديقاً', true); return; }
        try {
            await d.ref('public/groupInvites/' + uid + '/' + activeGid).set({
                fromUid: me(), fromName: meName(), gname: activeMeta.name || 'غروب'
            });
            gmsg('تم إرسال الدعوة ✅');
        } catch (err) { gmsg('تعذر إرسال الدعوة: ' + errText(err), true); }
    };

    // ---- accept (invitee): join, then remove the invite ----
    async function acceptGroupInvite(gid, inv) {
        const d = db(); const u = me();
        try {
            await d.ref('conversations/' + gid + '/members/' + u).set(true);
            await d.ref('userGroups/' + u + '/' + gid).set({ name: inv.gname || 'غروب' });
            await d.ref('public/groupInvites/' + u + '/' + gid).remove();
            gmsg('انضممت إلى الغروب ✅');
            openGroup(gid);
        } catch (err) { gmsg('تعذر الانضمام: ' + errText(err), true); }
    }

    // ---- open a group ----
    function openGroup(gid) {
        const d = db(); const u = me();
        if (!d || !u) return;
        activeGid = gid;
        clearPendingReply();
        markGroupRead(gid);
        if (msgRef) msgRef.off();
        if (groupRef) groupRef.off();

        // تبديل العرض إلى شاشة الدردشة الجماعية الموسعة
        const wrap = document.querySelector('#section-groups .pm-wrap');
        if (wrap) {
            wrap.classList.remove('view-list');
            wrap.classList.add('view-chat');
        }
        $('section-groups')?.classList.add('chat-open');

        renderGrpHeader();
        $('grpWbToggleBtn')?.classList.remove('hidden');
        if (window.VoiceComms) {
            window.VoiceComms.joinRoom(gid);
            if (typingCtrl) typingCtrl.registerRoom(gid);
        }
        if (grpWbInst) grpWbInst.switchRoom(gid);

        groupRef = d.ref('conversations/' + gid);
        groupRef.on('value', (snap) => {
            const titleEl = $('grpHeaderTitle') || $('grpHeader');
            if (!snap.exists()) { if (titleEl) titleEl.textContent = 'الغروب غير متاح'; return; }
            activeMeta = snap.val() || {};
            if (titleEl) {
                titleEl.textContent = '👥 ' + (activeMeta.name || 'غروب') + (activeMeta.createdBy === u ? ' · أنت المشرف' : '');
            }
            $('grpInput').disabled = false; $('grpSend').disabled = false;
            $('grpAdminBox').classList.toggle('hidden', activeMeta.createdBy !== u);
            drawMembers();
            renderGroupList();
        }, (err) => gmsg('تعذر فتح الغروب: ' + errText(err), true));

        msgRef = d.ref('messages/' + gid).orderByChild('createdAt').limitToLast(80);
        msgRef.on('value', (snap) => {
            const box = $('grpMessages'); box.innerHTML = '';
            markGroupRead(gid);
            snap.forEach((c) => {
                const m = c.val() || {};
                const mine = m.senderId === u;
                const row = document.createElement('div');
                row.className = 'pm-msg ' + (mine ? 'pm-msg-mine' : 'pm-msg-theirs');

                const tStr = fmtTime(m.createdAt);
                const cachedWho = mine ? '' : (m.senderName || (m.senderId && profileNames[m.senderId]) || 'عضو');
                const meta = document.createElement('div');
                meta.className = 'pm-msg-meta';
                meta.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px;';
                const whoSpan = document.createElement('span');
                whoSpan.textContent = [cachedWho, tStr].filter(Boolean).join(' · ');
                if (!mine && !m.senderName && m.senderId && !profileNames[m.senderId]) {
                    resolveProfileName(m.senderId).then((resolved) => {
                        if (resolved && whoSpan.isConnected) {
                            whoSpan.textContent = [resolved, tStr].filter(Boolean).join(' · ');
                        }
                    });
                }
                const rBtn = document.createElement('button');
                rBtn.type = 'button';
                rBtn.className = 'vc-msg-reply-btn';
                rBtn.textContent = '↩️';
                rBtn.title = 'رد على الرسالة';
                rBtn.onclick = () => {
                    const senderLabel = mine ? 'أنت' : (m.senderName || (m.senderId && profileNames[m.senderId]) || 'عضو');
                    setPendingReply(senderLabel, m.text || '');
                };
                meta.append(whoSpan, rBtn);
                row.appendChild(meta);

                const body = document.createElement('div');
                if (window.VoiceComms && window.VoiceComms.renderMessageBody) {
                    window.VoiceComms.renderMessageBody(body, m.text || '');
                } else {
                    body.textContent = m.text || '';
                }
                row.appendChild(body);
                box.appendChild(row);
            });
            applyGrpSearchFilter();
            box.scrollTop = box.scrollHeight;
        }, (err) => gmsg('تعذر تحميل الرسائل: ' + errText(err), true));
    }

    async function drawMembers() {
        const box = $('grpMembers'); if (!box || !activeMeta) return;
        box.innerHTML = '';
        const members = activeMeta.members || {};
        for (const uid of Object.keys(members)) {
            const row = document.createElement('div'); row.className = 'pm-friend';
            const span = document.createElement('span');
            const label = await resolveProfileName(uid);
            span.textContent = (uid === activeMeta.createdBy ? '👑 ' : '👤 ') + label;
            row.appendChild(span);
            if (activeMeta.createdBy === me() && uid !== me()) {
                const del = document.createElement('button'); del.type = 'button'; del.className = 'word-tool-btn'; del.textContent = 'إخراج';
                del.onclick = () => db().ref('conversations/' + activeGid + '/members/' + uid).remove().catch((e) => gmsg('تعذر الإخراج: ' + errText(e), true));
                row.appendChild(del);
            }
            box.appendChild(row);
        }
    }

    async function sendRawGroupText(rawText) {
        const d = db();
        const u = me();
        let composed = String(rawText || '').trim();
        if (pendingReply && window.VoiceComms && typeof window.VoiceComms.encodeReplyPrefix === 'function') {
            composed = window.VoiceComms.encodeReplyPrefix(pendingReply.who, pendingReply.snippet) + composed;
        }
        const text = composed.slice(0, MAX_LEN);
        if (!text || !activeGid || !d || !u) return false;
        if (activeMeta && activeMeta.members && !activeMeta.members[u]) {
            gmsg('لم تعد عضواً في هذا الغروب', true);
            return false;
        }
        try {
            await d.ref('messages/' + activeGid).push().set({ senderId: u, text, createdAt: ts() });
            clearPendingReply();
            markGroupRead(activeGid);
            if (window.VoiceComms) window.VoiceComms.sendWs({ type: 'chat:typing', typing: false });
            return true;
        } catch (err) {
            gmsg('تعذر الإرسال: ' + errText(err), true);
            return false;
        }
    }

    async function sendGroupMessage() {
        const input = $('grpInput');
        const text = String(input.value || '').trim().slice(0, MAX_LEN);
        if (!text || !activeGid) return;
        input.value = '';
        const ok = await sendRawGroupText(text);
        if (!ok) input.value = text;
    }

    window.grpAcceptInvite = acceptGroupInvite;

    window.openGroups = function (btnEl) {
        if (typeof showMainSection === 'function') showMainSection('groups', btnEl || $('navGroups'));
        else { document.querySelectorAll('.main-section').forEach((s) => s.classList.add('hidden')); $('section-groups')?.classList.remove('hidden'); }
        document.body.classList.add('in-messenger-view');
        document.getElementById('appScreen')?.classList.add('in-messenger-view');
        ensureEnhancedUi();
        const wrap = document.querySelector('#section-groups .pm-wrap');
        if (wrap && !activeGid) {
            wrap.classList.remove('view-chat');
            wrap.classList.add('view-list');
        }
        renderGrpHeader();
        listenFriends(); listenMyGroups();
    };

    document.addEventListener('DOMContentLoaded', () => {
        ensureEnhancedUi();
        $('grpSend')?.addEventListener('click', sendGroupMessage);
        $('grpInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendGroupMessage(); } });
    });
})();
