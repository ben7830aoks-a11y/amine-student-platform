/* ==========================================================================
   messenger-send-patch.js
   Places the Messenger paper airplane send button on the right side of the input,
   right next to image upload, microphone, and notes buttons.
   ========================================================================== */
(function () {
    const $ = (id) => document.getElementById(id);

    const SEND_SVG = '<svg class="ds-svg-icon" style="width:17px;height:17px;" viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';

    function patchSendButtons() {
        // 1. Private Chat send button
        const pmSend = $('pmSend');
        if (pmSend && !pmSend.__messengerPatched) {
            pmSend.__messengerPatched = true;
            pmSend.innerHTML = SEND_SVG;
            pmSend.title = 'إرسال';
            pmSend.setAttribute('aria-label', 'إرسال');
            pmSend.className = 'messenger-send-btn';
            pmSend.removeAttribute('style');
            const row = pmSend.parentElement;
            if (row && row.classList.contains('pm-input-row')) {
                const tools = row.querySelector('.vc-chat-tools');
                if (tools) {
                    row.insertBefore(pmSend, tools.nextSibling);
                } else {
                    row.prepend(pmSend);
                }
            }
        }

        // 2. Group Chat send button
        const grpSend = $('grpSend');
        if (grpSend && !grpSend.__messengerPatched) {
            grpSend.__messengerPatched = true;
            grpSend.innerHTML = SEND_SVG;
            grpSend.title = 'إرسال';
            grpSend.setAttribute('aria-label', 'إرسال');
            grpSend.className = 'messenger-send-btn';
            grpSend.removeAttribute('style');
            const row = grpSend.parentElement;
            if (row) {
                const tools = row.querySelector('.vc-chat-tools');
                if (tools) {
                    row.insertBefore(grpSend, tools.nextSibling);
                } else {
                    row.prepend(grpSend);
                }
            }
        }

        // 3. Study Room send button
        const studySend = $('studySendBtn');
        if (studySend && !studySend.__messengerPatched) {
            studySend.__messengerPatched = true;
            studySend.innerHTML = SEND_SVG;
            studySend.title = 'إرسال';
            studySend.setAttribute('aria-label', 'إرسال');
            studySend.className = 'btn messenger-send-btn';
            studySend.removeAttribute('style');
        }
    }

    const obs = new MutationObserver(() => patchSendButtons());
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            patchSendButtons();
            obs.observe(document.body, { childList: true, subtree: true });
        });
    } else {
        patchSendButtons();
        obs.observe(document.body, { childList: true, subtree: true });
    }
})();
