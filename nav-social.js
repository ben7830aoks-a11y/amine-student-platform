/* ==========================================================================
   nav-social.js
   Provides the unified "المحادثات والمذاكرة" window (private messages,
   groups, and study room) wired to #navSocial and .social-tabs styling.
   ========================================================================== */
(function () {
    const TABS = [
        { key: 'messages', label: '💬 الرسائل الخاصة', open: (btn) => window.openPrivateMessages && window.openPrivateMessages(btn) },
        { key: 'groups', label: '👥 الغروبات', open: (btn) => window.openGroups && window.openGroups(btn) },
        { key: 'studyRoom', label: '📚 غرفة المذاكرة', open: (btn) => typeof showMainSection === 'function' && showMainSection('studyRoom', btn) }
    ];

    let activeKey = 'messages';

    function ensureSocialTabs(sectionEl) {
        if (!sectionEl) return;
        let bar = sectionEl.querySelector('.social-tabs');
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'social-tabs';
            sectionEl.insertBefore(bar, sectionEl.firstChild);
        }
        bar.innerHTML = '';
        TABS.forEach((t) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'social-tab' + (t.key === activeKey ? ' active' : '');
            btn.textContent = t.label;
            btn.onclick = () => {
                activeKey = t.key;
                const navBtn = document.getElementById('navSocial');
                t.open(navBtn);
                ensureSocialTabs(document.getElementById('section-' + t.key));
            };
            bar.appendChild(btn);
        });
    }

    window.openSocialWindow = function openSocialWindow(btnEl) {
        const current = TABS.find((t) => t.key === activeKey) || TABS[0];
        activeKey = current.key;
        current.open(btnEl || document.getElementById('navSocial'));
        ensureSocialTabs(document.getElementById('section-' + activeKey));
    };
})();
