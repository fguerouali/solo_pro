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

async function vendorFetchRaw(path, headers, { method = 'GET', body } = {}) {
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

    return { ok: response.ok, status: response.status, json, text };
}

async function vendorFetch(path, headers, options = {}) {
    const result = await vendorFetchRaw(path, headers, options);
    if (!result.ok) {
        const message = result.json?.message || result.json?.error || result.text || `HTTP ${result.status}`;
        const err = new Error(message);
        err.status = result.status;
        err.code = 'GLOVO_UPSTREAM_ERROR';
        throw err;
    }
    return result.json;
}

function platformVendorNumeric(vendorHeader) {
    for (const ref of vendorRefs(vendorHeader)) {
        const head = String(ref).split(';')[0];
        if (/^\d+$/.test(head)) return head;
    }
    return '887564';
}

function isLiveOrderRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const oma = value.id || value.deliveryId;
    const hasOma = typeof oma === 'string' && oma.startsWith('oma_');
    const customer = value.customer || value.client;
    const phone = customer?.phone || customer?.phone_number;
    return hasOma || Boolean(phone && (value.externalId || value.externalOrderId));
}

function collectLiveOrderRecords(value, bucket = []) {
    if (value == null) return bucket;
    if (isLiveOrderRecord(value)) {
        bucket.push(value);
        return bucket;
    }
    if (Array.isArray(value)) {
        value.forEach((entry) => collectLiveOrderRecords(entry, bucket));
        return bucket;
    }
    if (typeof value === 'object') {
        ['orders', 'deliveries', 'items', 'data', 'results', 'activeOrders', 'liveOrders'].forEach((key) => {
            if (Array.isArray(value[key])) value[key].forEach((entry) => collectLiveOrderRecords(entry, bucket));
        });
    }
    return bucket;
}

function buildActiveDeliveryPaths(vendorHeader) {
    const paths = new Set(['/api/1/deliveries/active']);
    vendorRefs(vendorHeader).forEach((ref) => {
        const encoded = encodeURIComponent(ref);
        paths.add(`/api/1/deliveries/active?vendorId=${encoded}`);
        paths.add(`/api/1/vendors/${encoded}/deliveries/active`);
    });
    return [...paths];
}

const EXTERNAL_REF_KEYS = [
    'externalOrderId',
    'external_order_id',
    'externalId',
    'external_id',
    'providerOrderId',
    'globalOrderId',
    'platformOrderId',
    'orderNumber',
    'shortCode',
    'order_code',
    'orderCode',
    'confirmationId'
];

function findOmaId(value) {
    if (typeof value === 'string') {
        const match = value.match(DELIVERY_ID_RE);
        return match ? match[0] : null;
    }
    if (Array.isArray(value)) {
        for (const entry of value) {
            const found = findOmaId(entry);
            if (found) return found;
        }
        return null;
    }
    if (value && typeof value === 'object') {
        for (const entry of Object.values(value)) {
            const found = findOmaId(entry);
            if (found) return found;
        }
    }
    return null;
}

function collectOrderIndex(value, index = new Map()) {
    if (value == null) return index;
    if (Array.isArray(value)) {
        value.forEach((entry) => collectOrderIndex(entry, index));
        return index;
    }
    if (typeof value === 'object') {
        const omaId = findOmaId(value);
        if (omaId) {
            EXTERNAL_REF_KEYS.forEach((key) => {
                const raw = value[key];
                if (raw == null || raw === '') return;
                const text = String(raw).trim();
                if (!text || text === omaId) return;
                index.set(text, omaId);
                const omaFromConfirmation = text.match(DELIVERY_ID_RE);
                if (omaFromConfirmation) index.set(text, omaFromConfirmation[0]);
                if (text.includes('_-oma_')) {
                    const embedded = text.match(DELIVERY_ID_RE);
                    if (embedded) index.set(text, embedded[0]);
                }
            });
            const nestedOma = value.deliveryId || value.delivery_id || value.deliveryUuid;
            if (typeof nestedOma === 'string' && nestedOma.startsWith('oma_')) {
                EXTERNAL_REF_KEYS.forEach((key) => {
                    const raw = value[key];
                    if (raw == null || raw === '') return;
                    index.set(String(raw).trim(), nestedOma);
                });
            }
        }
        Object.values(value).forEach((entry) => collectOrderIndex(entry, index));
    }
    return index;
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
    const orderCode = payload.orderCode || payload.order_code || payload.shortCode || payload.shortOrderId || payload.code || '';

    const externalId = payload.externalOrderId || payload.external_order_id || payload.externalId
        || payload.providerOrderId || payload.globalOrderId || '';
    const deliveryId = (typeof id === 'string' && id.startsWith('oma_')) ? id : (findOmaId(payload) || '');

    return {
        id: String(deliveryId || id || ''),
        deliveryId: String(deliveryId || ''),
        externalId: String(externalId || ''),
        orderCode: String(orderCode || ''),
        name,
        phone: String(phone || '').trim(),
        status: payload.status || payload.state || payload.orderStatus || '',
        promisedTime: payload.promisedTime || payload.promised_for || payload.promisedFor || null,
        total: payment.total != null ? Number(payment.total) : null,
        currency: payment.currency || payment.currencySymbol || 'MAD'
    };
}

