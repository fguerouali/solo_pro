const KEYS = {
    token: 'solo_glovo_poc_token',
    vendor: 'solo_glovo_poc_vendor',
    user: 'solo_glovo_poc_user'
};

const applySession = (session) => {
    if (!session?.token) return;
    const tokenEl = document.getElementById('glovo-poc-token');
    if (!tokenEl) return;
    if (tokenEl.value.trim() === session.token && sessionStorage.getItem(KEYS.token) === session.token) return;

    tokenEl.value = session.token;
    sessionStorage.setItem(KEYS.token, session.token);

    if (session.vendorId) {
        const vendorEl = document.getElementById('glovo-poc-vendor-id');
        if (vendorEl) vendorEl.value = session.vendorId;
        sessionStorage.setItem(KEYS.vendor, session.vendorId);
    }
    if (session.userId) {
        const userEl = document.getElementById('glovo-poc-user-id');
        if (userEl) userEl.value = session.userId;
        sessionStorage.setItem(KEYS.user, session.userId);
    }

    const statusEl = document.getElementById('glovo-sync-status');
    if (statusEl) statusEl.textContent = 'Jeton Glovo récupéré automatiquement.';
};

chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'solo-glovo-session') applySession(message.session);
});

chrome.runtime.sendMessage({ type: 'solo-glovo-get' }).then((response) => {
    applySession(response?.session);
}).catch(() => {});
