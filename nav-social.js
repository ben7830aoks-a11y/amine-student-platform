/* ==========================================================================
   nav-social.js
   - One window "المحادثات والمذاكرة" holds private chat, groups and the study room.
   - The robot gets an ✕ to hide it; a + under the bell brings it back.
   ========================================================================== */
(function () {
    const PANES = [
        { id: 'section-messages', label: '💬 الرسائل الخاصة' },
        { id: 'section-groups', label: '👥 الغروبات' },
        { id: 'section-studyRoom', label: '📚 غرفة المذاكرة' }
    ];
    let current = 'section-messages';
    let box = null;

    const $ = (id) => document.getElementById(id);

    function buildSocial() {
        if ($('section-social')) return;
        const first = $('section-messages');
        if (!first) return;
        box = document.createElement('div');
        box.id = 'section-social';
        box.className = 'main-section hidden';
        const tabs = document.createElement('div');
        tabs.className = 'social-tabs';
        PANES.forEach(p => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'social-tab';
            b.dataset.pane = p.id;
            b.textContent = p.label;
            b.onclick = () => showPane(p.id);
            tabs.appendChild(b);
        });
        box.appendChild(tabs);
        first.parentNode.insertBefore(box, first);
        PANES.forEach(p => {
            const el = $(p.id);
            if (!el) return;
            el.classList.remove('main-section', 'hidden');
            el.classList.add('social-pane');
            box.appendChild(el);
        });
    }

    function showPane(id) {
        current = id;
        PANES.forEach(p => {
            const el = $(p.id);
            if (el) el.classList.toggle('social-off', p.id !== id);
        });
        document.querySelectorAll('.social-tab').forEach(b => b.classList.toggle('active', b.dataset.pane === id));
        // Each pane still needs its own opener to start its listeners.
        if (id === 'section-messages' && typeof window.openPrivateMessages === 'function') window.openPrivateMessages(null, true);
        if (id === 'section-groups' && typeof window.openGroups === 'function') window.openGroups(null, true);
    }

    // Keep the social window on screen after the original openers switch sections.
    function wrap(name) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__social) return;
        const fn = function (btn, quiet) {
            const pane = name === 'openPrivateMessages' ? 'section-messages' : 'section-groups';
            orig.call(this, btn);
            if (quiet) return;
            if (typeof showMainSection === 'function') showMainSection('social', $('navSocial'));
            showPane(pane);
        };
        fn.__social = true;
        window[name] = fn;
    }

    // Opens the social window on its first pane (messages) when chosen from the hub.
    window.openSocialWindow = function (btn) {
        if (typeof showMainSection === 'function') showMainSection('social', btn || $('navSocial'));
        showPane(current);
    };

    function botButton() {
        if ($('botShowBtn')) return;
        const b = document.createElement('button');
        b.id = 'botShowBtn';
        b.type = 'button';
        b.className = 'bot-show-btn hidden';
        b.title = 'إظهار الروبوت';
        b.textContent = '+';
        b.onclick = () => { if (typeof toggleBotVisibility === 'function') toggleBotVisibility(); };
        document.body.appendChild(b);
        setInterval(() => {
            const hidden = typeof botHiddenCompletely !== 'undefined' && !!botHiddenCompletely;
            b.classList.toggle('hidden', !hidden);
        }, 500);
    }

    function init() {
        buildSocial();
        wrap('openPrivateMessages');
        wrap('openGroups');
        botButton();
        // Only the social window is opened from the hub; its panes switch inside it.
        const social = $('navSocial');
        if (social) social.setAttribute('onclick', "openSocialWindow(this)");
        showPane(current);
    }
    // Run after the chat, group and study scripts have defined their openers.
    window.addEventListener('load', () => setTimeout(init, 3000));
    setTimeout(init, 3500);
    window.showPane = showPane;
    window.openStudyPane = function () { if (typeof showMainSection === 'function') showMainSection('social', $('navSocial')); showPane('section-studyRoom'); };
})();