function buildExternalResolverPaths(ref, vendorHeader) {
    const encoded = encodeURIComponent(ref);
    const vendorNum = platformVendorNumeric(vendorHeader);
    const entity = DEFAULT_GLOBAL_ENTITY;
    const paths = [
        `/api/1/platforms/${entity}/vendors/${vendorNum}/orders/${encoded}`,
        `/api/1/platforms/${entity}/vendors/${vendorNum}/orders/${encoded}/delivery`,
        `/api/1/deliveries/external/${encoded}`,
        `/api/1/deliveries/by-external-id/${encoded}`,
        `/api/1/deliveries/by-external-order-id/${encoded}`,
        `/api/1/orders/${encoded}/delivery`,
        `/api/1/orders/${encoded}`,
        `/api/1/deliveries?externalOrderId=${encoded}`,
        `/api/1/deliveries?externalId=${encoded}`,
        `/api/1/deliveries?orderId=${encoded}`,
        `/api/1/deliveries?external_order_id=${encoded}`
    ];
    vendorRefs(vendorHeader).forEach((vendorRef) => {
        const vendor = encodeURIComponent(vendorRef);
        paths.push(`/api/1/vendors/${vendor}/orders/${encoded}`);
        paths.push(`/api/1/vendors/${vendor}/orders/${encoded}/delivery`);
        paths.push(`/api/1/vendors/${vendor}/deliveries/${encoded}`);
    });
    return paths;
}

async function resolveDeliveryPayload(ref, headers, vendorHeader, orderIndex) {
    const clean = String(ref || '').trim();
    if (!clean) throw new Error('Référence commande vide.');

    if (clean.startsWith('oma_')) {
        return vendorFetch(`/api/1/deliveries/${encodeURIComponent(clean)}`, headers);
    }

    const mapped = orderIndex?.get(clean);
    if (mapped) {
        return vendorFetch(`/api/1/deliveries/${encodeURIComponent(mapped)}`, headers);
    }

    const errors = [];
    for (const path of buildExternalResolverPaths(clean, vendorHeader)) {
        try {
            const json = await vendorFetch(path, headers);
            const oma = findOmaId(json) || [...collectDeliveryIds(json)][0];
            if (oma) {
                return vendorFetch(`/api/1/deliveries/${encodeURIComponent(oma)}`, headers);
            }
            if (json && (json.customer || json.client)) return json;
        } catch (error) {
            errors.push(`${path}: ${error.message}`);
        }
    }

    throw new Error(`Référence ${clean} introuvable. Utilise l’external id affiché dans Glovo ou attends une synchro du tableau de bord.`);
}

async function fetchDelivery(deliveryId, headers, context = {}) {
    const json = await resolveDeliveryPayload(deliveryId, headers, context.vendorHeader, context.orderIndex);
    const normalized = normalizeDelivery(json);
    if (!normalized?.id) normalized.id = deliveryId;
    if (context.ref && !normalized.externalId) normalized.externalId = context.ref;
    if (context.ref) normalized.lookupRef = context.ref;
    return normalized;
}

async function discoverActiveDeliveries(headers, vendorHeader) {
    const errors = [];
    for (const path of buildActiveDeliveryPaths(vendorHeader)) {
        const result = await vendorFetchRaw(path, headers);
        if (result.status === 404) {
            const msg = result.json?.message || result.text || '404';
            errors.push(`${path}: ${msg}`);
            continue;
        }
        if (!result.ok) {
            errors.push(`${path}: HTTP ${result.status}`);
            continue;
        }
        const records = collectLiveOrderRecords(result.json);
        const orders = records.map((entry) => normalizeDelivery(entry)).filter((row) => row && (row.phone || row.deliveryId || row.id));
        if (orders.length) {
            const ids = [...new Set(orders.map((row) => row.deliveryId || row.id).filter(Boolean))];
            return { orders, ids, listPath: path, errors };
        }
        errors.push(`${path}: réponse OK mais aucune commande détectée`);
    }
    return { orders: [], ids: [], listPath: null, errors };
}

