/* ==========================================================================
   presence.js
   Shows how many students are connected to the server right now.
   - While signed in, presence/{uid} = true. Firebase sets it to false by itself
     when the tab closes or the connection drops (onDisconnect).
   - Only the number is shown; no names.
   ========================================================================== */
(function () {
    let started = false;
    let badge = null;
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);

    function buildBadge() {
        if (badge) return badge;
        badge = document.createElement('div');
        badge.id = 'onlineBadge';
        badge.className = 'online-badge hidden';
        badge.innerHTML = '<span class="online-dot"></span><span id="onlineCount">0</span> متصل';
        document.body.appendChild(badge);
        return badge;
    }

    function start() {
        const d = db(); const u = uid();
        if (!d || !u || started) return;
        started = true;
        buildBadge().classList.remove('hidden');

        const mine = d.ref('presence/' + u);
        const connRef = d.ref('.info/connected');
        connRef.on('value', (snap) => {
            if (snap.val() !== true) return;
            // Mark offline automatically if the connection drops.
            mine.onDisconnect().set(false).then(() => mine.set(true));
        });

        d.ref('presence').on('value', (snap) => {
            let n = 0;
            snap.forEach(c => { if (c.val() === true) n++; });
            const el = document.getElementById('onlineCount');
            if (el) el.textContent = n;
        });

        // Sign-out: mark offline before the page reloads.
        window.addEventListener('beforeunload', () => { mine.set(false).catch(() => {}); });
    }

    const poll = setInterval(() => {
        if (started) { clearInterval(poll); return; }
        if (uid() && db()) start();
    }, 1000);
})();
