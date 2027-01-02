(() => {
    const remember = (headers) => {
        if (!headers) return;
        const read = (name) => {
            if (typeof headers.get === 'function') return headers.get(name) || '';
            const key = Object.keys(headers).find((item) => item.toLowerCase() === name);
            return key ? String(headers[key] || '') : '';
        };
        const authorization = read('authorization');
        if (!/^Bearer\s+\S+/i.test(authorization)) return;
        window.postMessage({
            source: 'solo-glovo-bearer',
            authorization,
            vendorId: read('x-vendor-id'),
            userId: read('x-user-id'),
            deviceId: read('x-rps-device')
        }, window.location.origin);
    };

    const originalFetch = window.fetch;
    window.fetch = function (input, init) {
        try {
            remember(init?.headers || input?.headers);
        } catch (error) {
            /* ignore */
        }
        return originalFetch.apply(this, arguments);
    };

    const originalSet = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
        try {
            if (String(name).toLowerCase() === 'authorization' || String(name).toLowerCase().startsWith('x-')) {
                this.__soloGlovoHeaders = this.__soloGlovoHeaders || {};
                this.__soloGlovoHeaders[String(name).toLowerCase()] = String(value || '');
                remember(this.__soloGlovoHeaders);
            }
        } catch (error) {
            /* ignore */
        }
        return originalSet.apply(this, arguments);
    };
})();
