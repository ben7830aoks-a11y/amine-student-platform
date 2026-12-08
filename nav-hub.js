/* ==========================================================================
   nav-hub.js
   Direct inline navigation for sidebar groups (no popup modal, no close X):
   clicking any section group (e.g. التعلم) directly expands its windows
   inline in the sidebar and renders a direct switcher bar in .main-area.
   ========================================================================== */
(function () {
    let activeGroupEl = null;

    function getVisibleItems(group) {
        if (!group) return [];
        return Array.from(group.querySelectorAll('.nav-group-items .nav-btn'))
            .filter((btn) => !btn.classList.contains('nav-hidden'));
    }

    function ensureDirectBar() {
        const area = document.querySelector('.main-area');
        if (!area) return null;
        let bar = document.getElementById('navDirectGroupBar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'navDirectGroupBar';
            bar.className = 'nav-direct-bar';
            const navTabs = document.getElementById('navTabs');
            if (navTabs && navTabs.parentNode === area) {
                area.insertBefore(bar, navTabs);
            } else {
                area.insertBefore(bar, area.firstChild);
            }
        }
        return bar;
    }

    function renderDirectBar(group) {
        const bar = ensureDirectBar();
        if (!bar || !group) return;
        const groupBtn = group.querySelector('.nav-group-btn');
        const items = getVisibleItems(group);
        bar.innerHTML = '';

        if (!items.length) {
            bar.classList.add('hidden');
            return;
        }
        bar.classList.remove('hidden');

        if (groupBtn) {
            const label = document.createElement('span');
            label.className = 'nav-direct-label';
            label.textContent = groupBtn.textContent.replace(/[▾▸]/g, '').trim();
            bar.appendChild(label);
        }

        const list = document.createElement('div');
        list.className = 'nav-direct-items';

        items.forEach((item) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'nav-direct-item' + (item.classList.contains('active') ? ' active' : '');
            btn.textContent = item.textContent.trim();
            btn.onclick = () => {
                item.click();
                syncActiveHighlights();
            };
            list.appendChild(btn);
        });

        bar.appendChild(list);
    }

    function openGroupDirectly(groupBtn, options) {
        const opts = options || {};
        if (!groupBtn) return;
        const group = groupBtn.parentElement;
        if (!group) return;

        const allGroups = Array.from(document.querySelectorAll('.sidebar .nav-group'));
        const itemsWrap = group.querySelector('.nav-group-items');
        const wasOpen = group.classList.contains('is-open') && itemsWrap && !itemsWrap.classList.contains('hidden');

        allGroups.forEach((g) => {
            const wrap = g.querySelector('.nav-group-items');
            const gBtn = g.querySelector('.nav-group-btn');
            if (g === group) {
                g.classList.add('is-open');
                if (gBtn) gBtn.classList.add('is-open');
                if (wrap) wrap.classList.remove('hidden');
            } else {
                g.classList.remove('is-open');
                if (gBtn) gBtn.classList.remove('is-open');
                if (wrap) wrap.classList.add('hidden');
            }
        });

        activeGroupEl = group;
        renderDirectBar(group);

        if (opts.fromClick) {
            const gText = (groupBtn.textContent || '').trim();
            let catId = '';
            if (gText.includes('التعلم')) catId = 'learning';
            else if (gText.includes('الاجتماعي')) catId = 'social';
            else if (gText.includes('المعارك')) catId = 'battles';
            else if (gText.includes('الحساب')) catId = 'account';

            if (catId && window.AppHub && typeof window.AppHub.openCategory === 'function') {
                window.AppHub.openCategory(catId);
            } else {
                const visibleItems = getVisibleItems(group);
                if (visibleItems.length === 1) {
                    visibleItems[0].click();
                } else if (!wasOpen && visibleItems.length > 1) {
                    const alreadyActiveInGroup = visibleItems.some((b) => b.classList.contains('active'));
                    if (!alreadyActiveInGroup && visibleItems[0]) {
                        visibleItems[0].click();
                    }
                }
            }
            syncActiveHighlights();
        }
    }

    let isSyncing = false;
    function syncActiveHighlights() {
        if (isSyncing) return;
        isSyncing = true;
        try {
            const activeBtn = document.querySelector('.sidebar .nav-btn.active');
            if (activeBtn) {
                const ownerGroup = activeBtn.closest('.nav-group');
                if (!ownerGroup) {
                    const openGroups = document.querySelectorAll('.sidebar .nav-group.is-open');
                    if (openGroups.length > 0 || (activeGroupEl !== null)) {
                        document.querySelectorAll('.sidebar .nav-group').forEach((g) => {
                            g.classList.remove('is-open');
                            g.querySelector('.nav-group-btn')?.classList.remove('is-open');
                            g.querySelector('.nav-group-items')?.classList.add('hidden');
                        });
                        activeGroupEl = null;
                        const bar = document.getElementById('navDirectGroupBar');
                        if (bar && !bar.classList.contains('hidden')) bar.classList.add('hidden');
                    }
                    return;
                }
                if (ownerGroup !== activeGroupEl) {
                    const gBtn = ownerGroup.querySelector('.nav-group-btn');
                    if (gBtn) openGroupDirectly(gBtn, { fromClick: false });
                    return;
                }
            }
            if (activeGroupEl) {
                renderDirectBar(activeGroupEl);
            }
        } finally {
            isSyncing = false;
        }
    }

    function init() {
        // Remove any legacy modal if present
        const legacyHub = document.getElementById('navHub');
        if (legacyHub) legacyHub.remove();

        const firstGroupBtn = document.querySelector('.sidebar .nav-group-btn');
        if (firstGroupBtn) {
            openGroupDirectly(firstGroupBtn, { fromClick: false });
        }

        document.addEventListener('click', (e) => {
            const groupBtn = e.target.closest && e.target.closest('.nav-group-btn');
            if (groupBtn) {
                e.preventDefault();
                openGroupDirectly(groupBtn, { fromClick: true });
                return;
            }
            const itemBtn = e.target.closest && e.target.closest('.nav-group-items .nav-btn');
            if (itemBtn) {
                setTimeout(syncActiveHighlights, 20);
            }
        });

        const sidebar = document.querySelector('.sidebar');
        if (sidebar) {
            const obs = new MutationObserver(() => syncActiveHighlights());
            obs.observe(sidebar, { subtree: true, attributes: true, attributeFilter: ['class'] });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
