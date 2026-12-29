const { normalizeDelivery, collectLiveOrderRecords, findOmaId } = require('./glovoPartner');

const MAX_ORDERS = 120;
const DEFAULT_TTL_MS = 14 * 60 * 60 * 1000;
const bridgeKeys = new Set();
const byKey = new Map();

function registerBridgeKey(key) {
    const clean = String(key || '').trim();
    if (clean.length < 12) return false;
    bridgeKeys.add(clean);
    return true;
}

function isBridgeAuthorized(headerValue) {
    const clean = String(headerValue || '').trim();
    if (clean.length < 12) return false;
    bridgeKeys.add(clean);
    return true;
}

function extractOmaIdsFromText(text) {
    const matches = String(text || '').match(/\boma_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi);
    return matches ? [...new Set(matches)] : [];
}

function ingestJsonPayload(payload, source = 'bridge') {
    if (payload == null) return [];
    let root = payload;
    if (typeof root === 'string') {
        try {
            root = JSON.parse(root);
        } catch (error) {
            const stubs = extractOmaIdsFromText(root).map((id) => ({ id, deliveryId: id }));
            stubs.forEach((order) => storeOrder(order, source));
            return stubs;
        }
    }
    const records = collectLiveOrderRecords(root);
    if (!records.length && typeof root === 'object') {
        const oma = findOmaId(root);
        if (oma) records.push(typeof root.id === 'string' ? root : { ...root, id: oma, deliveryId: oma });
    }
    if (!records.length) {
        extractOmaIdsFromText(JSON.stringify(root)).forEach((id) => {
            records.push({ id, deliveryId: id });
        });
    }
    const orders = records
        .map((entry) => normalizeDelivery(entry))
        .filter((row) => row && (row.deliveryId || row.id || row.externalId));
    orders.forEach((order) => storeOrder(order, source));
    return orders;
}

function storeOrder(order, source) {
    const key = String(order.deliveryId || order.id || order.externalId || '').trim();
    if (!key) return;
    byKey.set(key, {
        order: { ...order, ingestSource: source },
        receivedAt: Date.now()
    });
    prune();
}

function prune() {
    const now = Date.now();
    for (const [key, entry] of byKey.entries()) {
        if (now - entry.receivedAt > DEFAULT_TTL_MS) byKey.delete(key);
    }
    if (byKey.size <= MAX_ORDERS) return;
    const sorted = [...byKey.entries()].sort((a, b) => a[1].receivedAt - b[1].receivedAt);
    while (byKey.size > MAX_ORDERS && sorted.length) {
        const [key] = sorted.shift();
        byKey.delete(key);
    }
}

function listIngestedOrders({ maxAgeMs = DEFAULT_TTL_MS } = {}) {
    const now = Date.now();
    return [...byKey.values()]
        .filter((entry) => now - entry.receivedAt <= maxAgeMs)
        .map((entry) => entry.order)
        .sort((a, b) => String(b.promisedTime || b.updatedAt || '').localeCompare(String(a.promisedTime || a.updatedAt || '')));
}

function ingestRefs() {
    const refs = new Set();
    listIngestedOrders().forEach((order) => {
        if (order.deliveryId || order.id) refs.add(order.deliveryId || order.id);
        if (order.externalId) refs.add(String(order.externalId));
    });
    return [...refs];
}

module.exports = {
    registerBridgeKey,
    isBridgeAuthorized,
    ingestJsonPayload,
    listIngestedOrders,
    ingestRefs
};