/* ==========================================================================
   profile.js
   The "الملف الشخصي" window: avatar (preset icons), language preference,
   and password change (Firebase Auth updatePassword).
   Avatar is stored in publicProfiles/{uid}/avatar as a short preset key.
   ========================================================================== */
(function () {
    const AVATARS = ['🎓', '📚', '🧠', '🔬', '💻', '📐', '🎨', '🚀', '🦉', '🌟', '🏆', '🧑‍🏫'];
    const LANG_KEY = 'ssp_lang';
    let chosenAvatar = null;

    const $ = (id) => document.getElementById(id);
    const status = (msg, isError) => {
        const el = $('profileStatus');
        if (!el) return;
        el.textContent = msg || '';
        el.style.color = isError ? '#f87171' : '#34d399';
    };
    const uid = () => (window.getCurrentUid ? window.getCurrentUid() : '');
    const db = () => (typeof firebase !== 'undefined' && firebase.apps.length ? firebase.database() : null);

    function renderAvatarGrid(selected) {
        const grid = $('profileAvatarGrid');
        if (!grid) return;
        grid.innerHTML = '';
        AVATARS.forEach(a => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'profile-avatar-choice' + (a === selected ? ' selected' : '');
            b.textContent = a;
            b.onclick = () => { chosenAvatar = a; renderAvatarGrid(a); };
            grid.appendChild(b);
        });
    }

    function applyAvatarToSidebar(a) {
        const el = document.getElementById('navAvatar') || document.getElementById('profileAvatarView');
        if (el) el.textContent = a;
        const view = $('profileAvatarView');
        if (view) view.textContent = a;
    }

    async function loadProfile() {
        const u = window.currentUser || {};
        if ($('profileName')) $('profileName').textContent = u.username || '—';
        if ($('profileIdLine')) $('profileIdLine').textContent = 'ID: #' + (u.id || '—');
        const sel = $('profileLangSelect');
        if (sel) sel.value = localStorage.getItem(LANG_KEY) || 'ar';
        let current = '🎓';
        try {
            const d = db();
            if (d && uid()) {
                const snap = await d.ref('publicProfiles/' + uid() + '/avatar').get();
                if (snap.exists()) current = String(snap.val());
            }
        } catch (_) {}
        chosenAvatar = current;
        renderAvatarGrid(current);
        applyAvatarToSidebar(current);
    }

    window.openProfileWindow = function openProfileWindow(btnEl) {
        if (typeof showMainSection === 'function') showMainSection('profile', btnEl || $('navProfile'));
        else {
            document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
            $('section-profile')?.classList.remove('hidden');
        }
        status('');
        loadProfile();
    };

    window.saveProfileAvatar = async function saveProfileAvatar() {
        const d = db();
        if (!d || !uid()) { status('سجّل الدخول أولاً', true); return; }
        if (!chosenAvatar) { status('اختر أيقونة أولاً', true); return; }
        try {
            await d.ref('publicProfiles/' + uid() + '/avatar').set(chosenAvatar);
            applyAvatarToSidebar(chosenAvatar);
            status('تم حفظ الأيقونة ✅');
        } catch (err) {
            status('تعذر حفظ الأيقونة: ' + ((err && err.code) || 'خطأ'), true);
        }
    };

    window.saveProfileLanguage = function saveProfileLanguage() {
        const lang = $('profileLangSelect')?.value || 'ar';
        localStorage.setItem(LANG_KEY, lang);
        if (typeof window.applyAppLanguage === 'function') window.applyAppLanguage(lang);
        status('تم حفظ اللغة. قد تحتاج إلى إعادة تحميل الصفحة لتطبيقها بالكامل.');
    };

    window.changeProfilePassword = async function changeProfilePassword() {
        const p1 = $('profileNewPass')?.value || '';
        const p2 = $('profileNewPass2')?.value || '';
        if (p1.length < 6) { status('كلمة المرور يجب أن تكون 6 أحرف على الأقل', true); return; }
        if (p1 !== p2) { status('كلمتا المرور غير متطابقتين', true); return; }
        const user = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
        if (!user) { status('سجّل الدخول أولاً', true); return; }
        try {
            await user.updatePassword(p1);
            $('profileNewPass').value = '';
            $('profileNewPass2').value = '';
            status('تم تغيير كلمة المرور ✅');
        } catch (err) {
            if (err && err.code === 'auth/requires-recent-login') {
                status('للأمان، سجّل الخروج ثم الدخول من جديد، ثم أعد المحاولة', true);
            } else {
                status('تعذر تغيير كلمة المرور: ' + ((err && err.code) || 'خطأ'), true);
            }
        }
    };

    // Keep the sidebar avatar in sync once the user signs in.
    window.addEventListener('load', () => setTimeout(() => {
        if (uid()) loadProfile();
    }, 2500));
})();
