importScripts('capture.js');

const STORAGE_KEY = 'glovoSession';

const SOLO_PRO_URLS = [
    'https://solo-pro.onrender.com/*',
    'https://solo-pro-frontend-test.onrender.com/*',
    'http://127.0.0.1/*',
    'http://localhost/*'
];

const readSession = async () => {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return stored[STORAGE_KEY] || null;
};

const publishSession = async (session) => {
    const tabs = await chrome.tabs.query({ url: SOLO_PRO_URLS });
    await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, {
        type: 'solo-glovo-session',
        session
    }).catch(() => {})));
};

const rememberSession = async (session) => {
    if (!session?.token) return;
    const previous = await readSession();
    const next = {
        token: session.token,
        vendorId: session.vendorId || previous?.vendorId || '',
        userId: session.userId || previous?.userId || '',
        deviceId: session.deviceId || previous?.deviceId || '',
        capturedAt: new Date().toISOString()
    };
    if (sameSession(previous, next)) return;
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    await publishSession(next);
};

chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
        const session = sessionFromRequest(details);
        if (session) rememberSession(session);
    },
    { urls: ['https://*.restaurant-partners.com/*', 'https://portal.glovoapp.com/*'] },
    ['requestHeaders', 'extraHeaders']
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'solo-glovo-captured') {
        const senderUrl = sender?.url || sender?.tab?.url || '';
        if (!senderUrl.startsWith('https://portal.glovoapp.com/')) return;
        const session = sessionFromHeaders([
            { name: 'authorization', value: message.authorization || '' },
            { name: 'x-vendor-id', value: message.vendorId || '' },
            { name: 'x-user-id', value: message.userId || '' },
            { name: 'x-rps-device', value: message.deviceId || '' }
        ]);
        if (session) rememberSession(session);
        return;
    }
    if (message?.type === 'solo-glovo-get') {
        readSession().then((session) => sendResponse({ session }));
        return true;
    }
    return undefined;
});
