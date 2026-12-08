/* ==========================================================================
   app-hub-pages.js
   Standalone category pages for Learning (التعلم), Social (الاجتماعي),
   Battles (المعارك), and Account (الحساب) to reduce phone load and provide
   dedicated clean pages matching the user's requested UI layout.
   ========================================================================== */
(function () {
    const CATEGORIES = [
        {
            id: 'learning',
            title: '🎓 التعلم (Learning)',
            desc: 'بناء المشاريع والاختبارات والذكاء الاصطناعي',
            icon: '📚',
            accent: '#3b82f6',
            items: [
                { id: 'navProjects', label: '🚀 بناء مشاريع', icon: '🚀', desc: 'الحاسبة، دفتر الملاحظات، الورشة والفيديوهات' },
                { id: 'navExams', label: '📝 الاختبارات', icon: '📝', desc: 'حل وتصحيح التمارين والامتحانات بالذكاء الاصطناعي' },
                { id: 'navAiAssistant', label: '🤖 ذكاء اصطناعي', icon: '🤖', desc: 'المساعد الذكي للدراسة والإجابة عن الأسئلة' }
            ]
        },
        {
            id: 'social',
            title: '👥 التواصل الاجتماعي والمذاكرة (Social)',
            desc: 'غرف المذاكرة الصوتية، الرسائل الخاصة، الغروبات ومشاركة المشاريع',
            icon: '💬',
            accent: '#10b981',
            items: [
                { id: 'navMessages', label: '💬 الرسائل الخاصة', icon: '💬', desc: 'مراسلة الأصدقاء بالـ ID والصور' },
                { id: 'navGroups', label: '👥 الغروبات الجماعية', icon: '👥', desc: 'مجموعات مذاكرة مشتركة' },
                { id: 'navStudyRoom', label: '👥 غرفة المذاكرة الصوتية', icon: '👥', desc: 'تواصل صوتي ومشاركة السبورة' },
                { id: 'navSocial', label: '💬 المحادثات والمذاكرة الشاملة', icon: '💬', desc: 'غرفة المذاكرة والدردشة العامة' },
                { id: 'navSharing', label: '🤝 مشاركة مشاريع الطلاب', icon: '🤝', desc: 'نشر واستعراض مشاريع البرمجة والعلوم' }
            ]
        },
        {
            id: 'battles',
            title: '⚔️ ساحة المعارك والتحديات (Battles)',
            desc: 'معارك الأسئلة الفردية والثنائية (1v1 إلى 4v4) في البرمجة والرياضيات',
            icon: '⚔️',
            accent: '#8b5cf6',
            items: [
                { id: 'navBattleArena', label: '⚔️ ساحة المعارك التعليمية', icon: '⚔️', desc: 'تحديات فورية، غرف معركة وجداول المتصدرين' }
            ]
        },
        {
            id: 'account',
            title: '⚙️ إعدادات الحساب والأمان (Account)',
            desc: 'الملف الشخصي، قفل الشاشة، النسخ الاحتياطي، الدليل والخصوصية',
            icon: '👤',
            accent: '#f59e0b',
            items: [
                { id: 'navProfile', label: '👤 الملف الشخصي وإحصاءاتك', icon: '👤', desc: 'تعديل الاسم، الـ ID والنقاط' },
                { id: 'botVisibilityNavBtn', label: '🤖 إخفاء/إظهار الروبوت المعلم', icon: '🤖', desc: 'التحكم في ظهور المساعد العائم' },
                { id: 'lockScreenNow', label: '🔒 قفل الشاشة السريع', icon: '🔒', desc: 'تأمين المنصة بكلمة مرور أو PIN' },
                { id: 'openBackupModal', label: '💾 النسخ الاحتياطي (.json)', icon: '💾', desc: 'تصدير واستعادة بياناتك بضغطة زر' },
                { id: 'openGuideModal', label: '🧭 دليل الطالب السريع', icon: '🧭', desc: 'تعرف على خفايا ومميزات المنصة' },
                { id: 'openPrivacySecurityModal', label: '🛡️ الخصوصية والأمان', icon: '🛡️', desc: 'إعدادات القفل التلقائي وسياسة الحماية' }
            ]
        }
    ];

    function ensureHubContainer() {
        const area = document.querySelector('.main-area');
        if (!area) return null;
        let hub = document.getElementById('appCategoryHub');
        if (!hub) {
            hub = document.createElement('div');
            hub.id = 'appCategoryHub';
            hub.className = 'app-category-hub hidden';
            area.appendChild(hub);
        }
        return hub;
    }

    function renderMainHubCards() {
        const hub = ensureHubContainer();
        if (!hub) return;
        hub.innerHTML = `
            <div class="hub-hero">
                <h2>🌟 منصة الطالب الذكية — الأقسام الرئيسية</h2>
                <p>اختر مسارك الدراسي للوصول السريع إلى التمارين، المشاريع، المذاكرة الجماعية أو أدوات الحساب.</p>
            </div>
            <div class="hub-cards-grid">
                ${CATEGORIES.map(cat => `
                    <div class="hub-category-card" role="button" tabindex="0" aria-label="${cat.title}"
                         onclick="window.AppHub.openCategory('${cat.id}')"
                         onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.AppHub.openCategory('${cat.id}');}">
                        <div class="hub-cat-icon" style="background: ${cat.accent}1a; color: ${cat.accent};">${cat.icon}</div>
                        <div class="hub-cat-info">
                            <h3>${cat.title}</h3>
                            <p>${cat.desc}</p>
                            <span class="hub-cat-count">${cat.items.length} أدوات متاحة</span>
                        </div>
                        <div class="hub-cat-arrow" aria-hidden="true">←</div>
                    </div>
                `).join('')}
            </div>
        `;
    }

    function openCategory(catId) {
        const cat = CATEGORIES.find(c => c.id === catId);
        const hub = ensureHubContainer();
        if (!cat || !hub) return;

        // Hide main sections
        document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
        hub.classList.remove('hidden');

        hub.innerHTML = `
            <div class="hub-subview-header">
                <button type="button" class="hub-back-btn" onclick="window.AppHub.backToHub()">→ العودة للرئيسية</button>
                <h2>${cat.title}</h2>
            </div>
            <div class="hub-subview-grid">
                ${cat.items.map(item => `
                    <div class="hub-sub-item-card" role="button" tabindex="0" aria-label="${item.label}"
                         onclick="window.AppHub.activateHubItem('${item.id}')"
                         onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.AppHub.activateHubItem('${item.id}');}">
                        <div class="hub-sub-icon" aria-hidden="true">${item.icon}</div>
                        <div class="hub-sub-text">
                            <h4>${item.label}</h4>
                            <p>${item.desc}</p>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }

    function backToHub() {
        renderMainHubCards();
    }

    function activateHubItem(itemId) {
        const hub = ensureHubContainer();
        if (hub) hub.classList.add('hidden');

        if (itemId === 'lockScreenNow' && typeof lockScreenNow === 'function') {
            lockScreenNow();
            return;
        }
        if (itemId === 'openBackupModal' && typeof openBackupModal === 'function') {
            openBackupModal();
            return;
        }
        if (itemId === 'openGuideModal' && typeof openGuideModal === 'function') {
            openGuideModal();
            return;
        }
        if (itemId === 'openPrivacySecurityModal' && typeof openPrivacySecurityModal === 'function') {
            openPrivacySecurityModal();
            return;
        }
        if (itemId === 'botVisibilityNavBtn' && typeof toggleBotVisibility === 'function') {
            toggleBotVisibility();
            return;
        }

        const el = document.getElementById(itemId);
        if (el) {
            el.click();
        } else {
            // fallback search by text or onclick
            const btn = [...document.querySelectorAll('.nav-btn, .subnav-btn')]
                .find(b => b.id === itemId || (b.getAttribute('onclick') && b.getAttribute('onclick').includes(itemId)));
            if (btn) btn.click();
        }
    }

    function initHubButtonInSidebar() {
        const sidebarHeader = document.querySelector('.sidebar-header');
        if (!sidebarHeader || document.getElementById('sidebarHubBtn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'sidebarHubBtn';
        btn.className = 'hub-sidebar-btn';
        btn.innerHTML = '🏠 أقسام المنصة الرئيسية';
        btn.onclick = () => {
            document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
            const hub = ensureHubContainer();
            if (hub) {
                hub.classList.remove('hidden');
                renderMainHubCards();
            }
        };
        sidebarHeader.after(btn);
    }

    window.openPlatformHub = function () {
        document.body.classList.remove('in-messenger-view', 'in-chat-room', 'in-study-room');
        document.getElementById('appScreen')?.classList.remove('in-messenger-view', 'in-chat-room', 'in-study-room');
        document.querySelectorAll('.main-section').forEach(s => s.classList.add('hidden'));
        const hub = ensureHubContainer();
        if (hub) {
            hub.classList.remove('hidden');
            renderMainHubCards();
        } else if (typeof showMainSection === 'function') {
            showMainSection('projects');
        }
    };

    window.AppHub = {
        openCategory,
        backToHub,
        activateHubItem,
        renderMainHubCards
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            initHubButtonInSidebar();
            renderMainHubCards();
        });
    } else {
        initHubButtonInSidebar();
        renderMainHubCards();
    }
})();
