import React, { useEffect, useRef, useState } from 'react';
import { ZegoUIKitPrebuilt } from '@zegocloud/zego-uikit-prebuilt';

export default function Room({ roomId = 'default-room', currentUser = null, appID = 123456789, serverSecret = '', onBackToSchedule = () => {} }) {
    const containerRef = useRef(null);
    const hasJoinedRef = useRef(false);
    const zpInstanceRef = useRef(null);
    const [errorMsg, setErrorMsg] = useState(null);
    const [isConnecting, setIsConnecting] = useState(true);

    useEffect(() => {
        let isMounted = true;

        async function initZego() {
            try {
                if (!containerRef.current) {
                    setErrorMsg('محدد الحاوية غير جاهز (Container ref is null).');
                    setIsConnecting(false);
                    return;
                }

                if (hasJoinedRef.current) {
                    console.warn('[ZEGOCLOUD] joinRoom repeat !!');
                    return;
                }
                hasJoinedRef.current = true;

                // 2. Validate appID and userName
                const numericAppId = Number(appID);
                if (!numericAppId || isNaN(numericAppId)) {
                    throw new Error('معرّف تطبيق Zego (appID) غير صالح أو مفقود.');
                }

                const userId = String((currentUser && (currentUser.uid || currentUser.id)) || ('user_' + Math.floor(Math.random() * 100000)));
                const rawName = String((currentUser && (currentUser.name || currentUser.username || currentUser.displayName || currentUser.email)) || '').trim();
                const cleanUserName = rawName || ('Student_' + userId.slice(0, 6));

                if (!cleanUserName) {
                    throw new Error('اسم المستخدم (userName) لا يمكن أن يكون فارغاً.');
                }

                const cleanRoomId = String(roomId || 'room-101').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'room-101';

                // Generate kit token
                let kitToken = '';
                if (serverSecret && typeof serverSecret === 'string' && serverSecret.length >= 16) {
                    kitToken = ZegoUIKitPrebuilt.generateKitTokenForProduction(numericAppId, serverSecret, cleanRoomId, userId, cleanUserName);
                } else {
                    // Test token fallback
                    kitToken = ZegoUIKitPrebuilt.generateKitTokenForTest(numericAppId, serverSecret || 'demo_secret_placeholder', cleanRoomId, userId, cleanUserName);
                }

                if (!kitToken) {
                    throw new Error('فشل توليد رمز Zego Kit Token.');
                }

                const zp = ZegoUIKitPrebuilt.create(kitToken);
                zpInstanceRef.current = zp;

                if (!isMounted || !containerRef.current) {
                    zp.destroy();
                    return;
                }

                await zp.joinRoom({
                    container: containerRef.current,
                    scenario: {
                        mode: ZegoUIKitPrebuilt.VideoConference,
                    },
                    sharedLinks: [
                        {
                            name: 'رابط الانضمام للغرفة',
                            url: window.location.origin + window.location.pathname + '#/room/' + cleanRoomId,
                        },
                    ],
                    onLeaveRoom: () => {
                        hasJoinedRef.current = false;
                        onBackToSchedule();
                    }
                });

                if (isMounted) {
                    setIsConnecting(false);
                }
            } catch (err) {
                console.error('[ZEGOCLOUD] Connection error:', err);
                if (isMounted) {
                    setErrorMsg(err && err.message ? err.message : 'فشل الاتصال بغرفة الفيديو والصوت.');
                    setIsConnecting(false);
                    hasJoinedRef.current = false;
                }
            }
        }

        initZego();

        return () => {
            isMounted = false;
            hasJoinedRef.current = false;
            if (zpInstanceRef.current) {
                try {
                    zpInstanceRef.current.destroy();
                } catch (_) {}
                zpInstanceRef.current = null;
            }
        };
    }, [roomId, currentUser, appID, serverSecret]);

    if (errorMsg) {
        return (
            <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0f172a', color: '#ffffff', fontFamily: 'system-ui, sans-serif', padding: '20px', textAlign: 'center' }}>
                <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
                <h2 style={{ color: '#ef4444', marginBottom: '8px' }}>تعذر الاتصال بغرفة الفيديو والصوت</h2>
                <p style={{ color: '#94a3b8', maxWidth: '420px', marginBottom: '24px', fontSize: '14px' }}>{errorMsg}</p>
                <button
                    onClick={onBackToSchedule}
                    style={{ background: '#2563eb', color: '#ffffff', border: 'none', padding: '10px 20px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '14px' }}
                >
                    العودة للجدول / العودة للمنصة
                </button>
            </div>
        );
    }

    return (
        <div style={{ width: '100vw', height: '100vh', position: 'relative', background: '#0f172a', overflow: 'hidden' }}>
            {isConnecting && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0f172a', zIndex: 10, color: '#ffffff' }}>
                    <div className="spinner" style={{ width: '36px', height: '36px', border: '3px solid rgba(255,255,255,0.2)', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 0.8s linear infinite', marginBottom: '12px' }}></div>
                    <p style={{ fontSize: '14px', color: '#cbd5e1' }}>جاري الاتصال بغرفة المذاكرة والصوت...</p>
                </div>
            )}
            <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        </div>
    );
}
