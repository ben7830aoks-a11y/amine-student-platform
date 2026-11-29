/* ==========================================================================
   ai-window.js
   The main "المساعد الذكي AI" window answered with a built-in template because
   an older handler (in a file not included in this project) still owned
   window.sendAiMessage. This module is loaded last and sends the question to
   the real model through Platform.askAi, rendering the answer safely.
   ========================================================================== */
(function () {
    const CONSENT_KEY = 'ssp_ai_consent';
    const SYSTEM = 'أنت مساعد أكاديمي لطالب جامعي. أجب بالعربية الواضحة، واشرح خطوة بخطوة. '
        + 'لا تكتب الحل النهائي لواجب مطلوب تسليمه إلا إذا طلب الطالب ذلك صراحة. '
        + 'إن لم تكن متأكداً فقل ذلك. لا تنسخ نصوص الكتب.';

    const box = () => document.getElementById('aiChatMessages');

    function bubble(who, html, isUser) {
        const b = box();
        if (!b) return null;
        const row = document.createElement('div');
        row.style.cssText = 'margin:8px 0; padding:9px 12px; border-radius:8px; font-size:13px; line-height:1.7; '
            + (isUser ? 'background:rgba(37,99,235,0.22); color:#dbeafe;' : 'background:rgba(15,23,42,0.92); color:#e2e8f0; border:1px solid rgba(148,163,184,0.25);');
        const label = document.createElement('strong');
        label.style.color = isUser ? '#38bdf8' : '#34d399';
        label.textContent = who + ': ';
        const body = document.createElement('span');
        if (isUser) body.textContent = html; else body.innerHTML = html;
        row.append(label, body);
        b.appendChild(row);
        b.scrollTop = b.scrollHeight;
        return row;
    }

    function consent() {
        if (localStorage.getItem(CONSENT_KEY) === '1') return true;
        const ok = confirm('سيُرسل سؤالك إلى خدمة الذكاء الاصطناعي للإجابة. هل توافق؟');
        if (ok) localStorage.setItem(CONSENT_KEY, '1');
        return ok;
    }

    window.sendAiMessage = async function sendAiMessage() {
        const input = document.getElementById('aiChatInput');
        const q = String((input && input.value) || '').trim();
        if (!q) return;
        input.value = '';
        bubble(window.currentUser && window.currentUser.username || 'أنت', q, true);

        if (!window.Platform || !window.Platform.AI_PROXY_URL) {
            bubble('المساعد', 'المساعد غير مربوط بالخادم بعد.', false);
            return;
        }
        if (!consent()) { bubble('المساعد', 'لم يتم الإرسال.', false); return; }

        const thinking = bubble('المساعد', '<em>جاري التفكير...</em>', false);
        try {
            const reply = await window.Platform.askAi(SYSTEM + '\n\nسؤال الطالب:\n' + q);
            if (thinking) thinking.remove();
            bubble('المساعد', window.Platform.markdownToSafeHtml(String(reply || '').trim() || 'لم يصل رد.'), false);
        } catch (err) {
            console.error('[ai-window]', err);
            if (thinking) thinking.remove();
            bubble('المساعد', 'تعذر الحصول على الرد الآن. تحقق من الاتصال أو من الخادم.', false);
        }
    };
})();
