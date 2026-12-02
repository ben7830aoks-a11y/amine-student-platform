/* ==========================================================================
   ui-core.js
   Small UI helpers used by the login screen and the top bar.
   (Replaces the four functions that were kept from the old win-auth.js.)
   ========================================================================== */

function setGender(gender) {
    selectedGender = gender === 'female' ? 'female' : 'male';
    const bm = document.getElementById('regBtnMale');
    const bf = document.getElementById('regBtnFemale');
    const logoIcon = document.getElementById('logoIcon');
    if (selectedGender === 'female') {
        document.body.classList.add('female-theme');
        if (bf) bf.classList.add('active-female');
        if (bm) bm.classList.remove('active-male');
        if (logoIcon) logoIcon.textContent = '👩‍🎓';
    } else {
        document.body.classList.remove('female-theme');
        if (bm) bm.classList.add('active-male');
        if (bf) bf.classList.remove('active-female');
        if (logoIcon) logoIcon.textContent = '👨‍🎓';
    }
}

function toggleAuthMode(mode) {
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    const isRegister = mode === 'register';
    if (loginForm) loginForm.classList.toggle('hidden', isRegister);
    if (registerForm) registerForm.classList.toggle('hidden', !isRegister);
    setTimeout(() => {
        const focusTarget = isRegister
            ? document.getElementById('regUsername')
            : document.getElementById('loginEmail');
        if (focusTarget) focusTarget.focus();
    }, 30);
}

function toggleLangMenu() {
    const menu = document.getElementById('langMenu');
    if (menu) menu.classList.toggle('show');
}

function changeLanguage(lang) {
    currentLang = lang;
    try { localStorage.setItem('ssp_lang', lang); } catch (_) {}
    const t = (typeof i18n !== 'undefined' && i18n[lang]) ? i18n[lang] : null;
    const root = document.getElementById('htmlRoot') || document.documentElement;
    if (t) {
        root.setAttribute('lang', lang);
        root.setAttribute('dir', t.dir || 'rtl');
        Object.keys(t).forEach(k => {
            if (k === 'dir' || k === 'pageTitle') return;
            const el = document.getElementById(k);
            if (el && el.children.length === 0) el.textContent = t[k];
        });
    }
    document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active-lang'));
    const ab = document.getElementById('lang' + lang.charAt(0).toUpperCase() + lang.slice(1));
    if (ab) ab.classList.add('active-lang');
    const menu = document.getElementById('langMenu');
    if (menu) menu.classList.remove('show');
}

/* ---- two pages before sign-in: introduction, then the login page ---- */
function showLoginPage() {
    const a = document.getElementById('authScreen');
    if (a) a.classList.remove('on-landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => document.getElementById('loginEmail')?.focus(), 50);
}
function showLandingPage() {
    const a = document.getElementById('authScreen');
    if (a) a.classList.add('on-landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
