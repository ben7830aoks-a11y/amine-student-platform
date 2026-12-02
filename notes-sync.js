/* ==========================================================================
   notes-sync.js
   Notes belong to the account:
   - Each account has its own local cache: smartStudentNotes:{uid}.
     Another account on the same device never sees these notes.
   - The cloud copy lives in Firebase: userNotes/{uid}/{noteId}.
   - Pull on sign-in and merge (newer copy wins; local-only notes are kept).
   - After each change, only notes whose content changed are pushed.
   - Notes removed on this device are removed from the cloud too.
   - The old shared key (smartStudentNotes) is moved to the first account
     that signs in on this device, then removed.
   Not synced: the extracted text of PDF attachments (it stays on the device).
   ========================================================================== */
(function () {
    const LEGACY_KEY = 'smartStudentNotes';
    const SYNCED_PREFIX = 'ssp_synced_note_ids:';
    const DEBOUNCE_MS = 1200;
    let started = false;
    let timer = null;
    let busy = false;
    const sigs = {};

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const keyOf = (id) => String(id).replace(/[.#$\[\]\/]/g, '_');
    const clean = (o) => JSON.parse(JSON.stringify(o));
    const localKey = () => LEGACY_KEY + ':' + uid();
    const syncedKey = () => SYNCED_PREFIX + uid();
    const indicator = (text, bad) => {
        const el = $('wordAutoSaveIndicator');
        if (!el) return;
        el.textContent = text;
        el.style.color = bad ? '#f87171' : '';
    };
    const syncedIds = () => { try { return JSON.parse(localStorage.getItem(syncedKey()) || '[]'); } catch (_) { return []; } };
    const rememberIds = (a) => { try { localStorage.setItem(syncedKey(), JSON.stringify(a)); } catch (_) {} };
    const sigOf = (n) => JSON.stringify([n.title, n.content, n.htmlContent, n.attachments || [], n.paperTheme || '']);

    // Write this account's notes only (never the shared key).
    function storeLocal() {
        if (!uid()) return;
        try { localStorage.setItem(localKey(), JSON.stringify(notesList)); } catch (_) {}
    }

    // Replace what the page holds with this account's notes from the device cache.
    function loadLocal() {
        let list = [];
        try { list = JSON.parse(localStorage.getItem(localKey()) || '[]'); } catch (_) {}
        notesList = Array.isArray(list) ? list : [];
    }

    async function pull() {
        const d = db(); const u = uid();
        if (!d || !u) return;
        const snap = await d.ref('userNotes/' + u).get();
        snap.forEach(c => {
            const cn = c.val() || {};
            const i = notesList.findIndex(n => keyOf(n.id) === c.key);
            if (i < 0) notesList.push(Object.assign({}, cn, { id: cn.id != null ? cn.id : c.key }));
            else if ((cn.updatedAt || 0) > (notesList[i].updatedAt || 0)) {
                notesList[i] = Object.assign({}, notesList[i], cn, { id: notesList[i].id });
            }
        });
        notesList.forEach(n => { sigs[keyOf(n.id)] = sigOf(n); });
        storeLocal();
        indicator('☁️ الملاحظات متزامنة مع حسابك');
    }

    async function push() {
        if (busy) { schedule(); return; }
        const d = db(); const u = uid();
        if (!d || !u) return;
        busy = true;
        try {
            const now = new Set();
            let changed = false;
            for (const n of notesList) {
                const k = keyOf(n.id);
                now.add(k);
                const sg = sigOf(n);
                if (sigs[k] !== sg) {
                    n.updatedAt = Date.now();
                    changed = true;
                    await d.ref('userNotes/' + u + '/' + k).set(clean(Object.assign({}, n, { id: String(n.id) })));
                    sigs[k] = sg;
                }
            }
            for (const k of syncedIds()) {
                if (!now.has(k)) {
                    await d.ref('userNotes/' + u + '/' + k).remove().catch(() => {});
                    delete sigs[k];
                }
            }
            rememberIds([...now]);
            if (changed) storeLocal();
            indicator('☁️ تمت المزامنة');
        } catch (err) {
            console.error('[notes-sync]', err);
            indicator('⚠️ تعذرت المزامنة (محفوظة محلياً)', true);
        } finally {
            busy = false;
        }
    }

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(push, DEBOUNCE_MS);
    }

    function start() {
        started = true;
        // Move the old shared cache to this account (first sign-in on the device), then drop it.
        try {
            const legacy = localStorage.getItem(LEGACY_KEY);
            if (legacy !== null) {
                if (localStorage.getItem(localKey()) === null) localStorage.setItem(localKey(), legacy);
                localStorage.removeItem(LEGACY_KEY);
            }
        } catch (_) {}
        loadLocal();
        window.saveNotesToStorage = function () {
            storeLocal();
            indicator('✓ محفوظ تلقائياً');
            if (started) schedule();
        };
        pull().then(schedule).catch(err => {
            console.error('[notes-sync] pull', err);
            indicator('⚠️ تعذر جلب ملاحظاتك من الحساب', true);
        });
    }

    const poll = setInterval(() => {
        if (started) { clearInterval(poll); return; }
        if (uid() && typeof notesList !== 'undefined' && db()) {
            clearInterval(poll);
            start();
        }
    }, 800);
})();
