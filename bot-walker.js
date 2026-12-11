/* ==========================================================================
   bot-walker.js
   Keeps the floating assistant anchored cleanly without autonomous wandering
   over text, action buttons, or mobile bottom navigation.
   ========================================================================== */
(function () {
    const wrapper = document.getElementById('floatingBotWrapper');
    if (!wrapper) return;

    function nudgeOutOfCollisions() {
        if (document.hidden || wrapper.classList.contains('hidden')) return;
        const drawer = document.getElementById('botInspectorDrawer');
        if (drawer && !drawer.classList.contains('hidden')) return;
        if (!wrapper.style.left || wrapper.style.left === 'auto') return;
        if (typeof window.syncFloatingBotLayout === 'function') {
            window.syncFloatingBotLayout();
        }
    }

    window.addEventListener('resize', nudgeOutOfCollisions);
})();
