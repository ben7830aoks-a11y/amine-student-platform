/* ==========================================================================
   groups.js  (group chats)
   - Creator = admin. Creates conversations/{gid} with type 'group'.
   - Invites: admin writes public/groupInvites/{uid}/{gid}. Nobody joins without it.
   - Accept: the invitee writes members/{self}, then removes the invite.
   - Admin can remove members. Messages use the same rules as private chats.
   ========================================================================== */
(function () {
    const MAX_LEN = 500;
    let friends = [];
    let activeGid = null;
    let groupRef = null, msgRef = null, invRef = null, myGroupsRef = null;
    let myGroups = {};
    let activeMeta = null;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const meName = () => (window.currentUser && window.currentUser.username) || 'طالب';
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const errText = (err) => (err && (err.code || err.message)) || 'خطأ';
    const gmsg = (msg, err) => { const el = $('grpStatus'); if (el) { el.textContent = msg || ''; el.style.color = err ? '#f87171' : '#34d399'; } };

    // ---- friends (for choosing who to invite) ----
    function listenFriends() {
        const d = db(); const u = me();
        if (!d || !u || listenFriends.done) return;
        listenFriends.done = true;
        d.ref('friends/' + u).on('value', (snap) => {
            friends = [];
            snap.forEach(c => { if (c.key !== u) friends.push({ uid: c.key, name: (c.val() || {}).name || 'صديق' }); });
            const sel = $('grpInviteSelect');
            if (sel) {
                sel.innerHTML = '';
                friends.forEach(f => { const o = document.createElement('option'); o.value = f.uid; o.textContent = f.name; sel.appendChild(o); });
            }
        });
    }

    // ---- my groups (member of) and invites ----
    function listenMyGroups() {
        const d = db(); const u = me();
        if (!d || !u || myGroupsRef) return;
        myGroupsRef = d.ref('conversations');
        // Read the groups I belong to through my membership index.
        d.ref('userGroups/' + u).on('value', (snap) => {
            myGroups = {};
            snap.forEach(c => { myGroups[c.key] = c.val() || {}; });
            renderGroupList();
        });
        invRef = d.ref('public/groupInvites/' + u);
        invRef.on('value', (snap) => {
            const box = $('grpInvites'); if (!box) return;
            box.innerHTML = '';
            let any = false;
            snap.forEach(c => {
                any = true;
                const inv = c.val() || {};
                const row = document.createElement('div'); row.className = 'pm-friend';
                const span = document.createElement('span');
                span.textContent = `${inv.fromName || 'مشرف'} دعاك إلى «${inv.gname || 'غروب'}»`;
                const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'word-tool-btn'; ok.textContent = 'قبول';
                ok.onclick = () => acceptGroupInvite(c.key, inv);
                const no = document.createElement('button'); no.type = 'button'; no.className = 'word-tool-btn'; no.textContent = 'رفض';
                no.onclick = () => d.ref('public/groupInvites/' + u + '/' + c.key).remove().catch(e => gmsg('تعذر الرفض: ' + errText(e), true));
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
        if (!keys.length) { box.innerHTML = '<span class="pm-empty">لست عضواً في أي غروب بعد</span>'; return; }
        keys.forEach(gid => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'pm-friend' + (gid === activeGid ? ' active' : '');
            b.textContent = myGroups[gid].name || 'غروب';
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
        if (msgRef) msgRef.off();
        if (groupRef) groupRef.off();
        groupRef = d.ref('conversations/' + gid);
        groupRef.on('value', (snap) => {
            if (!snap.exists()) { $('grpHeader').textContent = 'الغروب غير متاح'; return; }
            activeMeta = snap.val() || {};
            $('grpHeader').textContent = '👥 ' + (activeMeta.name || 'غروب') + (activeMeta.createdBy === u ? ' · أنت المشرف' : '');
            $('grpInput').disabled = false; $('grpSend').disabled = false;
            $('grpAdminBox').classList.toggle('hidden', activeMeta.createdBy !== u);
            drawMembers();
            renderGroupList();
        }, (err) => gmsg('تعذر فتح الغروب: ' + errText(err), true));
        msgRef = d.ref('messages/' + gid).orderByChild('createdAt').limitToLast(80);
        msgRef.on('value', (snap) => {
            const box = $('grpMessages'); box.innerHTML = '';
            snap.forEach(c => {
                const m = c.val() || {};
                const row = document.createElement('div');
                row.className = 'pm-msg ' + (m.senderId === u ? 'pm-msg-mine' : 'pm-msg-theirs');
                row.textContent = (m.senderId === u ? '' : (m.senderName || 'عضو') + ': ') + (m.text || '');
                box.appendChild(row);
            });
            box.scrollTop = box.scrollHeight;
        }, (err) => gmsg('تعذر تحميل الرسائل: ' + errText(err), true));
    }

    function drawMembers() {
        const box = $('grpMembers'); if (!box || !activeMeta) return;
        box.innerHTML = '';
        const members = activeMeta.members || {};
        Object.keys(members).forEach(uid => {
            const row = document.createElement('div'); row.className = 'pm-friend';
            const span = document.createElement('span');
            span.textContent = (uid === activeMeta.createdBy ? '👑 ' : '') + uid.slice(0, 8) + '…';
            row.appendChild(span);
            if (activeMeta.createdBy === me() && uid !== me()) {
                const del = document.createElement('button'); del.type = 'button'; del.className = 'word-tool-btn'; del.textContent = 'إخراج';
                del.onclick = () => db().ref('conversations/' + activeGid + '/members/' + uid).remove().catch(e => gmsg('تعذر الإخراج: ' + errText(e), true));
                row.appendChild(del);
            }
            box.appendChild(row);
        });
    }

    async function sendGroupMessage() {
        const input = $('grpInput');
        const text = String(input.value || '').trim().slice(0, MAX_LEN);
        if (!text || !activeGid) return;
        input.value = '';
        try {
            await db().ref('messages/' + activeGid).push().set({ senderId: me(), senderName: meName(), text, createdAt: ts() });
        } catch (err) { gmsg('تعذر الإرسال: ' + errText(err), true); input.value = text; }
    }

    window.grpAcceptInvite = acceptGroupInvite;

    window.openGroups = function (btnEl) {
        if (typeof showMainSection === 'function') showMainSection('groups', btnEl || $('navGroups'));
        else { document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden')); $('section-groups')?.classList.remove('hidden'); }
        listenFriends(); listenMyGroups();
    };

    document.addEventListener('DOMContentLoaded', () => {
        $('grpSend')?.addEventListener('click', sendGroupMessage);
        $('grpInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendGroupMessage(); } });
    });
})();
