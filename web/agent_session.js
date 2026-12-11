// Page-only control authorization. The Agent bearer token never enters the page.
const sessions = new WeakMap();
const queryFallback = new WeakSet();

function needsQueryTransport(api) {
    if (queryFallback.has(api)) return true;
    try {
        const probe = String(api?.apiURL?.('/freevideo/agent/session') || '');
        const loc = typeof location !== 'undefined' ? String(location.pathname || '') : '';
        return probe.includes('ComfyBackendDirect') || loc.includes('ComfyBackendDirect');
    } catch { return false; }
}

async function agentSession(api) {
    let pending = sessions.get(api);
    if (!pending) {
        pending = api.fetchApi('/freevideo/agent/session', {cache: 'no-store', credentials: 'same-origin'})
            .then(async response => {
                if (!response.ok) throw new Error('Agent page session unavailable');
                const value = await response.json();
                return {csrf: value.csrf || '', session: value.session || ''};
            });
        sessions.set(api, pending);
        pending.catch(() => sessions.delete(api));
    }
    return pending;
}

function attachTransportParams(path, session, extraHeaders = {}) {
    const params = new URLSearchParams();
    if (session?.session) params.set('_fv_page', session.session);
    if (session?.csrf) params.set('_fv_csrf', session.csrf);
    const match = extraHeaders?.['If-Match'] ?? extraHeaders?.['if-match'];
    if (match != null && String(match).trim()) params.set('_fv_match', String(match).trim());
    const qs = params.toString();
    if (!qs) return path;
    return path + (path.includes('?') ? '&' : '?') + qs;
}

export async function agentHeaders(api) {
    const data = await agentSession(api);
    return {'X-FreeVideo-CSRF': data.csrf};
}

// Status reads use the same page session, acquired only when the card opens.
export async function agentGet(api, path, options = {}) {
    for (let attempt = 0; ; attempt++) {
        const data = await agentSession(api);
        const headers = {'X-FreeVideo-CSRF': data.csrf};
        const target = needsQueryTransport(api) ? attachTransportParams(path, data) : path;
        options.signal?.throwIfAborted();
        const response = await api.fetchApi(target, {...options, cache: 'no-store', credentials: 'same-origin', headers});
        if (response.status !== 401 || attempt) return response;
        sessions.delete(api);
    }
}

// A restarted FreeVideo forgets page sessions: fetch a new one once and repeat.
export async function agentPost(api, path, body) {
    return agentSend(api, 'POST', path, body);
}

export async function agentSend(api, method, path, body, headers = {}) {
    for (let attempt = 0; ; attempt++) {
        const data = await agentSession(api);
        const useQuery = needsQueryTransport(api) || attempt > 0;
        const target = useQuery ? attachTransportParams(path, data, headers) : path;
        const response = await api.fetchApi(target, {method, credentials: 'same-origin',
            headers: {'Content-Type': 'application/json', ...headers, 'X-FreeVideo-CSRF': data.csrf},
            ...(body === undefined ? {} : {body: JSON.stringify(body)})});
        if (response.status !== 403 || attempt >= 2) return response;
        const value = await response.clone().json().catch(() => null);
        if (value?.error?.code !== 'page_session_required') return response;
        if (!useQuery) {
            // Proxy stripped Cookie / X-FreeVideo-CSRF headers: remember and retry with query transport.
            queryFallback.add(api);
        } else {
            sessions.delete(api);
        }
    }
}

// UI actions retry once, including HTTP refusals. Callers keep the same
// idempotency id/body and show the result where the user clicked.
export async function retryAgentPost(api, path, body, {retry = async () => body, accept = () => true} = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
        let response = null;
        try {
            response = await agentPost(api, path, body);
            if (response?.ok && await accept(response)) return response;
        } catch { /* Retry below, including an unreadable response body. */ }
        if (attempt) return response?.ok ? null : response;
        body = await retry(response);
        if (!body) return response;
    }
}
