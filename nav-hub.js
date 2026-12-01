/* ==========================================================================
   nav-hub.js
   Sidebar sections open a small window with cards for their pages.
   The original buttons stay in the page (hidden) and are clicked when a card is chosen,
   so every page keeps its existing behaviour.
   ========================================================================== */
(function () {
    let hub = null;

    function build() {
        hub = document.createElement('div');
        hub.id = 'navHub';
        hub.className = 'nav-hub hidden';
        hub.innerHTML = '<div class="nav-hub-box">'
            + '<div class="nav-hub-head"><span id="navHubTitle"></span>'
            + '<button type="button" class="nav-hub-close" id="navHubClose">✕</button></div>'
            + '<div id="navHubGrid" class="nav-hub-grid"></div></div>';
        document.body.appendChild(hub);
        hub.addEventListener('click', (e) => { if (e.target === hub) close(); });
        document.getElementById('navHubClose').onclick = close;
    }

    function close() { if (hub) hub.classList.add('hidden'); }

    function open(groupBtn) {
        if (!hub) build();
        const group = groupBtn.parentElement;
        const items = group.querySelectorAll('.nav-group-items .nav-btn');
        document.getElementById('navHubTitle').textContent = groupBtn.textContent.trim();
        const grid = document.getElementById('navHubGrid');
        grid.innerHTML = '';
        items.forEach(item => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'nav-hub-card';
            card.textContent = item.textContent.trim();
            card.onclick = () => { close(); item.click(); };
            grid.appendChild(card);
        });
        hub.classList.remove('hidden');
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest && e.target.closest('.nav-group-btn');
        if (btn) open(btn);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
})();
