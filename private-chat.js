/* ==========================================================================
   private-chat.js
   Private one-to-one chat between two friends.
   - One conversation per pair, with a deterministic id: dm_<uidA>_<uidB> (sorted).
   - conversations/{id} lists both members; messages/{id}/{msg} hold the text.
   - Security rules allow reading and writing only for members.
   ========================================================================== */
(function () {
    const MAX_LEN = 500;
    let friends = [];
    let activeFriend = null;
    let activeConvId = null;
    let msgRef = null;
    let friendsRef = null;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const toast = (msg, err) => { if (typeof showToast === 'function') showToast(msg, !!err); };

    function convIdWith(otherUid) {
        return 'dm_' + [me(), otherUid].sort().join('_');
    }

    // ---- friends list (from friends/{uid}) ----
    function listenFriends() {
        const d = db();
        const u = me();
        if (!d || !u || friendsRef) return;
        friendsRef = d.ref('friends/' + u);
        friendsRef.on('value', (snap) => {
            friends = [];
            snap.forEach(child => {
                const v = child.val() || {};
                if (child.key && child.key !== u) friends.push({ uid: child.key, name: v.name || v.id || 'صديق' });
            });
            renderFriends();
        });
    }

    function renderFriends() {
        const list = $('pmFriendList');
        if (!list) return;
        list.innerHTML = '';
        if (!friends.length) {
            list.innerHTML = '<span class="pm-empty">لا يوجد أصدقاء بعد. أضف صديقاً من قسم غرفة المذاكرة.</span>';
            return;
        }
        friends.forEach(f => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'pm-friend' + (activeFriend && activeFriend.uid === f.uid ? ' active' : '');
            b.textContent = f.name;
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
        renderFriends();
        $('pmHeader').textContent = '💬 ' + friend.name;
        $('pmInput').disabled = false;
        $('pmSend').disabled = false;

        try {
            const convRef = d.ref('conversations/' + activeConvId);
            const snap = await convRef.get();
            if (!snap.exists()) {
                await convRef.set({
                    type: 'direct',
                    createdBy: me(),
                    createdAt: firebase.database.ServerValue.TIMESTAMP,
                    members: { [me()]: true, [friend.uid]: true }
                });
            }
        } catch (err) {
            toast('تعذر فتح المحادثة: ' + ((err && err.code) || 'خطأ'), true);
            return;
        }
        listenMessages();
    }

    function listenMessages() {
        const d = db();
        if (msgRef) msgRef.off();
        msgRef = d.ref('messages/' + activeConvId).orderByChild('createdAt').limitToLast(80);
        msgRef.on('value', (snap) => {
            const box = $('pmMessages');
            box.innerHTML = '';
            snap.forEach(child => {
                const m = child.val() || {};
                const row = document.createElement('div');
                const mine = m.senderId === me();
                row.className = 'pm-msg ' + (mine ? 'pm-msg-mine' : 'pm-msg-theirs');
                row.textContent = m.text || '';
                box.appendChild(row);
            });
            box.scrollTop = box.scrollHeight;
        }, (err) => toast('تعذر تحميل الرسائل: ' + ((err && err.code) || 'خطأ'), true));
    }

    async function sendMessage() {
        const input = $('pmInput');
        const text = String(input.value || '').trim().slice(0, MAX_LEN);
        if (!text || !activeConvId) return;
        const d = db();
        input.value = '';
        try {
            await d.ref('messages/' + activeConvId).push().set({
                senderId: me(),
                text,
                createdAt: firebase.database.ServerValue.TIMESTAMP
            });
        } catch (err) {
            toast('تعذر إرسال الرسالة: ' + ((err && err.code) || 'خطأ'), true);
            input.value = text;
        }
    }

    window.openPrivateMessages = function openPrivateMessages(btnEl) {
        if (typeof showMainSection === 'function') showMainSection('messages', btnEl || $('navMessages'));
        else {
            document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
            $('section-messages')?.classList.remove('hidden');
        }
        listenFriends();
    };

    document.addEventListener('DOMContentLoaded', () => {
        $('pmSend')?.addEventListener('click', sendMessage);
        $('pmInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendMessage(); } });
    });
})();
