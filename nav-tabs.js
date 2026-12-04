/* ==========================================================================
   nav-tabs.js
   Tab bar on top of the main area. Every opened section becomes a direct tab
   without close X buttons; switching tabs keeps each page's state.
   ========================================================================== */
(function () {
    const tabs = [];            // { id, label }
    let active = null;
    let bar = null;

    const $ = (id) => document.getElementById(id);

    function labelFor(sectionId) {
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
            tab.appendChild(name);
            bar.appendChild(tab);
        });
    }

    function activate(id) {
        const sec = $(id);
        if (!sec) return;
        active = id;
        const trigger = [...document.querySelectorAll('.nav-btn')]
            .find(b => b.getAttribute('onclick') && b.getAttribute('onclick').includes("'" + id.replace(/^section-/, '') + "'"));
        if (trigger) trigger.click();
        else {
            document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
            sec.classList.remove('hidden');
        }
        render();
    }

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
        setInterval(() => { watch(); }, 2000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
