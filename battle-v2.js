/* ==========================================================================
   battle-v2.js  (rooms, teams, rounds, scores)
   Model (all in public/battles/{code}):
   - host owns the room: hostUid, status, round, question (host writes these)
   - each player writes only players/{uid} and answers/{round}/{uid}
   - every client listens and draws from the room; nobody syncs a game snapshot
   ========================================================================== */
(function () {
    const ROUNDS = 3;
    const ROUND_MS = 20000;
    const POINTS = 10;

    let roomCode = null;
    let roomRef = null;
    let invitesRef = null;
    let lastRoom = null;
    let hostTimer = null;
    let tickTimer = null;
    let answeredRound = 0;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const meName = () => (window.currentUser && window.currentUser.username) || 'طالب';
    const meId = () => (window.currentUser && window.currentUser.id) || '';
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const errText = (err) => (err && (err.code || err.message)) || 'خطأ غير معروف';
    const isHost = () => !!lastRoom && lastRoom.hostUid === me();

    function status(msg, isError) {
        const el = $('ar2Status');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = isError ? '#f87171' : '#34d399';
    }

    function pickQuestion() {
        const all = [...platformQuestionBank.math, ...platformQuestionBank.programming];
        const q = all[Math.floor(Math.random() * all.length)];
        return { q: q.q, options: q.options, answer: q.answer, domain: q.domain };
    }

    // ---- create room (host) ----
    window.ar2CreateRoom = async function () {
        const d = db();
        if (!d || !me()) { status('سجّل الدخول أولاً', true); return; }
        roomCode = 'R' + Math.floor(1000 + Math.random() * 9000);
        const maxPlayers = parseInt(($('ar2Mode') && $('ar2Mode').value) || '2', 10);
        try {
            await d.ref('public/battles/' + roomCode).set({
                hostUid: me(), hostName: meName(), roomName: 'معركة ' + meName(),
                status: 'waiting', maxPlayers, rounds: ROUNDS, round: 0, createdAt: ts()
            });
            await d.ref('public/battles/' + roomCode + '/players/' + me()).set({ name: meName(), score: 0, team: 'A', joinedAt: ts() });
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            listenRoom();
            status('تم إنشاء الغرفة ✅ أرسل الدعوات، ثم ابدأ المعركة عند اكتمال الفريقين');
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
                fromUid: me(), fromName: meName(), roomCode,
                roomName: 'معركة ' + meName(), status: 'pending', createdAt: ts()
            });
            status('تم إرسال الدعوة ✅');
            $('ar2Target').value = '';
        } catch (err) {
            status('تعذر إرسال الدعوة: ' + errText(err), true);
        }
    };

    // ---- incoming invites ----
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

    // ---- accept (player): join the next free team slot ----
    async function acceptInvite(inviteId, inv) {
        const d = db();
        try {
            const roomSnap = await d.ref('public/battles/' + inv.roomCode).get();
            if (!roomSnap.exists()) { status('الغرفة غير موجودة', true); return; }
            const room = roomSnap.val() || {};
            const players = room.players || {};
            const count = Object.keys(players).length;
            if (room.status !== 'waiting') { status('المعركة بدأت بالفعل', true); return; }
            if (players[me()]) { /* already in */ }
            else if (count >= (room.maxPlayers || 2)) { status('الغرفة ممتلئة', true); return; }
            const team = count % 2 === 0 ? 'A' : 'B';
            await d.ref('public/battles/' + inv.roomCode + '/players/' + me()).set({ name: meName(), score: 0, team, joinedAt: ts() });
            await d.ref('public/invites/' + me() + '/' + inviteId).update({ status: 'accepted' });
            roomCode = inv.roomCode;
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            listenRoom();
            status('انضممت إلى الفريق ' + team + ' ✅');
        } catch (err) {
            status('تعذر الانضمام: ' + errText(err), true);
        }
    }

    // ---- start (host) ----
    window.ar2StartGame = async function () {
        const d = db();
        if (!lastRoom || !isHost()) { status('المضيف فقط يبدأ المعركة', true); return; }
        const players = Object.keys(lastRoom.players || {});
        const teamA = players.filter(u => lastRoom.players[u].team === 'A').length;
        const teamB = players.filter(u => lastRoom.players[u].team === 'B').length;
        if (teamA < 1 || teamB < 1) { status('كل فريق يحتاج لاعباً على الأقل', true); return; }
        try {
            await startRound(d, 1);
            status('بدأت المعركة ⚔️');
        } catch (err) {
            status('تعذر بدء المعركة: ' + errText(err), true);
        }
    };

    async function startRound(d, n) {
        const q = pickQuestion();
        await d.ref('public/battles/' + roomCode).update({
            status: 'playing', round: n, question: q,
            roundEndsAt: Date.now() + ROUND_MS
        });
    }

    // ---- answering (every player, for themselves) ----
    async function answer(idx) {
        const d = db();
        if (!lastRoom || lastRoom.status !== 'playing') return;
        const r = lastRoom.round;
        if (answeredRound === r) return;
        answeredRound = r;
        const correct = idx === lastRoom.question.answer;
        try {
            await d.ref('public/battles/' + roomCode + '/answers/' + r + '/' + me()).set({ idx, at: ts() });
            if (correct) {
                const myScore = (lastRoom.players[me()] && lastRoom.players[me()].score) || 0;
                await d.ref('public/battles/' + roomCode + '/players/' + me() + '/score').set(myScore + POINTS);
            }
            status(correct ? 'إجابة صحيحة ✅ (+' + POINTS + ')' : 'إجابة خاطئة ❌');
        } catch (err) {
            answeredRound = 0;
            status('تعذر تسجيل الإجابة: ' + errText(err), true);
        }
    }

    // ---- host: move to the next round when all answered or time is up ----
    async function hostTick() {
        if (!lastRoom || !isHost() || lastRoom.status !== 'playing') return;
        const d = db();
        const now = Date.now();
        const players = Object.keys(lastRoom.players || {});
        let answered = 0;
        try {
            const snap = await d.ref('public/battles/' + roomCode + '/answers/' + lastRoom.round).get();
            answered = snap.exists() ? snap.numChildren() : 0;
        } catch (_) {}
        if (answered >= players.length || now >= (lastRoom.roundEndsAt || 0)) {
            if (lastRoom.round >= (lastRoom.rounds || ROUNDS)) {
                await d.ref('public/battles/' + roomCode).update({ status: 'finished' });
            } else {
                await startRound(d, lastRoom.round + 1);
            }
        }
    }

    // ---- live room view (everyone) ----
    function listenRoom() {
        const d = db();
        if (!d || !roomCode) return;
        if (roomRef) roomRef.off();
        roomRef = d.ref('public/battles/' + roomCode);
        roomRef.on('value', (snap) => {
            if (!snap.exists()) { $('ar2Players').innerHTML = '<span class="ar2-empty">الغرفة غير موجودة</span>'; return; }
            lastRoom = snap.val() || {};
            drawPlayers();
            drawGame();
            if (isHost() && !hostTimer) hostTimer = setInterval(hostTick, 1000);
        }, (err) => status('تعذر تحديث الغرفة: ' + errText(err), true));
    }

    function drawPlayers() {
        const box = $('ar2Players');
        if (!box) return;
        box.innerHTML = '';
        const players = lastRoom.players || {};
        Object.keys(players).forEach(uid => {
            const p = players[uid] || {};
            const row = document.createElement('div');
            row.className = 'ar2-item';
            row.textContent = `[${p.team || '-'}] ${p.name || 'لاعب'}${uid === lastRoom.hostUid ? ' 👑' : ''} — ${p.score || 0} نقطة`;
            box.appendChild(row);
        });
        $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode + ' · ' + (lastRoom.status === 'waiting' ? 'بانتظار اللاعبين' : lastRoom.status === 'playing' ? 'جولة ' + lastRoom.round + ' من ' + (lastRoom.rounds || ROUNDS) : 'انتهت المعركة');
    }

    function drawGame() {
        const g = $('ar2Game');
        if (!g) return;
        if (lastRoom.status === 'waiting') { g.classList.add('hidden'); return; }
        g.classList.remove('hidden');
        const players = lastRoom.players || {};
        const sums = { A: 0, B: 0 };
        Object.keys(players).forEach(u => { const t = players[u].team; if (t) sums[t] = (sums[t] || 0) + (players[u].score || 0); });
        $('ar2Scores').textContent = `الفريق A: ${sums.A} — الفريق B: ${sums.B}`;

        if (lastRoom.status === 'finished') {
            const win = sums.A === sums.B ? 'تعادل 🤝' : (sums.A > sums.B ? 'فاز الفريق A 🏆' : 'فاز الفريق B 🏆');
            $('ar2Question').textContent = 'انتهت المعركة: ' + win;
            $('ar2Options').innerHTML = '';
            $('ar2Timer').textContent = '';
            return;
        }
        const q = lastRoom.question || {};
        $('ar2Question').textContent = (q.domain ? q.domain + ' — ' : '') + (q.q || '');
        const opts = $('ar2Options');
        opts.innerHTML = '';
        const done = answeredRound === lastRoom.round;
        (q.options || []).forEach((text, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ar2-opt';
            b.textContent = text;
            b.disabled = done || lastRoom.status !== 'playing';
            b.onclick = () => answer(i);
            opts.appendChild(b);
        });
        if (!tickTimer) tickTimer = setInterval(() => {
            if (!lastRoom || lastRoom.status !== 'playing') { $('ar2Timer').textContent = ''; return; }
            const left = Math.max(0, Math.ceil(((lastRoom.roundEndsAt || 0) - Date.now()) / 1000));
            $('ar2Timer').textContent = '⏱ ' + left + ' ث';
        }, 500);
    }

    window.ar2AcceptInvite = acceptInvite;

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
