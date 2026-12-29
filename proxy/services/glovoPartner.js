const fetch = require('node-fetch');

const DEFAULT_API_BASE = process.env.GLOVO_VENDOR_API_BASE
    || 'https://vendor-api-02.eu.restaurant-partners.com';

const DEFAULT_GLOBAL_ENTITY = process.env.GLOVO_GLOBAL_ENTITY_ID || 'GV_MA';

const LIVE_LIST_PATHS = (process.env.GLOVO_LIVE_LIST_PATHS || [
    '/api/1/orders/live',
    '/api/1/live-orders',
    '/api/2/orders/live',
    '/api/1/orders?status=active',
    '/api/1/orders/active'
].join(',')).split(',').map((part) => part.trim()).filter(Boolean);

const DELIVERY_ID_RE = /\boma_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function vendorRefs(vendorHeader) {
    const refs = new Set();
    if (!vendorHeader) return [];
    refs.add(String(vendorHeader));
    try {
        const decoded = Buffer.from(String(vendorHeader), 'base64').toString('utf8');
        if (decoded) refs.add(decoded);
    } catch (error) {
        /* ignore */
    }
    return [...refs];
}

function buildForwardHeaders(reqHeaders = {}) {
    const authorization = reqHeaders.authorization || reqHeaders.Authorization;
    if (!authorization) {
        const error = new Error('Jeton Glovo manquant (Authorization Bearer).');
        error.code = 'MISSING_GLOVO_TOKEN';
        throw error;
    }

    const headers = {
        accept: 'application/json, text/plain, */*',
        authorization,
        origin: 'https://portal.glovoapp.com',
        referer: 'https://portal.glovoapp.com/',
        'x-app-name': reqHeaders['x-app-name'] || 'oneweb',
        'x-app-version': reqHeaders['x-app-version'] || '5.11.16',
        'x-global-entity-id': reqHeaders['x-global-entity-id'] || DEFAULT_GLOBAL_ENTITY,
        'x-rps-client-app-name': reqHeaders['x-rps-client-app-name'] || 'OneWeb',
        'x-rps-client-app-wrapper-type': reqHeaders['x-rps-client-app-wrapper-type'] || 'Web'
    };

    const vendorId = reqHeaders['x-vendor-id'];
    const userId = reqHeaders['x-user-id'];
    const deviceId = reqHeaders['x-rps-device'];
    if (vendorId) headers['x-vendor-id'] = vendorId;
    if (userId) headers['x-user-id'] = userId;
    if (deviceId) headers['x-rps-device'] = deviceId;

    Object.entries(reqHeaders || {}).forEach(([key, value]) => {
        if (!value || typeof value !== 'string') return;
        const lower = key.toLowerCase();
        if (lower.startsWith('x-')) headers[lower] = value;
    });

    return headers;
}

function buildLiveListPaths(vendorHeader) {
    const paths = new Set(LIVE_LIST_PATHS);
    vendorRefs(vendorHeader).forEach((ref) => {
        const encoded = encodeURIComponent(ref);
        paths.add(`/api/1/vendors/${encoded}/orders/live`);
        paths.add(`/api/1/vendors/${encoded}/deliveries/active`);
        paths.add(`/api/1/vendors/${encoded}/orders/active`);
        paths.add(`/api/1/deliveries/active?vendorId=${encoded}`);
        paths.add(`/api/1/deliveries?vendorId=${encoded}`);
        paths.add(`/api/2/vendors/${encoded}/orders/live`);
        paths.add(`/api/1/order-management/vendors/${encoded}/orders/live`);
    });
    paths.add('/api/1/deliveries/active');
    paths.add('/api/1/deliveries');
    paths.add('/api/1/orders');
    return [...paths];
}

