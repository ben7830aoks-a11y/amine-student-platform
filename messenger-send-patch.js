/* ==========================================================================
   messenger-send-patch.js
   Places the Messenger paper airplane send button on the right side of the input,
   right next to image upload, microphone, and notes buttons.
   ========================================================================== */
(function () {
    const $ = (id) => document.getElementById(id);

    function patchSendButtons() {
        // 1. Private Chat send button
        const pmSend = $('pmSend');
        if (pmSend && !pmSend.__messengerPatched) {
            pmSend.__messengerPatched = true;
            pmSend.innerHTML = '✈️';
            pmSend.title = 'إرسال';
            pmSend.className = 'messenger-send-btn';
            pmSend.style.cssText = 'background: linear-gradient(135deg, #2563eb, #2563eb); color: #fff; border: none; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; cursor: pointer; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.4); flex-shrink: 0;';
            const row = pmSend.parentElement;
            if (row && row.classList.contains('pm-input-row')) {
                // Ensure tools (images/mic/notes) and input and pmSend are in correct RTL order
                // RTL layout: tools on the right, input in center, send button on far left or right depending on flow.
                // User requested: "اجعله في يمين مع زر رفع صور و ميكروفون و زر ملاحظات" (Put send button on the right with image upload, mic and notes)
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
            grpSend.innerHTML = '✈️';
            grpSend.title = 'إرسال';
            grpSend.className = 'messenger-send-btn';
            grpSend.style.cssText = 'background: linear-gradient(135deg, #2563eb, #2563eb); color: #fff; border: none; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; cursor: pointer; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.4); flex-shrink: 0;';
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
