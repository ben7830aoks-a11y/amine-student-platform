/* ==========================================================================
   notes-sync.js
   Keeps the notes in Firebase, under the account: userNotes/{uid}/{noteId}.
   - Local storage stays as a cache, so the notes still open offline.
   - Pull on sign-in and merge (the newer copy wins; local-only notes are kept).
   - After each change, only the notes whose content changed are pushed.
   - Notes removed on this device are removed from the cloud too.
   Not synced: the extracted text of PDF attachments (it stays on the device).
   ========================================================================== */
(function () {
    const SYNCED_KEY = 'ssp_synced_note_ids';
    const DEBOUNCE_MS = 1200;
    let started = false;
    let timer = null;
    let busy = false;
    let orig = null;
    const sigs = {};

    const $ = (id) => document.getElementById(id);
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);
    const keyOf = (id) => String(id).replace(/[.#$\[\]\/]/g, '_');
    const clean = (o) => JSON.parse(JSON.stringify(o));
    const indicator = (text, bad) => {
        const el = $('wordAutoSaveIndicator');
        if (!el) return;
        el.textContent = text;
        el.style.color = bad ? '#f87171' : '';
    };
    const syncedIds = () => { try { return JSON.parse(localStorage.getItem(SYNCED_KEY) || '[]'); } catch (_) { return []; } };
    const rememberIds = (a) => { try { localStorage.setItem(SYNCED_KEY, JSON.stringify(a)); } catch (_) {} };
    const sigOf = (n) => JSON.stringify([n.title, n.content, n.htmlContent, n.attachments || [], n.paperTheme || '']);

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
        orig();
        indicator('☁️ الملاحظات متزامنة مع حسابك');
    }

    async function push() {
        if (busy) { schedule(); return; }
        const d = db(); const u = uid();
        if (!d || !u) return;
        busy = true;
        try {
            const now = new Set();
            let changedLocal = false;
            for (const n of notesList) {
                const k = keyOf(n.id);
                now.add(k);
                const sg = sigOf(n);
                if (sigs[k] !== sg) {
                    n.updatedAt = Date.now();
                    changedLocal = true;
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
            if (changedLocal) orig();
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
        orig = window.saveNotesToStorage;
        window.saveNotesToStorage = function () {
            orig();
            if (started) schedule();
        };
        pull().then(schedule).catch(err => {
            console.error('[notes-sync] pull', err);
            indicator('⚠️ تعذر جلب ملاحظاتك من الحساب', true);
        });
    }

    const poll = setInterval(() => {
        if (started) { clearInterval(poll); return; }
        if (uid() && typeof notesList !== 'undefined' && typeof saveNotesToStorage === 'function' && db()) {
            clearInterval(poll);
            start();
        }
    }, 1000);
})();
