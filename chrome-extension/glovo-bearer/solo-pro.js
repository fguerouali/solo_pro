const KEYS = {
    token: 'solo_glovo_poc_token',
    vendor: 'solo_glovo_poc_vendor',
    user: 'solo_glovo_poc_user'
};

let pendingSession = null;
let retryTimer = null;
let lastSavedToken = '';

const setField = (id, value) => {
    const el = document.getElementById(id);
    if (!el || !value || el.value === value) return;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
};

const saveLocally = () => {
    const saveBtn = document.getElementById('glovo-poc-save');
    if (!saveBtn) return false;
    saveBtn.click();
    return true;
};

const applySession = (session) => {
    if (!session?.token) return;
    pendingSession = session;

    const tokenEl = document.getElementById('glovo-poc-token');
    if (!tokenEl) {
        scheduleRetry();
        return;
    }

    const storedToken = sessionStorage.getItem(KEYS.token) || '';
    const storedVendor = sessionStorage.getItem(KEYS.vendor) || '';
    const storedUser = sessionStorage.getItem(KEYS.user) || '';
    const vendorEl = document.getElementById('glovo-poc-vendor-id');
    const userEl = document.getElementById('glovo-poc-user-id');
    const tokenReady = tokenEl.value.trim() === session.token && storedToken === session.token;
    const vendorReady = !session.vendorId || (vendorEl?.value.trim() === session.vendorId && storedVendor === session.vendorId);
    const userReady = !session.userId || (userEl?.value.trim() === session.userId && storedUser === session.userId);
    if (tokenReady && vendorReady && userReady && lastSavedToken === session.token) return;

    setField('glovo-poc-token', session.token);
    sessionStorage.setItem(KEYS.token, session.token);
    if (session.vendorId) {
        setField('glovo-poc-vendor-id', session.vendorId);
        sessionStorage.setItem(KEYS.vendor, session.vendorId);
    }
    if (session.userId) {
        setField('glovo-poc-user-id', session.userId);
        sessionStorage.setItem(KEYS.user, session.userId);
    }

    const statusEl = document.getElementById('glovo-sync-status');
    if (statusEl) statusEl.textContent = 'Jeton Glovo collé et enregistré automatiquement.';

    if (saveLocally()) lastSavedToken = session.token;
    else scheduleRetry();
};

const scheduleRetry = () => {
    if (retryTimer) return;
    let attempts = 0;
    retryTimer = setInterval(() => {
        attempts += 1;
        if (pendingSession) applySession(pendingSession);
        const saved = pendingSession?.token && sessionStorage.getItem(KEYS.token) === pendingSession.token && lastSavedToken === pendingSession.token;
        if (saved || attempts >= 30) {
            clearInterval(retryTimer);
            retryTimer = null;
        }
    }, 400);
};

chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'solo-glovo-session') applySession(message.session);
});

chrome.runtime.sendMessage({ type: 'solo-glovo-get' }).then((response) => {
    applySession(response?.session);
}).catch(() => {});
