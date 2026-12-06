/* ==========================================================================
   nav-social.js
   Clean separation across Friends/Chats, Groups, and Study Room.
   Hides top switcher tabs when inside an active 1-on-1 or Group chat room.
   ========================================================================== */
(function () {
    const TABS = [
        { key: 'messages', label: 'المحادثات والأصدقاء', open: (btn) => window.openPrivateMessages && window.openPrivateMessages(btn) },
        { key: 'groups', label: 'الغروبات', open: (btn) => window.openGroups && window.openGroups(btn) },
        { key: 'studyRoom', label: 'غرفة المذاكرة', open: (btn) => typeof showMainSection === 'function' && showMainSection('studyRoom', btn) }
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

    function syncActiveTabForSection(key) {
        if (TABS.some((t) => t.key === key)) {
            activeKey = key;
            ensureSocialTabs(document.getElementById('section-' + key));
        }
    }

    window.openSocialWindow = function openSocialWindow(btnEl) {
        const current = TABS.find((t) => t.key === activeKey) || TABS[0];
        activeKey = current.key;
        current.open(btnEl || document.getElementById('navSocial'));
        ensureSocialTabs(document.getElementById('section-' + activeKey));
    };

    // Keep social-tabs synced when switching via direct functions (openGroups / openPrivateMessages)
    document.addEventListener('DOMContentLoaded', () => {
        ['messages', 'groups', 'studyRoom'].forEach((k) => {
            const el = document.getElementById('section-' + k);
            if (!el) return;
            new MutationObserver(() => {
                if (!el.classList.contains('hidden')) {
                    syncActiveTabForSection(k);
                }
            }).observe(el, { attributes: true, attributeFilter: ['class'] });
        });
    });
})();