async function vendorFetch(path, headers, { method = 'GET', body } = {}) {
    const url = `${DEFAULT_API_BASE.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
    const response = await fetch(url, {
        method,
        headers: body ? { ...headers, 'content-type': 'application/json' } : headers,
        body: body ? JSON.stringify(body) : undefined
    });

    const text = await response.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch (error) {
        json = null;
    }

    if (!response.ok) {
        const message = json?.message || json?.error || text || `HTTP ${response.status}`;
        const err = new Error(message);
        err.status = response.status;
        err.code = 'GLOVO_UPSTREAM_ERROR';
        throw err;
    }

    return json;
}

function collectDeliveryIds(value, bucket = new Set()) {
    if (value == null) return bucket;
    if (typeof value === 'string') {
        const oma = value.match(DELIVERY_ID_RE);
        if (oma) oma.forEach((id) => bucket.add(id));
        return bucket;
    }
    if (Array.isArray(value)) {
        value.forEach((entry) => collectDeliveryIds(entry, bucket));
        return bucket;
    }
    if (typeof value === 'object') {
        const direct = value.deliveryId || value.delivery_id || value.deliveryUuid || value.delivery_uuid
            || value.id || value.orderId || value.order_id;
        if (typeof direct === 'string' && direct.startsWith('oma_')) bucket.add(direct);
        Object.values(value).forEach((entry) => collectDeliveryIds(entry, bucket));
    }
    return bucket;
}

function normalizeDelivery(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const customer = payload.customer || payload.client || {};
    const payment = payload.payment || {};
    const phone = customer.phone || customer.phone_number || customer.phoneNumber || '';
    const first = customer.firstName || customer.first_name || '';
    const last = customer.lastName || customer.last_name || '';
    const name = [first, last].filter(Boolean).join(' ').trim() || customer.name || '';
    const id = payload.id || payload.deliveryId || payload.orderId || payload.external_order_id || '';
    const orderCode = payload.orderCode || payload.order_code || payload.shortOrderId || payload.code || '';

    return {
        id: String(id || ''),
        orderCode: String(orderCode || ''),
        name,
        phone: String(phone || '').trim(),
        status: payload.status || payload.state || payload.orderStatus || '',
        promisedTime: payload.promisedTime || payload.promised_for || payload.promisedFor || null,
        total: payment.total != null ? Number(payment.total) : null,
        currency: payment.currency || payment.currencySymbol || 'MAD'
    };
}

async function fetchDelivery(deliveryId, headers) {
    const encoded = encodeURIComponent(deliveryId);
    const json = await vendorFetch(`/api/1/deliveries/${encoded}`, headers);
    const normalized = normalizeDelivery(json);
    if (!normalized?.id) {
        normalized.id = deliveryId;
    }
    return normalized;
}

async function discoverLiveDeliveryIds(headers, vendorHeader) {
    const errors = [];
    for (const path of buildLiveListPaths(vendorHeader)) {
        try {
            const json = await vendorFetch(path, headers);
            const ids = [...collectDeliveryIds(json)];
            if (ids.length) {
                return { ids, listPath: path };
            }
            errors.push(`${path}: réponse OK mais aucun id oma_ détecté`);
        } catch (error) {
            errors.push(`${path}: ${error.message}`);
        }
    }
    return { ids: [], listPath: null, errors };
}

async function fetchLiveContacts(reqHeaders, { deliveryIds = [], limit = 20 } = {}) {
    const headers = buildForwardHeaders(reqHeaders);
    const vendorHeader = reqHeaders['x-vendor-id'];
    let ids = deliveryIds.filter(Boolean);

    let listMeta = null;
    if (!ids.length) {
        const discovered = await discoverLiveDeliveryIds(headers, vendorHeader);
        ids = discovered.ids;
        listMeta = {
            listPath: discovered.listPath,
            listErrors: discovered.errors || []
        };
    }

    ids = ids.slice(0, Math.max(1, Math.min(Number(limit) || 20, 40)));
    const orders = [];
    const errors = [];

    await Promise.all(ids.map(async (deliveryId) => {
        try {
            const order = await fetchDelivery(deliveryId, headers);
            if (order) orders.push(order);
        } catch (error) {
            errors.push({ id: deliveryId, message: error.message });
        }
    }));

    orders.sort((a, b) => String(b.promisedTime || '').localeCompare(String(a.promisedTime || '')));

    return {
        apiBase: DEFAULT_API_BASE,
        listMeta,
        count: orders.length,
        orders,
        errors
    };
}

module.exports = {
    fetchLiveContacts,
    fetchDelivery,
    normalizeDelivery
};