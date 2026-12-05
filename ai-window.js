/* ==========================================================================
   ai-window.js
   Enhanced "المساعد الذكي AI" handler:
   - Multi-turn conversation history + student's saved memory facts + active note context
   - No blocking window.confirm() dialogs inside iframe
   - Built-in action buttons on every reply: Save to Note, Copy, Speak (TTS)
   ========================================================================== */
(function () {
    const SYSTEM = [
        'أنت مساعد أكاديمي ذكي لطالب جامعي داخل منصة الطالب الذكية.',
        'أجب بلغة الطالب (العربية الواضحة غالباً)، واشرح خطوة بخطوة بأسلوب مرتب.',
        'لا تكتب الحل النهائي لواجب مطلوب تسليمه إلا إذا طلب الطالب ذلك صراحة.',
        'اعتمد على سياق الملاحظة والذاكرة المرفقة عند وجودها، وإن لم تكن متأكداً فقل ذلك بوضوح.'
    ].join(' ');

    const history = []; // { role: 'user'|'model', text }
    const box = () => document.getElementById('aiChatMessages');

    function getStudentContext() {
        const parts = [];
        try {
            if (typeof aiCustomFacts !== 'undefined' && Array.isArray(aiCustomFacts) && aiCustomFacts.length) {
                parts.push('معلومات محفوظة عن الطالب:\n- ' + aiCustomFacts.slice(-10).map((f) => f.text).join('\n- '));
            }
        } catch (_) {}
        try {
            if (typeof getActiveNotePlainText === 'function') {
                const note = getActiveNotePlainText();
                if (note && note.text) {
                    parts.push(`الملاحظة المفتوحة (${note.title}):\n${note.text.slice(0, 1200)}`);
                }
            }
        } catch (_) {}
        return parts.join('\n\n');
    }

    function bubble(who, html, isUser, rawPlain) {
        const b = box();
        if (!b) return null;
        const row = document.createElement('div');
        row.className = 'chat-msg ' + (isUser ? 'user' : 'ai');
        row.style.cssText = 'margin:8px 0; padding:10px 12px; border-radius:10px; font-size:13px; line-height:1.7; '
            + (isUser
                ? 'background:rgba(37,99,235,0.22); color:#0f172a;'
                : 'background:rgba(248, 250, 252, 0.92); color:#0f172a; border:1px solid rgba(100, 116, 139, 0.4);');

        const label = document.createElement('strong');
        label.style.color = isUser ? '#38bdf8' : '#34d399';
        label.textContent = who + ': ';

        const body = document.createElement('span');
        if (isUser) body.textContent = html;
        else body.innerHTML = html;

        row.append(label, body);

        if (!isUser && rawPlain) {
            const acts = document.createElement('div');
            acts.className = 'ai-reply-actions';

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'ai-reply-btn';
            saveBtn.textContent = '📝 أضف للملاحظة';
            saveBtn.onclick = () => {
                if (typeof sendTextToActiveNote === 'function') {
                    sendTextToActiveNote(rawPlain, 'رد المساعد الذكي');
                }
            };

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'ai-reply-btn';
            copyBtn.textContent = '📋 نسخ';
            copyBtn.onclick = () => {
                if (typeof copyTextToClipboard === 'function') copyTextToClipboard(rawPlain, 'تم نسخ الرد 📋');
                else navigator.clipboard?.writeText(rawPlain).catch(() => {});
            };

            const speakBtn = document.createElement('button');
            speakBtn.type = 'button';
            speakBtn.className = 'ai-reply-btn';
            speakBtn.textContent = '🔊 استماع';
            speakBtn.onclick = () => {
                if (window.Platform && window.Platform.speakText) window.Platform.speakText(rawPlain);
            };

            acts.append(saveBtn, copyBtn, speakBtn);
            row.appendChild(acts);
        }

        b.appendChild(row);
        b.scrollTop = b.scrollHeight;
        return row;
    }

    window.sendAiMessage = async function sendAiMessage() {
        const input = document.getElementById('aiChatInput');
        const q = String((input && input.value) || '').trim();
        if (!q) return;
        input.value = '';
        bubble((window.currentUser && window.currentUser.username) || 'أنت', q, true);

        // Learn explicit memory facts if user says "تذكر أن..." or "احفظ أن..."
        if (typeof extractAndLearnFactFromUserText === 'function') {
            const learned = extractAndLearnFactFromUserText(q);
            if (learned) {
                bubble('المساعد', window.Platform.markdownToSafeHtml(`🧠 تم حفظ المعلومة في ذاكرتك الدائمة: **${learned}**`), false, learned);
                return;
            }
        }

        if (!window.Platform || !window.Platform.AI_PROXY_URL) {
            bubble('المساعد', 'المساعد غير مربوط بالخادم بعد.', false);
            return;
        }

        const thinking = bubble('المساعد', '<em>جاري التفكير...</em>', false);
        const ctx = getStudentContext();
        const sys = ctx ? (SYSTEM + '\n\n' + ctx) : SYSTEM;

        try {
            const reply = await window.Platform.askAi(q, {
                systemInstruction: sys,
                history: history.slice(-10)
            });
            if (thinking) thinking.remove();
            const cleanReply = String(reply || '').trim() || 'لم يصل رد.';
            history.push({ role: 'user', text: q });
            history.push({ role: 'model', text: cleanReply });
            if (history.length > 20) history.splice(0, history.length - 20);

            bubble('المساعد', window.Platform.markdownToSafeHtml(cleanReply), false, cleanReply);
        } catch (err) {
            console.error('[ai-window]', err);
            if (thinking) thinking.remove();
            bubble('المساعد', (err && err.message) ? err.message : 'تعذر الحصول على الرد الآن. تحقق من الاتصال أو من الخادم.', false);
        }
    };
})();
