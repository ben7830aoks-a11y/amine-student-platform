/* ==========================================================================
   private-chat.js
   Private one-to-one chat between two friends:
   - Inline "Add Friend by Student ID" right in the sidebar
   - Live online status dot from publicProfiles/{uid}/online
   - Live typing indicator via VoiceComms (/ws)
   - Voice notes (mic), shared note cards, timestamps, and AI chat summary
   ========================================================================== */
(function () {
    const MAX_LEN = 500;
    const READ_STORE_KEY = 'ssp_pm_read_v1';
    let friends = [];
    let onlineMap = {};
    let unreadMap = {};
    let watchedLastMsg = {};
    let activeFriend = null;
    let activeConvId = null;
    let msgRef = null;
    let friendsRef = null;
    let typingCtrl = null;
    let uiEnhanced = false;
    let pendingReply = null;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const toast = (msg, err) => { if (typeof showToast === 'function') showToast(msg, !!err); };

    function getReadMap() {
        try { return JSON.parse(localStorage.getItem(READ_STORE_KEY) || '{}') || {}; } catch (_) { return {}; }
    }
    function markConvRead(convId) {
        if (!convId) return;
        const map = getReadMap();
        map[convId] = Date.now();
        try { localStorage.setItem(READ_STORE_KEY, JSON.stringify(map)); } catch (_) {}
        if (activeFriend) {
            unreadMap[activeFriend.uid] = 0;
            renderFriends();
        }
    }

    function convIdWith(otherUid) {
        return 'dm_' + [me(), otherUid].sort().join('_');
    }

    function fmtTime(ts) {
        if (!ts || typeof ts !== 'number') return '';
        try {
            return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (_) { return ''; }
    }

    function clearPendingReply() {
        pendingReply = null;
        const bar = $('pmReplyBar');
        if (bar) { bar.classList.add('hidden'); bar.innerHTML = ''; }
    }

    function setPendingReply(who, snippet) {
        pendingReply = { who: String(who || 'صديق'), snippet: String(snippet || '...') };
        const bar = $('pmReplyBar');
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
        $('pmInput')?.focus();
    }

    function applyMessageSearchFilter() {
        const box = $('pmMessages');
        const inp = $('pmMsgSearchInput');
        if (!box || !inp) return;
        const q = inp.value.trim().toLowerCase();
        Array.from(box.children).forEach((el) => {
            const txt = (el.innerText || el.textContent || '').toLowerCase();
            el.classList.toggle('hidden', !!q && !txt.includes(q));
        });
    }

    function ensureEnhancedUi() {
        if (uiEnhanced) return;
        const aside = document.querySelector('#section-messages .pm-friends');
        const chatSec = document.querySelector('#section-messages .pm-chat');
        const inputRow = document.querySelector('#section-messages .pm-input-row');
        if (!aside || !chatSec || !inputRow) return;
        uiEnhanced = true;

        // 1) Add friend by ID box inside sidebar
        if (!$('pmAddFriendInput')) {
            const box = document.createElement('div');
            box.className = 'pm-add-friend-box';
            const inp = document.createElement('input');
            inp.id = 'pmAddFriendInput';
            inp.className = 'pm-input';
            inp.placeholder = 'أضف صديق بـ ID (6 أرقام)';
            inp.maxLength = 12;
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'word-tool-btn';
            addBtn.textContent = '➕';
            addBtn.title = 'إضافة صديق بالـ ID';
            const doAdd = () => addFriendById(inp.value);
            addBtn.onclick = doAdd;
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
            box.append(inp, addBtn);
            const listEl = $('pmFriendList');
            aside.insertBefore(box, listEl);
        }

        // 2) Voice Call + AI Summary buttons in header + Search + Summary box
        const header = $('pmHeader');
        if (header && !$('pmAiSummaryBtn')) {
            header.classList.add('pm-header-bar');
            const titleSpan = document.createElement('span');
            titleSpan.id = 'pmHeaderTitle';
            titleSpan.textContent = header.textContent || 'اختر صديقاً لبدء المحادثة';
            header.textContent = '';

            const acts = document.createElement('div');
            acts.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;';

            const callBtn = document.createElement('button');
            callBtn.id = 'pmVoiceCallBtn';
            callBtn.type = 'button';
            callBtn.className = 'vc-btn vc-btn-ok hidden';
            callBtn.textContent = '📞 اتصال صوتي';
            callBtn.onclick = () => {
                if (!activeFriend) { toast('اختر صديقاً أولاً', true); return; }
                if (window.DmCallManager) {
                    window.DmCallManager.startCall(activeFriend.uid, activeFriend.name);
                }
            };

            const aiBtn = document.createElement('button');
            aiBtn.id = 'pmAiSummaryBtn';
            aiBtn.type = 'button';
            aiBtn.className = 'vc-btn vc-btn-ai';
            aiBtn.textContent = '✨ تلخيص النقاش بالـ AI';
            aiBtn.onclick = () => {
                if (window.VoiceComms && window.VoiceComms.summarizeVisibleChat) {
                    const who = activeFriend ? activeFriend.name : 'المحادثة الخاصة';
                    window.VoiceComms.summarizeVisibleChat(who, 'pmMessages', 'pmAiSummaryBox');
                }
            };
            acts.append(callBtn, aiBtn);
            header.append(titleSpan, acts);

            const searchInp = document.createElement('input');
            searchInp.id = 'pmMsgSearchInput';
            searchInp.type = 'text';
            searchInp.className = 'vc-chat-search';
            searchInp.placeholder = '🔍 ابحث داخل المحادثة...';
            searchInp.oninput = applyMessageSearchFilter;
            chatSec.insertBefore(searchInp, $('pmMessages'));

            const sumBox = document.createElement('div');
            sumBox.id = 'pmAiSummaryBox';
            sumBox.className = 'vc-ai-summary hidden';
            chatSec.insertBefore(sumBox, $('pmMessages'));
        }

        // 3) Typing line + reply bar + voice note + share note controls
        if (!$('pmTypingIndicator')) {
            const typingEl = document.createElement('div');
            typingEl.id = 'pmTypingIndicator';
            typingEl.className = 'vc-typing-line';
            chatSec.insertBefore(typingEl, inputRow);
            if (window.VoiceComms) {
                typingCtrl = window.VoiceComms.attachTypingIndicator($('pmInput'), () => activeConvId, typingEl);
            }
        }

        if (!$('pmReplyBar')) {
            const replyBar = document.createElement('div');
            replyBar.id = 'pmReplyBar';
            replyBar.className = 'vc-reply-bar hidden';
            chatSec.insertBefore(replyBar, inputRow);
        }

        if (!$('pmVoiceTools') && window.VoiceComms) {
            const tools = document.createElement('div');
            tools.id = 'pmVoiceTools';
            tools.className = 'vc-chat-tools';
            window.VoiceComms.mountVoiceNoteControl(tools, async (marker) => {
                await sendRawText(marker);
            });
            if (typeof window.VoiceComms.mountImageAttachControl === 'function') {
                window.VoiceComms.mountImageAttachControl(tools, async (marker) => {
                    await sendRawText(marker);
                }, {
                    inputEl: $('pmInput'),
                    canSend: () => {
                        if (!activeConvId) { toast('اختر صديقاً أولاً', true); return false; }
                        return true;
                    }
                });
            }
            const noteBtn = document.createElement('button');
            noteBtn.type = 'button';
            noteBtn.className = 'vc-tool-icon-btn';
            noteBtn.title = 'مشاركة ملاحظتك الحالية';
            noteBtn.textContent = '📝';
            noteBtn.onclick = async () => {
                if (!activeConvId) { toast('اختر صديقاً أولاً', true); return; }
                const marker = window.VoiceComms.buildCurrentNoteShareMarker();
                if (!marker) { toast('افتح أو اكتب ملاحظة أولاً للمشاركة', true); return; }
                await sendRawText(marker);
            };
            tools.appendChild(noteBtn);
            inputRow.insertBefore(tools, $('pmInput'));
        }
    }

    async function addFriendById(raw) {
        const d = db();
        const u = me();
        const sid = String(raw || '').replace(/^#/, '').trim();
        if (!d || !u) { toast('سجّل الدخول أولاً', true); return; }
        if (!sid) { toast('أدخل رقم ID الصديق', true); return; }
        if (window.currentUser && sid === String(window.currentUser.id)) {
            toast('هذا هو رقم ID الخاص بك', true);
            return;
        }
        try {
            const targetUid = window.resolveUidByStudentId ? await window.resolveUidByStudentId(sid) : null;
            if (!targetUid) { toast('لم يتم العثور على طالب بهذا الـ ID', true); return; }
            const profSnap = await d.ref('publicProfiles/' + targetUid).get();
            const prof = profSnap.exists() ? (profSnap.val() || {}) : {};
            const name = String(prof.username || prof.name || ('طالب #' + sid)).slice(0, 40);
            await d.ref('friends/' + u + '/' + targetUid).set({
                uid: targetUid,
                id: sid,
                name,
                addedAt: Date.now()
            });
            const inp = $('pmAddFriendInput');
            if (inp) inp.value = '';
            toast('تمت إضافة ' + name + ' إلى أصدقائك ✅');
        } catch (err) {
            toast('تعذر إضافة الصديق: ' + ((err && err.code) || 'خطأ'), true);
        }
    }

    function watchFriendUnread(fUid) {
        const d = db();
        if (!d || !fUid || watchedLastMsg[fUid]) return;
        const cid = convIdWith(fUid);
        watchedLastMsg[fUid] = true;
        d.ref('messages/' + cid).orderByChild('createdAt').limitToLast(5).on('value', (snap) => {
            if (activeConvId === cid) {
                markConvRead(cid);
                return;
            }
            const readAt = getReadMap()[cid] || 0;
            let cnt = 0;
            snap.forEach((child) => {
                const m = child.val() || {};
                if (m.senderId && m.senderId !== me() && typeof m.createdAt === 'number' && m.createdAt > readAt) {
                    cnt++;
                }
            });
            unreadMap[fUid] = cnt;
            renderFriends();
        }, () => {});
    }

    // ---- friends list (from friends/{uid}) ----
    function listenFriends() {
        const d = db();
        const u = me();
        if (!d || !u || friendsRef) return;
        friendsRef = d.ref('friends/' + u);
        friendsRef.on('value', (snap) => {
            friends = [];
            snap.forEach((child) => {
                const v = child.val() || {};
                if (child.key && child.key !== u) {
                    const fUid = child.key;
                    friends.push({ uid: fUid, name: v.name || v.id || 'صديق' });
                    if (onlineMap[fUid] === undefined) {
                        onlineMap[fUid] = false;
                        d.ref('publicProfiles/' + fUid + '/online').on('value', (s) => {
                            onlineMap[fUid] = s.val() === true;
                            renderFriends();
                        });
                    }
                    watchFriendUnread(fUid);
                }
            });
            renderFriends();
        });
    }

    function renderFriends() {
        const list = $('pmFriendList');
        if (!list) return;
        list.innerHTML = '';
        if (!friends.length) {
            list.innerHTML = '<span class="pm-empty">لا يوجد أصدقاء بعد. أضف صديقاً برقم الـ ID بالأعلى أو من غرفة المذاكرة.</span>';
            return;
        }
        friends.forEach((f) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'pm-friend' + (activeFriend && activeFriend.uid === f.uid ? ' active' : '');
            const nameSpan = document.createElement('span');
            nameSpan.textContent = f.name;
            const right = document.createElement('span');
            right.style.cssText = 'display:inline-flex; align-items:center; gap:6px;';
            const unread = unreadMap[f.uid] || 0;
            if (unread > 0) {
                const badge = document.createElement('span');
                badge.className = 'pm-unread-badge';
                badge.textContent = unread > 9 ? '9+' : String(unread);
                right.appendChild(badge);
            }
            const dot = document.createElement('span');
            dot.className = 'pm-online-dot' + (onlineMap[f.uid] ? ' on' : '');
            dot.title = onlineMap[f.uid] ? 'متصل الآن' : 'غير متصل';
            right.appendChild(dot);
            b.append(nameSpan, right);
            b.onclick = () => openChat(f);
            list.appendChild(b);
        });
    }

    // ---- open a conversation with a friend ----
    async function openChat(friend) {
        const d = db();
        if (!d || !me()) { toast('سجّل الدخول أولاً', true); return; }
        activeFriend = friend;
        activeConvId = convIdWith(friend.uid);
        clearPendingReply();
        markConvRead(activeConvId);
        renderFriends();
        const titleEl = $('pmHeaderTitle') || $('pmHeader');
        if (titleEl) {
            titleEl.textContent = '💬 ' + friend.name + (onlineMap[friend.uid] ? ' · 🟢 متصل' : '');
        }
        $('pmVoiceCallBtn')?.classList.remove('hidden');
        $('pmInput').disabled = false;
        $('pmSend').disabled = false;

        if (window.VoiceComms) {
            window.VoiceComms.joinRoom(activeConvId);
            if (typingCtrl) typingCtrl.registerRoom(activeConvId);
        }

        try {
            await d.ref('conversations/' + activeConvId).set({
                type: 'direct',
                createdBy: me(),
                createdAt: firebase.database.ServerValue.TIMESTAMP,
                members: { [me()]: true, [friend.uid]: true }
            });
        } catch (_) { /* already exists */ }
        listenMessages();
    }

    function listenMessages() {
        const d = db();
        if (msgRef) msgRef.off();
        msgRef = d.ref('messages/' + activeConvId).orderByChild('createdAt').limitToLast(80);
        msgRef.on('value', (snap) => {
            const box = $('pmMessages');
            box.innerHTML = '';
            markConvRead(activeConvId);
            snap.forEach((child) => {
                const m = child.val() || {};
                const row = document.createElement('div');
                const mine = m.senderId === me();
                row.className = 'pm-msg ' + (mine ? 'pm-msg-mine' : 'pm-msg-theirs');

                const meta = document.createElement('div');
                meta.className = 'pm-msg-meta';
                meta.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px;';
                const tSpan = document.createElement('span');
                tSpan.textContent = fmtTime(m.createdAt) || '';
                const rBtn = document.createElement('button');
                rBtn.type = 'button';
                rBtn.className = 'vc-msg-reply-btn';
                rBtn.textContent = '↩️';
                rBtn.title = 'رد على الرسالة';
                rBtn.onclick = () => setPendingReply(mine ? 'أنت' : (activeFriend ? activeFriend.name : 'صديق'), m.text || '');
                meta.append(tSpan, rBtn);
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
            applyMessageSearchFilter();
            box.scrollTop = box.scrollHeight;
        }, (err) => toast('تعذر تحميل الرسائل: ' + ((err && err.code) || 'خطأ'), true));
    }

    async function sendRawText(rawText) {
        let composed = String(rawText || '').trim();
        if (pendingReply && window.VoiceComms && typeof window.VoiceComms.encodeReplyPrefix === 'function') {
            composed = window.VoiceComms.encodeReplyPrefix(pendingReply.who, pendingReply.snippet) + composed;
        }
        const text = composed.slice(0, MAX_LEN);
        if (!text || !activeConvId) return false;
        const d = db();
        try {
            await d.ref('messages/' + activeConvId).push().set({
                senderId: me(),
                text,
                createdAt: firebase.database.ServerValue.TIMESTAMP
            });
            clearPendingReply();
            markConvRead(activeConvId);
            if (window.VoiceComms) window.VoiceComms.sendWs({ type: 'chat:typing', typing: false });
            return true;
        } catch (err) {
            toast('تعذر إرسال الرسالة: ' + ((err && err.code) || 'خطأ'), true);
            return false;
        }
    }

    async function sendMessage() {
        const input = $('pmInput');
        const text = String(input.value || '').trim().slice(0, MAX_LEN);
        if (!text || !activeConvId) return;
        input.value = '';
        const ok = await sendRawText(text);
        if (!ok) input.value = text;
    }

    window.openPrivateMessages = function openPrivateMessages(btnEl) {
        if (typeof showMainSection === 'function') showMainSection('messages', btnEl || $('navMessages'));
        else {
            document.querySelectorAll('.main-section').forEach((s) => s.classList.add('hidden'));
            $('section-messages')?.classList.remove('hidden');
        }
        ensureEnhancedUi();
        listenFriends();
    };

    window.openPrivateChatWithFriend = async function openPrivateChatWithFriend(uid, name) {
        window.openPrivateMessages($('navMessages'));
        if (uid) {
            await openChat({ uid, name: name || 'صديق' });
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        ensureEnhancedUi();
        $('pmSend')?.addEventListener('click', sendMessage);
        $('pmInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendMessage(); } });
    });
})();