async function discoverLiveBoard(headers, vendorHeader) {
    const errors = [];
    const orderIndex = new Map();
    let listPath = null;
    let ids = [];
    let liveOrders = [];

    const active = await discoverActiveDeliveries(headers, vendorHeader);
    active.errors.forEach((entry) => errors.push(entry));
    if (active.orders.length) {
        liveOrders = active.orders;
        ids = active.ids;
        listPath = active.listPath;
        active.orders.forEach((order) => {
            if (order.externalId && order.deliveryId) orderIndex.set(String(order.externalId), order.deliveryId);
            if (order.orderCode && order.deliveryId) orderIndex.set(String(order.orderCode), order.deliveryId);
        });
        return {
            ids,
            listPath,
            errors,
            orderIndex,
            indexSize: orderIndex.size,
            liveOrders
        };
    }

    for (const path of buildLiveListPaths(vendorHeader)) {
        try {
            const json = await vendorFetch(path, headers);
            collectOrderIndex(json, orderIndex);
            const found = [...collectDeliveryIds(json)];
            if (found.length) {
                ids = found;
                listPath = path;
                break;
            }
            if (orderIndex.size) {
                listPath = path;
                ids = [...new Set(orderIndex.values())];
                break;
            }
            errors.push(`${path}: réponse OK mais aucune commande détectée`);
        } catch (error) {
            errors.push(`${path}: ${error.message}`);
        }
    }

    return {
        ids,
        listPath,
        errors,
        orderIndex,
        indexSize: orderIndex.size,
        liveOrders: []
    };
}

function mergeOrderRows(primary, fallback) {
    const key = primary.deliveryId || primary.id || fallback.deliveryId || fallback.id;
    if (!key) return primary.phone ? primary : fallback;
    const merged = { ...fallback, ...primary };
    ['name', 'phone', 'externalId', 'orderCode', 'status', 'total', 'currency', 'promisedTime'].forEach((field) => {
        if (!merged[field] && fallback[field]) merged[field] = fallback[field];
    });
    merged.id = merged.deliveryId || merged.id || key;
    merged.deliveryId = merged.deliveryId || merged.id;
    return merged;
}

async function fetchLiveContacts(reqHeaders, { deliveryIds = [], limit = 20 } = {}) {
    const headers = buildForwardHeaders(reqHeaders);
    const vendorHeader = reqHeaders['x-vendor-id'];
    let refs = deliveryIds.filter(Boolean);

    const discovered = await discoverLiveBoard(headers, vendorHeader);
    const orderIndex = discovered.orderIndex;
    const preloaded = new Map();
    (discovered.liveOrders || []).forEach((order) => {
        const key = order.deliveryId || order.id;
        if (key) preloaded.set(key, order);
    });

    let listMeta = {
        listPath: discovered.listPath,
        listErrors: discovered.errors || [],
        indexSize: discovered.indexSize,
        autoActive: Boolean(discovered.listPath && (discovered.liveOrders || []).length),
        autoActiveEmpty: Boolean(discovered.listPath && !(discovered.liveOrders || []).length)
            || (discovered.errors || []).some((line) => String(line).includes('deliveries/active') && String(line).includes('Could not find'))
    };

    if (!refs.length) {
        refs = discovered.ids;
    }

    const maxRows = Math.min(Number(limit) || 20, 40);
    refs = refs.slice(0, maxRows);
    const ordersByKey = new Map(preloaded);
    const errors = [];

    await Promise.all(refs.map(async (ref) => {
        try {
            const order = await fetchDelivery(ref, headers, { vendorHeader, orderIndex, ref });
            if (!order) return;
            const key = order.deliveryId || order.id || ref;
            const existing = ordersByKey.get(key);
            ordersByKey.set(key, existing ? mergeOrderRows(order, existing) : order);
        } catch (error) {
            errors.push({ id: ref, message: error.message });
        }
    }));

    preloaded.forEach((order, key) => {
        if (!ordersByKey.has(key)) ordersByKey.set(key, order);
    });

    const orders = [...ordersByKey.values()];
    orders.sort((a, b) => String(b.promisedTime || '').localeCompare(String(a.promisedTime || '')));

    return {
        apiBase: DEFAULT_API_BASE,
        listMeta,
        count: orders.length,
        orders,
        errors,
        resolvedIndexSize: orderIndex.size
    };
}

module.exports = {
    fetchLiveContacts,
    fetchDelivery,
    normalizeDelivery
};