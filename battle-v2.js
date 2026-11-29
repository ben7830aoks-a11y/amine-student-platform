/* ==========================================================================
   battle-v2.js  (simple, single-owner battle rooms)
   - The host owns the room: battles/{code} has hostUid and roomName.
   - A player joins by writing battles/{code}/players/{own uid} only.
   - Invites go to public/invites/{target uid}; accepting marks the invite.
   - Every client only listens and draws; nobody syncs a whole game snapshot.
   ========================================================================== */
(function () {
    let roomCode = null;
    let roomRef = null;
    let invitesRef = null;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const meName = () => (window.currentUser && window.currentUser.username) || 'طالب';
    const meId = () => (window.currentUser && window.currentUser.id) || '';
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;

    function status(msg, isError) {
        const el = $('ar2Status');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = isError ? '#f87171' : '#34d399';
    }
    const errText = (err) => (err && (err.code || err.message)) || 'خطأ غير معروف';

    // ---- room creation (host) ----
    window.ar2CreateRoom = async function () {
        const d = db();
        if (!d || !me()) { status('سجّل الدخول أولاً', true); return; }
        roomCode = 'R' + Math.floor(1000 + Math.random() * 9000);
        try {
            await d.ref('battles/' + roomCode).set({
                hostUid: me(),
                hostName: meName(),
                roomName: 'معركة ' + meName(),
                status: 'waiting',
                createdAt: ts()
            });
            await d.ref('battles/' + roomCode + '/players/' + me()).set({ name: meName(), score: 0, joinedAt: ts() });
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            listenRoom();
            status('تم إنشاء الغرفة ✅ أرسل دعوة إلى صديقك');
        } catch (err) {
            status('تعذر إنشاء الغرفة: ' + errText(err), true);
        }
    };

    // ---- invite (host) ----
    window.ar2SendInvite = async function () {
        const d = db();
        const target = String(($('ar2Target') && $('ar2Target').value) || '').replace(/^#/, '').trim();
        if (!roomCode) { status('أنشئ غرفة أولاً', true); return; }
        if (!target) { status('أدخل ID الصديق', true); return; }
        if (target === meId()) { status('لا يمكنك دعوة نفسك', true); return; }
        try {
            const tUid = await window.resolveUidByStudentId(target);
            if (!tUid) { status('هذا ID غير مسجّل', true); return; }
            await d.ref('public/invites/' + tUid).push().set({
                fromUid: me(),
                fromName: meName(),
                roomCode,
                roomName: 'معركة ' + meName(),
                status: 'pending',
                createdAt: ts()
            });
            status('تم إرسال الدعوة ✅');
            $('ar2Target').value = '';
        } catch (err) {
            status('تعذر إرسال الدعوة: ' + errText(err), true);
        }
    };

    // ---- incoming invites (player) ----
    function listenInvites() {
        const d = db();
        if (!d || !me() || invitesRef) return;
        invitesRef = d.ref('public/invites/' + me());
        invitesRef.on('value', (snap) => {
            const box = $('ar2Invites');
            if (!box) return;
            box.innerHTML = '';
            let any = false;
            snap.forEach(child => {
                const inv = child.val() || {};
                if (inv.status !== 'pending') return;
                any = true;
                const row = document.createElement('div');
                row.className = 'ar2-item';
                const label = document.createElement('span');
                label.textContent = `${inv.fromName || 'صديق'} دعاك إلى ${inv.roomName || 'معركة'}`;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'word-tool-btn';
                btn.textContent = 'قبول';
                btn.onclick = () => acceptInvite(child.key, inv);
                row.append(label, btn);
                box.appendChild(row);
            });
            if (!any) box.innerHTML = '<span class="ar2-empty">لا توجد دعوات</span>';
        });
    }

    // ---- accept (player) ----
    async function acceptInvite(inviteId, inv) {
        const d = db();
        try {
            await d.ref('battles/' + inv.roomCode + '/players/' + me()).set({ name: meName(), score: 0, joinedAt: ts() });
            await d.ref('public/invites/' + me() + '/' + inviteId).update({ status: 'accepted' });
            roomCode = inv.roomCode;
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            listenRoom();
            status('انضممت إلى الغرفة ✅');
        } catch (err) {
            status('تعذر الانضمام: ' + errText(err), true);
        }
    }

    // ---- live room view (everyone) ----
    function listenRoom() {
        const d = db();
        if (!d || !roomCode) return;
        if (roomRef) roomRef.off();
        roomRef = d.ref('battles/' + roomCode);
        roomRef.on('value', (snap) => {
            const box = $('ar2Players');
            if (!box) return;
            box.innerHTML = '';
            if (!snap.exists()) { box.innerHTML = '<span class="ar2-empty">الغرفة غير موجودة</span>'; return; }
            const room = snap.val() || {};
            const players = room.players || {};
            Object.keys(players).forEach(uid => {
                const p = players[uid] || {};
                const row = document.createElement('div');
                row.className = 'ar2-item';
                row.textContent = `${p.name || 'لاعب'}${uid === room.hostUid ? ' 👑 (المضيف)' : ''} — النقاط: ${p.score || 0}`;
                box.appendChild(row);
            });
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode + ' · ' + (room.roomName || '');
        }, (err) => status('تعذر تحديث الغرفة: ' + errText(err), true));
    }

    window.openArenaV2 = function (btnEl) {
        if (typeof showMainSection === 'function') showMainSection('arena2', btnEl || $('navBattleArena'));
        else {
            document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
            $('section-arena2')?.classList.remove('hidden');
        }
        listenInvites();
        if (roomCode) listenRoom();
    };
})();
