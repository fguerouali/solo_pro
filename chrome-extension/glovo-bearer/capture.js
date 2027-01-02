const PORTAL_ORIGIN = 'https://portal.glovoapp.com';

const headerValue = (headers, name) => {
    const wanted = String(name || '').toLowerCase();
    const hit = (headers || []).find((header) => String(header?.name || '').toLowerCase() === wanted);
    return hit && hit.value ? String(hit.value) : '';
};

const stripBearer = (value) => String(value || '').trim().replace(/^Bearer\s+/i, '').trim();

const isPortalRequest = (details) => {
    const initiator = String(details?.initiator || '');
    const documentUrl = String(details?.documentUrl || '');
    return initiator === PORTAL_ORIGIN || documentUrl.startsWith(`${PORTAL_ORIGIN}/`) || documentUrl === PORTAL_ORIGIN;
};

const sessionFromHeaders = (headers) => {
    const authorization = headerValue(headers, 'authorization');
    const token = stripBearer(authorization);
    if (!/^Bearer\s+\S+/i.test(authorization) || token.length < 20) return null;
    return {
        token,
        vendorId: headerValue(headers, 'x-vendor-id'),
        userId: headerValue(headers, 'x-user-id'),
        deviceId: headerValue(headers, 'x-rps-device')
    };
};

const sessionFromRequest = (details) => {
    if (!isPortalRequest(details)) return null;
    return sessionFromHeaders(details?.requestHeaders || []);
};

const sameSession = (left, right) => Boolean(
    left && right
    && left.token === right.token
    && (left.vendorId || '') === (right.vendorId || '')
    && (left.userId || '') === (right.userId || '')
);

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        PORTAL_ORIGIN,
        headerValue,
        stripBearer,
        isPortalRequest,
        sessionFromHeaders,
        sessionFromRequest,
        sameSession
    };
}
