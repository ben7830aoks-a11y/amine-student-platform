/* ==========================================================================
   invite-inbox.js
   One inbox for every invitation (battle and group), visible from any screen.
   Invites are stored in Firebase; this listens from login, so nothing waits
   until the user opens a particular section.
   ========================================================================== */
(function () {
    let started = false;
    let battle = {};
    let groups = {};
    let open = false;

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);

    function count() {
        return Object.values(battle).filter(i => i.status === 'pending').length + Object.keys(groups).length;
    }

    function buildUi() {
        if ($('invBell')) return;
        const bell = document.createElement('button');
        bell.id = 'invBell';
        bell.type = 'button';
        bell.title = 'الدعوات';
        bell.innerHTML = '🔔<span id="invCount" class="inv-count hidden">0</span>';
        bell.onclick = () => { open = !open; $('invPanel').classList.toggle('hidden', !open); };
        const panel = document.createElement('div');
        panel.id = 'invPanel';
        panel.className = 'inv-panel hidden';
        document.body.append(bell, panel);
    }

    function render() {
        buildUi();
        const n = count();
        const badge = $('invCount');
        badge.textContent = n;
        badge.classList.toggle('hidden', n === 0);
        const panel = $('invPanel');
        panel.innerHTML = '';
        const title = document.createElement('div');
        title.className = 'inv-title';
        title.textContent = 'الدعوات' + (n ? ` (${n})` : '');
        panel.appendChild(title);
        if (!n) {
            const e = document.createElement('div');
            e.className = 'inv-empty';
            e.textContent = 'لا توجد دعوات جديدة';
            panel.appendChild(e);
        }
        Object.keys(battle).forEach(id => {
            const inv = battle[id];
            if (inv.status !== 'pending') return;
            panel.appendChild(item(`⚔️ ${inv.fromName || 'صديق'} دعاك إلى معركة`,
                () => { window.ar2AcceptInvite && window.ar2AcceptInvite(id, inv); if (window.openArenaV2) window.openArenaV2(); toggle(false); },
                () => db().ref('public/invites/' + uid() + '/' + id).update({ status: 'declined' })));
        });
        Object.keys(groups).forEach(gid => {
            const inv = groups[gid];
            panel.appendChild(item(`👥 ${inv.fromName || 'مشرف'} دعاك إلى «${inv.gname || 'غروب'}»`,
                () => { window.grpAcceptInvite && window.grpAcceptInvite(gid, inv); if (window.openGroups) window.openGroups(); toggle(false); },
                () => db().ref('public/groupInvites/' + uid() + '/' + gid).remove()));
        });
    }

    function item(text, onAccept, onDecline) {
        const row = document.createElement('div');
        row.className = 'inv-item';
        const label = document.createElement('div');
        label.textContent = text;
        const acts = document.createElement('div');
        acts.className = 'inv-acts';
        const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'قبول';
        ok.onclick = onAccept;
        const no = document.createElement('button'); no.type = 'button'; no.textContent = 'رفض';
        no.onclick = () => onDecline().catch(() => {});
        acts.append(ok, no);
        row.append(label, acts);
        return row;
    }

    function toggle(on) { open = on; const p = $('invPanel'); if (p) p.classList.toggle('hidden', !on); }

    let lastCount = 0;
    function notifyIfNew() {
        const n = count();
        if (n > lastCount && typeof showToast === 'function') showToast('📨 لديك دعوة جديدة');
        lastCount = n;
    }

    function start() {
        const d = db(); const u = uid();
        if (!d || !u || started) return;
        started = true;
        d.ref('public/invites/' + u).on('value', (snap) => {
            battle = {};
            snap.forEach(c => { battle[c.key] = c.val() || {}; });
            render(); notifyIfNew();
        });
        d.ref('public/groupInvites/' + u).on('value', (snap) => {
            groups = {};
            snap.forEach(c => { groups[c.key] = c.val() || {}; });
            render(); notifyIfNew();
        });
    }

    // Start as soon as the user is signed in (poll briefly, no other dependency).
    const timer = setInterval(() => { if (uid()) { start(); clearInterval(timer); } }, 1000);
})();
