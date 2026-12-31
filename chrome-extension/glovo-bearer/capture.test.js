const assert = require('assert');
const {
    isPortalRequest,
    sessionFromHeaders,
    sessionFromRequest,
    stripBearer
} = require('./capture.js');

const token = 'a'.repeat(24);

assert.strictEqual(stripBearer(`Bearer ${token}`), token);
assert.strictEqual(isPortalRequest({ initiator: 'https://portal.glovoapp.com' }), true);
assert.strictEqual(isPortalRequest({ documentUrl: 'https://portal.glovoapp.com/live-orders' }), true);
assert.strictEqual(isPortalRequest({ initiator: 'https://example.com' }), false);

assert.strictEqual(sessionFromHeaders([{ name: 'Authorization', value: 'Basic abc' }]), null);
assert.deepStrictEqual(
    sessionFromHeaders([
        { name: 'Authorization', value: `Bearer ${token}` },
        { name: 'X-Vendor-Id', value: 'vendor-1' },
        { name: 'X-User-Id', value: 'user-1' }
    ]),
    { token, vendorId: 'vendor-1', userId: 'user-1', deviceId: '' }
);

assert.strictEqual(sessionFromRequest({
    initiator: 'https://evil.example',
    requestHeaders: [{ name: 'Authorization', value: `Bearer ${token}` }]
}), null);

assert.strictEqual(sessionFromRequest({
    initiator: 'https://portal.glovoapp.com',
    requestHeaders: [{ name: 'Authorization', value: `Bearer ${token}` }]
}).token, token);

console.log('capture tests passed');
