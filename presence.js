/* ==========================================================================
   presence.js
   Shows how many students are connected to the server right now.
   - While signed in, presence/{uid} = true. Firebase sets it to false by itself
     when the tab closes or the connection drops (onDisconnect).
   - Only the number is shown; no names.
   ========================================================================== */
(function () {
    let started = false;
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);

    function start() {
        const d = db(); const u = uid();
        if (!d || !u || started) return;
        started = true;

        const mine = d.ref('presence/' + u);
        const connRef = d.ref('.info/connected');
        connRef.on('value', (snap) => {
            if (snap.val() !== true) return;
            // Mark offline automatically if the connection drops.
            mine.onDisconnect().set(false).then(() => mine.set(true));
        });

        // Sign-out: mark offline before the page reloads.
        window.addEventListener('beforeunload', () => { mine.set(false).catch(() => {}); });
    }

    const poll = setInterval(() => {
        if (started) { clearInterval(poll); return; }
        if (uid() && db()) start();
    }, 1000);
})();
