/* ==========================================================================
   nav-tabs.js (rewritten)
   Tab bar on top of the main area. Every opened section becomes a direct tab
   with an X close button so the user can easily remove any tab.
   ========================================================================== */
(function () {
    const tabs = [];            // { id, label }
    let active = null;
    let bar = null;

    const $ = (id) => document.getElementById(id);

    function labelFor(sectionId) {
        if (sectionId === 'section-projects') return '🚀 بناء مشاريع';
        if (sectionId === 'section-exams') return '📝 الاختبارات';
        if (sectionId === 'section-aiAssistant') return '🤖 ذكاء اصطناعي';
        if (sectionId === 'section-studyRoom') return '👥 غرفة المذاكرة';
        if (sectionId === 'section-sharing') return '🤝 مشاركة المشاريع';
        const key = sectionId.replace(/^section-/, '');
        const btn = [...document.querySelectorAll('.nav-btn')]
            .find(b => b.getAttribute('onclick') && b.getAttribute('onclick').includes("'" + key + "'"));
        return btn ? btn.textContent.trim() : key;
    }

    function buildBar() {
        const area = document.querySelector('.main-area');
        if (!area || $('navTabs')) return;
        bar = document.createElement('div');
        bar.id = 'navTabs';
        bar.className = 'nav-tabs';
        const directBar = $('navDirectGroupBar');
        if (directBar && directBar.parentNode === area) {
            area.insertBefore(bar, directBar.nextSibling);
        } else {
            area.insertBefore(bar, area.firstChild);
        }
    }

    function render() {
        if (!bar) return;
        bar.innerHTML = '';
        if (tabs.length <= 1) {
            bar.classList.add('hidden');
            return;
        }
        bar.classList.remove('hidden');
        tabs.forEach(t => {
            const tab = document.createElement('div');
            tab.className = 'nav-tab' + (t.id === active ? ' active' : '');

            const name = document.createElement('button');
            name.type = 'button';
            name.className = 'nav-tab-name';
            name.textContent = t.label;
            name.onclick = () => activate(t.id);

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'nav-tab-close';
            closeBtn.textContent = '✕';
            closeBtn.title = 'إغلاق التبويب';
            closeBtn.onclick = (e) => {
                e.stopPropagation();
                closeTab(t.id);
            };

            tab.append(name, closeBtn);
            bar.appendChild(tab);
        });
    }

    function activate(id) {
        const sec = $(id);
        if (!sec) return;
        active = id;
        document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
        sec.classList.remove('hidden');
        render();
    }

    function closeTab(id) {
        const idx = tabs.findIndex(t => t.id === id);
        if (idx >= 0) tabs.splice(idx, 1);

        const sec = $(id);
        if (sec) sec.classList.add('hidden');

        if (active === id) {
            if (tabs.length > 0) {
                const next = tabs[tabs.length - 1];
                activate(next.id);
            } else {
                active = null;
                // fallback to projects if available
                const proj = $('section-projects');
                if (proj) {
                    proj.classList.remove('hidden');
                    tabs.push({ id: 'section-projects', label: '🚀 بناء مشاريع' });
                    active = 'section-projects';
                }
            }
        }
        render();
    }

    function track() {
        document.querySelectorAll('.main-section').forEach(sec => {
            if (sec.classList.contains('hidden')) return;
            if (!sec.id) return;
            if (!tabs.some(t => t.id === sec.id)) {
                tabs.push({ id: sec.id, label: labelFor(sec.id) });
            }
            if (active !== sec.id) active = sec.id;
        });
        render();
    }

    const obs = new MutationObserver(() => track());
    function watch() {
        document.querySelectorAll('.main-section').forEach(sec => obs.observe(sec, { attributes: true, attributeFilter: ['class'] }));
    }

    function init() {
        buildBar();
        watch();
        track();
        setInterval(() => { watch(); }, 2000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.AppNavTabs = {
        closeTab,
        activate
    };
})();
