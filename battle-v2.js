/* ==========================================================================
   battle-v2.js  (Enhanced Real-Time Battle Arena)
   Model (all in public/battles/{code}):
   - host owns the room: hostUid, status, round, rounds, roundSec, domain, question, roundEndsAt
   - each player writes only players/{uid} and answers/{round}/{uid}
   - supports customizable domain/rounds/timer, AI note-based quiz generation,
     join by room code, team switching, speed bonus & streaks, 50/50 & AI hint
     lifelines, live /ws arena chat & reactions, and post-match summary & mistakes review.
   ========================================================================== */
(function () {
    const BASE_POINTS = 10;
    const MAX_SPEED_BONUS = 5;

    let roomCode = null;
    let roomRef = null;
    let invitesRef = null;
    let lastRoom = null;
    let hostTimer = null;
    let tickTimer = null;
    let answeredRound = 0;
    let selectedIdxForRound = {};
    let myStreak = 0;
    let used5050 = false;
    let usedHint = false;
    let hidden5050Round = {};
    let matchLogs = []; // { round, q, chosenIdx, correctIdx, options, correct }
    let customAiDeck = [];
    let usedQuestionTexts = new Set();
    let arenaWsBound = false;
    let hostAdvanceLock = false;

    const $ = (id) => document.getElementById(id);
    const me = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const meName = () => (window.currentUser && window.currentUser.username) || 'طالب';
    const meId = () => (window.currentUser && window.currentUser.id) || '';
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const ts = () => firebase.database.ServerValue.TIMESTAMP;
    const errText = (err) => (err && (err.code || err.message)) || 'خطأ غير معروف';
    const isHost = () => !!lastRoom && lastRoom.hostUid === me();
    const toast = (msg, err) => { if (typeof showToast === 'function') showToast(msg, !!err); };

    const DOMAIN_LABELS = {
        mixed: '🎯 مختلط',
        programming: '💻 البرمجة',
        math: '📐 الرياضيات',
        science: '🧪 العلوم والفيزياء',
        general: '🧠 ثقافة ومنطق',
        ai_note: '✨ أسئلة AI من ملاحظتك'
    };

    function status(msg, isError) {
        const el = $('ar2Status');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = isError ? '#f87171' : '#34d399';
    }

    function getPoolForDomain(domain) {
        const bank = window.platformQuestionBank || {};
        if (domain === 'ai_note' && customAiDeck.length) return customAiDeck;
        if (domain === 'programming') return [...(bank.programming || [])];
        if (domain === 'math') return [...(bank.math || [])];
        if (domain === 'science') return [...(bank.science || [])];
        if (domain === 'general') return [...(bank.general || [])];
        return [
            ...(bank.programming || []),
            ...(bank.math || []),
            ...(bank.science || []),
            ...(bank.general || [])
        ];
    }

    function pickQuestion(domain) {
        const all = getPoolForDomain(domain);
        if (!all.length) {
            return { q: 'ما لغة تنسيق صفحات الويب؟', options: ['HTML', 'SQL', 'PNG', 'TCP'], answer: 0, domain: 'البرمجة' };
        }
        let available = all.filter((item) => !usedQuestionTexts.has(item.q));
        if (!available.length) {
            usedQuestionTexts.clear();
            available = all;
        }
        const q = available[Math.floor(Math.random() * available.length)];
        usedQuestionTexts.add(q.q);
        return {
            q: q.q,
            options: Array.isArray(q.options) ? q.options.slice(0, 4) : [],
            answer: Number.isInteger(q.answer) ? q.answer : 0,
            domain: q.domain || DOMAIN_LABELS[domain] || 'عام'
        };
    }

    async function prepareAiNoteQuestions(count) {
        customAiDeck = [];
        const editor = document.getElementById('wordRichEditor');
        const noteText = (editor ? (editor.innerText || editor.textContent || '') : '').trim().slice(0, 4000);
        if (!noteText || noteText.length < 30 || !window.Platform || !window.Platform.askAi) {
            return false;
        }
        try {
            status('⏳ جاري توليد أسئلة تنافسية بالـ AI من ملاحظتك...');
            const raw = await window.Platform.askAi(
                `أنشئ ${Math.min(10, Math.max(3, count))} أسئلة اختيار من متعدد (4 خيارات لكل سؤال) باللغة العربية اعتماداً على هذا النص الدراسي. أعد النتيجة حصراً بصيغة JSON array صالحة بدون أي شرح هكذا: [{"q":"السؤال","options":["أ","ب","ج","د"],"answer":0}]\n\nالنص:\n${noteText}`,
                { systemInstruction: 'أعد JSON array فقط بصيغة [{"q":"...","options":["...","...","...","..."],"answer":0}].' }
            );
            const match = String(raw || '').match(/\[[\s\S]*\]/);
            const parsed = match ? JSON.parse(match[0]) : [];
            if (Array.isArray(parsed) && parsed.length) {
                customAiDeck = parsed
                    .filter((x) => x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length >= 2)
                    .map((x) => ({
                        domain: 'ملاحظتي (AI)',
                        q: x.q.trim(),
                        options: x.options.slice(0, 4).map(String),
                        answer: Math.max(0, Math.min(3, Number(x.answer) || 0))
                    }));
                return customAiDeck.length > 0;
            }
        } catch (_) {}
        return false;
    }

    function updateLobbyActionVisibility() {
        const inRoom = !!roomCode;
        $('ar2CopyCodeBtn')?.classList.toggle('hidden', !inRoom);
        $('ar2SwitchTeamBtn')?.classList.toggle('hidden', !inRoom || (lastRoom && lastRoom.status !== 'waiting'));
        $('ar2LeaveBtn')?.classList.toggle('hidden', !inRoom);
        $('ar2LiveChatBox')?.classList.toggle('hidden', !inRoom);
        const startBtn = $('ar2StartBtn');
        if (startBtn) {
            startBtn.classList.toggle('hidden', inRoom && lastRoom && !isHost());
        }
    }

    function bindArenaWs() {
        if (arenaWsBound || !window.VoiceComms || !window.VoiceComms.onArenaMessage) return;
        arenaWsBound = true;
        window.VoiceComms.onArenaMessage((msg) => {
            if (!msg || !roomCode || msg.room !== ('arena:' + roomCode)) return;
            const feed = $('ar2ChatFeed');
            if (!feed) return;
            const row = document.createElement('div');
            row.className = 'ar2-chat-line';
            if (msg.type === 'arena:react') {
                row.textContent = `${msg.emoji} ${msg.name || 'لاعب'} تفاعل!`;
            } else {
                const who = document.createElement('strong');
                who.textContent = (msg.name || 'لاعب') + ': ';
                const txt = document.createElement('span');
                txt.textContent = msg.text || '';
                row.append(who, txt);
            }
            feed.appendChild(row);
            while (feed.children.length > 40) feed.removeChild(feed.firstChild);
            feed.scrollTop = feed.scrollHeight;
        });
    }

    function joinArenaWsRoom() {
        if (!roomCode || !window.VoiceComms) return;
        bindArenaWs();
        window.VoiceComms.joinRoom('arena:' + roomCode);
    }

    function resetMatchClientState() {
        answeredRound = 0;
        selectedIdxForRound = {};
        myStreak = 0;
        used5050 = false;
        usedHint = false;
        hidden5050Round = {};
        matchLogs = [];
        usedQuestionTexts.clear();
        const hintBox = $('ar2HintBox');
        if (hintBox) { hintBox.classList.add('hidden'); hintBox.textContent = ''; }
        const fb = $('ar2RoundFeedback');
        if (fb) fb.textContent = '';
        $('ar2Summary')?.classList.add('hidden');
        updateLifelineButtons();
    }

    function updateLifelineButtons() {
        const playing = !!lastRoom && lastRoom.status === 'playing';
        const answeredThis = playing && answeredRound === lastRoom.round;
        const b50 = $('ar2Btn5050');
        const bHint = $('ar2BtnHint');
        if (b50) {
            b50.disabled = used5050 || !playing || answeredThis;
            b50.textContent = used5050 ? '✂️ 50/50 (مستخدمة)' : '✂️ حذف إجابتين (50/50)';
        }
        if (bHint) {
            bHint.disabled = usedHint || !playing || answeredThis;
            bHint.textContent = usedHint ? '💡 تلميح AI (مستخدم)' : '💡 تلميح ذكي AI';
        }
    }

    // ---- create room (host) ----
    window.ar2CreateRoom = async function () {
        const d = db();
        if (!d || !me()) { status('سجّل الدخول أولاً', true); return; }
        roomCode = 'R' + Math.floor(1000 + Math.random() * 9000);
        const maxPlayers = parseInt(($('ar2Mode') && $('ar2Mode').value) || '2', 10) || 2;
        const rounds = Math.max(1, Math.min(15, parseInt(($('ar2Rounds') && $('ar2Rounds').value) || '5', 10) || 5));
        const roundSec = Math.max(10, Math.min(60, parseInt(($('ar2RoundSec') && $('ar2RoundSec').value) || '20', 10) || 20));
        const domain = ($('ar2Domain') && $('ar2Domain').value) || 'mixed';

        resetMatchClientState();
        try {
            await d.ref('public/battles/' + roomCode).set({
                hostUid: me(),
                hostName: meName(),
                roomName: 'معركة ' + meName(),
                status: 'waiting',
                maxPlayers,
                rounds,
                roundSec,
                domain,
                round: 0,
                createdAt: ts()
            });
            await d.ref('public/battles/' + roomCode + '/players/' + me()).set({
                name: meName(),
                score: 0,
                team: 'A',
                streak: 0,
                joinedAt: ts()
            });
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            if ($('ar2ChatFeed')) $('ar2ChatFeed').innerHTML = '';
            listenRoom();
            joinArenaWsRoom();
            status('تم إنشاء الغرفة ✅ شارك الكود أو أرسل الدعوات، ثم اضغط ابدأ المعركة');
        } catch (err) {
            status('تعذر إنشاء الغرفة: ' + errText(err), true);
        }
    };

    window.ar2CopyRoomCode = async function () {
        if (!roomCode) return;
        try {
            await navigator.clipboard.writeText(roomCode);
            toast('تم نسخ كود الغرفة: ' + roomCode + ' 📋');
        } catch (_) {
            toast('كود الغرفة: ' + roomCode);
        }
    };

    window.ar2LeaveRoom = function () {
        if (roomRef) { roomRef.off(); roomRef = null; }
        clearInterval(hostTimer); hostTimer = null;
        clearInterval(tickTimer); tickTimer = null;
        roomCode = null;
        lastRoom = null;
        resetMatchClientState();
        $('ar2RoomCode').textContent = 'لا توجد غرفة بعد';
        $('ar2Players').innerHTML = '<span class="ar2-empty">غادرت الغرفة</span>';
        $('ar2Game')?.classList.add('hidden');
        updateLobbyActionVisibility();
        status('غادرت غرفة المعركة');
    };

    window.ar2SwitchTeam = async function () {
        const d = db();
        if (!d || !roomCode || !lastRoom || lastRoom.status !== 'waiting') return;
        const myData = (lastRoom.players && lastRoom.players[me()]) || {};
        const nextTeam = myData.team === 'A' ? 'B' : 'A';
        try {
            await d.ref('public/battles/' + roomCode + '/players/' + me() + '/team').set(nextTeam);
            status('انتقلت إلى الفريق ' + nextTeam + ' 🔄');
        } catch (err) {
            status('تعذر تغيير الفريق: ' + errText(err), true);
        }
    };

    async function joinRoomByCodeInternal(code) {
        const d = db();
        const cleanCode = String(code || '').replace(/^#/, '').trim().toUpperCase();
        if (!d || !me()) { status('سجّل الدخول أولاً', true); return false; }
        if (!cleanCode) { status('أدخل كود الغرفة أولاً', true); return false; }
        try {
            const roomSnap = await d.ref('public/battles/' + cleanCode).get();
            if (!roomSnap.exists()) { status('الغرفة غير موجودة أو انتهت', true); return false; }
            const room = roomSnap.val() || {};
            const players = room.players || {};
            const count = Object.keys(players).length;
            if (!players[me()]) {
                if (room.status !== 'waiting') { status('المعركة بدأت بالفعل في هذه الغرفة', true); return false; }
                if (count >= (room.maxPlayers || 2)) { status('الغرفة ممتلئة حالياً', true); return false; }
                const teamACount = Object.values(players).filter((p) => p && p.team === 'A').length;
                const teamBCount = Object.values(players).filter((p) => p && p.team === 'B').length;
                const team = teamACount <= teamBCount ? 'A' : 'B';
                await d.ref('public/battles/' + cleanCode + '/players/' + me()).set({
                    name: meName(),
                    score: 0,
                    team,
                    streak: 0,
                    joinedAt: ts()
                });
            }
            roomCode = cleanCode;
            resetMatchClientState();
            if ($('ar2ChatFeed')) $('ar2ChatFeed').innerHTML = '';
            $('ar2RoomCode').textContent = 'الغرفة: ' + roomCode;
            listenRoom();
            joinArenaWsRoom();
            return true;
        } catch (err) {
            status('تعذر الانضمام: ' + errText(err), true);
            return false;
        }
    }

    window.ar2JoinByCode = async function () {
        const inp = $('ar2JoinCode');
        const code = inp ? inp.value : '';
        const ok = await joinRoomByCodeInternal(code);
        if (ok && inp) {
            inp.value = '';
            status('انضممت إلى الغرفة ' + roomCode + ' ✅');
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
            snap.forEach((child) => {
                const inv = child.val() || {};
                if (inv.status !== 'pending') return;
                any = true;
                const row = document.createElement('div');
                row.className = 'ar2-item';
                const label = document.createElement('span');
                label.textContent = `${inv.fromName || 'صديق'} دعاك إلى ${inv.roomName || 'معركة'} (${inv.roomCode || ''})`;
                const acts = document.createElement('div');
                acts.style.cssText = 'display:flex;gap:6px;';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'word-tool-btn';
                btn.textContent = 'قبول';
                btn.onclick = () => acceptInvite(child.key, inv);
                const noBtn = document.createElement('button');
                noBtn.type = 'button';
                noBtn.className = 'word-tool-btn';
                noBtn.textContent = '✕';
                noBtn.onclick = () => d.ref('public/invites/' + me() + '/' + child.key).update({ status: 'declined' }).catch(() => {});
                acts.append(btn, noBtn);
                row.append(label, acts);
                box.appendChild(row);
            });
            if (!any) box.innerHTML = '<span class="ar2-empty">لا توجد دعوات حالياً</span>';
        });
    }

    async function acceptInvite(inviteId, inv) {
        const d = db();
        const ok = await joinRoomByCodeInternal(inv.roomCode);
        if (ok) {
            await d.ref('public/invites/' + me() + '/' + inviteId).update({ status: 'accepted' }).catch(() => {});
            status('انضممت إلى الغرفة ' + inv.roomCode + ' ✅');
        }
    }

    // ---- start or rematch (host) ----
    window.ar2StartGame = async function () {
        const d = db();
        if (!lastRoom || !isHost()) { status('المضيف فقط يبدأ المعركة', true); return; }
        const players = Object.keys(lastRoom.players || {});
        const teamA = players.filter((u) => lastRoom.players[u].team === 'A').length;
        const teamB = players.filter((u) => lastRoom.players[u].team === 'B').length;
        if (teamA < 1 || teamB < 1) { status('كل فريق (A و B) يحتاج لاعباً واحداً على الأقل — استخدم زر تبديل الفريق أو ادعُ صديقاً', true); return; }

        const rounds = Math.max(1, Math.min(15, parseInt(($('ar2Rounds') && $('ar2Rounds').value) || lastRoom.rounds || '5', 10) || 5));
        const roundSec = Math.max(10, Math.min(60, parseInt(($('ar2RoundSec') && $('ar2RoundSec').value) || lastRoom.roundSec || '20', 10) || 20));
        const domain = ($('ar2Domain') && $('ar2Domain').value) || lastRoom.domain || 'mixed';

        resetMatchClientState();

        // Reset scores if rematch
        for (const uid of players) {
            await d.ref('public/battles/' + roomCode + '/players/' + uid).update({ score: 0, streak: 0 }).catch(() => {});
        }

        if (domain === 'ai_note') {
            const okAi = await prepareAiNoteQuestions(rounds);
            if (!okAi) {
                toast('ملاحظتك الحالية قصيرة — سيتم استخدام بنك الأسئلة المختلط', true);
            }
        }

        try {
            await d.ref('public/battles/' + roomCode).update({ rounds, roundSec, domain });
            await startRound(d, 1, domain, roundSec);
            status('بدأت المعركة ⚔️ بالتوفيق للفريقين!');
        } catch (err) {
            status('تعذر بدء المعركة: ' + errText(err), true);
        }
    };

    async function startRound(d, n, domainOverride, roundSecOverride) {
        const domain = domainOverride || (lastRoom && lastRoom.domain) || 'mixed';
        const roundSec = roundSecOverride || (lastRoom && lastRoom.roundSec) || 20;
        const q = pickQuestion(domain);
        await d.ref('public/battles/' + roomCode).update({
            status: 'playing',
            round: n,
            question: q,
            roundSec,
            roundEndsAt: Date.now() + roundSec * 1000
        });
    }

    // ---- answering (every player, for themselves) ----
    async function answer(idx) {
        const d = db();
        if (!lastRoom || lastRoom.status !== 'playing') return;
        const r = lastRoom.round;
        if (answeredRound === r) return;
        answeredRound = r;
        selectedIdxForRound[r] = idx;

        const q = lastRoom.question || {};
        const correctIdx = Number.isInteger(q.answer) ? q.answer : 0;
        const correct = idx === correctIdx;
        const leftMs = Math.max(0, (lastRoom.roundEndsAt || 0) - Date.now());
        const roundMs = Math.max(1000, ((lastRoom.roundSec || 20) * 1000));
        const speedBonus = correct ? Math.round((leftMs / roundMs) * MAX_SPEED_BONUS) : 0;

        if (correct) myStreak++;
        else myStreak = 0;

        const earned = correct ? (BASE_POINTS + speedBonus) : 0;
        matchLogs.push({
            round: r,
            q: q.q || '',
            options: q.options || [],
            chosenIdx: idx,
            correctIdx,
            correct
        });

        try {
            await d.ref('public/battles/' + roomCode + '/answers/' + r + '/' + me()).set({ idx, correct, earned, at: ts() });
            const myPlayer = (lastRoom.players && lastRoom.players[me()]) || {};
            const myScore = Number(myPlayer.score) || 0;
            await d.ref('public/battles/' + roomCode + '/players/' + me()).update({
                score: myScore + earned,
                streak: myStreak
            });
            const fb = $('ar2RoundFeedback');
            if (fb) {
                fb.textContent = correct
                    ? `✅ إجابة صحيحة! +${earned} نقطة (سرعة +${speedBonus} · سلسلة 🔥${myStreak})`
                    : `❌ إجابة خاطئة — الصحيحة: ${(q.options || [])[correctIdx] || ''}`;
                fb.style.color = correct ? '#34d399' : '#f87171';
            }
            status(correct ? `إجابة صحيحة ✅ (+${earned})` : 'إجابة خاطئة ❌', !correct);
            drawGame();
        } catch (err) {
            answeredRound = 0;
            status('تعذر تسجيل الإجابة: ' + errText(err), true);
        }
    }

    // ---- Lifelines ----
    window.ar2Use5050 = function () {
        if (used5050 || !lastRoom || lastRoom.status !== 'playing') return;
        const r = lastRoom.round;
        if (answeredRound === r) return;
        const q = lastRoom.question || {};
        const opts = q.options || [];
        const wrongIndices = opts.map((_, i) => i).filter((i) => i !== q.answer);
        if (wrongIndices.length < 2) return;
        // Shuffle wrong indices and hide 2
        wrongIndices.sort(() => Math.random() - 0.5);
        hidden5050Round[r] = new Set(wrongIndices.slice(0, 2));
        used5050 = true;
        drawGame();
        toast('تم حذف خيارين خاطئين ✂️');
    };

    window.ar2UseAiHint = async function () {
        if (usedHint || !lastRoom || lastRoom.status !== 'playing') return;
        const q = lastRoom.question || {};
        if (!q.q || !window.Platform || !window.Platform.askAi) {
            toast('خدمة التلميح غير متاحة الآن', true);
            return;
        }
        usedHint = true;
        updateLifelineButtons();
        const hintBox = $('ar2HintBox');
        if (hintBox) {
            hintBox.classList.remove('hidden');
            hintBox.textContent = '⏳ جاري تجهيز تلميح ذكي...';
        }
        try {
            const hint = await window.Platform.askAi(
                `أعطِ تلميحاً تعليمياً قصيراً جداً (جملة واحدة فقط) يساعد الطالب على استنتاج إجابة هذا السؤال دون أن تذكر الإجابة النهائية مباشرة:\n${q.q}`,
                { systemInstruction: 'أعطِ تلميحاً من جملة واحدة دون كشف الإجابة.' }
            );
            if (hintBox) hintBox.textContent = '💡 تلميح: ' + String(hint || '').trim();
        } catch (_) {
            if (hintBox) hintBox.textContent = '💡 ركّز على التعريف العلمي الأساسي في السؤال.';
        }
    };

    // ---- Arena live WS chat & reactions ----
    window.ar2SendChat = function () {
        const inp = $('ar2ChatInput');
        if (!inp || !roomCode) return;
        const text = inp.value.trim();
        if (!text) return;
        if (!window.VoiceComms || !window.VoiceComms.sendWs({ type: 'arena:chat', text })) {
            toast('الدردشة الفورية متاحة عند الاتصال بخادم المنصة', true);
            return;
        }
        inp.value = '';
    };

    window.ar2SendReaction = function (emoji) {
        if (!roomCode || !window.VoiceComms) return;
        window.VoiceComms.sendWs({ type: 'arena:react', emoji });
    };

    // ---- host tick: advance round cleanly ----
    async function hostTick() {
        if (hostAdvanceLock || !lastRoom || !isHost() || lastRoom.status !== 'playing') return;
        const d = db();
        const now = Date.now();
        const players = Object.keys(lastRoom.players || {});
        let answered = 0;
        try {
            const snap = await d.ref('public/battles/' + roomCode + '/answers/' + lastRoom.round).get();
            answered = snap.exists() ? snap.numChildren() : 0;
        } catch (_) {}
        if ((players.length > 0 && answered >= players.length) || now >= (lastRoom.roundEndsAt || 0)) {
            hostAdvanceLock = true;
            try {
                if (lastRoom.round >= (lastRoom.rounds || 5)) {
                    await d.ref('public/battles/' + roomCode).update({ status: 'finished' });
                } else {
                    await startRound(d, lastRoom.round + 1);
                }
            } finally {
                setTimeout(() => { hostAdvanceLock = false; }, 800);
            }
        }
    }

    // ---- live room view ----
    function listenRoom() {
        const d = db();
        if (!d || !roomCode) return;
        if (roomRef) roomRef.off();
        roomRef = d.ref('public/battles/' + roomCode);
        roomRef.on('value', (snap) => {
            if (!snap.exists()) {
                $('ar2Players').innerHTML = '<span class="ar2-empty">الغرفة غير موجودة</span>';
                return;
            }
            const prevRound = lastRoom ? lastRoom.round : 0;
            lastRoom = snap.val() || {};
            if (lastRoom.round !== prevRound) {
                const hintBox = $('ar2HintBox');
                if (hintBox) { hintBox.classList.add('hidden'); hintBox.textContent = ''; }
                const fb = $('ar2RoundFeedback');
                if (fb) fb.textContent = '';
            }
            updateLobbyActionVisibility();
            drawPlayers();
            drawGame();
            if (isHost() && !hostTimer) hostTimer = setInterval(hostTick, 1000);
        }, (err) => status('تعذر تحديث الغرفة: ' + errText(err), true));
    }

    function drawPlayers() {
        const box = $('ar2Players');
        if (!box || !lastRoom) return;
        box.innerHTML = '';
        const players = lastRoom.players || {};
        Object.keys(players)
            .sort((a, b) => (Number(players[b].score) || 0) - (Number(players[a].score) || 0))
            .forEach((uid) => {
                const p = players[uid] || {};
                const row = document.createElement('div');
                row.className = 'ar2-item';
                const left = document.createElement('span');
                const streakTxt = (p.streak || 0) >= 2 ? ` · 🔥${p.streak}` : '';
                left.textContent = `[فريق ${p.team || '-'}] ${p.name || 'لاعب'}${uid === lastRoom.hostUid ? ' 👑' : ''}${uid === me() ? ' (أنت)' : ''}${streakTxt}`;
                const right = document.createElement('strong');
                right.style.color = p.team === 'A' ? '#38bdf8' : '#f472b6';
                right.textContent = `${p.score || 0} نقطة`;
                row.append(left, right);
                box.appendChild(row);
            });
        const statusTxt = lastRoom.status === 'waiting'
            ? 'بانتظار اللاعبين'
            : lastRoom.status === 'playing'
                ? `جولة ${lastRoom.round} / ${lastRoom.rounds || 5}`
                : 'انتهت المعركة 🏆';
        $('ar2RoomCode').textContent = `الغرفة: ${roomCode} · ${statusTxt}`;
    }

    function renderEndSummary(sums, players) {
        const sumEl = $('ar2Summary');
        if (!sumEl) return;
        sumEl.classList.remove('hidden');
        sumEl.innerHTML = '';

        const winTxt = sums.A === sums.B
            ? '🤝 تعادل مثير بين الفريقين!'
            : (sums.A > sums.B ? '🏆 فاز الفريق A بالمعركة!' : '🏆 فاز الفريق B بالمعركة!');

        const sortedPlayers = Object.keys(players)
            .map((uid) => Object.assign({ uid }, players[uid]))
            .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
        const mvp = sortedPlayers[0];

        const header = document.createElement('div');
        header.className = 'ar2-summary-head';
        const h3 = document.createElement('h3');
        h3.textContent = winTxt;
        const scoreLine = document.createElement('div');
        scoreLine.className = 'ar2-scores';
        scoreLine.textContent = `النتيجة النهائية — الفريق A: ${sums.A} | الفريق B: ${sums.B}`;
        header.append(h3, scoreLine);
        if (mvp) {
            const mvpBadge = document.createElement('div');
            mvpBadge.className = 'ar2-mvp-badge';
            mvpBadge.textContent = `🌟 نجم المعركة (MVP): ${mvp.name || 'لاعب'} (${mvp.score || 0} نقطة)`;
            header.appendChild(mvpBadge);
        }
        sumEl.appendChild(header);

        const mistakes = matchLogs.filter((m) => !m.correct);
        if (mistakes.length) {
            const mTitle = document.createElement('h4');
            mTitle.className = 'ar2-sub-title';
            mTitle.textContent = '📌 مراجعة الأسئلة التي أخطأت فيها:';
            sumEl.appendChild(mTitle);
            mistakes.forEach((m) => {
                const item = document.createElement('div');
                item.className = 'ar2-mistake-item';
                const qEl = document.createElement('div');
                qEl.textContent = `جولة ${m.round}: ${m.q}`;
                const aEl = document.createElement('div');
                aEl.style.color = '#34d399';
                aEl.textContent = `✅ الإجابة الصحيحة: ${(m.options || [])[m.correctIdx] || ''}`;
                item.append(qEl, aEl);
                sumEl.appendChild(item);
            });
        } else if (matchLogs.length) {
            const perf = document.createElement('div');
            perf.className = 'ar2-mistake-item';
            perf.style.color = '#34d399';
            perf.textContent = '🌟 أداء ممتاز! أجبت عن جميع أسئلتك بشكل صحيح.';
            sumEl.appendChild(perf);
        }

        const acts = document.createElement('div');
        acts.className = 'ar2-row';
        acts.style.marginTop = '12px';

        const saveNoteBtn = document.createElement('button');
        saveNoteBtn.type = 'button';
        saveNoteBtn.className = 'word-tool-btn';
        saveNoteBtn.textContent = '📝 حفظ الملخص في الملاحظات';
        saveNoteBtn.onclick = () => {
            const lines = [`⚔️ ملخص معركة (${roomCode}): ${winTxt} — A: ${sums.A} / B: ${sums.B}`];
            matchLogs.forEach((m) => lines.push(`• ج${m.round}: ${m.q} -> الصحيح: ${(m.options || [])[m.correctIdx] || ''}`));
            if (typeof sendTextToActiveNote === 'function') {
                sendTextToActiveNote(lines.join('\n'), 'ملخص معركة ' + roomCode);
            } else {
                toast('افتح الملاحظات لحفظ الملخص');
            }
        };
        acts.appendChild(saveNoteBtn);

        if (isHost()) {
            const rematchBtn = document.createElement('button');
            rematchBtn.type = 'button';
            rematchBtn.className = 'word-tool-btn';
            rematchBtn.style.cssText = 'background:#10b981;color:#fff;border-color:#10b981;';
            rematchBtn.textContent = '🔄 معركة جديدة (نفس الغرفة)';
            rematchBtn.onclick = () => window.ar2StartGame();
            acts.appendChild(rematchBtn);
        }
        sumEl.appendChild(acts);
    }

    function drawGame() {
        const g = $('ar2Game');
        if (!g || !lastRoom) return;
        if (lastRoom.status === 'waiting') {
            g.classList.add('hidden');
            $('ar2Summary')?.classList.add('hidden');
            return;
        }
        const players = lastRoom.players || {};
        const sums = { A: 0, B: 0 };
        Object.keys(players).forEach((u) => {
            const t = players[u].team;
            if (t) sums[t] = (sums[t] || 0) + (Number(players[u].score) || 0);
        });

        if (lastRoom.status === 'finished') {
            g.classList.add('hidden');
            renderEndSummary(sums, players);
            return;
        }

        $('ar2Summary')?.classList.add('hidden');
        g.classList.remove('hidden');

        $('ar2Scores').textContent = `🔵 الفريق A: ${sums.A} نقطة  —  🔴 الفريق B: ${sums.B} نقطة`;
        $('ar2RoundBadge').textContent = `الجولة ${lastRoom.round || 1} / ${lastRoom.rounds || 5}`;
        const q = lastRoom.question || {};
        $('ar2DomainBadge').textContent = q.domain || DOMAIN_LABELS[lastRoom.domain] || 'عام';
        $('ar2StreakBadge').textContent = `🔥 سلسلة: ${myStreak}`;
        $('ar2Question').textContent = q.q || '';

        const opts = $('ar2Options');
        opts.innerHTML = '';
        const r = lastRoom.round;
        const done = answeredRound === r;
        const chosen = selectedIdxForRound[r];
        const hiddenSet = hidden5050Round[r];

        (q.options || []).forEach((text, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ar2-opt';
            b.textContent = text;
            const isEliminated = hiddenSet && hiddenSet.has(i);
            b.disabled = done || lastRoom.status !== 'playing' || isEliminated;
            if (isEliminated) b.style.opacity = '0.28';
            if (done) {
                if (i === q.answer) b.classList.add('right');
                else if (i === chosen && i !== q.answer) b.classList.add('wrong');
            }
            b.onclick = () => answer(i);
            opts.appendChild(b);
        });

        updateLifelineButtons();

        if (!tickTimer) {
            tickTimer = setInterval(() => {
                const timerEl = $('ar2Timer');
                const fillEl = $('ar2TimerFill');
                if (!lastRoom || lastRoom.status !== 'playing') {
                    if (timerEl) timerEl.textContent = '';
                    if (fillEl) fillEl.style.width = '0%';
                    return;
                }
                const totalMs = Math.max(1000, (lastRoom.roundSec || 20) * 1000);
                const leftMs = Math.max(0, (lastRoom.roundEndsAt || 0) - Date.now());
                const leftSec = Math.ceil(leftMs / 1000);
                if (timerEl) timerEl.textContent = `⏱ ${leftSec} ث`;
                if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, (leftMs / totalMs) * 100))}%`;
            }, 250);
        }
    }

    window.ar2AcceptInvite = acceptInvite;

    window.openArenaV2 = function (btnEl) {
        if (typeof showMainSection === 'function') showMainSection('arena2', btnEl || $('navBattleArena'));
        else {
            document.querySelectorAll('.main-section').forEach((s) => s.classList.add('hidden'));
            $('section-arena2')?.classList.remove('hidden');
        }
        listenInvites();
        bindArenaWs();
        updateLobbyActionVisibility();
        if (roomCode) {
            listenRoom();
            joinArenaWsRoom();
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        $('ar2ChatInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); window.ar2SendChat(); }
        });
        $('ar2JoinCode')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); window.ar2JoinByCode(); }
        });
    });
})();
