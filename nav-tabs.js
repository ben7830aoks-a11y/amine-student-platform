/* ==========================================================================
   nav-tabs.js
   Tab bar on top of the main area. Every opened section becomes a tab;
   switching tabs keeps each page's state (sections are hidden, not removed).
   ========================================================================== */
(function () {
    const tabs = [];            // { id, label }
    let active = null;
    let bar = null;

    const $ = (id) => document.getElementById(id);

    // Label of a section = text of the sidebar/hub button that opens it.
    function labelFor(sectionId) {
        const key = sectionId.replace(/^section-/, '');
        const btn = [...document.querySelectorAll('.nav-btn, .nav-hub-card')]
            .find(b => b.getAttribute('onclick') && b.getAttribute('onclick').includes("'" + key + "'"));
        return btn ? btn.textContent.trim() : key;
    }

    function buildBar() {
        const area = document.querySelector('.main-area');
        if (!area || $('navTabs')) return;
        bar = document.createElement('div');
        bar.id = 'navTabs';
        bar.className = 'nav-tabs';
        area.insertBefore(bar, area.firstChild);
    }

    function render() {
        if (!bar) return;
        bar.innerHTML = '';
        tabs.forEach(t => {
            const tab = document.createElement('div');
            tab.className = 'nav-tab' + (t.id === active ? ' active' : '');
            const name = document.createElement('button');
            name.type = 'button';
            name.className = 'nav-tab-name';
            name.textContent = t.label;
            name.onclick = () => activate(t.id);
            tab.appendChild(name);
            if (tabs.length > 1) {
                const x = document.createElement('button');
                x.type = 'button';
                x.className = 'nav-tab-close';
                x.textContent = '✕';
                x.title = 'إغلاق';
                x.onclick = (e) => { e.stopPropagation(); close(t.id); };
                tab.appendChild(x);
            }
            bar.appendChild(tab);
        });
    }

    // Show one section; the original nav/hub button performs the switch.
    function activate(id) {
        const sec = $(id);
        if (!sec) return;
        active = id;
        const trigger = [...document.querySelectorAll('.nav-btn, .nav-hub-card')]
            .find(b => b.getAttribute('onclick') && b.getAttribute('onclick').includes("'" + id.replace(/^section-/, '') + "'"));
        if (trigger) trigger.click();
        else { document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden')); sec.classList.remove('hidden'); }
        render();
    }

    function close(id) {
        const i = tabs.findIndex(t => t.id === id);
        if (i < 0) return;
        tabs.splice(i, 1);
        if (active === id) {
            const next = tabs[Math.max(0, i - 1)];
            if (next) activate(next.id);
        }
        render();
    }

    // Track every section that becomes visible.
    function track() {
        document.querySelectorAll('.main-section').forEach(sec => {
            if (sec.classList.contains('hidden')) return;
            if (!sec.id) return;
            if (!tabs.some(t => t.id === sec.id)) tabs.push({ id: sec.id, label: labelFor(sec.id) });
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
        // Sections can be added later (e.g. after login), so re-watch periodically.
        setInterval(() => { watch(); }, 2000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
