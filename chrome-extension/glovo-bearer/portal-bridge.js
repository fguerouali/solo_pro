window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== 'https://portal.glovoapp.com') return;
    const data = event.data;
    if (!data || data.source !== 'solo-glovo-bearer' || !data.authorization) return;
    chrome.runtime.sendMessage({
        type: 'solo-glovo-captured',
        authorization: data.authorization,
        vendorId: data.vendorId || '',
        userId: data.userId || '',
        deviceId: data.deviceId || ''
    }).catch(() => {});
});
